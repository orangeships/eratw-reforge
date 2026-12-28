import { describe, expect, it } from "vitest";
import {
  activateReadyNarrativeEvent,
  refreshNarrativeEvents,
  acceptNarrativeContinuation,
  acceptNarrativeSituationChoice,
  compileNarrativeSnapshot,
  compileRuntimeCapabilityOptions,
  createFreeStoryArcFixture,
  selectNarrativeTopic,
  validateSituationProposalAgreementV2,
  type NarrativeDirectorRequestV1,
  type NarrativeSituationOptionV1,
  type StoryGraphProposalV2,
} from "../../../runtime/index.js";
import { isExperienceVisibleTo } from "../../../runtime/experience.js";
import { GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { locationToRoomId } from "../../../runtime/world/room-id-location.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

const SCENE = "神社:境内";
const ELSEWHERE = "人間之里:中央広場";

/** 阿求 (1) and 灵梦 (2) both start away from the scene, so staging is
 *  observable; 萃香 (3) is a bystander who must never learn the premise. */
function world(): GameState {
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 8 * 1440 + 10 * 60, dayIndex: 8, hourOfDay: 10, season: 1, date: 9 },
    master: { charaNum: 0, callName: "主人公", location: SCENE, state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "阿求", location: ELSEWHERE, state: emptyCharaSlotState() },
      2: { charaNum: 2, callName: "灵梦", location: ELSEWHERE, state: emptyCharaSlotState() },
      3: { charaNum: 3, callName: "萃香", location: SCENE, state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    acceptedExperiences: [],
    narrativeEvents: [],
    storyArcs: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const PARTICIPANTS = [0, 1, 2];

function situation(overrides: Partial<NarrativeSituationOptionV1> = {}): NarrativeSituationOptionV1 {
  return {
    id: "situation:boxes",
    premise: "阿求和灵梦守着一只漏出紫光的古怪木盒，谁也不肯先松手。",
    characters: [
      { characterId: 1, wants: "先查清盒里的东西是什么" },
      { characterId: 2, wants: "别让来历不明的东西留在神社" },
    ],
    tension: "一个急着开盒，一个急着封盒。",
    meetingPoint: "两人就在境内廊下争执。",
    participantIds: [...PARTICIPANTS],
    locationIds: [SCENE],
    ...overrides,
  };
}

function graphPayload(contextHash: string, overrides: Partial<StoryGraphProposalV2> = {}): StoryGraphProposalV2 {
  return {
    version: 2,
    proposalId: "proposal:boxes",
    title: "古怪木盒与后山紫光",
    contextHash,
    participantIds: [...PARTICIPANTS],
    locationIds: [SCENE],
    factIds: [],
    startNodeId: "n1",
    nodes: [
      { id: "n1", kind: "narration", text: "木盒在廊下嗡嗡作响。", nextNodeId: "n2" },
      { id: "n2", kind: "expression", actorId: 1, objective: "说出盒子刚才动了", fallbackText: "……你听见了吗？", nextNodeId: "n3" },
      { id: "n3", kind: "player-choice", question: "要插手吗？", options: [
        { id: "a", label: "上前看一眼", nextNodeId: "n4" },
        { id: "b", label: "先退开", nextNodeId: "n5" },
      ] },
      { id: "n4", kind: "narration", text: "紫光从缝里漏出来。", nextNodeId: "n6" },
      { id: "n5", kind: "narration", text: "你退到柱子后面。", nextNodeId: "n6" },
      { id: "n6", kind: "end", outcomeId: "boxes-opened", summary: "木盒的来历留待下一轮。", continues: true },
    ] as never,
    ...overrides,
  };
}

function request(state: GameState, arcId?: string): NarrativeDirectorRequestV1 {
  const capabilities = compileRuntimeCapabilityOptions(state, PARTICIPANTS);
  return {
    version: 1,
    owner: "narrative",
    requestId: "narrative:1:8",
    dayIndex: state.time.dayIndex,
    generation: 1,
    anchor: "free",
    phaseGoal: "写一个短事件。",
    windowStartTick: state.time.tickValue + 30,
    windowEndTick: state.time.tickValue + 6 * 60,
    context: compileNarrativeSnapshot(state, capabilities, PARTICIPANTS),
    workingState: state,
    ...(arcId ? { arcId } : {}),
  };
}

function begin(result: ReturnType<typeof acceptNarrativeSituationChoice>) {
  expect(result.accepted, result.diagnostics.join("; ")).toBe(true);
  expect(result.state.charas[1]!.location).toBe(ELSEWHERE);
  expect(result.state.acceptedExperiences?.filter(entry => entry.kind === "story-beat")).toHaveLength(0);
  result.state.time.tickValue = result.state.narrativeEvents![0]!.windowStartTick;
  return activateReadyNarrativeEvent(refreshNarrativeEvents(result.state, "clock-window"));
}

describe("L3 staging — the chosen situation owns the cast and the scene", () => {
  it("waits for a sleeping cast member without moving anyone or inventing facts", () => {
    const state = world();
    state.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const req = request(state);
    const result = acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash));
    result.state.time.tickValue = req.windowStartTick;
    const waiting = refreshNarrativeEvents(result.state, "clock-window");
    expect(waiting.narrativeEvents![0]!.status).toBe("scheduled");
    expect(waiting.charas[1]!.location).toBe(ELSEWHERE);
    expect(waiting.charas[2]!.location).toBe(ELSEWHERE);
    expect(waiting.charas[2]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    expect(waiting.acceptedExperiences).toEqual([]);
    // A stale UI/save claiming ready cannot bypass the activation guard.
    waiting.narrativeEvents![0]!.status = "ready";
    const blocked = activateReadyNarrativeEvent(waiting);
    expect(blocked.accepted).toBe(false);
    expect(blocked.diagnostics.join()).toContain("睡眠");
    expect(blocked.state.charas[1]!.location).toBe(ELSEWHERE);
    // Simulate the ordinary scheduler waking her; L3 does not do it.
    blocked.state.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const started = activateReadyNarrativeEvent(refreshNarrativeEvents(blocked.state, "clock-window"));
    expect(started.accepted).toBe(true);
    expect(started.state.charas[2]!.location).toBe(SCENE);
    expect(started.state.acceptedExperiences).toHaveLength(1);
    expect(activateReadyNarrativeEvent(JSON.parse(JSON.stringify(started.state))).accepted).toBe(false);
  });

  it("allows an on-site worker to participate without ending their shift", () => {
    const state = world();
    state.charas[2]!.location = SCENE;
    state.workRuntime = { entries: [{ charaNum: 2, status: "active" }] } as GameState["workRuntime"];
    const req = request(state);
    const result = acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash));
    result.state.time.tickValue = req.windowStartTick;
    const waiting = refreshNarrativeEvents(result.state, "clock-window");
    expect(waiting.narrativeEvents![0]!.status).toBe("ready");
    expect(waiting.workRuntime!.entries[0]!.status).toBe("active");
    expect(waiting.charas[1]!.location).toBe(ELSEWHERE);
    const started = activateReadyNarrativeEvent(waiting);
    expect(started.accepted).toBe(true);
    expect(started.state.workRuntime!.entries[0]!.status).toBe("active");
  });

  it("moves every NPC participant into the scene and leaves the protagonist put", () => {
    const state = world();
    const req = request(state);
    const accepted = begin(acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash)));

    expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
    const event = accepted.event!;
    // The programme and the event agree on exactly one room.
    expect(event.locationIds).toEqual([SCENE]);
    expect(event.program.locationIds).toEqual([SCENE]);
    expect(event.status).toBe("active");
    // Both NPCs really moved, and both position tracks follow.
    for (const id of [1, 2]) {
      expect(accepted.state.charas[id]!.location).toBe(SCENE);
      expect(accepted.state.charas[id]!.state.CFLAG[CFLAG_ID.現在位置]).toBe(locationToRoomId(SCENE));
    }
    // 萃香 was never cast, and the protagonist never moves.
    expect(accepted.state.charas[3]!.location).toBe(SCENE);
    expect(accepted.state.master.location).toBe(SCENE);
  });

  it("refuses a graph whose cast or scene drifted from the chosen situation", () => {
    const state = world();
    const req = request(state);
    const castDrift = graphPayload(req.context.snapshot.contextHash, { participantIds: [0, 1, 3] });
    const rejected = acceptNarrativeSituationChoice(req, situation(), castDrift);
    expect(rejected.accepted).toBe(false);
    expect(rejected.diagnostics).toContain("story cast drifted from the chosen situation");
    // Nothing moved: a refused generation must not leave the world half-staged.
    expect(rejected.state.charas[1]!.location).toBe(ELSEWHERE);

    const sceneDrift = graphPayload(req.context.snapshot.contextHash, { locationIds: [ELSEWHERE] });
    expect(acceptNarrativeSituationChoice(req, situation(), sceneDrift).diagnostics)
      .toContain("story scene drifted from the chosen situation");
  });

  it("agrees only on the scene's first location, not merely on overlap", () => {
    const chosen = situation();
    expect(validateSituationProposalAgreementV2(graphPayload("h", { locationIds: [SCENE, ELSEWHERE] }), chosen)).toEqual([]);
    // Same set of rooms, wrong one first: the staged room would be wrong.
    expect(validateSituationProposalAgreementV2(graphPayload("h", { locationIds: [ELSEWHERE, SCENE] }), chosen))
      .toEqual(["story scene drifted from the chosen situation"]);
  });

  it("records the opening as a beat the cast holds and a bystander does not", () => {
    const state = world();
    const req = request(state);
    const accepted = begin(acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash), "moderate", {
      introText: "阿求半跪在廊下，指尖抵着盒盖；灵梦横过御币挡在她手前。「先别动。」",
      objectiveText: "两人还在僵持，你可以随时介入。",
      startCommandLabel: "走近廊下",
    }));
    expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
    const beats = (accepted.state.acceptedExperiences ?? []).filter((entry) => entry.kind === "story-beat");
    expect(beats).toHaveLength(1);
    const beat = beats[0]!;
    expect(beat.payload).toMatchObject({ programId: accepted.event!.program.id, beatId: "opening", outcomeId: "opening" });
    expect(beat.locationIds).toEqual([SCENE]);
    expect(beat.startTick).toBe(beat.endTick);
    // The player was told this the moment the story opened, so the cast can
    // raise it immediately — with no need for the event to be `ready` first.
    expect(isExperienceVisibleTo(beat, 1)).toBe(true);
    expect(isExperienceVisibleTo(beat, 2)).toBe(true);
    expect(isExperienceVisibleTo(beat, 3)).toBe(false);
    expect(selectNarrativeTopic(accepted.state, 1)).toMatchObject({ source: "known-experience" });
    expect(selectNarrativeTopic(accepted.state, 3)).toBeNull();
  });

  it("does not duplicate the opening beat when the same story is accepted again", () => {
    const state = world();
    const req = request(state);
    const first = begin(acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash)));
    expect(first.accepted).toBe(true);
    // A save round-trip reproduces the same program id, so the second write
    // must be a silent no-op rather than a rejection that kills the story.
    const second = acceptNarrativeSituationChoice(
      { ...req, workingState: first.state },
      situation(),
      graphPayload(req.context.snapshot.contextHash),
    );
    const beats = (second.state.acceptedExperiences ?? []).filter((entry) => entry.kind === "story-beat");
    expect(beats).toHaveLength(1);
  });

  it("leaves the opening in the Arc's own record so a later day can read it", () => {
    const state = world();
    const arc = createFreeStoryArcFixture(state, PARTICIPANTS)!;
    state.storyArcs = [arc];
    const req = request(state, arc.id);
    const accepted = begin(acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash), "moderate", {
      introText: "木盒在廊下响了一声。",
      objectiveText: "还没人动。",
      startCommandLabel: "走近",
    }));
    expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
    expect(accepted.state.storyArcs![0]!.maintenance!.recentScenes).toEqual([
      expect.objectContaining({ programId: accepted.event!.program.id, outcomeId: "opening" }),
    ]);
  });
});

describe("L3 continuation — the next round stays where the cast was staged", () => {
  /** A parked first round, plus a continuation graph for the caller to adjust. */
  function parked(overrides: Partial<StoryGraphProposalV2> = {}) {
    const state = world();
    const req = request(state);
    const accepted = begin(acceptNarrativeSituationChoice(req, situation(), graphPayload(req.context.snapshot.contextHash)));
    expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
    const event = accepted.event!;
    const stateWithProgram = {
      ...accepted.state,
      storyProgram: { ...event.program, status: "awaiting-player" as const, startNodeId: "", cursorNodeId: null,
        nodes: [], executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [],
        roundIndex: 1, rounds: [{ index: 1, outcomeId: "round-1", summary: "第一轮结束。", resolvedAtTick: state.time.tickValue, nodeIds: [], narration: [] }] },
    };
    const continuation: StoryGraphProposalV2 = {
      version: 2,
      proposalId: "proposal:boxes:round-2",
      title: "第二轮",
      contextHash: req.context.snapshot.contextHash,
      participantIds: [...PARTICIPANTS],
      locationIds: [SCENE],
      factIds: [],
      startNodeId: "open",
      nodes: [
        { id: "open", kind: "narration", text: "木盒又响了一声。", nextNodeId: "bye" },
        { id: "bye", kind: "end", outcomeId: "round-2", summary: "第二轮结束。", continues: true },
      ] as never,
      ...overrides,
    };
    return { state: stateWithProgram, req, event, continuation };
  }

  it("accepts a continuation in the story's own scene and carries the window forward", () => {
    const { state, req, event, continuation } = parked();
    const nextWindow = { windowStartTick: req.windowStartTick + 60, windowEndTick: req.windowEndTick + 60 };
    const accepted = acceptNarrativeContinuation(
      { ...req, workingState: state, ...nextWindow },
      continuation,
      state,
    );
    expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
    // The event is what holds the cast at the scene, so the new round must move
    // its window — otherwise the hold lapses mid-story and they wander off.
    const carried = accepted.state.narrativeEvents!.find((entry) => entry.id === event.id)!;
    expect(carried.windowStartTick).toBe(nextWindow.windowStartTick);
    expect(carried.windowEndTick).toBe(nextWindow.windowEndTick);
    // And the cast is where they were staged, so the second act is true too.
    expect(accepted.state.charas[1]!.location).toBe(SCENE);
    expect(accepted.state.storyProgram!.locationIds).toEqual([SCENE]);
  });

  it("refuses a continuation that moves the story somewhere else", () => {
    const { state, req, continuation } = parked({ locationIds: [ELSEWHERE] });
    const rejected = acceptNarrativeContinuation({ ...req, workingState: state }, continuation, state);
    expect(rejected.accepted).toBe(false);
    expect(rejected.diagnostics).toContain("continuation changed the accepted scene");
    // Nothing moved: a refused round leaves the world exactly as it was.
    expect(rejected.state.charas[1]!.location).toBe(SCENE);
  });
});
