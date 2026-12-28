import { describe, expect, it } from "vitest";
import { describeNarrativeDirectorStatus, formatNarrativeWindow, type NarrativeDirectorView } from "./narrative-status.js";
import type { AiDebugEntry } from "./types.js";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import { buildInitialState } from "../state/game-state-store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { recordStoryInteraction, reserveStoryInteractionAssessment, storyInteractionGrants } from "../../../modernization/runtime/story/interaction-progress.js";

function day(n: number): number {
  return n * 1440;
}

function arcState(location: string): GameState {
  const state = buildInitialState(1);
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.master.location = location;
  state.storyArcs = [{
    version: 1,
    id: "arc:free-story:1",
    title: "一段短故事",
    templateId: "free-story",
    status: "active",
    phase: 2,
    deadlineTick: day(30),
    goals: [],
    variables: {},
    acceptedFactIds: [],
    beatHistory: [],
    participantRoles: [{ characterId: 0, roleId: "player-entry" }, { characterId: 1, roleId: "story-candidate" }],
    unresolvedThreads: [],
    nextOpportunities: [],
    providerFailureDays: 0,
    lifecycleReason: "test",
    maintenance: {
      conflict: null,
      confirmedChanges: [],
      disposition: "wait",
      waitOn: null,
      nextChance: { earliestTick: day(26) + 600, latestTick: day(26) + 900, locationIds: ["人間之里:北大街"], onMiss: "defer" },
      lastFailure: null,
      recentScenes: [],
      consumedEvidenceIds: [],
      plannedBeats: [],
    },
  } as NonNullable<GameState["storyArcs"]>[number]];
  return state;
}

function entry(patch: Partial<AiDebugEntry>): AiDebugEntry {
  return {
    requestId: "r1",
    createdAt: 1,
    feature: "narrative-director",
    status: "success",
    ...patch,
  } as AiDebugEntry;
}

function view(state: GameState | null, status: Parameters<typeof describeNarrativeDirectorStatus>[1], entries: readonly AiDebugEntry[] = []): NarrativeDirectorView | null {
  return describeNarrativeDirectorStatus(state, status, entries);
}

describe("describeNarrativeDirectorStatus", () => {
  it("shows saved interaction progress and explains the existing daily evolution budget", () => {
    const state = arcState("神社:境内");
    state.storyArcs![0]!.templateId = "free-story";
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const grants = storyInteractionGrants(state, 1);
    recordStoryInteraction(state, { id: "request", sessionId: "request", speakerId: 1, commandNo: 19986, grants,
      lines: [{ text: "可以帮我收拾吗？" }], signals: [{ ...grants[0], kind: "request", summary: "请求帮忙", lineIds: ["reply:0"] }] });
    expect(view(state, null)?.label).toContain("接收刚才的互动");
    for (let n = 0; n < 3; n++) reserveStoryInteractionAssessment(state, state.storyArcs![0]!);
    expect(view(state, null)?.detail).toContain("本日自动推演次数已用完");
    expect(state.storyArcs![0]!.maintenance!.interaction!.evidenceIds).toHaveLength(1);
  });
  it("shows the actual game dates and clock times across a day boundary", () => {
    expect(formatNarrativeWindow(41460, 43260)).toBe("第 29 日 19:00 至 第 31 日 01:00");
  });
  it("reports an in-flight provider request as authoring", () => {
    const state = arcState("神社:境内");
    const result = view(state, { phase: "situations", arcId: "arc:free-story:1", startedTick: day(26) });
    expect(result?.state).toBe("authoring");
    expect(result?.label).toContain("规划局势");
    expect(result?.detail).toContain("一段短故事");
    expect(result?.detail).toContain("内部 ID");
    expect(result?.detail).toContain("尚不能确认事件创建成功");
  });

  it("reports a waiting player menu, and a runtime one differently", () => {
    const state = arcState("神社:境内");
    (state as { narrativeSituationSession: unknown }).narrativeSituationSession = { autoSelect: false };
    expect(view(state, null)?.state).toBe("awaiting-choice");
    expect(view(state, null)?.label).toContain("等待你决定");
    (state as { narrativeSituationSession: unknown }).narrativeSituationSession = { autoSelect: true };
    expect(view(state, null)?.label).toContain("正在选择");
  });

  it("does not send the player to an unauthored promised window", () => {
    const state = arcState("神社:境内");
    state.time.tickValue = day(26) + 700; // inside [600, 900]
    const result = view(state, null);
    expect(result?.state).toBe("preparing");
    expect(result?.detail).toContain("人間之里:北大街");
    expect(result?.label).not.toContain("去看看");
  });

  it("announces a window that has not opened yet", () => {
    const state = arcState("神社:境内");
    state.time.tickValue = day(26) + 60;
    const result = view(state, null);
    expect(result?.state).toBe("window-soon");
    expect(result?.label).toContain("尚未生成事件");
  });

  it("shows the failure instead of promising an encounter that does not exist", () => {
    const state = arcState("人間之里:北大街");
    state.time.tickValue = day(26) + 700;
    const result = view(state, null, [entry({ status: "error", error: "opening provider failed" })]);
    expect(result).toMatchObject({ state: "blocked", detail: "opening provider failed" });
  });

  it("uses the accepted event's one actual room instead of the Arc's candidate rooms", () => {
    const state = arcState("神社:境内");
    state.time.tickValue = day(26) + 700;
    state.storyArcs![0]!.maintenance!.nextChance!.locationIds.push("人間之里:鈴奈庵");
    state.narrativeEvents = [{ status: "scheduled", participantIds: [0, 1], windowStartTick: day(26) + 600,
      windowEndTick: day(26) + 900, locationIds: ["人間之里:北大街"], id: "accepted", startCommandLabel: "询问旧稿" }] as never;
    const result = view(state, null);
    expect(result?.state).toBe("window-open");
    expect(result?.label).toContain("人間之里:北大街");
    expect(result?.label).not.toContain("鈴奈庵");
    expect(result?.detail).toContain("询问旧稿");
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(view(state, null)).toMatchObject({ state: "blocked", label: expect.stringContaining("睡眠") });
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    expect(view(state, null)?.state).toBe("window-open");
  });

  it("reports the latest skip as blocked", () => {
    const state = arcState("神社:境内");
    state.time.tickValue = day(26) + 1200; // window expired
    const entries = [entry({ status: "skipped", skipReason: "今日交接次数已用完" })];
    const result = view(state, null, entries);
    expect(result?.state).toBe("blocked");
    expect(result?.detail).toBe("今日交接次数已用完");
  });

  it("reports a missed opportunity once the window is gone", () => {
    const state = arcState("神社:境内");
    state.time.tickValue = day(26) + 1200;
    state.narrativeEvents = [{
      version: 1, id: "e1", title: "t", status: "missed", participantIds: [0, 1],
      locationIds: ["人間之里:北大街"], windowStartTick: day(26) + 600, windowEndTick: day(26) + 900,
      deferCount: 0, createdAtTick: day(26), contextHash: "h",
      arcId: "arc:free-story:1",
      program: { version: 2, id: "p", title: "t", contextHash: "h", createdAtTick: day(26), actorIds: [0, 1], locationIds: ["人間之里:北大街"], acceptedFactIds: [], startNodeId: "", nodes: [], cursorNodeId: null, status: "aborted", executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [] },
    } as never];
    expect(view(state, null)?.state).toBe("missed");
  });

  it("stays quiet when nothing is going on", () => {
    const state = arcState("神社:境内");
    state.time.tickValue = day(26) + 1200;
    expect(view(state, null, [entry({})])).toBeNull();
    expect(view(null, null, [])).toBeNull();
  });
});
