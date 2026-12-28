import { describe, expect, it } from "vitest";
import {
  applyNarrativeArcEvolution,
  compileNarrativeArcEvolutionRequest,
  createFreeStoryArcFixture,
  describeArcInteractionIntent,
  selectDueNarrativeArc,
  selectInteractionWindowArc,
  selectServableInteractionWindowArc,
  selectNarrativeSituation,
  type GameState,
  type NarrativeArcEvolutionProposalV1,
  type NarrativeSituationOptionV1,
} from "../../../runtime/index.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function state(): GameState {
  const value: GameState = {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 10_000, dayIndex: 6, hourOfDay: 7, season: 1, date: 7 },
    master: { charaNum: 0, callName: "玩家", location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "阿求", location: "神社:境内", state: emptyCharaSlotState() } },
    flagStore: {}, money: 100,
    eventLog: [], acceptedExperiences: [], narrativeEvents: [], storyArcs: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
  value.storyArcs = [createFreeStoryArcFixture(value, [0, 1])!];
  return value;
}

function requestFor(value: GameState) {
  const selection = selectDueNarrativeArc(value, "clock-boundary");
  expect(selection).not.toBeNull();
  const request = compileNarrativeArcEvolutionRequest(value, selection!);
  expect(request).not.toBeNull();
  return request!;
}

describe("background StoryArc evolution", () => {
  it("settles NPC/story capabilities and queues player-facing effects", () => {
    const value = state();
    value.storyArcs![0]!.templateId = "weather-anomaly";
    value.storyArcs![0]!.background = { version: 1, source: "player", text: "天气调查以已有证据为准", createdAtTick: value.time.tickValue };
    const request = requestFor(value);
    const move = request.capabilities.find((capability) => capability.kind === "move")!;
    const clue = request.capabilities.find((capability) => capability.kind === "record-clue")!;
    const variable = request.capabilities.find((capability) => capability.kind === "set-arc-variable")!;
    const time = request.capabilities.find((capability) => capability.kind === "advance-time")!;
    const reward = request.capabilities.find((capability) => capability.kind === "reward-bundle")!;
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1,
      proposalId: "background-1",
      arcId: request.arcId,
      baseArcHash: request.baseArcHash,
      outcome: "advance",
      capabilityIds: [move.id, clue.id, variable.id, time.id, reward.id],
      summary: "NPCs made a small, verified step while the player was elsewhere.",
    };
    const result = applyNarrativeArcEvolution(value, request, proposal);
    expect(result.accepted).toBe(true);
    expect(result.state.storyArcs![0]!.background).toEqual(value.storyArcs![0]!.background);
    expect(result.directCapabilityIds).toContain(move.id);
    expect(result.directCapabilityIds).toContain(clue.id);
    expect(result.deferredCapabilityIds).toEqual(expect.arrayContaining([time.id, reward.id]));
    expect(result.state.time.tickValue).toBe(value.time.tickValue);
    expect(result.state.money).toBe(value.money);
    expect(result.state.master.location).toBe(value.master.location);
    expect(result.state.storyArcs![0]!.variables[variable.variableId]).toBe(variable.valueId);
    expect(result.state.storyArcs![0]!.acceptedFactIds).toContain("clue:shrine-trace");
    expect(result.state.storyArcs![0]!.maintenance?.evolution?.pendingPlayerIntents?.map((entry) => entry.capabilityId)).toEqual(expect.arrayContaining([time.id, reward.id]));
    expect(result.state.activeEventContext).toBeUndefined();
    expect(result.state.acceptedAgentActionIds).toContain(request.requestId);
    expect(result.state.acceptedExperiences?.some((experience) => experience.participantIds.every((id) => id > 0))).toBe(true);
  });

  it("rejects stale or forged proposals and is idempotent", () => {
    const value = state();
    const request = requestFor(value);
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1,
      proposalId: "background-2",
      arcId: request.arcId,
      baseArcHash: "stale",
      outcome: "advance",
      capabilityIds: ["not-in-request"],
      summary: "invalid",
    };
    expect(applyNarrativeArcEvolution(value, request, proposal).accepted).toBe(false);

    const valid: NarrativeArcEvolutionProposalV1 = {
      ...proposal,
      baseArcHash: request.baseArcHash,
      capabilityIds: [],
      summary: "valid bounded pass",
    };
    const first = applyNarrativeArcEvolution(value, request, valid);
    expect(first.accepted).toBe(true);
    const second = applyNarrativeArcEvolution(first.state, request, valid);
    expect(second.accepted).toBe(false);
    expect(second.diagnostics).toContain("background request was already settled");
  });

  // 「窗口期去地点无指示」(2026-09-17) — a promised window must never outlive
  // the arc: selectInteractionWindowArc filters `now <= deadlineTick`, so a
  // window past the deadline is unwalkable and silently dead.
  it("serves a window proposed beyond the deadline by extending it (bounded to one day)", () => {
    const value = state();
    const request = requestFor(value);
    const arc = value.storyArcs![0]!;
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1,
      proposalId: "background-window-1",
      arcId: request.arcId,
      baseArcHash: request.baseArcHash,
      outcome: "advance",
      capabilityIds: [],
      summary: "defer with a window past the deadline",
      nextOpportunity: { earliestTick: 14_000, latestTick: 20_000, locationIds: ["神社:境内"], onMiss: "defer" },
    };
    const result = applyNarrativeArcEvolution(value, request, proposal);
    expect(result.accepted).toBe(true);
    const next = result.state.storyArcs![0]!;
    expect(next.deadlineTick).toBe(14_320 + 1_440); // served, bounded by +1 day
    expect(next.maintenance?.nextChance).toMatchObject({ earliestTick: 14_000, latestTick: 15_760, onMiss: "defer" });
    // The window is now walkable inside the arc's lifetime.
    const walk = structuredClone(result.state);
    walk.time.tickValue = 15_000;
    expect(selectInteractionWindowArc(walk)?.id).toBe(next.id);
  });

  it("clamps a far-future window instead of extending the deadline indefinitely", () => {
    const value = state();
    const request = requestFor(value);
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1,
      proposalId: "background-window-2",
      arcId: request.arcId,
      baseArcHash: request.baseArcHash,
      outcome: "advance",
      capabilityIds: [],
      summary: "defer with an absurdly far window",
      nextOpportunity: { earliestTick: 14_000, latestTick: 30_000, locationIds: ["神社:境内"] },
    };
    const result = applyNarrativeArcEvolution(value, request, proposal);
    expect(result.accepted).toBe(true);
    const next = result.state.storyArcs![0]!;
    expect(next.deadlineTick).toBe(15_760);
    expect(next.maintenance?.nextChance).toMatchObject({ earliestTick: 14_000, latestTick: 15_760 });
  });

  it("leaves a window inside the arc lifetime untouched", () => {
    const value = state();
    const request = requestFor(value);
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1,
      proposalId: "background-window-3",
      arcId: request.arcId,
      baseArcHash: request.baseArcHash,
      outcome: "advance",
      capabilityIds: [],
      summary: "defer with an in-window promise",
      nextOpportunity: { earliestTick: 13_000, latestTick: 13_500, locationIds: ["神社:境内"] },
    };
    const result = applyNarrativeArcEvolution(value, request, proposal);
    expect(result.accepted).toBe(true);
    const next = result.state.storyArcs![0]!;
    expect(next.deadlineTick).toBe(14_320);
    expect(next.maintenance?.nextChance).toMatchObject({ earliestTick: 13_000, latestTick: 13_500 });
  });

  // 「background earliest tick is invalid」死锁 (2026-09-17) — the model
  // echoes the already-open window from maintenance (earliest < request.tick),
  // and the old hard rejection deadlocked every future evolution pass.
  it("accepts an elapsed window echo when no encounter is already waiting", () => {
    const value = state();
    const request = requestFor(value);
    expect(request.tick).toBe(10_000);
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1,
      proposalId: "background-window-4",
      arcId: request.arcId,
      baseArcHash: request.baseArcHash,
      outcome: "defer",
      capabilityIds: [],
      summary: "模型回显当前已开启的窗口",
      nextOpportunity: { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"], onMiss: "defer" },
    };
    const result = applyNarrativeArcEvolution(value, request, proposal);
    expect(result.accepted).toBe(true);
    expect(result.diagnostics).toEqual([]);
    const next = result.state.storyArcs![0]!;
    expect(next.maintenance?.nextChance).toMatchObject({ earliestTick: 9_800, latestTick: 10_400, onMiss: "defer" });
    // The echoed window is still walkable right now.
    expect(selectInteractionWindowArc(result.state)?.id).toBe(next.id);
  });

  it.each([9_800, 10_500])("holds an unfulfilled window starting at %s instead of evolving its phase", (earliestTick) => {
    const value = withWindow(state(), { earliestTick, latestTick: 11_000, locationIds: ["神社:境内"] });
    const arc = value.storyArcs![0]!;
    expect(selectDueNarrativeArc(value, "clock-boundary")).toBeNull();
    expect(selectDueNarrativeArc(value, "important-fact")).toBeNull();
    expect(compileNarrativeArcEvolutionRequest(value, { arc, trigger: "clock-boundary" })).toBeNull();
    value.time.tickValue = 11_001;
    expect(selectDueNarrativeArc(value, "clock-boundary")?.arc.id).toBe(arc.id);
  });

  it.each(["scheduled", "ready", "active"] as const)("keeps a %s accepted encounter from being replaced by background evolution", (status) => {
    const value = state();
    value.narrativeEvents = [{ arcId: value.storyArcs![0]!.id, status } as never];
    expect(selectDueNarrativeArc(value)).toBeNull();
  });

  it("rejects a late background result when an encounter acquired the Arc during generation", () => {
    const value = state();
    const request = requestFor(value);
    value.narrativeEvents = [{ arcId: request.arcId, status: "scheduled" } as never];
    const result = applyNarrativeArcEvolution(value, request, {
      version: 1, proposalId: "late-background", arcId: request.arcId, baseArcHash: request.baseArcHash,
      outcome: "advance", capabilityIds: [], summary: "This result has lost ownership of the Arc.",
    });
    expect(result.accepted).toBe(false);
    expect(result.diagnostics).toContain("background Arc is waiting for a player encounter");
    expect(result.state.storyArcs![0]!.phase).toBe(1);
  });

  it("accepts unchanged grants after walking but rejects grants made stale by the clock", () => {
    const value = state();
    value.storyArcs![0]!.templateId = "weather-anomaly";
    const request = requestFor(value);
    const proposal: NarrativeArcEvolutionProposalV1 = {
      version: 1, proposalId: "live-grants", arcId: request.arcId, baseArcHash: request.baseArcHash,
      outcome: "defer", capabilityIds: ["clue:shrine-trace"], summary: "A bounded proposal remains valid while the player walks.",
    };
    value.time.tickValue += 15;
    value.master.location = "神社:庭";
    value.money = 4321;
    const accepted = applyNarrativeArcEvolution(value, request, proposal);
    expect(accepted.accepted).toBe(true);
    expect(accepted.state.time.tickValue).toBe(value.time.tickValue);
    expect(accepted.state.master.location).toBe("神社:庭");
    expect(accepted.state.money).toBe(4321);
    const stale = { ...proposal, capabilityIds: ["arc-window:tomorrow"] };
    value.time.dayIndex += 1;
    expect(applyNarrativeArcEvolution(value, request, stale).diagnostics).toContain("background capability changed while provider was running");
    expect(applyNarrativeArcEvolution(value, request, proposal).diagnostics).toContain("background request day changed");
  });
});

/** Seed the arc's maintenance with a promised window, mirroring what
 * applyNarrativeArcEvolution / markNarrativeEventMissed leave behind. */
function withWindow(value: GameState, chance: {
  earliestTick: number;
  latestTick: number;
  locationIds: string[];
}): GameState {
  const arc = value.storyArcs![0]!;
  arc.maintenance = {
    conflict: null,
    confirmedChanges: [],
    disposition: "wait",
    waitOn: null,
    nextChance: { ...chance, onMiss: "defer" },
    lastFailure: null,
    recentScenes: [],
    consumedEvidenceIds: [],
    plannedBeats: [],
    evolution: { attemptsToday: 1, pendingPlayerIntents: [{ capabilityId: "time:10", reason: "requires a foreground player encounter", createdAtTick: 9_000 }] },
  };
  return value;
}

describe("selectInteractionWindowArc", () => {
  it("selects an active arc whose promised window is open where the player stands", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"] });
    const arc = selectInteractionWindowArc(value);
    expect(arc?.id).toBe(value.storyArcs![0]!.id);
  });

  it("ignores windows that have not opened or have already closed", () => {
    expect(selectInteractionWindowArc(withWindow(state(), { earliestTick: 10_500, latestTick: 11_000, locationIds: ["神社:境内"] }))).toBeNull();
    expect(selectInteractionWindowArc(withWindow(state(), { earliestTick: 9_000, latestTick: 9_500, locationIds: ["神社:境内"] }))).toBeNull();
  });

  it("ignores arcs past their deadline", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"] });
    value.storyArcs![0]!.deadlineTick = 9_999;
    expect(selectInteractionWindowArc(value)).toBeNull();
  });

  it("skips an arc that already owns a scheduled or ready event, but not a missed one", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"] });
    const arc = value.storyArcs![0]!;
    value.narrativeEvents = [{
      version: 1,
      id: "proposal-existing",
      title: "既有事件",
      status: "scheduled",
      participantIds: [0, 1],
      locationIds: ["神社:境内"],
      windowStartTick: 9_900,
      windowEndTick: 10_300,
      deferCount: 0,
      createdAtTick: 9_000,
      contextHash: "hash",
      arcId: arc.id,
      program: {
        version: 2, id: "program-existing", title: "既有事件", contextHash: "hash",
        createdAtTick: 9_000, actorIds: [0, 1], locationIds: ["神社:境内"], acceptedFactIds: [],
        startNodeId: "", nodes: [], cursorNodeId: null, status: "awaiting-player",
        executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [],
      },
    } as never];
    expect(selectInteractionWindowArc(value)).toBeNull();
    value.narrativeEvents![0]!.status = "missed";
    expect(selectInteractionWindowArc(value)?.id).toBe(arc.id);
  });

  it("also fires when an arc NPC has come to the player, and stays quiet when nobody shares a place", () => {
    const away = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["人间之里:北大街"] });
    // The player stayed at 神社:境内; send the NPC elsewhere first.
    away.charas[1]!.location = "神社:倉庫";
    expect(selectInteractionWindowArc(away)).toBeNull();
    // The NPC walked to the player's location: the window is actionable.
    away.charas[1]!.location = "神社:境内";
    expect(selectInteractionWindowArc(away)?.id).toBe(away.storyArcs![0]!.id);
  });

  it("yields during a deterministic foreground event", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"] });
    value.dailyEventSession = { kind: "daily-kojo", eventId: 4, eventDay: 6, sleepSeed: 1, phase: "kojo-choice" };
    expect(selectInteractionWindowArc(value)).toBeNull();
  });
});

describe("describeArcInteractionIntent", () => {
  it("names the phase, the queued player intents, the threads, and the window places", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内", "人间之里:北大街"] });
    const arc = value.storyArcs![0]!;
    arc.unresolvedThreads = ["异常天气的来源尚未解释", "旧纸的出处存疑"];
    const intent = describeArcInteractionIntent(arc);
    expect(intent).toContain(`「${arc.title}」`);
    expect(intent).toContain("1 项待兑现的玩家互动意图");
    expect(intent).toContain("异常天气的来源尚未解释");
    expect(intent).toContain("人间之里:北大街");
    expect(intent).toContain("正面相遇");
  });
});

/** Pre-authoring (2026-09-18): the encounter must be authored while the player
 * is anywhere, so the servable variant drops the presence requirement but
 * keeps every other guard. The presence variant stays pinned above. */
describe("selectServableInteractionWindowArc", () => {
  it("selects a promised window even when nobody shares a place with it", () => {
    const away = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["人间之里:北大街"] });
    away.charas[1]!.location = "神社:倉庫";
    // The presence contract is silent here (pinned above); the servable one
    // authors the encounter so the player can pick it up later.
    expect(selectInteractionWindowArc(away)).toBeNull();
    expect(selectServableInteractionWindowArc(away)?.id).toBe(away.storyArcs![0]!.id);
  });

  it("serves a window that opens within the lead but not one beyond it", () => {
    const soon = withWindow(state(), { earliestTick: 10_000 + 360 - 1, latestTick: 10_000 + 720, locationIds: ["神社:境内"] });
    expect(selectServableInteractionWindowArc(soon, { leadTicks: 360 })?.id).toBe(soon.storyArcs![0]!.id);
    const later = withWindow(state(), { earliestTick: 10_000 + 360 + 1, latestTick: 10_000 + 720, locationIds: ["神社:境内"] });
    expect(selectServableInteractionWindowArc(later, { leadTicks: 360 })).toBeNull();
  });

  it("never serves an expired promise", () => {
    const value = withWindow(state(), { earliestTick: 9_000, latestTick: 9_500, locationIds: ["神社:境内"] });
    expect(selectServableInteractionWindowArc(value, { leadTicks: 360 })).toBeNull();
  });

  it("skips an arc that already owns a scheduled or ready event (no double authoring)", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"] });
    const arc = value.storyArcs![0]!;
    value.narrativeEvents = [{
      version: 1,
      id: "proposal-existing-servable",
      title: "既有事件",
      status: "scheduled",
      participantIds: [0, 1],
      locationIds: ["神社:境内"],
      windowStartTick: 10_100,
      windowEndTick: 10_300,
      deferCount: 0,
      createdAtTick: 9_000,
      contextHash: "hash",
      arcId: arc.id,
      program: {
        version: 2, id: "program-existing-servable", title: "既有事件", contextHash: "hash",
        createdAtTick: 9_000, actorIds: [0, 1], locationIds: ["神社:境内"], acceptedFactIds: [],
        startNodeId: "", nodes: [], cursorNodeId: null, status: "awaiting-player",
        executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [],
      },
    } as never];
    expect(selectServableInteractionWindowArc(value, { leadTicks: 360 })).toBeNull();
  });

  it("is a superset: any arc the presence contract selects is served identically", () => {
    const value = withWindow(state(), { earliestTick: 9_800, latestTick: 10_400, locationIds: ["神社:境内"] });
    const present = selectInteractionWindowArc(value);
    expect(present).not.toBeNull();
    expect(selectServableInteractionWindowArc(value, { leadTicks: 360 })?.id).toBe(present!.id);
  });
});

describe("selectNarrativeSituation promised-location constraint", () => {
  function situation(id: string, location: string): NarrativeSituationOptionV1 {
    return {
      id, premise: `premise-${id}`, characters: [{ characterId: 1, wants: "wants" }],
      tension: "tension", meetingPoint: "meeting", participantIds: [0, 1], locationIds: [location],
    };
  }

  it("prefers situations inside the promised places", () => {
    const value = state();
    const result = selectNarrativeSituation(value, [situation("a", "人間之里:北大街"), situation("b", "神社:倉庫")], {
      promisedLocationIds: new Set(["人間之里:北大街"]),
    });
    expect(result.selected?.id).toBe("a");
  });

  it("selects nothing when every situation ignores the promise", () => {
    const value = state();
    const result = selectNarrativeSituation(value, [situation("a", "神社:倉庫"), situation("b", "神社:庁")], {
      promisedLocationIds: new Set(["人間之里:北大街"]),
    });
    expect(result.selected).toBeNull();
    expect(result.diagnostics).toContain("promised window location is not served by any situation");
  });

  it("keeps the two-argument form behavior unchanged", () => {
    const value = state();
    const options = [situation("a", "人間之里:北大街"), situation("b", "神社:倉庫")];
    const withoutOption = selectNarrativeSituation(value, options);
    // Neither location is reachable and neither continues a line: a tie, so
    // the stable id tiebreak decides ("a" < "b") — same as before this change.
    expect(withoutOption.selected?.id).toBe("a");
  });
});
