import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import {
  abortStoryProgram, advanceStoryProgram, compileNarrativeDirectorRequest, compileStoryGraphContinuation,
  compileStoryGraphProposalV2, compileNarrativeSnapshot, createFreeStoryArcFixture,
  reconcileNarrativeState, recordStoryPlayerInteraction, refreshNarrativeEvents,
  cancelNarrativeEvent, setStoryArcStatus, validateStoryProgramV2,
  type StoryGraphProposalV2, type StoryProgramV2,
} from "../../../runtime/story/index.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { hookBlockReason } from "../../../runtime/story/dialogue-hook.js";
import slot2Structure from "./fixtures/slot2-narrative-structure.json";

function base(): GameState {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.activeRoster = [1];
  agentRuntime.settings.masterEnabled = true;
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 22020, dayIndex: 15, hourOfDay: 7, season: 1, date: 16 },
    master: { charaNum: 0, callName: "玩家", location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "角色甲", location: "神社:境内", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], acceptedExperiences: [], narrativeEvents: [], storyArcs: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(), agentRuntime,
  };
}

function graph(state: GameState, continues = true): StoryGraphProposalV2 {
  return {
    version: 2, proposalId: "recovery", title: "测试事件", contextHash: compileNarrativeSnapshot(state).snapshot.contextHash,
    participantIds: [0, 1], locationIds: [state.master.location], factIds: [], startNodeId: "open",
    nodes: [
      { id: "open", kind: "narration", text: "已经说过的开场。", nextNodeId: "choice" },
      { id: "choice", kind: "player-choice", question: "要怎么做？", options: [
        { id: "a", label: "询问", nextNodeId: "a" }, { id: "b", label: "告辞", nextNodeId: "b" },
      ] },
      { id: "a", kind: "end", outcomeId: "asked", summary: "询问后等待。", continues },
      { id: "b", kind: "end", outcomeId: "left", summary: "离开后等待。", continues },
    ],
  };
}

function started(): GameState {
  const state = base();
  const arc = createFreeStoryArcFixture(state, [0, 1])!;
  state.storyArcs = [arc];
  const context = compileNarrativeSnapshot(state);
  const compiled = compileStoryGraphProposalV2(graph(state), context, { createdAtTick: state.time.tickValue, arcId: arc.id, eventId: "recovery" });
  if (!compiled.accepted) throw new Error(compiled.diagnostics.join("; "));
  state.storyProgram = compiled.program;
  state.narrativeEvents = [{ version: 1, id: "recovery", title: "测试事件", status: "active", participantIds: [0, 1], locationIds: [state.master.location],
    windowStartTick: state.time.tickValue, windowEndTick: state.time.tickValue + 300, deferCount: 0, createdAtTick: state.time.tickValue,
    contextHash: context.snapshot.contextHash, program: structuredClone(compiled.program), arcId: arc.id }];
  return state;
}

function parked(): GameState {
  const atChoice = advanceStoryProgram(started());
  expect(atChoice.pendingChoice).toBeDefined();
  return advanceStoryProgram(atChoice.state, "a").state;
}

/** A state carrying the real slot-2 narrative objects. The fixture was read
 * out of the player's save by scripts/extract-l3-structure-fixture.mjs with
 * every authored text field removed, so the test exercises the orphan shape
 * that actually shipped instead of a hand-written stand-in. */
function slot2OrphanState(): GameState {
  const state = base();
  state.time = { ...slot2Structure.time };
  state.master.location = slot2Structure.masterLocation;
  state.agentRuntime.activeRoster = [...slot2Structure.activeRoster];
  for (const [id, location] of Object.entries(slot2Structure.characterLocations)) {
    state.charas[Number(id)] = { charaNum: Number(id), callName: `角色${id}`, location, state: emptyCharaSlotState() };
  }
  state.storyArcs = structuredClone(slot2Structure.storyArcs) as unknown as GameState["storyArcs"];
  state.narrativeEvents = structuredClone(slot2Structure.narrativeEvents) as unknown as GameState["narrativeEvents"];
  return state;
}

describe("L3 A recovery and continuation ownership", () => {
  it("ends a missed-window Arc and its pending hooks without deleting history or affecting another Arc", () => {
    const s = parked();
    const arc = s.storyArcs![0]!;
    const other = { ...structuredClone(arc), id: "other-arc", title: "另一条故事线" };
    s.storyArcs!.push(other);
    s.narrativeEvents![0]!.status = "missed";
    s.narrativeEvents![0]!.program.status = "aborted";
    const ownerProgram = s.storyProgram!.id;
    s.storyProgram = null;
    s.narrativeHooks = [
      { version: 1, id: "pending-arc", storyId: arc.id, sceneId: "scene", speakerId: 1, revision: 1, priority: 0, objective: "提起故事", guard: {}, factIds: [], status: "pending" },
      { version: 1, id: "pending-program", storyId: ownerProgram, sceneId: "scene", speakerId: 1, revision: 1, priority: 0, objective: "回应故事", guard: {}, factIds: [], status: "offered" },
      { version: 1, id: "resolved", storyId: arc.id, sceneId: "scene", speakerId: 1, revision: 1, priority: 0, objective: "已完成", guard: {}, factIds: [], status: "resolved" },
    ];
    const ended = setStoryArcStatus(s, arc.id, "abandoned");
    expect(ended.storyArcs![0]).toMatchObject({ status: "abandoned", nextOpportunities: [], lifecycleReason: "player ended story arc" });
    expect(ended.storyArcs![0]!.maintenance).toMatchObject({ disposition: "conclude", nextChance: null, waitOn: null });
    expect(ended.storyArcs![0]!.beatHistory).toEqual(arc.beatHistory);
    expect(ended.storyArcs![1]).toEqual(other);
    expect(ended.narrativeEvents).toHaveLength(1);
    expect(ended.narrativeHooks!.map(h => h.status)).toEqual(["cancelled", "cancelled", "resolved"]);
    expect(ended.acceptedExperiences).toEqual(s.acceptedExperiences);
    expect(ended.time).toEqual(s.time);
    expect(setStoryArcStatus(ended, arc.id, "active").storyArcs![0]!.status).toBe("abandoned");
  });

  it("blocks hooks while paused and restores them only when the Arc resumes", () => {
    const s = parked();
    const arcId = s.storyArcs![0]!.id;
    const hook = { version: 1 as const, id: "paused-hook", storyId: s.storyProgram!.id, sceneId: "scene", speakerId: 1, revision: 1, priority: 0, objective: "剧情沟通", guard: {}, factIds: [], status: "pending" as const };
    s.narrativeHooks = [hook];
    const paused = setStoryArcStatus(s, arcId, "paused");
    expect(hookBlockReason(paused, hook)).toBe("故事线已暂停");
    const resumed = setStoryArcStatus(paused, arcId, "active");
    expect(hookBlockReason(resumed, hook)).toBeNull();
    const ended = setStoryArcStatus(resumed, arcId, "abandoned");
    expect(ended.storyProgram!.status).toBe("aborted");
    expect(hookBlockReason(ended, hook)).toBe("故事线已结束");
  });
  function prematurelyMissed(): GameState {
    const state = started();
    state.schemaVersion = 33;
    state.storyProgram = null;
    state.time = { tickValue: 45060, dayIndex: 31, hourOfDay: 7, season: 2, date: 1 };
    const event = state.narrativeEvents![0]!;
    event.status = "missed";
    event.program.status = "aborted";
    event.deferCount = 1;
    event.windowStartTick = 41460;
    event.windowEndTick = 43260;
    event.lastMissedTick = 41464;
    const arc = state.storyArcs![0]!;
    arc.status = "expired";
    arc.deadlineTick = 43200;
    arc.lifecycleReason = "arc deadline expired";
    return state;
  }

  it("repairs the slot-3 premature miss once without replaying effects or moving characters", () => {
    const original = prematurelyMissed();
    const migrated = migrateGameState(original, base());
    expect(migrated.warnings).toContain("recovery: restored prematurely missed unstarted narrative window");
    expect(migrated.state.storyArcs![0]).toMatchObject({ status: "active", deadlineTick: 45420 });
    expect(migrated.state.narrativeEvents![0]).toMatchObject({ status: "scheduled", windowStartTick: 45060, windowEndTick: 45420, deferCount: 0 });
    expect(migrated.state.charas[1]!.location).toBe(original.charas[1]!.location);
    expect(migrated.state.time).toEqual(original.time);
    expect(migrated.state.money).toBe(original.money);
    expect(migrated.state.acceptedExperiences).toEqual([]);
    expect(refreshNarrativeEvents(migrated.state, "arrival").narrativeEvents![0]!.status).toBe("ready");
    const roundTrip = migrateGameState(migrated.state, base());
    expect(roundTrip.state.narrativeEvents).toEqual(migrated.state.narrativeEvents);
    expect(roundTrip.warnings.some((warning) => warning.includes("prematurely missed"))).toBe(false);
  });

  it.each(["actual-deadline", "executed", "explicit-cancellation", "current-schema"])("does not revive a %s event", (reason) => {
    const state = prematurelyMissed();
    const event = state.narrativeEvents![0]!;
    if (reason === "actual-deadline") event.lastMissedTick = event.windowEndTick + 1;
    if (reason === "executed") event.program.executedNodeIds = [event.program.startNodeId];
    if (reason === "explicit-cancellation") event.status = "cancelled";
    if (reason === "current-schema") state.schemaVersion = GAME_STATE_SCHEMA_VERSION;
    const result = migrateGameState(state, base());
    expect(result.state.storyArcs![0]!.status).toBe("expired");
    expect(result.warnings.some((warning) => warning.includes("prematurely missed"))).toBe(false);
  });

  it("preserves the later slot-2 promise instead of replaying an earlier missed opening", () => {
    const state = prematurelyMissed();
    const arc = state.storyArcs![0]!;
    arc.status = "active";
    arc.deadlineTick = state.time.tickValue + 1440;
    arc.maintenance = { conflict: null, confirmedChanges: [], disposition: "wait", waitOn: null,
      nextChance: { earliestTick: state.time.tickValue, latestTick: arc.deadlineTick,
        locationIds: ["人間之里:北大街", "人間之里:鈴奈庵"], onMiss: "defer" },
      lastFailure: null, recentScenes: [], consumedEvidenceIds: [], plannedBeats: [] };
    const result = migrateGameState(state, base());
    expect(result.state.narrativeEvents![0]!.status).toBe("missed");
    expect(result.state.storyArcs![0]!.maintenance!.nextChance).toEqual(arc.maintenance.nextChance);
    expect(compileNarrativeDirectorRequest(result.state, { generation: 1, pinArcId: arc.id, allowFree: false, frequency: "sparse" })).not.toBeNull();
  });

  it("retains the full deferred window past the original Arc deadline", () => {
    const state = started();
    state.storyProgram = null;
    const event = state.narrativeEvents![0]!;
    event.status = "scheduled";
    state.storyArcs![0]!.deadlineTick = event.windowEndTick;
    state.dateSession = { partner: 1, source: "appointment", initialFavor: 0, startedAtTick: state.time.tickValue, mapId: 0, phase: "active" };
    const deferred = refreshNarrativeEvents(state, "arrival");
    expect(deferred.storyArcs![0]!.deadlineTick).toBe(event.windowEndTick + 60);
    deferred.time.tickValue = event.windowEndTick + 30;
    delete deferred.dateSession;
    const ready = refreshNarrativeEvents(deferred, "arrival");
    expect(ready.narrativeEvents![0]!.status).toBe("ready");
    expect(ready.storyArcs![0]!.status).toBe("active");
  });

  it.each([true, false])("handles a reloaded situation menu with autoSelect=%s", (autoSelect) => {
    const state = base();
    state.narrativeSituationSession = {
      version: 1, id: "saved-menu", createdAtTick: state.time.tickValue, dayIndex: state.time.dayIndex,
      contextHash: "saved-hash", autoSelect,
      situations: ["first", "second"].map((id) => ({ id, premise: "角色在等人。",
        characters: [{ characterId: 1, wants: "商量下一步" }], tension: "还没决定。", meetingPoint: "境内",
        participantIds: [0, 1], locationIds: ["神社:境内"] })),
    };
    const result = migrateGameState(state, base());
    expect(result.state.narrativeSituationSession).toEqual(autoSelect ? null : state.narrativeSituationSession);
    expect(result.warnings).not.toContain("discarded invalid narrative situation session");
  });

  it("closes the slot-2 orphan structure before automatic and manual generation without inventing facts", () => {
    const s = started();
    s.storyProgram = null;
    s.narrativeEvents![0]!.status = "expired";
    s.narrativeEvents![0]!.windowStartTick -= 1440;
    s.narrativeEvents![0]!.windowEndTick -= 1440;
    s.storyArcs![0]!.participantRoles = [{ characterId: 0, roleId: "protagonist" }];
    const result = reconcileNarrativeState(s);
    expect(result.state.storyArcs![0]).toMatchObject({ status: "abandoned", lifecycleReason: "arc has no valid cast evidence" });
    expect(result.state.acceptedExperiences).toEqual([]);
    expect(result.state.storyArcs![0]!.beatHistory).toEqual([]);
    expect(result.diagnostics).not.toHaveLength(0);
    expect(reconcileNarrativeState(result.state)).toEqual({ state: result.state, diagnostics: [] });
    expect(s.storyArcs![0]!.status).toBe("active");
    expect(compileNarrativeDirectorRequest(s, { generation: 1, allowFree: true })).not.toBeNull();
    expect(compileNarrativeDirectorRequest(s, { generation: 1, allowFree: true, replacePending: true })).not.toBeNull();
  });

  it("closes the real slot-2 orphan Arc, stays idempotent, and leaves generation reachable", () => {
    const state = slot2OrphanState();
    const untouched = structuredClone({ storyArcs: state.storyArcs, narrativeEvents: state.narrativeEvents });

    // Preconditions — otherwise this test is asserting about the wrong shape.
    const arc = state.storyArcs![0]!;
    expect(arc).toMatchObject({ id: "arc:free-story:14", status: "active", templateId: "free-story" });
    expect(arc.participantRoles.every((role) => role.characterId === 0)).toBe(true);
    expect(arc.nextOpportunities).toEqual([]);
    expect(state.time.tickValue).toBeLessThanOrEqual(arc.deadlineTick);
    expect(state.narrativeEvents![0]).toMatchObject({ id: "proposal-close-work-relationship-001", status: "expired", arcId: "arc:free-story:14" });
    expect(state.narrativeEvents![0]!.participantIds.some((id) => id > 0)).toBe(true);
    expect(slot2Structure.storyProgram).toBeNull();
    expect(state.storyProgram).toBeFalsy();

    const result = reconcileNarrativeState(state);
    expect(result.diagnostics).toEqual(["arc:free-story:14: arc has no valid cast evidence"]);
    expect(result.state.storyArcs![0]).toMatchObject({ status: "abandoned", lifecycleReason: "arc has no valid cast evidence" });
    // No invented cast and no invented history.
    expect(result.state.storyArcs![0]!.participantRoles).toEqual([{ characterId: 0, roleId: "protagonist" }]);
    expect(result.state.storyArcs![0]!.beatHistory).toEqual([]);
    expect(result.state.acceptedExperiences).toEqual([]);

    expect(reconcileNarrativeState(result.state)).toEqual({ state: result.state, diagnostics: [] });

    // The closed orphan no longer blocks automatic or manual generation.
    expect(compileNarrativeDirectorRequest(result.state, { generation: 1, allowFree: true })).not.toBeNull();
    expect(compileNarrativeDirectorRequest(result.state, { generation: 1, allowFree: true, replacePending: true })).not.toBeNull();

    // Reconciliation works on a copy; the fixture data it was handed is intact.
    expect({ storyArcs: state.storyArcs, narrativeEvents: state.narrativeEvents }).toEqual(untouched);
  });

  it("clears the known slot-2 residue at save migration without touching unrelated state", () => {
    const state = started();
    state.storyArcs![0]!.id = "arc:free-story:14";
    state.storyArcs![0]!.participantRoles = [{ characterId: 0, roleId: "protagonist" }];
    state.narrativeEvents![0]!.id = "proposal-close-work-relationship-001";
    state.narrativeEvents![0]!.arcId = "arc:free-story:14";
    state.narrativeEvents![0]!.status = "expired";
    state.storyProgram = null;
    state.money = 1234;
    const migrated = migrateGameState(JSON.parse(JSON.stringify(state)), base());
    expect(migrated.state.storyArcs).toEqual([]);
    expect(migrated.state.narrativeEvents).toEqual([]);
    expect(migrated.state.money).toBe(1234);
    expect(migrated.warnings).toContain("cleared known slot-2 narrative orphan residue");
    const replayed = migrateGameState(JSON.parse(JSON.stringify(migrated.state)), base());
    expect(replayed.state.storyArcs).toEqual([]);
    expect(replayed.state.narrativeEvents).toEqual([]);
  });

  it("recovers an incomplete Arc cast only from a still-live accepted event", () => {
    const s = started();
    s.storyArcs![0]!.participantRoles = [{ characterId: 0, roleId: "protagonist" }];
    const repaired = reconcileNarrativeState(s).state;
    expect(repaired.storyArcs![0]!.participantRoles.map((role) => role.characterId)).toEqual([0, 1]);
    expect(repaired.storyArcs![0]!.status).toBe("active");
    expect(reconcileNarrativeState(repaired).state).toEqual(repaired);
  });

  it("settles cascading event/program/arc orphans in one idempotent call", () => {
    const s = started();
    s.storyProgram = null;
    const cleaned = reconcileNarrativeState(s).state;
    expect(cleaned.narrativeEvents![0]!.status).toBe("cancelled");
    expect(cleaned.storyArcs![0]!.status).toBe("active");
    expect(reconcileNarrativeState(cleaned)).toEqual({ state: cleaned, diagnostics: [] });
    const orphan = started();
    orphan.narrativeEvents = [];
    expect(reconcileNarrativeState(orphan).state.storyProgram!.status).toBe("aborted");
  });

  it("archives the whole executed path across choices and survives save/load before continuing", () => {
    const first = advanceStoryProgram(started());
    const restoredAtChoice = migrateGameState(JSON.parse(JSON.stringify(first.state)), base()).state!;
    const next = advanceStoryProgram(restoredAtChoice, "a").state;
    const p = next.storyProgram as StoryProgramV2;
    expect(p.status).toBe("awaiting-player");
    expect(p.nodes).toEqual([]);
    expect(p.rounds![0]).toMatchObject({ nodeIds: ["open", "choice", "a"], selectedChoices: { choice: "a" } });
    expect(p.rounds![0]!.narration).toContain("已经说过的开场。");
    expect(validateStoryProgramV2(p)).toEqual([]);
    const restored = migrateGameState(JSON.parse(JSON.stringify(next)), base()).state!;
    expect(restored.storyProgram!.status).toBe("awaiting-player");
    const context = compileNarrativeSnapshot(restored);
    const continuation = compileStoryGraphContinuation(restored.storyProgram as StoryProgramV2, graph(restored, false), context, { createdAtTick: restored.time.tickValue });
    expect(continuation.accepted, continuation.diagnostics.join("; ")).toBe(true);
    if (!continuation.accepted) return;
    restored.storyProgram = continuation.program;
    restored.narrativeEvents![0]!.program = structuredClone(continuation.program);
    const choice = advanceStoryProgram(restored);
    const done = advanceStoryProgram(choice.state, "b").state;
    expect(done.storyProgram!.status).toBe("completed");
    expect(done.storyArcs![0]!.status).toBe("completed");
    expect(done.narrativeEvents![0]!.status).toBe("resolved");
  });

  it("cleans a legacy parked frontier on migration without replaying discarded nodes", () => {
    const s = parked();
    s.schemaVersion = 29;
    const p = s.storyProgram as StoryProgramV2;
    p.nodes = [{ id: "stale", kind: "narration", text: "不能重播", nextNodeId: "missing" }];
    s.narrativeEvents![0]!.program = structuredClone(p);
    const migrated = migrateGameState(s, base());
    expect(migrated.state!.storyProgram).toMatchObject({ status: "awaiting-player", nodes: [] });
    expect(migrateGameState(migrated.state, base()).state!.storyProgram).toEqual(migrated.state!.storyProgram);
  });

  it("keeps a pre-schema-31 Arc without inventing a maintenance record", () => {
    const legacy = parked();
    legacy.schemaVersion = 30;
    delete (legacy.storyArcs![0] as { maintenance?: unknown }).maintenance;
    const experiencesBefore = legacy.acceptedExperiences?.length ?? 0;
    const migrated = migrateGameState(legacy, base()).state!;
    expect(migrated.storyArcs).toHaveLength(1);
    // Absent means "nothing recorded", never "nothing happened".
    expect(migrated.storyArcs![0]!.maintenance).toBeUndefined();
    expect(migrated.storyArcs![0]!.acceptedFactIds).toEqual([]);
    expect(migrated.storyArcs![0]!.beatHistory).toEqual([]);
    // Migration adds no Experience, so no belief or secret can appear from nowhere.
    expect(migrated.acceptedExperiences).toHaveLength(experiencesBefore);
  });

  it("drops a corrupt maintenance record but keeps the Arc it hangs off", () => {
    const corrupt = parked();
    (corrupt.storyArcs![0] as { maintenance?: unknown }).maintenance = { disposition: "not-a-disposition" };
    const migrated = migrateGameState(corrupt, base()).state!;
    expect(migrated.storyArcs).toHaveLength(1);
    expect(migrated.storyArcs![0]!.maintenance).toBeUndefined();
    // The Arc is still usable, so the rest of its state survives intact.
    expect(migrated.storyArcs![0]!.participantRoles.length).toBeGreaterThan(0);
  });

  it("round-trips a valid maintenance record through save and load", () => {
    const s = parked();
    const arc = s.storyArcs![0]!;
    arc.maintenance = {
      conflict: { summary: "两个人对方案意见不同。", sides: [{ characterId: 1, wants: "先做完手头的活" }] },
      confirmedChanges: [{ id: "change:1", text: "约定改天再谈。", atTick: s.time.tickValue }],
      disposition: "wait",
      waitOn: { kind: "player-action" },
      nextChance: { earliestTick: s.time.tickValue + 60, latestTick: s.time.tickValue + 600, locationIds: ["神社:境内"], onMiss: "defer" },
      lastFailure: { atTick: s.time.tickValue - 10, reason: "narrative provider unavailable" },
      recentScenes: [{ programId: "story-v2:1:abc", outcomeId: "asked", summary: "她先开了口。", atTick: s.time.tickValue }],
      consumedEvidenceIds: ["clue:shrine-trace"],
      plannedBeats: [{ atTick: s.time.tickValue + 120, kind: "meeting", refId: "神社:境内" }],
    };
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), base()).state!;
    expect(restored.storyArcs![0]!.maintenance).toEqual(arc.maintenance);
  });

  it("pauses, persists, resumes and aborts a parked story with all owners synchronized", () => {
    const s = parked();
    const paused = setStoryArcStatus(s, s.storyArcs![0]!.id, "paused");
    expect(paused.storyProgram).toMatchObject({ status: "paused", pausedStatus: "awaiting-player" });
    expect(validateStoryProgramV2(paused.storyProgram)).toEqual([]);
    const loaded = migrateGameState(paused, base()).state!;
    const resumed = setStoryArcStatus(loaded, loaded.storyArcs![0]!.id, "active");
    expect(resumed.storyProgram!.status).toBe("awaiting-player");
    const aborted = abortStoryProgram(resumed);
    expect(aborted.storyProgram!.status).toBe("aborted");
    expect(aborted.narrativeEvents![0]!.status).toBe("cancelled");
    expect(aborted.storyArcs![0]!.status).toBe("abandoned");
    expect(validateStoryProgramV2(aborted.storyProgram)).toEqual([]);
    expect(migrateGameState(aborted, base()).state!.storyProgram!.status).toBe("aborted");
  });

  it("cancellation and deadline expiry release a parked owner without a provider", () => {
    const s = parked();
    expect(cancelNarrativeEvent(s, "recovery").storyProgram!.status).toBe("aborted");
    s.time.tickValue = s.storyArcs![0]!.deadlineTick + 1;
    const expired = refreshNarrativeEvents(s, "morning");
    expect(expired.storyArcs![0]!.status).toBe("expired");
    expect(expired.storyProgram!.status).toBe("aborted");
    expect(expired.narrativeEvents![0]!.status).toBe("cancelled");
  });

  it("requires a new owned interaction, not old lines, clocks, or another character", () => {
    const s = parked();
    s.eventLog.push({ kind: "DIALOGUE_LINE", charaNum: 1, text: "旧对白", form: "PRINTFORML", timestamp: Date.now() });
    expect((refreshNarrativeEvents(s, "clock-window").storyProgram as StoryProgramV2).continuationEvidence).toBeUndefined();
    expect(recordStoryPlayerInteraction(s, { id: "unrelated", targetId: 2, commandNo: 300 })).toBe(false);
    expect(recordStoryPlayerInteraction(s, { id: "action", targetId: 1, commandNo: 300 })).toBe(true);
    expect(recordStoryPlayerInteraction(s, { id: "action", targetId: 1, commandNo: 300 })).toBe(false);
    expect((s.storyProgram as StoryProgramV2).continuationEvidence).toMatchObject({ id: "action", roundIndex: 1 });
  });
});
