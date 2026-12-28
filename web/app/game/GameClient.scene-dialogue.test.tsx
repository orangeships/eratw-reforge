// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import GameClient from "./GameClient";
import { useGameStateStore } from "../state/game-state-store";
import { useSceneStore } from "../state/scene-store";
import { useAiStore } from "../ai/store";
import { emptyCharaSlotState, seedNamedStats, type GameState } from "../../../modernization/runtime";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import type { DialogueSession } from "../state/dialogue-session";

const buildFlag = vi.hoisted(() => ({ player: false }));
vi.mock("../player-build.js", () => ({ get PLAYER_BUILD() { return buildFlag.player; } }));

beforeEach(() => {
  buildFlag.player = false;
  vi.useFakeTimers();
  useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
  useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null, pendingKojoChoice: null, pendingPrompt: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null, pendingKojoChoice: null }); });
function makeState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, callName: "你", location: "神社", state: seedNamedStats(emptyCharaSlotState(), { 気力: 88 }) },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() } },
    money: 0, flagStore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}
function session(id: string, text: string, extra: Partial<DialogueSession> = {}): DialogueSession {
  return { id, owner: "command", priority: 100, interruptible: false, choice: null,
    transcript: [{ kind: "DIALOGUE_LINE", charaNum: 1, text, timestamp: 0 }], ...extra };
}

describe("development scene dialogue integration", () => {
  it("enables private visits on AI activation without opting the player into errands", () => {
    const state = makeState();
    const settings = useAiStore.getState().settings;
    const previous = useGameStateStore.getState().state;
    useAiStore.setState({ settings: { ...settings, enabled: false } });
    useGameStateStore.setState({ state });
    const view = render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
    expect(useGameStateStore.getState().state?.lifePlay?.enabled).toBeFalsy();
    act(() => useAiStore.setState({ settings: { ...settings, enabled: true } }));
    const active = useGameStateStore.getState().state!;
    expect(active.privateAccess?.enabled).toBe(true);
    expect(active.lifePlay?.enabled).toBeFalsy();
    expect(active.aiPresentationActive).toBe(true);
    act(() => useAiStore.setState({ settings: { ...settings, enabled: false } }));
    // Only the session flag goes away. Do not recreate or reset the gameplay domains.
    const offline = useGameStateStore.getState().state!;
    expect(offline).not.toHaveProperty("aiPresentationActive");
    const { aiPresentationActive: _mode, ...unchanged } = active;
    expect(offline).toStrictEqual(unchanged);
    expect(offline.privateAccess).toBe(active.privateAccess);
    expect(offline.charas).toBe(active.charas);
    expect(offline.lifePlay).toBe(active.lifePlay);
    view.unmount();
    useGameStateStore.setState({ state: previous });
    useAiStore.setState({ settings });
  });

  it.each([true, false])("does not borrow log lines under an empty activity reply (scene %s)", sceneDialogue => {
    const state = makeState();
    state.eventLog = [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "之前的旧对白" }];
    useSceneStore.getState().openInteraction(483, 0);
    const waiting = session("duel", "", { aiRequestId: "pending", aiCharaNum: 1, aiSettlesCommand: true, transcript: [] });
    useGameStateStore.setState({ dialogueQueue: [waiting] });
    render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue={sceneDialogue} />);
    const stream = screen.getByTestId("interaction-stream");
    act(() => vi.advanceTimersByTime(1000));
    expect(stream.textContent).not.toContain("之前的旧对白");
    act(() => useGameStateStore.setState({ dialogueQueue: [session("duel", "这次是你赢了。")] }));
    fireEvent.click(stream);
    expect(stream.textContent).toContain("这次是你赢了");
  });

  it.each([true, false])("keeps commands visible and disabled after closing dialogue until continuation is ready (scene %s)", sceneDialogue => {
    const state = makeState(), onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} sceneDialogue={sceneDialogue} />);
    const action = screen.getAllByTestId("action-button").find(button => !button.matches(":disabled"))!;
    expect(action).toBeEnabled();
    try {
      for (const [phase, text] of [["judging", "判断持续动作"], ["voicing", "准备角色回应"]] as const) {
        act(() => useAiStore.setState({ continuationPhase: phase }));
        expect(screen.getByText(new RegExp(text))).toBeTruthy();
        expect(action).toBeDisabled();
        expect(screen.getByTestId("excom-move")).toBeDisabled();
        expect(screen.getByTestId("excom-options")).toBeEnabled();
        fireEvent.click(action);
        expect(onIntent).not.toHaveBeenCalled();
      }
    } finally { act(() => useAiStore.setState({ continuationPhase: null })); }
    expect(action).toBeEnabled();
    expect(screen.getByTestId("excom-move")).toBeEnabled();
    expect(screen.queryByText(/准备角色回应/)).toBeNull();
  });

  it.each([true, false])("shows a single skippable net cast before the actual result dialogue (scene %s)", sceneDialogue => {
    const state = makeState(), onIntent = vi.fn();
    const event = session("net", "抓到了菜粉蝶！", { owner: "event", aiCharaNum: 1,
      netReplay: { name: "灵梦", cast: { spot: 0, elapsedMs: 1054 }, catch: { bugNum: 1, rank: 7, kept: true } } });
    state.eventLog = [...event.transcript];
    const prior = session("chat", "我来试试看。");
    useGameStateStore.setState({ dialogueQueue: [prior, event] });
    render(<GameClient state={state} onIntent={onIntent} sceneDialogue={sceneDialogue} />);
    expect(screen.queryByText(/菜粉蝶/)).toBeNull();
    act(() => useGameStateStore.setState({ dialogueQueue: [event] }));
    expect(screen.queryByText(/菜粉蝶/)).toBeNull();
    expect(screen.queryByTestId("interaction-stream")).toBeNull();
    expect(screen.getByText(/靠近虫影/)).toBeTruthy();
    act(() => vi.advanceTimersByTime(650));
    expect(screen.getByText(/瞄准中/)).toBeTruthy();
    fireEvent.click(screen.getByText("跳到结果"));
    expect(screen.getByText(/捕获成功 · 菜粉蝶 · 等级 7/)).toBeTruthy();
    if (sceneDialogue) fireEvent.click(screen.getByText("继续"));
    else act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByTestId("interaction-stream")).toBeTruthy();
    expect(screen.queryByText(/捕获成功/)).toBeNull();
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("opens the pending post-battle owner on remount, then shows the scheduled arrival after reading", () => {
    const state = makeState();
    state.charas[1]!.location = "神社:居間";
    state.charas[2] = { charaNum: 2, callName: "留琴", location: "神社", state: emptyCharaSlotState() };
    const waiting = session("post-battle", "", {
      aiCharaNum: 1, aiRequestId: "battle-line", aiSettlesCommand: true, transcript: [],
      returnTarget: 1, commandScene: { location: "神社", tick: 0, positions: { 1: "神社", 2: "神社:庭" }, logStart: 0, logEnd: 0 },
    });
    useGameStateStore.setState({ dialogueQueue: [waiting] });
    render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
    expect(screen.getByTestId("scene-dialogue")).toBeTruthy();
    expect(screen.getByTestId("scene-portrait").dataset.chara).toBe("1");
    const reply = session("post-battle", "刚才真是险胜。", { commandScene: waiting.commandScene });
    act(() => useGameStateStore.setState({ dialogueQueue: [reply] }));
    expect(screen.getByTestId("scene-portrait").dataset.chara).toBe("1");
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByTestId("scene-portrait").dataset.chara).toBe("2");
  });

  it("holds Reimu through a reply menu and its final sentence before switching to Kana", async () => {
    const state = makeState();
    state.charas[1]!.location = "神社:霊夢私室";
    state.charas[2] = { charaNum: 2, callName: "卡娜", location: "神社", state: emptyCharaSlotState() };
    const commandScene = { location: "神社", tick: 0, positions: { 1: "神社" }, logStart: 0, logEnd: 1 };
    state.eventLog = [{ kind: "NARRATION", timestamp: 0, text: "灵梦回房了。", origin: "world-movement" }];
    const reaction = session("counter:morning", "", {
      owner: "event", commandReaction: true, commandScene, aiCharaNum: 1, transcript: [{
        kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 0, origin: "ai", text: "找我吗？",
        aiChoice: { options: ["问早", "问路"].map(label => ({ label, lines: [
          { text: "早啊。", form: "PRINTFORML" }, { text: "我先回房了，晚点见。", form: "PRINTFORML" },
        ] })) },
      }],
    });
    useGameStateStore.setState({ state, dialogueQueue: [session("talk", "怎么啦？", { commandScene }), reaction] });
    render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
    const speaker = () => screen.getAllByTestId("scene-portrait")[0]!.dataset.chara;
    expect(speaker()).toBe("1");
    fireEvent.click(screen.getByTestId("interaction-stream"));
    for (let i = 0; i < 10; i++) act(() => vi.advanceTimersByTime(200));
    expect(speaker()).toBe("1");
    expect(screen.getByTestId("excom-move")).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "自己回应" })).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByTestId("interaction-ai-choice-0")); });
    expect(speaker()).toBe("1");
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ text: "我先回房了，晚点见。" });
    for (let i = 0; i < 80 && screen.queryByTestId("interaction-stream"); i++) {
      expect(speaker()).toBe("1");
      act(() => vi.advanceTimersByTime(100));
    }
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    expect(speaker()).toBe("2");
    expect(screen.getByTestId("scene-dialogue-afterimage")).toHaveTextContent("我先回房了，晚点见。");
    expect(screen.getByTestId("excom-move")).toBeEnabled();
  });

  it("follows revealed speakers without changing the target or staging the whole room", () => {
    const state = makeState();
    for (let id = 2; id <= 10; id++) {
      state.charas[id] = { charaNum: id, callName: "客人" + id, location: "神社", state: emptyCharaSlotState() };
    }
    const talk = session("command:guest", "第一句。", { aiRequestId: "pending" });
    talk.transcript.push({ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 10, text: "稍等。" },
      { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 3, text: "我也来。" });
    useGameStateStore.setState({ dialogueQueue: [talk] });
    render(<GameClient state={state} sceneDialogue onIntent={vi.fn()} />);
    expect(screen.getAllByTestId("scene-roster-name")).toHaveLength(10);
    expect(screen.getByTestId("scene-portrait").dataset.chara).toBe("1");
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => vi.advanceTimersByTime(300));
    const portraits = screen.getAllByTestId("scene-portrait");
    expect(portraits.map(({ dataset }) => [dataset.chara, dataset.selected, dataset.speaking])).toEqual([
      ["1", "true", "false"], ["10", undefined, "true"],
    ]);
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getAllByTestId("scene-portrait").map(p => p.dataset.chara).sort()).toEqual(["1", "10", "3"]);
    expect(screen.getAllByTestId("scene-portrait").find(p => p.dataset.speaking === "true")?.dataset.chara).toBe("3");
    act(() => useGameStateStore.setState({ dialogueQueue: [] }));
    expect(screen.getAllByTestId("scene-portrait").map(p => p.dataset.chara)).toEqual(["1", "2", "3"]);
  });

  it("routes a typed alternative to the displayed character menu in the scene", async () => {
    const state = makeState();
    const live = session("menu", "", { aiCharaNum: 1, transcript: [
      { kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 0, origin: "ai", text: "要一起吗？",
        aiChoice: { options: ["一起去", "留下来"].map(label => ({ label, lines: [{ text: "好。", form: "PRINTFORML" }] })) } },
    ] });
    const original = useGameStateStore.getState().appendAiChatBranchAction;
    const send = vi.fn(async () => true);
    useGameStateStore.setState({ state, dialogueQueue: [live], appendAiChatBranchAction: send });
    useSceneStore.setState({ interaction: { open: true, rootCommandNo: 300, eventLogIndexAtOpen: 0 } });
    try {
      render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
      fireEvent.change(screen.getByRole("textbox", { name: "自己回应" }), { target: { value: "我们明天再去吧。" } });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "回应" })));
      expect(send).toHaveBeenCalledWith("menu", "我们明天再去吧。");
    } finally { useGameStateStore.setState({ appendAiChatBranchAction: original }); }
  });
  it("unlocks an orphaned empty interaction after a state replacement without changing gameplay", () => {
    const state = makeState();
    state.charas = {};
    useSceneStore.setState({ interaction: { open: true, rootCommandNo: 300, eventLogIndexAtOpen: 500 } });
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} sceneDialogue />);
    const before = JSON.stringify(state);
    for (const button of screen.getAllByTestId("action-button")) expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "[关闭]" }));
    expect(useSceneStore.getState().interaction.open).toBe(false);
    expect(screen.getByTestId("excom-move")).toBeEnabled();
    for (const button of screen.getAllByTestId("action-button")) expect(button).toBeEnabled();
    expect(onIntent).not.toHaveBeenCalled();
    expect(JSON.stringify(state)).toBe(before);
  });
  it("opens game options without issuing a command or changing canonical state", () => {
    const state = makeState();
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} sceneDialogue />);
    const before = JSON.stringify(state);
    fireEvent.click(screen.getByTestId("excom-options"));
    expect(screen.getByRole("dialog", { name: "OPTION" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "OPTION" })).toBeNull();
    expect(onIntent).not.toHaveBeenCalled();
    expect(JSON.stringify(state)).toBe(before);
  });
  it("streams owners in order, releases them, and retains complete replies in history", () => {
    const state = makeState();
    const first = session("command:one", "第一句。");
    const second = session("arrival:two", "随后到场。", { owner: "arrival", priority: 60 });
    useGameStateStore.setState({ dialogueQueue: [first, second], pendingArrivalEvents: first.transcript });
    render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
    expect(screen.getByTestId("scene-dialogue").closest(".game-client__scene-slot")).toBeTruthy();
    expect(document.querySelector(".interaction-box__scrim")).toBeNull();
    expect(screen.queryByTestId("interaction-show-all")).toBeNull();
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => vi.advanceTimersByTime(1));
    expect(useGameStateStore.getState().dialogueQueue[0]?.id).toBe("arrival:two");
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => vi.advanceTimersByTime(1));
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    expect(useSceneStore.getState().interaction.open).toBe(false);
    expect(screen.getByTestId("text-game-history").textContent).toContain("第一句");
    expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("随后到场");
  });

  it("releases the presentation shell when its dialogue owner is withdrawn", () => {
    const state = makeState();
    const current = session("arrival:withdrawn", "尚未读完的晨间口上。", { owner: "event" });
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} sceneDialogue />);
    expect(useSceneStore.getState().interaction.open).toBe(true);
    act(() => useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null }));
    expect(useSceneStore.getState().interaction.open).toBe(false);
    expect(screen.getByTestId("excom-move")).toBeEnabled();
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("does not close a newly opened command shell when the previous owner is withdrawn", () => {
    const state = makeState();
    const current = session("arrival:old", "晨间口上。", { owner: "event" });
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
    act(() => {
      useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null });
      useSceneStore.getState().openInteraction(300, state.eventLog.length);
    });
    expect(useSceneStore.getState().interaction.open).toBe(true);
    expect(useSceneStore.getState().interaction.rootCommandNo).toBe(300);
  });

  it("blocks new commands during generation and skips only the active reply", () => {
    const state = makeState();
    const current = session("command:pending", "刚刚的动作。", { aiRequestId: "mock-pending", aiCharaNum: 1 });
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} sceneDialogue />);
    expect(screen.getAllByTestId("action-button").length).toBeGreaterThan(0);
    for (const button of screen.getAllByTestId("action-button")) expect(button).toBeDisabled();
    fireEvent.click(screen.getAllByTestId("action-button")[0]!);
    fireEvent.click(screen.getByTestId("excom-move"));
    // Looking at the map is harmless; selecting a destination cannot settle.
    fireEvent.click(document.querySelector('.colored-map__cell--clickable[data-room="神社:鳥居"]')!);
    expect(onIntent).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "[跳过回复]" }));
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("does not offer cancellation for AI that still owns command settlement", () => {
    const state = makeState();
    const current = session("command:deferred", "", { aiRequestId: "mock-deferred", aiSettlesCommand: true });
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    render(<GameClient state={state} onIntent={vi.fn()} sceneDialogue />);
    expect(screen.queryByRole("button", { name: "[跳过回复]" })).toBeNull();
  });

  it.each([false, true])("keeps a first meeting in the scene until manually acknowledged (player %s)", player => {
    buildFlag.player = player;
    const first = session("encounter:one", "初次见面。", { owner: "encounter" });
    first.transcript = [...first.transcript, ...session("line", "下次再见。").transcript];
    const next = session("command:two", "后续指令。");
    useGameStateStore.setState({ dialogueQueue: [first, next], pendingArrivalEvents: [...first.transcript] });
    render(<GameClient state={makeState()} onIntent={vi.fn()} />);
    const reader = screen.getByTestId("scene-dialogue");
    expect(reader.closest(".game-client__scene-slot")).toBeTruthy();
    expect(document.querySelector(".interaction-box__scrim")).toBeNull();
    expect(screen.getByTestId("excom-move")).toBeDisabled();
    act(() => vi.advanceTimersByTime(5000));
    expect(reader).not.toHaveTextContent("下次再见");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => vi.advanceTimersByTime(5000));
    expect(reader).toHaveTextContent("下次再见");
    expect(useGameStateStore.getState().dialogueQueue[0]?.id).toBe(first.id);
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(screen.queryByTestId("scene-dialogue")).toBeNull();
    expect(useGameStateStore.getState().dialogueQueue[0]?.id).toBe(next.id);
    expect(screen.getByRole("dialog", { name: "动作交互" })).toBeTruthy();
  });

  it("shows a first-meeting choice without a prelude and never auto-accepts it", () => {
    const first = session("encounter:choice", "", { owner: "encounter", transcript: [], choice: {
      kind: "encounter", charaNum: 1, seed: 1, choices: [], options: [{ label: "自我介绍" }], transcriptStart: 0,
    } });
    useGameStateStore.setState({ dialogueQueue: [first], pendingKojoChoice: first.choice });
    render(<GameClient state={makeState()} onIntent={vi.fn()} />);
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByTestId("interaction-choice-0").closest(".scene-dialogue")).toBeTruthy();
    expect(screen.queryByTestId("interaction-exit-button")).toBeNull();
    expect(useGameStateStore.getState().dialogueQueue[0]?.choice).toBe(first.choice);
  });

  it("preserves the existing modal when the experiment is disabled", () => {
    const current = session("command:modal", "原来的弹窗。");
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    render(<GameClient state={makeState()} onIntent={vi.fn()} />);
    expect(screen.queryByTestId("scene-dialogue")).toBeNull();
    expect(screen.getByRole("dialog", { name: "动作交互" }).getAttribute("aria-modal")).toBe("true");
  });

  it("cannot enable the experiment in a player build", () => {
    buildFlag.player = true;
    const current = session("command:player", "发布版口上。");
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    render(<GameClient state={makeState()} onIntent={vi.fn()} sceneDialogue />);
    expect(screen.queryByTestId("scene-dialogue")).toBeNull();
    expect(screen.getByRole("dialog", { name: "动作交互" })).toBeTruthy();
  });

  it("publishes AI text to history only after completion and without typing it again", () => {
    const current = session("command:history", "未完成的回复", { aiRequestId: "mock-history", aiCharaNum: 1 });
    current.transcript = [{ kind: "DIALOGUE_LINE", charaNum: 1, text: "未完成的回复", origin: "ai", timestamp: 1 }];
    useGameStateStore.setState({ dialogueQueue: [current], pendingArrivalEvents: current.transcript });
    render(<GameClient state={makeState()} onIntent={vi.fn()} sceneDialogue />);
    expect(screen.getByTestId("text-game-history").textContent).not.toContain("未完成");
    act(() => useGameStateStore.setState({ dialogueQueue: [{ ...current, aiRequestId: undefined,
      transcript: [{ kind: "DIALOGUE_LINE", charaNum: 1, text: "完整回复到了。", origin: "ai", timestamp: 1 }] }] }));
    const history = screen.getByTestId("text-game-history");
    expect(history.textContent).toContain("完整回复到了");
    expect(history.querySelector('.ascii-text')).toBeNull();
    expect(history.textContent).not.toContain("未完成");
  });
});
