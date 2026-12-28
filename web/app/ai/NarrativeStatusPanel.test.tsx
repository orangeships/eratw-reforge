// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { recordStoryInteraction } from "../../../modernization/runtime/story/interaction-progress.js";
import { createFreeStoryArcFixture, scheduleTanabataFixture } from "../../../modernization/runtime/story/fixtures-v2.js";
import NarrativeStatusPanel from "./NarrativeStatusPanel.js";
import ManualNarrativePanel from "./ManualNarrativePanel.js";

const originalChoose = useGameStateStore.getState().chooseNarrativeSituationAction;
const originalSettings = useAiStore.getState().settings;
function stateWithEvent() {
  const state = buildInitialState(8 * 1440 + 18 * 60);
  state.time = { tickValue: 8 * 1440 + 18 * 60, dayIndex: 8, hourOfDay: 18, season: 2, date: 7 };
  state.master.location = "神社:境内";
  state.charas[1]!.location = "神社:境内";
  state.agentRuntime!.activeRoster = [1];
  state.agentRuntime!.settings.masterEnabled = true;
  const accepted = scheduleTanabataFixture(state);
  expect(accepted.accepted).toBe(true);
  return accepted.state;
}

beforeEach(() => {
  useGameStateStore.setState({ state: null, narrativeDirectorStatus: null });
  useAiStore.setState({ debugEntries: [], settings: { ...originalSettings, enabled: true, narrativeEnabled: true, apiKey: "test-only" } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  useGameStateStore.setState({ state: null, narrativeDirectorStatus: null, chooseNarrativeSituationAction: originalChoose });
  useAiStore.setState({ settings: originalSettings, debugEntries: [] });
});

describe("L3 live diagnostics", () => {
  it("shows the latest ending and settled actions outside diagnostics, distinguishing a timeout", () => {
    const state = stateWithEvent();
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    state.storyArcs = [arc]; state.narrativeEvents = [];
    arc.status = "completed"; arc.title = "仓库里的争执";
    arc.beatHistory = [{ eventId: "e", programId: "p", resolvedAtTick: 50, outcomeId: "leave" }];
    arc.maintenance!.recentScenes = [{ programId: "p", outcomeId: "leave", summary: "草席仍在原处。", atTick: 50 }];
    arc.maintenance!.confirmedChanges = [{ id: "time", text: "推进 5 分钟", atTick: 49 }];
    const panel = render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByText(/故事结局 · 仓库里的争执/)).toBeTruthy();
    expect(screen.getByText("草席仍在原处。")).toBeTruthy();
    expect(screen.getByText(/推进 5 分钟/)).toBeTruthy();
    arc.status = "expired";
    panel.rerender(<NarrativeStatusPanel state={state} />);
    expect(screen.queryByText(/故事结局/)).toBeNull();
    expect(screen.getByText(/已到期 · 未完结/)).toBeTruthy();
  });
  it("shows actual player replies even when the graph is parked with no live nodes", () => {
    const state = stateWithEvent();
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    state.storyArcs = [arc];
    const event = state.narrativeEvents![0]!;
    event.arcId = arc.id;
    event.status = "active";
    state.storyProgram = { ...event.program, arcId: arc.id, status: "awaiting-player", nodes: [], selectedChoices: {} };
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    for (const text of ["让我试试", "你来选一个吧"]) {
      expect(recordStoryInteraction(state, { id: "choice:" + text, sessionId: text, speakerId: 1, commandNo: 0,
        choice: true, playerText: text, lines: [{ text: "好啊。" }] })).toBe(true);
    }
    render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByTestId("story-diagnostics").hasAttribute("open")).toBe(false);
    expect(screen.getByText(/最近的回应 · 2/)).toBeTruthy();
    expect(screen.getByText(/你来选一个吧/)).toBeTruthy();
    expect(screen.getByText(/本幕脚本分支：0/)).toBeTruthy();
    expect(screen.queryByText(/0 \/ 0 个节点/)).toBeNull();
  });
  it("explains cumulative counts and allows named characters outside the active roster", () => {
    const state = stateWithEvent();
    state.charas[999] = { ...structuredClone(state.charas[1]!), charaNum: 999, callName: "测试小伞" };
    render(<ManualNarrativePanel state={state} onTriggerNarrative={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId("manual-narrative-intent"), { target: { value: "灵梦与测试小伞争执之后的互动" } });
    expect(screen.queryByText(/测试小伞 不在当前活跃角色名单/)).toBeNull();
    expect(screen.getByTestId("manual-narrative-trigger")).toBeEnabled();
    expect(screen.getByTestId("l3-created-summary").textContent).toContain("存档累计已创建事件：1");
    expect(screen.getByText(/累计包含已完成、错过和过期记录/)).toBeTruthy();
  });
  it("shows the complete persisted background and its provenance instead of the short goal summary", () => {
    const state = stateWithEvent();
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    const text = "星".repeat(400) + "末尾互动约定必须保留";
    arc.background = { version: 1, source: "player", text, createdAtTick: state.time.tickValue };
    state.storyArcs = [arc];
    render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByText("稳定故事背景 · 玩家原文 / 必要信息")).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
  });
  it("manages an active Arc after its event window was missed, even with AI disabled", () => {
    const state = stateWithEvent();
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    arc.title = "仍可演化的故事";
    state.storyArcs = [arc, { ...structuredClone(arc), id: "old-arc", title: "已过期旧故事", status: "expired" }];
    const event = state.narrativeEvents![0]!;
    event.arcId = arc.id;
    event.program.arcId = arc.id;
    event.program.status = "aborted";
    event.status = "missed";
    useGameStateStore.setState({ state });
    useAiStore.setState({ settings: { ...originalSettings, enabled: false, narrativeEnabled: false } });
    function LivePanel() { return <NarrativeStatusPanel state={useGameStateStore(s => s.state)!} />; }
    render(<LivePanel />);
    expect(screen.getByText("仍可演化的故事")).toBeTruthy();
    expect(screen.queryByText(/已过期旧故事/)).toBeNull();
    fireEvent.click(screen.getByText("故事管理与调试"));
    fireEvent.click(screen.getByRole("button", { name: "暂停故事线" }));
    expect(useGameStateStore.getState().state!.storyArcs![0]!.status).toBe("paused");
    fireEvent.click(screen.getByRole("button", { name: "恢复故事线" }));
    expect(useGameStateStore.getState().state!.storyArcs![0]!.status).toBe("active");
    fireEvent.click(screen.getByRole("button", { name: "结束故事线" }));
    const ended = useGameStateStore.getState().state!;
    expect(ended.storyArcs![0]!.status).toBe("abandoned");
    expect(ended.narrativeEvents).toHaveLength(1);
    expect(ended.time).toEqual(state.time);
    expect(screen.getByText(/已结束，不再演化/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "恢复故事线" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "显示已结束 / 过期记录" }));
    expect(screen.getByText("故事线 · 已过期旧故事")).toBeTruthy();
    expect(screen.getByText("故事线 · 仍可演化的故事")).toBeTruthy();
    expect(screen.getAllByText(/七夕星愿插曲/).length).toBeGreaterThan(0);
  });

  it("opens with AI disabled and reads saved events without mutating state or calling a provider", () => {
    const state = stateWithEvent();
    const before = JSON.stringify(state);
    useAiStore.setState({ settings: { ...originalSettings, enabled: false, narrativeEnabled: false, apiKey: "" } });
    const choose = vi.fn();
    useGameStateStore.setState({ chooseNarrativeSituationAction: choose });
    render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByTestId("l3-created-summary").textContent).toContain("已创建事件：1");
    expect(screen.getByText(/AI 总开关关闭/)).toBeTruthy();
    expect(screen.getAllByText(/七夕星愿插曲/).length).toBeGreaterThan(0);
    expect(screen.getByText(/本幕已执行/).textContent).toContain("分支不会全部执行");
    expect(JSON.stringify(state)).toBe(before);
    expect(choose).not.toHaveBeenCalled();
  });

  it("does not call a successful candidate request a created story", () => {
    const state = buildInitialState(1);
    useAiStore.setState({ debugEntries: [{ requestId: "directions", createdAt: 1, feature: "narrative-director", narrativePhase: "situations", status: "success", acceptedCount: 2 }] });
    render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByTestId("l3-created-summary").textContent).toContain("已创建事件：0");
    expect(screen.getByText(/尚未创建叙事事件/)).toBeTruthy();
    expect(screen.queryByText(/本次会话暂无 L3/)).toBeNull();
  });

  it("updates phases, elapsed time and failure output live", () => {
    vi.useFakeTimers();
    const state = buildInitialState(1);
    useAiStore.setState({ debugEntries: [{ requestId: "opening", createdAt: Date.now(), feature: "narrative-director", status: "pending" }] });
    useGameStateStore.setState({ narrativeDirectorStatus: { phase: "opening", startedTick: 1 } });
    render(<NarrativeStatusPanel state={state} />);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.getByText(/本次请求已等待 3 秒/)).toBeTruthy();
    act(() => { useGameStateStore.setState({ narrativeDirectorStatus: { phase: "graph", startedTick: 1 } }); });
    expect(screen.getAllByText("正在生成剧情结构…").length).toBeGreaterThan(0);
    act(() => {
      useGameStateStore.setState({ narrativeDirectorStatus: null });
      useAiStore.getState().patchDebugEntry("opening", { status: "error", error: "模型返回无效结构", response: "invalid graph" });
    });
    expect(screen.getByText("最近结果：模型返回无效结构")).toBeTruthy();
    expect(screen.getByText("invalid graph")).toBeTruthy();
    expect(screen.getByTestId("l3-created-summary").textContent).toContain("已创建事件：0");
  });

  it("shows active program progress instead of the event's stale program snapshot", () => {
    const state = stateWithEvent();
    const program = structuredClone(state.narrativeEvents![0]!.program);
    program.status = "awaiting-player";
    program.roundIndex = 2;
    program.executedNodeIds = [program.startNodeId];
    program.cursorNodeId = "talk";
    state.storyProgram = program;
    render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByText(/第 3 幕/)).toBeTruthy();
    expect(screen.getByText(/当前节点：talk/)).toBeTruthy();
    expect(screen.getAllByText(/本幕已执行/)).toHaveLength(1);
    expect(screen.getByText("当前剧情：等待玩家互动")).toBeTruthy();
  });

  it("allows candidate selection before waking, reports failure, and permits retry", async () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeSituationSession = { version: 1, id: "menu", createdAtTick: 1, dayIndex: 0, contextHash: "hash", situations: [
      { id: "quiet", premise: "境内有奇怪星光", tension: "星光来历不明", meetingPoint: "到境内看看", characters: [], participantIds: [1], locationIds: ["神社:境内"] },
    ] };
    let finish!: (value: boolean) => void;
    const choose = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    useGameStateStore.setState({ chooseNarrativeSituationAction: choose });
    render(<NarrativeStatusPanel state={state} />);
    expect(screen.getByRole("textbox", { name: "自己的故事开头" })).toBeEnabled();
    const button = screen.getByRole("button", { name: "从这里开始" });
    fireEvent.click(button);
    expect(choose).toHaveBeenCalledWith("quiet");
    expect(button).toBeDisabled();
    await act(async () => {
      useAiStore.getState().addDebugEntry({ requestId: "failed", createdAt: Date.now(), feature: "narrative-director", status: "error", error: "结构校验失败" });
      finish(false);
    });
    expect(button).not.toBeDisabled();
    expect(screen.getAllByText(/结构校验失败/).length).toBeGreaterThan(0);
    expect(screen.getByTestId("l3-created-summary").textContent).toContain("已创建事件：0");
  });
});

describe("manual L3 feedback", () => {
  it("accepts and submits 10000 characters and shows the shared input limit", async () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    const trigger = vi.fn(async () => true);
    render(<ManualNarrativePanel state={state} onTriggerNarrative={trigger} onClose={() => {}} />);
    const input = screen.getByTestId("manual-narrative-intent");
    expect(input).toHaveAttribute("maxlength", "10000");
    const intent = "星".repeat(9_999) + "末";
    fireEvent.change(input, { target: { value: intent + "超出" } });
    expect(input).toHaveValue(intent);
    expect(screen.getByText("10000 / 10000 字符")).toBeTruthy();
    fireEvent.click(screen.getByTestId("manual-narrative-trigger"));
    await waitFor(() => expect(trigger).toHaveBeenCalledWith(intent));
  });
  it("shows a pending request immediately and explains that success still requires a choice", async () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    let finish!: (value: boolean) => void;
    const trigger = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    render(<ManualNarrativePanel state={state} onTriggerNarrative={trigger} onClose={() => {}} />);
    fireEvent.change(screen.getByTestId("manual-narrative-intent"), { target: { value: "  看星星  " } });
    fireEvent.click(screen.getByTestId("manual-narrative-trigger"));
    expect(trigger).toHaveBeenCalledWith("看星星");
    expect(screen.getByTestId("manual-narrative-trigger")).toBeDisabled();
    expect(screen.getByText("正在构思…")).toBeTruthy();
    await act(async () => { finish(true); });
    expect(screen.getByTestId("manual-narrative-result").textContent).toContain("挑一个开头");
    expect(screen.getByTestId("manual-narrative-trigger")).not.toBeDisabled();
  });

  it("surfaces the actual failure reason instead of reporting no opportunity", async () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    const trigger = vi.fn(async () => {
      useAiStore.getState().addDebugEntry({ requestId: "failed", createdAt: Date.now(), feature: "narrative-director", status: "error", error: "API 超时" });
      return false;
    });
    render(<ManualNarrativePanel state={state} onTriggerNarrative={trigger} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("manual-narrative-trigger"));
    await waitFor(() => expect(screen.getByTestId("manual-narrative-result").textContent).toContain("API 超时"));
  });
});
