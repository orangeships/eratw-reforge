// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { AiCommandHistoryEntry } from "./types.js";
import { l1InteractionKind, l1HistoryLines, selectL1Background, selectL1FactEvents, selectL1History, selectL1TaskSlot } from "./kojo-context-policy.js";

describe("L1 context policy", () => {
  it("distinguishes open chat from explicit input and concrete settled actions", () => {
    const base = { commandNo: 300, hasAnswer: false, counter: false, timeStopped: false };
    expect(l1InteractionKind(base)).toBe("open-conversation");
    expect(l1InteractionKind({ ...base, playerSemantic: "你在看什么？" })).toBe("player-response");
    expect(l1InteractionKind({ ...base, hasAnswer: true })).toBe("player-response");
    expect(l1InteractionKind({ ...base, commandNo: 301 })).toBe("settled-action");
    expect(l1InteractionKind({ ...base, counter: true })).toBe("counter-initiative");
    expect(l1InteractionKind({ ...base, commandNo: 19987 })).toBe("event-invitation");
    expect(l1InteractionKind({ ...base, counter: true, timeStopped: true })).toBe("time-stopped");
  });

  it("removes only identified chat setup, preserving real events and concrete-action prose", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 1, text: "伊川望着天空说着话。", origin: "train-message" },
      { kind: "NARRATION", timestamp: 2, text: "简短地说着话。", origin: "comf-fallback" },
      { kind: "NARRATION", timestamp: 3, text: "有人在门外敲门。" },
      { kind: "NARRATION", timestamp: 4, text: "她走近一步。", origin: "counter" },
    ];
    expect(selectL1FactEvents(events, true)).toEqual(events.slice(2));
    expect(selectL1FactEvents(events, false)).toEqual(events);
    expect(events).toHaveLength(4);
  });

  it("keeps recent local exchanges and their final question without promoting chat narration", () => {
    const state = buildInitialState(1);
    state.time.tickValue = 600;
    const entry: AiCommandHistoryEntry = {
      id: "recent", source: "command", target: 1, targetName: "灵梦", commandNo: 300,
      commandLabel: "会话", outcome: "ok", timestamp: 0, location: state.master.location,
      sceneEpoch: 0, gameTick: 590, participantIds: [1], witnessIds: [], visibleEvents: [], aiLines: [],
      visibleLines: ["旁白：伊川望着天空说着话。", "灵梦：一", "灵梦：二", "灵梦：三", "灵梦：四", "灵梦：明天还来吗？"],
    };
    const history = [
      { ...entry, id: "old", gameTick: 0 },
      { ...entry, id: "other-room", location: "红魔馆:大厅" },
      { ...entry, id: "future", gameTick: 601 }, entry,
    ];
    expect(selectL1History(history, state, 1, 0)).toEqual([
      history[1]!,
      entry,
    ]);
    expect(l1HistoryLines(entry)).toHaveLength(4);
    expect(l1HistoryLines(entry).at(-1)).toBe("灵梦：明天还来吗？");
    expect(l1HistoryLines(entry).join(" ")).not.toContain("天空");
  });

  it("keeps the target's dialogue across movement but drops other-character commands from the previous scene", () => {
    const state = buildInitialState(1);
    state.time.tickValue = 600;
    const command = (overrides: Partial<AiCommandHistoryEntry>): AiCommandHistoryEntry => ({
      id: "base", source: "command", target: 1, targetName: "灵梦", commandNo: 300,
      commandLabel: "会话", outcome: "ok", timestamp: 0, location: state.master.location,
      sceneEpoch: 2, gameTick: 590, participantIds: [1], witnessIds: [], visibleEvents: [], aiLines: [],
      visibleLines: ["对话"], ...overrides,
    });
    const targetFromPreviousScene = command({
      id: "target-old-scene", location: "红魔馆:大厅", sceneEpoch: 1, gameTick: 570,
    });
    const otherFromPreviousScene = command({
      id: "other-old-scene", target: 2, targetName: "魔理沙", location: "红魔馆:大厅",
      sceneEpoch: 1, gameTick: 580, participantIds: [2], witnessIds: [1],
    });
    const otherFromCurrentScene = command({
      id: "other-current-scene", target: 2, targetName: "魔理沙",
      sceneEpoch: 2, gameTick: 590, participantIds: [2], witnessIds: [1],
    });

    expect(selectL1History(
      [targetFromPreviousScene, otherFromPreviousScene, otherFromCurrentScene],
      state,
      1,
      2,
    )).toEqual([targetFromPreviousScene, otherFromCurrentScene]);
  });

  it("retrieves an explicit cue, omits unrelated cognition, and respects the agent switch", () => {
    const state = buildInitialState(1);
    state.time.tickValue = 600;
    state.agentRuntime!.settings.masterEnabled = true;
    const cognition = ensureCognitiveState(state.agentRuntime!, 1);
    cognition.memories = [
      { id: "book", createdTick: 400, createdDay: 0, sourceObservationIds: [], importance: 4, text: "昨天翻看旧书，发现几页手写批注。" },
      { id: "tea", createdTick: 500, createdDay: 0, sourceObservationIds: [], importance: 10, text: "茶叶已经收进柜子。" },
    ];
    const query = { cue: "旧书上的手写批注是什么？", openConversation: false, recentText: "", rotation: 1 };
    const snapshot = structuredClone(state);
    const result = selectL1Background(state, 1, query);
    expect(result.innerWorld).toEqual(["最近记忆：昨天翻看旧书，发现几页手写批注。"]);
    expect(result.experiences).toEqual([]);
    expect(state).toEqual(snapshot);
    expect(selectL1Background(state, 1, { ...query, cue: "午饭想吃什么？" })).toEqual({ innerWorld: [], experiences: [] });
    expect(selectL1Background(state, 1, { ...query, cue: "最近过得怎么样？" }).innerWorld).toHaveLength(1);
    state.agentRuntime!.settings.masterEnabled = false;
    expect(selectL1Background(state, 1, query)).toEqual({ innerWorld: [], experiences: [] });
  });

  it("allows an optional open-chat topic but avoids immediately repeating it", () => {
    const state = buildInitialState(1);
    state.time.tickValue = 600;
    state.agentRuntime!.settings.masterEnabled = true;
    const cognition = ensureCognitiveState(state.agentRuntime!, 1);
    cognition.memories = [{ id: "book", createdTick: 500, createdDay: 0, sourceObservationIds: [], importance: 5, text: "旧书里面有手写批注。" }];
    cognition.mind = undefined;
    const query = { cue: "", openConversation: true, recentText: "", rotation: 0 };
    expect(selectL1Background(state, 1, query).innerWorld).toHaveLength(1);
    expect(selectL1Background(state, 1, { ...query, recentText: "刚刚聊了旧书里面的手写批注。" }).innerWorld).toEqual([]);
    expect(selectL1Background(state, 1, query)).toEqual(selectL1Background(state, 1, query));
  });
});

describe("selectL1TaskSlot", () => {
  it("sends an ordinary turn to its own interaction kind", () => {
    for (const kind of ["open-conversation", "player-response", "settled-action",
      "counter-initiative", "event-invitation"] as const) {
      expect(selectL1TaskSlot({ interactionKind: kind, sceneMode: "ordinary" }))
        .toBe(`l1.kojo.task.${kind}`);
    }
  });

  it("lets the H scene replace the per-kind block", () => {
    // H commands land on settled-action, and a counter inside H lands on
    // counter-initiative — both become the single H task block.
    for (const kind of ["settled-action", "counter-initiative", "open-conversation"] as const) {
      expect(selectL1TaskSlot({ interactionKind: kind, sceneMode: "h" }))
        .toBe("l1.kojo.scene.h.task");
    }
  });

  it("keeps time-stop ahead of the scene", () => {
    // Entering a scene is not evidence the character is awake or willing, so
    // the third-person constraint survives inside H.
    expect(selectL1TaskSlot({ interactionKind: "time-stopped", sceneMode: "h" }))
      .toBe("l1.kojo.scene.h.task.time-stopped");
    expect(selectL1TaskSlot({ interactionKind: "time-stopped", sceneMode: "ordinary" }))
      .toBe("l1.kojo.task.time-stopped");
  });
});
