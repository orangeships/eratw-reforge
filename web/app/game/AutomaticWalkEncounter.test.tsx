// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "../ai/kojo-runtime.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "../ai/store.js";
import type { AiCompletionRequest } from "../ai/types.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import { useUiPreferences } from "../state/ui-preferences.js";
import GameClient from "./GameClient.js";
import { WalkTrace } from "./WalkRoute.js";
import { WalkProgress } from "./AutomaticWalkEncounter.js";

const rooms = ["神社:居間", "神社:庭", "神社:本堂"];
const opening = "外面起风了，你要出门吗？";
const reply = "我停一会儿。";

function fixture(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:自室", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: rooms[0]!, state: emptyCharaSlotState() },
      3: { charaNum: 3, callName: "魅魔", location: rooms[1]!, state: emptyCharaSlotState() },
    },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function LiveGame() {
  const state = useGameStateStore(s => s.state)!;
  const resolve = useGameStateStore(s => s.resolveWalkEncounterAction);
  return <GameClient state={state} onIntent={() => undefined}
    automaticWalkEncounters onResolveWalkEncounter={resolve} />;
}

function decision(choice: string) {
  return Response.json({ answers: { encounter: { type: "choice", choice } } });
}

function generated() {
  return Response.json({ choices: [{ message: { content: JSON.stringify({
    opening, replies: [reply, "你也要出门吗？"],
  }) } }] });
}

async function advance(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function begin() {
  useGameStateStore.getState().walkPathAction(rooms, true);
  render(<LiveGame />);
}

beforeEach(() => {
  vi.useFakeTimers();
  useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
  useGameStateStore.setState({ state: fixture(), dialogueQueue: [], pendingPrompt: null });
  useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, dialogueActionApiKey: "test-key",
    baseUrl: "https://chat.invalid/v1", model: "test" }, interactionHistory: [] });
});

afterEach(() => {
  cleanup();
  resetAiKojoRuntimeForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useGameStateStore.setState({ state: null, dialogueQueue: [], pendingPrompt: null });
  useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
  useUiPreferences.setState({ reducedMotion: false });
});

describe("automatic route encounters", () => {
  it("keeps the entire plan on the axis, resumes at the last pause and skips movement when reduced", () => {
    const route = ["神社:自室", ...rooms];
    const walk = { dest: rooms[2]!, remaining: [rooms[1]!], stepsTaken: 1, prevLocation: rooms[1]!,
      encounter: { location: rooms[0]!, charaNum: 1, name: "灵梦", kehai: 1, canGreet: true } };
    const { rerender } = render(<WalkProgress walk={walk} route={route} />);
    const current = () => screen.getByRole("list", { name: "移动路线" })
      .querySelector('[aria-current="location"]')?.getAttribute("title");
    expect(screen.getAllByRole("listitem").map(node => node.title)).toEqual(route);
    expect(current()).toBe(rooms[0]);
    rerender(<WalkTrace route={route} from={1} />);
    expect(current()).toBe(rooms[0]);
    act(() => { vi.advanceTimersByTime(250); });
    expect(current()).toBe(rooms[1]);
    act(() => { useUiPreferences.setState({ reducedMotion: true }); });
    expect(current()).toBe(rooms[2]);
  });

  it("keeps the full moving label readable with the game's reduced-motion preference", () => {
    useUiPreferences.setState({ reducedMotion: true });
    begin();
    const status = screen.getByRole("status", { name: "正在前往本堂…" });
    expect(status.textContent).toBe("正在前往本堂…");
    expect(status.querySelector(".ascii-wave-status__letter")).toBeNull();
  });

  it("waits for each pause, presents a buttonless passage, then generates only the active encounter", async () => {
    let releaseFirst!: (response: Response) => void;
    let releaseOpening!: (response: Response) => void;
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>(resolve => { releaseFirst = resolve; }))
      .mockResolvedValueOnce(decision("interact"))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { releaseOpening = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    begin();
    expect(screen.getByRole("status", { name: "正在前往本堂…" }).querySelectorAll("span").length).toBeGreaterThan(1);
    await advance();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).state.name).toBe("灵梦");
    releaseFirst(decision("pass-indoor"));
    await advance();
    const card = screen.getByTestId("automatic-walk-encounter");
    expect(within(card).queryByRole("button")).toBeNull();
    expect(card.textContent).toContain("与灵梦擦肩而过");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1_200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).state.name).toBe("魅魔");
    expect(screen.getByRole("status", { name: "正在前往本堂…" })).toBeTruthy();
    releaseOpening(generated());
    await advance();
    expect(screen.getByText(opening)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "继续移动" }));
    expect(useGameStateStore.getState().state?.master.location).toBe(rooms[2]);
    expect(useGameStateStore.getState().state?.time.tickValue).toBe(486);
    expect(useGameStateStore.getState().dialogueQueue).toEqual([]);
  });

  it("settles at the encounter before continuing the chosen reply and skips the rest of the route", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(decision("interact")).mockResolvedValueOnce(generated());
    vi.stubGlobal("fetch", fetchMock);
    const complete = vi.fn(async (_request: AiCompletionRequest) => JSON.stringify({ lines: [{ text: "那就在这里歇一会儿吧。" }] }));
    configureAiProviderForTests({ complete });
    begin();
    await advance();
    fireEvent.click(screen.getByRole("button", { name: reply }));
    await advance(1_500);
    const { state, dialogueQueue } = useGameStateStore.getState();
    expect(state?.master.location).toBe(rooms[0]);
    expect(state?.time.tickValue).toBe(482);
    expect(state?.walkSession).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]?.[0]).toMatchObject({ user: expect.stringContaining(opening) });
    expect(dialogueQueue.flatMap(session => session.transcript).filter(event => event.kind === "DIALOGUE_LINE")
      .map(event => event.text)).toEqual([opening, reply, "那就在这里歇一会儿吧。"]);
  });

  it("falls back to passage when a request stalls and cannot publish a late result into the next pause", async () => {
    let lateDecision!: (response: Response) => void;
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>(resolve => { lateDecision = resolve; }))
      .mockResolvedValueOnce(decision("pass-outdoor"));
    vi.stubGlobal("fetch", fetchMock);
    begin();
    await advance(6_000);
    expect(screen.getByTestId("automatic-walk-encounter").textContent).toContain("与灵梦擦肩而过");
    await advance(1_200);
    lateDecision(decision("interact"));
    await advance();
    expect(screen.getByTestId("automatic-walk-encounter").textContent).toContain("远远看到了魅魔");
    expect(screen.getByTestId("walk-progress").querySelector('[aria-current="location"]')?.getAttribute("title")).toBe(rooms[1]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1_200);
    expect(useGameStateStore.getState().state?.master.location).toBe(rooms[2]);
  });

  it("turns invalid generated options into a passive notice and keeps walking", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(decision("interact"))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({
        opening, replies: ["继续移动", reply],
      }) } }] }))
      .mockResolvedValueOnce(decision("pass-outdoor"));
    vi.stubGlobal("fetch", fetchMock);
    begin();
    await advance();
    expect(screen.getByTestId("automatic-walk-encounter").textContent).toContain("与灵梦擦肩而过");
    expect(screen.queryByRole("button", { name: "继续移动" })).toBeNull();
    await advance(1_200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await advance(1_200);
    expect(useGameStateStore.getState().state?.master.location).toBe(rooms[2]);
  });
});
