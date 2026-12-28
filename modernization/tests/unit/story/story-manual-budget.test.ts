import { describe, expect, it } from "vitest";
import { compileNarrativeDirectorRequest, scheduleNarrativeSituations } from "../../../runtime/story/director.js";
import { buildTanabataFixture, createFreeStoryArcFixture } from "../../../runtime/story/fixtures-v2.js";
import { compileStoryGraphProposalV2 } from "../../../runtime/story/compiler.js";
import {
  NARRATIVE_FREQUENCY_POLICIES,
  countsAgainstForegroundBudget,
  scheduleNarrativeEvent,
  type ScheduleNarrativeEventOptions,
} from "../../../runtime/story/lifecycle.js";
import { normalizeNarrativeEvents, normalizeNarrativeSituationSession } from "../../../runtime/story/persistence.js";
import type { StoryProgramV2 } from "../../../runtime/story/types.js";
import { GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

const DAY = 8;
const MINUTE = 18 * 60;

// 七夕 (season 2 / date 7) keeps the authored fixture available, and three
// characters share one room with the protagonist so a cast is always legal.
function world(): GameState {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.activeRoster = [1, 2, 3];
  agentRuntime.settings.masterEnabled = true;
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: DAY * 1440 + MINUTE, dayIndex: DAY, hourOfDay: 18, season: 2, date: 7 },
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

/** A real compiled program, so every seeded event passes the same validation a
 * provider result would. The window is deliberately not compiled in: the
 * authored fixture's evening window collides with the day's agenda, and this
 * test is about the budget, not about scheduling. */
function authoredProgram(state: GameState): StoryProgramV2 {
  const fixture = buildTanabataFixture(state);
  if (!fixture) throw new Error("authored fixture is unavailable");
  const compiled = compileStoryGraphProposalV2(fixture.proposal, fixture.context, {
    createdAtTick: state.time.tickValue,
    eventId: "seed-event",
  });
  if (!compiled.accepted) throw new Error(compiled.diagnostics.join("; "));
  return compiled.program;
}

function scheduleOptions(state: GameState, over: Partial<ScheduleNarrativeEventOptions> = {}): ScheduleNarrativeEventOptions {
  return {
    id: "seed-event",
    title: "玩家点开的故事",
    windowStartTick: state.time.tickValue,
    windowEndTick: state.time.tickValue + 2 * 60,
    program: authoredProgram(state),
    anchor: "free",
    policy: NARRATIVE_FREQUENCY_POLICIES.sparse,
    ...over,
  };
}

/** Today's only foreground slot is already spent — by a story the player never
 * got to play, which is exactly what a stale `expired` event leaves behind. */
function spentDay(): GameState {
  const seeded = scheduleNarrativeEvent(world(), scheduleOptions(world()));
  expect(seeded.accepted).toBe(true);
  const event = seeded.state.narrativeEvents![0]!;
  event.status = "expired";
  event.program.status = "aborted";
  return seeded.state;
}

describe("L3 manual entry and the foreground frequency budget", () => {
  it("retains a 10000-character premise through request, candidate publication and save normalization", () => {
    const intent = "星".repeat(9_999) + "末";
    const request = compileNarrativeDirectorRequest(world(), { generation: 1, manual: true, playerIntent: intent + "超出" })!;
    expect(request.playerIntent).toBe(intent);
    const option = { id: "stars", premise: "灵梦正在观察星空", characters: [{ characterId: 1, wants: "观星" }], tension: "天空出现异象", meetingPoint: "境内相遇", participantIds: [0, 1], locationIds: [world().master.location] };
    const published = scheduleNarrativeSituations(request, [option, { ...option, id: "quiet" }]);
    expect(published.accepted).toBe(true);
    const session = published.state.narrativeSituationSession!;
    expect(session.playerIntent).toBe(intent);
    expect(normalizeNarrativeSituationSession(JSON.parse(JSON.stringify(session)))?.playerIntent).toBe(intent);
    expect(normalizeNarrativeSituationSession({ ...session, playerIntent: intent + "超" })).toBeNull();
  });
  it("releases the foreground reservation of a missed, unplayed event", () => {
    const state = spentDay();
    state.narrativeEvents![0]!.status = "missed";
    expect(countsAgainstForegroundBudget(state.narrativeEvents![0]!)).toBe(false);
    expect(compileNarrativeDirectorRequest(state, { generation: 1, allowFree: true, frequency: "sparse" })).not.toBeNull();
  });
  it("keeps the automatic pass inside the budget while the manual entry ignores it", () => {
    const state = spentDay();
    expect(compileNarrativeDirectorRequest(state, { generation: 1, allowFree: true, frequency: "sparse" })).toBeNull();

    const manual = compileNarrativeDirectorRequest(state, {
      generation: 2,
      allowFree: true,
      frequency: "sparse",
      manual: true,
      replacePending: true,
    });
    expect(manual).not.toBeNull();
    // The exemption travels with the request so the accepted event keeps it.
    expect(manual!.manual).toBe(true);
  });

  it("still refuses a story nobody asked for", () => {
    const state = spentDay();
    const refused = scheduleNarrativeEvent(state, scheduleOptions(state));
    expect(refused.accepted).toBe(false);
    expect(refused.diagnostics).toContain("narrative daily foreground budget is exhausted");
  });

  it("appends a manual Arc without replacing an existing live Arc", () => {
    const state = world();
    state.time.date = 8;
    state.storyArcs = [createFreeStoryArcFixture(state, [0, 1])!];
    const request = compileNarrativeDirectorRequest(state, {
      generation: 3,
      allowFree: true,
      manual: true,
      playerIntent: "另一个角色主动发起的安排",
    });
    expect(request).not.toBeNull();
    expect(request!.workingState.storyArcs).toHaveLength(2);
    expect(request!.workingState.storyArcs![0]!.id).toBe(state.storyArcs[0]!.id);
  });

  it("caps live Arcs at three while retaining terminal history", () => {
    const state = world();
    state.time.date = 8;
    state.storyArcs = [];
    for (let index = 0; index < 3; index += 1) {
      const arc = createFreeStoryArcFixture(state, [0, 1]);
      expect(arc).not.toBeNull();
      state.storyArcs.push(arc!);
    }
    const refused = compileNarrativeDirectorRequest(state, {
      generation: 4,
      allowFree: true,
      manual: true,
      playerIntent: "再开一条不应超过容量的剧情",
    });
    expect(refused).toBeNull();
    expect(state.storyArcs).toHaveLength(3);
  });

  it("accepts a manual story over a spent quota and marks the event", () => {
    const state = spentDay();
    const accepted = scheduleNarrativeEvent(state, scheduleOptions(state, { id: "manual-event", manual: true }));
    expect(accepted.accepted).toBe(true);
    expect(accepted.event!.manual).toBe(true);
  });

  it("does not let a manual story spend the slot the automatic pass needs", () => {
    const manual = scheduleNarrativeEvent(world(), scheduleOptions(world(), { id: "manual-event", manual: true }));
    expect(manual.accepted).toBe(true);
    expect(countsAgainstForegroundBudget(manual.event!)).toBe(false);
    // The day is still empty as far as pacing is concerned.
    expect(compileNarrativeDirectorRequest(manual.state, { generation: 1, allowFree: true, frequency: "sparse" })).not.toBeNull();
  });

  it("round-trips the flag through save validation", () => {
    const state = spentDay();
    const event = scheduleNarrativeEvent(state, scheduleOptions(state, { id: "manual-event", manual: true })).event!;
    const warnings: string[] = [];
    const restored = normalizeNarrativeEvents([{ ...event, status: "resolved" }], warnings);
    expect(warnings).toEqual([]);
    expect(restored).toHaveLength(1);
    expect(restored[0]!.manual).toBe(true);
    // A malformed flag discards the event rather than loading it half-read.
    expect(normalizeNarrativeEvents([{ ...event, manual: "yes" }], [])).toEqual([]);
  });

  it("pins the request to the requested Arc, even when another Arc expires first", () => {
    const state = world();
    state.time.date = 8;
    const first = createFreeStoryArcFixture(state, [0, 1])!;
    state.storyArcs = [first];
    const second = createFreeStoryArcFixture(state, [0, 2])!;
    state.storyArcs = [first, second];
    first.deadlineTick = state.time.tickValue + 1 * 1440;
    second.deadlineTick = state.time.tickValue + 3 * 1440;
    // Without a pin, the earliest deadline wins.
    const unpinned = compileNarrativeDirectorRequest(state, { generation: 5, allowFree: false });
    expect(unpinned!.arcId).toBe(first.id);
    // With a pin, the requested Arc wins even though it expires later.
    const pinned = compileNarrativeDirectorRequest(state, { generation: 6, allowFree: false, pinArcId: second.id });
    expect(pinned!.arcId).toBe(second.id);
    // Pinning to a missing or non-active Arc refuses instead of inventing.
    expect(compileNarrativeDirectorRequest(state, { generation: 7, allowFree: false, pinArcId: "arc:missing" })).toBeNull();
    second.status = "abandoned";
    expect(compileNarrativeDirectorRequest(state, { generation: 8, allowFree: false, pinArcId: second.id })).toBeNull();
  });

  it("refuses a pinned automatic pass when the foreground budget is spent", () => {
    const state = spentDay();
    state.storyArcs = [createFreeStoryArcFixture(state, [0, 1])!];
    expect(compileNarrativeDirectorRequest(state, {
      generation: 9,
      allowFree: false,
      frequency: "sparse",
      manual: false,
      pinArcId: state.storyArcs[0]!.id,
    })).toBeNull();
  });

  it("round-trips the flag through the situation menu that carries it", () => {
    const session = {
      version: 1 as const,
      id: "situation:8:hash",
      createdAtTick: DAY * 1440 + MINUTE,
      dayIndex: DAY,
      contextHash: "hash",
      manual: true,
      replacePending: true,
      situations: [1, 2].map((index) => ({
        id: `situation-${index}`,
        premise: "境内今晚安静得反常。",
        characters: [{ characterId: 1, wants: "想弄清楚风声的来源" }],
        tension: "她怀疑有人动过祭具。",
        meetingPoint: "去境内就能看到她四处查看。",
        participantIds: [0, 1],
        locationIds: ["神社:境内"],
      })),
    };
    expect(normalizeNarrativeSituationSession(session)?.manual).toBe(true);
    expect(normalizeNarrativeSituationSession({ ...session, manual: "yes" })).toBeNull();
  });
});
