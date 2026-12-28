// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { configureIntent, currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import * as sceneRolls from "../../../modernization/runtime/story/scene-rolls.js";
import type { DialogueSession } from "../state/dialogue-session.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import GameClient from "../game/GameClient.js";
import { resetSceneAmbientRuntime } from "./ambient-runtime.js";
import { useSceneAmbientStore } from "./ambient-store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { useAiStore } from "./store.js";
import { AMBIENT_POST_PAINT_DELAY_MS, useSceneAmbient } from "./use-scene-ambient.js";

const router = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
  collectDetailed: () => ({
    status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  }),
} as unknown as DialogueRouter;

function Harness() {
  const state = useGameStateStore(s => s.state)!;
  const formalInteractionActive = useGameStateStore(s => s.dialogueQueue.length > 0);
  useSceneAmbient({ state, router, formalInteractionActive, exclusiveSurfaceActive: false });
  return null;
}

const get = useGameStateStore.getState;
function Player() {
  const state = useGameStateStore(s => s.state)!;
  return <GameClient state={state} onIntent={get().applyIntentAction} />;
}
const oldSettings = useAiStore.getState().settings;
const response = JSON.stringify({
  lines: [{ form: "PRINTFORMDL", text: "一把钥匙从门缝底下滑了出来。" }, { text: "「里面那位怎么不自己开？」" }],
  choice: { options: [
    { label: "把钥匙推回门里", lines: [{ text: "「又推出来了。这回还夹了张纸。」" }] },
    { label: "敲两下门", lines: [{ text: "「嘘，里面也敲了两下。」" }] },
    { label: "绕到窗边看看", lines: [{ text: "「等等，窗子从外面钉死了。」" }] },
  ] },
});
const complete = vi.fn(async (_request: { user: string }) => response);
const yard = "神社:境内";
const room = "神社:居間";

function move(id: number, location: string, queue?: DialogueSession[]) {
  const s = get().state!;
  const tickValue = s.time.tickValue + 10;
  act(() => useGameStateStore.setState({
    state: {
      ...s, time: { ...s.time, tickValue },
      ...(id === 0 ? { master: { ...s.master, location } }
        : { charas: { ...s.charas, [id]: { ...s.charas[id]!, location } } }),
    },
    ...(queue && { dialogueQueue: queue }),
  }));
  return tickValue;
}

async function flush() {
  await act(async () => { await vi.advanceTimersByTimeAsync(AMBIENT_POST_PAINT_DELAY_MS + 100); });
}

function expectSingleScene(tick: number) {
  expect(complete).toHaveBeenCalledTimes(1);
  expect(get().dialogueQueue).toHaveLength(1);
  expect(get().dialogueQueue[0]).toMatchObject({ everyday: "scene", aiCharaNum: 2 });
  expect(get().state!.time.tickValue).toBe(tick);
}

describe("arrival scenes in the player", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    get().reset();
    resetAiKojoRuntimeForTests();
    resetSceneAmbientRuntime();
    useSceneAmbientStore.setState({ epochCounter: 0, session: null });
    useAiStore.setState({ interactionHistory: [], settings: { ...oldSettings, enabled: true,
      narrativeEnabled: true, ambientEnabled: false, kojoEnabled: true, fullAiKojoEnabled: false,
      model: "test", baseUrl: "http://localhost", apiKey: "test" } });
    const s = buildInitialState(100);
    s.sleepSession = null;
    s.master.location = yard;
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    s.charas = { 1: s.charas[1]!, 2: s.charas[2]! };
    for (const who of Object.values(s.charas)) {
      who.location = who.charaNum === 1 ? yard : room;
      who.state.CFLAG[CFLAG_ID.睡眠] = who.state.CFLAG[CFLAG_ID.衰弱] = 0;
      who.state.CFLAG[CFLAG_ID.认识] = 1;
    }
    s.agentRuntime!.settings.masterEnabled = true;
    s.agentRuntime!.activeRoster = [1, 2];
    useGameStateStore.setState({ state: s, dialogueQueue: [], pendingPrompt: null, pendingKojoChoice: null });
    const roll = sceneRolls.rollScene("arrival");
    vi.spyOn(sceneRolls, "rollScene").mockReturnValue({ ...roll, hits: ["encounter"] });
    complete.mockReset().mockResolvedValue(response);
    configureAiProviderForTests({ complete });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    configureAiProviderForTests(null);
    resetSceneAmbientRuntime();
    get().reset();
    useAiStore.setState({ settings: oldSettings, interactionHistory: [] });
    vi.useRealTimers();
  });

  it("ignores the initial room and opens one scene on a player move, without charging time twice", async () => {
    const view = render(<Harness />);
    await flush();
    expect(complete).not.toHaveBeenCalled();
    const tick = move(0, room);
    await flush();
    expectSingleScene(tick);
    expect(complete.mock.calls[0]![0].user).toContain("player-arrived");
    act(() => get().clearArrivalPopup());
    view.rerender(<Harness />);
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(get().dialogueQueue).toEqual([]);
  });

  it("selects only the newcomer even when another known character is already present", async () => {
    render(<Harness />);
    const tick = move(2, yard);
    await flush();
    expectSingleScene(tick);
    expect(complete.mock.calls[0]![0].user).toContain("npc-entered");
  });

  it("makes only one real roll when several people arrive and publishes only the selected speaker", async () => {
    vi.mocked(sceneRolls.rollScene).mockRestore();
    const roll = vi.spyOn(sceneRolls, "rollScene");
    const state = get().state!;
    state.charas[1]!.location = room;
    state.charas[2]!.state.CFLAG[CFLAG_ID.同行] = 320;
    // Both are entering together. A non-follower is preferred to a companion.
    state.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    useAiStore.setState({ scenePressure: { surprise: 95, encounter: 198, world: 498, agency: 0 } });
    render(<Harness />);
    act(() => useGameStateStore.setState({ state: { ...state, charas: {
      1: { ...state.charas[1]!, location: yard }, 2: { ...state.charas[2]!, location: yard },
    } } }));
    await flush();
    expect(roll).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledOnce();
    expect(get().dialogueQueue[0]?.aiCharaNum).toBe(1);
    expect(useAiStore.getState().interactionHistory).toMatchObject([
      { source: "ambient", trigger: "npc-entered", participantIds: [1], witnessIds: [] },
    ]);
  });

  it("advances an uneventful arrival without sending a request or adding dialogue", async () => {
    vi.mocked(sceneRolls.rollScene).mockReturnValue({ ...sceneRolls.rollScene("idle"), hits: [],
      next: { surprise: 92, encounter: 196, world: 496, agency: 15 } });
    render(<Harness />);
    move(2, yard);
    await flush();
    expect(useAiStore.getState().scenePressure).toMatchObject({ encounter: 196, world: 496 });
    expect(useAiStore.getState().interactionHistory).toHaveLength(0);
    expect(complete).not.toHaveBeenCalled();
  });

  it("opens the existing player reader after real walking and accepts an option in that same session", async () => {
    const oldScene = useSceneStore.getState();
    const previous = currentIntentDeps().router;
    configureIntent({ dialogueRouter: router });
    useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
    get().state!.master.location = "神社:土間";
    try {
      render(<Player />);
      act(() => get().walkPathAction([room]));
      const tick = get().state!.time.tickValue;
      expect(get().state!.master.location).toBe(room);
      await flush();
      expectSingleScene(tick);
      const reader = screen.getByTestId("interaction-stream");
      for (let i = 0; i < 8 && !screen.queryByTestId("interaction-ai-choice-1"); i++) fireEvent.click(reader);
      expect(screen.getByTestId("interaction-ai-choice-1").textContent).toContain("敲两下门");
      const { id } = get().dialogueQueue[0]!;
      complete.mockResolvedValueOnce(JSON.stringify({ lines: [
        { form: "PRINTFORMDL", text: "门板从里面轻轻震了两下。" }, { text: "「先别动。」" },
      ] }));
      fireEvent.click(screen.getByTestId("interaction-ai-choice-1"));
      await flush();
      expect(get().dialogueQueue[0]?.id).toBe(id);
      expect(get().dialogueQueue[0]?.transcript).toContainEqual(expect.objectContaining({ text: "门板从里面轻轻震了两下。" }));
      expect(complete.mock.calls.at(-1)![0].user).not.toContain("「嘘，里面也敲了两下。」");
      expect(complete.mock.calls.at(-1)![0].user).toContain("敲两下门");
      expect(get().state!.time.tickValue).toBe(tick);
    } finally {
      cleanup();
      configureIntent({ dialogueRouter: previous });
      useSceneStore.setState(oldScene);
    }
  });

  it("does not introduce a character or open a menu in an empty location", async () => {
    useAiStore.getState().updateSettings({ ambientEnabled: true });
    vi.mocked(sceneRolls.rollScene).mockReturnValue({ ...sceneRolls.rollScene("empty"), hits: ["surprise"] });
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ form: "PRINTFORMDL", text: "石阶上落了几片新叶。" }] }));
    render(<Harness />);
    move(0, "神社:参道");
    await flush();
    expect(get().dialogueQueue).toHaveLength(0);
    expect(useSceneAmbientStore.getState().session?.entry).toMatchObject({
      participantIds: [], trigger: "player-arrived", lines: [{ form: "action", text: "石阶上落了几片新叶。" }],
    });
  });

  it("ignores a restored room and same-room wake and stays silent with the feature off", async () => {
    render(<Harness />);
    act(() => useGameStateStore.setState({ loading: true }));
    move(0, room);
    act(() => useGameStateStore.setState({ loading: false }));
    await flush();
    act(() => {
      const state = get().state!;
      state.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
      useGameStateStore.setState({ state: { ...state } });
    });
    act(() => {
      const state = get().state!;
      state.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
      useGameStateStore.setState({ state: { ...state } });
    });
    act(() => useAiStore.getState().updateSettings({ narrativeEnabled: false }));
    move(0, yard);
    await flush();
    expect(sceneRolls.rollScene).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("skips an interrupted walk until the player reaches the destination", async () => {
    render(<Harness />);
    act(() => {
      const state = get().state!;
      useGameStateStore.setState({ state: { ...state, master: { ...state.master, location: "神社:参道" },
        walkSession: { remaining: [], dest: room, stepsTaken: 1, prevLocation: yard } } });
    });
    await flush();
    expect(sceneRolls.rollScene).not.toHaveBeenCalled();
    act(() => {
      const state = get().state!;
      useGameStateStore.setState({ state: { ...state, master: { ...state.master, location: room }, walkSession: null } });
    });
    await flush();
    expectSingleScene(get().state!.time.tickValue);
  });

  it("does not roll when a character leaves or the same room renders again", async () => {
    const view = render(<Harness />);
    move(1, room);
    await flush();
    view.rerender(<Harness />);
    await flush();
    expect(sceneRolls.rollScene).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(get().dialogueQueue).toEqual([]);
  });

  it("waits until authored arrival dialogue has been read", async () => {
    render(<Harness />);
    const authored: DialogueSession = {
      id: "authored", owner: "arrival", priority: 60, interruptible: true, choice: null,
      transcript: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 2, text: "你也听到了？" }],
    };
    const tick = move(0, room, [authored]);
    await flush();
    expect(get().dialogueQueue).toEqual([authored]);
    act(() => get().clearArrivalPopup());
    await flush();
    expectSingleScene(tick);
  });

  it("waits through a normal command answer and does not tell the newcomer what was said", async () => {
    render(<Harness />);
    const tick = move(2, yard, [{
      id: "last-answer", owner: "command", priority: 100, interruptible: false, choice: null, everyday: "scene",
      aiCharaNum: 1, transcript: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "进门前的私下交流" }],
    }]);
    await flush();
    expect(complete).not.toHaveBeenCalled();
    act(() => get().clearArrivalPopup());
    await flush();
    expectSingleScene(tick);
    expect(complete.mock.calls[0]![0].user).not.toContain("进门前的私下交流");
  });

  it("discards a late reply when the player has already moved on", async () => {
    let release!: (text: string) => void;
    complete.mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; }));
    render(<Harness />);
    move(0, room);
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
    const tick = move(0, "神社:参道");
    release(response);
    await flush();
    expect(get().dialogueQueue).toEqual([]);
    expect(get().state!.time.tickValue).toBe(tick);
  });
});
