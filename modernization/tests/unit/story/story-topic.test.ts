import { describe, expect, it } from "vitest";
import { acceptExperience } from "../../../runtime/experience.js";
import {
  createWeatherArcFixture,
  refreshNarrativeEvents,
  scheduleWeatherArcPhaseFixture,
  selectNarrativeTopic,
} from "../../../runtime/index.js";
import { GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

// A (1) and B (2) share one world with the protagonist (0). C (3) is present
// but never a party to anything, so it stands in for "must not know".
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

function storyBeat(id: string, participantIds: number[], atTick: number, summary: string) {
  return {
    id,
    schemaVersion: 1 as const,
    factClass: "story-runtime" as const,
    kind: "story-beat" as const,
    startTick: atTick,
    endTick: atTick,
    actorIds: [...participantIds],
    participantIds: [...participantIds],
    locationIds: ["神社:境内"],
    visibility: { participantIds: [...participantIds], witnessIds: [], public: false },
    sourceIds: [`relay:${id}`],
    contextHash: "topic",
    payload: { summary, programId: id, beatId: `${id}:beat`, outcomeId: `${id}:outcome` },
  };
}

/** Put a real accepted event in front of chara 1 while chara 3 stays a stranger. */
function withReadyEvent(): GameState {
  const state = world();
  const arc = createWeatherArcFixture(state, true, [0, 1])!;
  state.storyArcs = [arc];
  const scheduled = scheduleWeatherArcPhaseFixture(state, arc.id);
  expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
  const ready = refreshNarrativeEvents(scheduled.state, "clock-window");
  expect(ready.narrativeEvents?.[0]?.status).toBe("ready");
  return ready;
}

describe("L1 narrative topic selection", () => {
  it("offers a pending story only to the characters who are in it", () => {
    const state = withReadyEvent();
    const eventId = state.narrativeEvents![0]!.id;

    expect(selectNarrativeTopic(state, 1)).toMatchObject({ sourceId: eventId, source: "ready-event" });
    expect(selectNarrativeTopic(state, 1)!.topic.length).toBeGreaterThan(0);
    // 萃香 is on scene but not a participant: nothing to raise, and nothing leaked.
    expect(selectNarrativeTopic(state, 3)).toBeNull();
    // The protagonist is not a character with a voice of their own.
    expect(selectNarrativeTopic(state, 0)).toBeNull();
  });

  it("lets a character raise a beat they witnessed and nobody else", () => {
    const state = world();
    const accepted = acceptExperience(state.acceptedExperiences ?? [], storyBeat("exp:secret", [1, 2], 1440, "阿求的筹备方案另有隐情。"));
    expect(accepted.accepted).toBe(true);
    state.acceptedExperiences = accepted.experiences;

    expect(selectNarrativeTopic(state, 1)).toMatchObject({
      sourceId: "exp:secret", source: "known-experience", topic: "阿求的筹备方案另有隐情。",
      canReveal: ["exp:secret"], mustNotClaim: [],
    });
    expect(selectNarrativeTopic(state, 2)).toMatchObject({ sourceId: "exp:secret" });
    expect(selectNarrativeTopic(state, 3)).toBeNull();
  });

  it("stops raising a beat once it is older than the three-day window", () => {
    const state = world();
    const accepted = acceptExperience(state.acceptedExperiences ?? [], storyBeat("exp:old", [1], 1440, "很久以前发生过的事。"));
    state.acceptedExperiences = accepted.experiences;
    expect(selectNarrativeTopic(state, 1)).not.toBeNull();

    state.time = { ...state.time, tickValue: 1440 + 3 * 1440 + 1, dayIndex: 4 };
    expect(selectNarrativeTopic(state, 1)).toBeNull();
  });

  it("stays silent while an active directive already carries the beat", () => {
    const state = withReadyEvent();
    const eventId = state.narrativeEvents![0]!.id;
    expect(selectNarrativeTopic(state, 1)).not.toBeNull();

    // The active event reaches L1 through event_context, which owns the reveal
    // bounds; a second route for the same beat could contradict it.
    state.activeEventContext = {
      version: 1, eventId, beatId: `${eventId}:beat`, participantIds: [1],
      objective: "调查异常天气", actorRole: "investigator",
      visibleFactIds: [], revealableFactIds: [], forbiddenClaims: [], allowedIntentIds: [], completionFactIds: [],
      openedAtTick: state.time.tickValue, expiresAtTick: state.time.tickValue + 60,
    };
    expect(selectNarrativeTopic(state, 1)).toBeNull();
  });
});
