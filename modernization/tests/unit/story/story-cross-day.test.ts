import { describe, expect, it } from "vitest";
import {
  acceptExperience,
  activateReadyNarrativeEvent,
  addWeatherArcFixture,
  advanceStoryProgram,
  closeUnavailableStoryArcs,
  compileNarrativeDirectorRequest,
  getVisibleExperiences,
  reconcileNarrativeState,
  refreshNarrativeEvents,
  scheduleWeatherArcPhaseFixture,
} from "../../../runtime/index.js";
import { isExperienceVisibleTo } from "../../../runtime/experience.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

// A (1), B (2) and C (3) share one world. The protagonist (0) may walk in or not.
function world(): GameState {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.activeRoster = [1, 2, 3];
  agentRuntime.settings.masterEnabled = true;
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 1440, dayIndex: 1, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "主角", location: "神社:境内", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "阿求", location: "神社:境内", state: emptyCharaSlotState() },
      2: { charaNum: 2, callName: "灵梦", location: "神社:境内", state: emptyCharaSlotState() },
      3: { charaNum: 3, callName: "萃香", location: "神社:境内", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    acceptedExperiences: [],
    narrativeEvents: [],
    storyArcs: [],
    agentRuntime,
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function experience(over: {
  id: string;
  source: string;
  participantIds: number[];
  witnessIds?: number[];
  atTick: number;
  summary: string;
}) {
  return {
    id: over.id,
    schemaVersion: 1,
    factClass: "story-runtime",
    kind: "story-beat",
    startTick: over.atTick,
    endTick: over.atTick,
    actorIds: [...over.participantIds],
    participantIds: [...over.participantIds],
    locationIds: ["神社:境内"],
    visibility: { participantIds: [...over.participantIds], witnessIds: over.witnessIds ?? [], public: false },
    sourceIds: [over.source],
    contextHash: "cross-day",
    payload: { summary: over.summary, programId: over.id, beatId: `${over.id}:beat`, outcomeId: `${over.id}:outcome` },
  };
}

describe("L3 cross-day character visibility and settlement", () => {
  it("lets a secret spread only along a real relay chain, never by fiat", () => {
    const state = world();
    // Day 1: A tells B a secret. Only A and B witnessed it.
    const secret = experience({
      id: "exp:secret", source: "relay:ab:1",
      participantIds: [1, 2], atTick: 1440, summary: "阿求的筹备方案其实另有隐情。",
    });
    const afterSecret = acceptExperience(state.acceptedExperiences ?? [], secret);
    expect(afterSecret.accepted).toBe(true);
    state.acceptedExperiences = afterSecret.experiences;
    // Day 2: B relays only part of it to C. A is not a participant of the relay.
    const relay = experience({
      id: "exp:relay", source: "relay:bc:2",
      participantIds: [2, 3], atTick: 2880, summary: "灵梦向萃香转述了筹备分歧的一角。",
    });
    const afterRelay = acceptExperience(state.acceptedExperiences, relay);
    expect(afterRelay.accepted).toBe(true);
    state.acceptedExperiences = afterRelay.experiences;

    // C picked up the relay, but never gained A's private secret.
    const secretExp = state.acceptedExperiences.find((entry) => entry.id === "exp:secret")!;
    const relayExp = state.acceptedExperiences.find((entry) => entry.id === "exp:relay")!;
    expect(isExperienceVisibleTo(secretExp, 3)).toBe(false);
    expect(isExperienceVisibleTo(relayExp, 3)).toBe(true);
    expect(isExperienceVisibleTo(secretExp, 1)).toBe(true);
    expect(isExperienceVisibleTo(secretExp, 2)).toBe(true);
    expect(getVisibleExperiences(state.acceptedExperiences, 3).map((entry) => entry.id)).toEqual(["exp:relay"]);
    expect(getVisibleExperiences(state.acceptedExperiences, 2).map((entry) => entry.id).sort()).toEqual(["exp:relay", "exp:secret"]);
    // The protagonist is not a party to either, and the system view is public-only.
    expect(getVisibleExperiences(state.acceptedExperiences, 0).map((entry) => entry.id)).toEqual([]);
    expect(getVisibleExperiences(state.acceptedExperiences).map((entry) => entry.id)).toEqual([]);
  });

  it("keeps a multi-day arc from double-settling across save and load", () => {
    let state = addWeatherArcFixture(world(), true);
    const arcId = state.storyArcs?.[0]?.id!;
    const moveClock = (source: GameState, dayOffset: number, minute: number): GameState => {
      const next = structuredClone(source);
      next.time.dayIndex += dayOffset;
      next.time.tickValue = next.time.dayIndex * 1440 + minute;
      next.time.hourOfDay = Math.floor(minute / 60);
      next.time.date = (next.time.date ?? 1) + dayOffset;
      return next;
    };

    for (const day of [0, 1, 2]) {
      state = moveClock(state, day === 0 ? 0 : 1, 10 * 60);
      const scheduled = scheduleWeatherArcPhaseFixture(state, arcId);
      expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
      let activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "clock-window"));
      let result = advanceStoryProgram(activated.state);
      if (result.pendingChoice) result = advanceStoryProgram(result.state, "shrine");
      if (result.pendingAutonomousChoice) result = advanceStoryProgram(result.state, result.pendingAutonomousChoice.fallbackOptionId);
      expect(result.diagnostics).toEqual([]);
      // Save and load at every boundary so a later load can never re-run a beat.
      state = migrateGameState(JSON.parse(JSON.stringify(result.state)), world()).state!;
    }

    const completed = state.storyArcs?.[0];
    expect(completed?.status).toBe("completed");
    expect(completed?.beatHistory).toHaveLength(3);
    // Replay after the final load changes nothing.
    const replay = advanceStoryProgram(state);
    expect(replay.state.money).toBe(state.money);
    expect(replay.state.acceptedExperiences).toHaveLength(state.acceptedExperiences?.length ?? 0);
    expect(replay.state.storyArcs?.[0]?.beatHistory).toHaveLength(3);
    // The arc's own record survived the round trip intact.
    expect(completed?.maintenance?.disposition).toBe("conclude");
    expect(completed?.maintenance?.waitOn).toBeNull();
  });

  // The three player paths the plan calls out. Walking in is covered by the
  // multi-day test above; these are the two ways a story is allowed to pass the
  // player by, and neither may invent participation they never had.
  it("lets the player stand aside from a ready story without writing their part", () => {
    const scheduled = scheduleWeatherArcPhaseFixture(addWeatherArcFixture(world(), true), "arc:weather-anomaly:1");
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    const ready = refreshNarrativeEvents(scheduled.state, "clock-window");
    expect(ready.narrativeEvents?.[0]?.status).toBe("ready");
    // Ready and reachable, but nobody opened it.
    expect(ready.storyProgram).toBeUndefined();
    expect(ready.acceptedExperiences ?? []).toHaveLength(0);

    const after = structuredClone(ready);
    after.time.tickValue = after.narrativeEvents![0]!.windowEndTick + 1;
    const missed = refreshNarrativeEvents(after, "command-settled");
    expect(missed.narrativeEvents?.[0]?.status).toBe("missed");
    // Standing aside costs this window, not the truth: no beat, no experience,
    // and the owning Arc remains available for background evolution.
    expect(missed.storyArcs?.[0]?.status).toBe("active");
    expect(missed.storyArcs?.[0]?.beatHistory).toHaveLength(0);
    expect(missed.acceptedExperiences ?? []).toHaveLength(0);
  });

  it("lets a story the player never reached expire where it stood", () => {
    const scheduled = scheduleWeatherArcPhaseFixture(addWeatherArcFixture(world(), true), "arc:weather-anomaly:1");
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    const event = scheduled.state.narrativeEvents![0]!;
    // Nobody is on scene and the player is somewhere the story never places
    // itself, so it can never become ready in the first place.
    const away = structuredClone(scheduled.state);
    away.master.location = "人間の里:中央広場";
    for (const slot of Object.values(away.charas)) slot.location = "魔法の森:入口";
    expect(event.locationIds).not.toContain(away.master.location);
    expect(away.charas[1]?.location).not.toBe(away.master.location);
    expect(refreshNarrativeEvents(away, "arrival").narrativeEvents?.[0]?.status).toBe("scheduled");

    const after = structuredClone(away);
    after.time.tickValue = event.windowEndTick + 1;
    const missed = refreshNarrativeEvents(after, "command-settled");
    expect(missed.narrativeEvents?.[0]?.status).toBe("missed");
    expect(missed.storyArcs?.[0]?.status).toBe("active");
    expect(missed.storyArcs?.[0]?.beatHistory).toHaveLength(0);
    expect(missed.acceptedExperiences ?? []).toHaveLength(0);
  });

  it("survives an orphaned old Arc and a provider-failure day without deadlocking", () => {
    const state = world();
    // A dead Arc from an earlier day: a cast with no real NPC left, but not yet
    // past its deadline, so the reconcile drops it on the cast-evidence rule.
    state.storyArcs = [{
      version: 1, id: "arc:free-story:stale", templateId: "free-story", title: "旧故事",
      status: "active", phase: 1,
      participantRoles: [{ characterId: 0, roleId: "protagonist" }],
      goals: [], acceptedFactIds: [], unresolvedThreads: [],
      deadlineTick: state.time.tickValue + 1000, variables: {}, beatHistory: [], nextOpportunities: [],
      providerFailureDays: 0,
    }];

    // The reconcile closes the orphan and is idempotent — no loop, no provider.
    const reconciled = reconcileNarrativeState(state);
    expect(reconciled.state.storyArcs?.[0]?.status).toBe("abandoned");
    // No record is invented for an Arc that never had one.
    expect(reconciled.state.storyArcs?.[0]?.maintenance).toBeUndefined();
    expect(reconcileNarrativeState(reconciled.state)).toEqual({ state: reconciled.state, diagnostics: [] });

    // A provider-failure day is recorded, not a deadlock: generation is
    // reachable next time a provider exists, and the abandoned orphan stays put.
    const reachable = migrateGameState(JSON.parse(JSON.stringify(reconciled.state)), world()).state!;
    expect(compileNarrativeDirectorRequest(reachable, { generation: 1, allowFree: true })).not.toBeNull();

    // A live arc with a real cast, on a day the provider is down, records the
    // failure but stays open rather than freezing the world.
    const live = addWeatherArcFixture(world(), true);
    const afterFailures = closeUnavailableStoryArcs(live, false);
    expect(afterFailures.storyArcs?.[0]?.providerFailureDays).toBe(1);
    expect(afterFailures.storyArcs?.[0]?.maintenance?.lastFailure?.reason).toBe("narrative provider unavailable");
    expect(afterFailures.storyArcs?.[0]?.status).toBe("active");
  });
});
