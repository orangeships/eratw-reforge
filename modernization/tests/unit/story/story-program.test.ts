import { describe, expect, it } from "vitest";
import {
  abortStoryProgram,
  acceptStorySelection,
  advanceStoryProgram,
  buildStoryProgram,
  compileStoryOpportunity,
  validateStoryProgram,
} from "../../../runtime/story/index.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function state(): GameState {
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 600, dayIndex: 2, hourOfDay: 10, season: 1, date: 3 },
    master: { charaNum: 0, callName: "主人公", location: "神社:居间", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:居间", state: emptyCharaSlotState() },
      2: { charaNum: 2, callName: "魔理沙", location: "森林:入口", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    acceptedExperiences: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function acceptTemplate(source: GameState, templateId: 1 | 2): void {
  const opportunity = compileStoryOpportunity(source);
  const ranking = templateId === 1 ? [1, 2] : [2, 1];
  const result = acceptStorySelection(source, opportunity, {
    setId: opportunity.setId,
    contextHash: opportunity.contextHash,
    rankedCandidateIds: ranking,
    actorIds: [1],
    locationId: source.master.location,
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.accepted).toBe(true);
}

describe("StoryProgram V1", () => {
  it.each([
    [1, "help", 10, "shared-break"],
    [2, "leave", 5, "quiet-keepsake"],
  ] as const)("runs authored template %i without AI and accepts its outcome", (templateId, choiceId, minutes, outcomeId) => {
    const s = state();
    acceptTemplate(s, templateId);

    const opening = advanceStoryProgram(s);
    expect(opening.diagnostics).toEqual([]);
    expect(opening.pendingChoice?.options).toHaveLength(2);
    expect(opening.expressionRequests).toHaveLength(1);
    expect(opening.events.some((event) => event.kind === "DIALOGUE_LINE" && event.text.length > 0)).toBe(true);
    expect(opening.state.time.tickValue).toBe(600);

    const persisted = JSON.parse(JSON.stringify(opening.state)) as GameState;
    persisted.schemaVersion = 22;
    const resumed = migrateGameState(
      persisted,
      state(),
    );
    expect(resumed.state.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(resumed.warnings).not.toContain("discarded invalid story program");
    const completed = advanceStoryProgram(resumed.state, choiceId);
    expect(completed.diagnostics).toEqual([]);
    expect(completed.state.storyProgram?.status).toBe("completed");
    expect(completed.state.time.tickValue).toBe(600 + minutes);
    expect(completed.state.storyProgram?.executedEffectIds).toHaveLength(1);
    expect(completed.state.acceptedExperiences).toHaveLength(1);
    expect(completed.state.acceptedExperiences?.[0]?.payload).toMatchObject({ outcomeId });

    const replay = advanceStoryProgram(completed.state);
    expect(replay.state.time.tickValue).toBe(600 + minutes);
    expect(replay.state.acceptedExperiences).toHaveLength(1);
    expect(replay.events).toEqual([]);
  });

  it("rejects stale selection, unknown actor/location, effect, and branch", () => {
    const s = state();
    const opportunity = compileStoryOpportunity(s);
    const stale = acceptStorySelection(s, opportunity, {
      setId: opportunity.setId,
      contextHash: "stale",
      rankedCandidateIds: [1, 2],
      actorIds: [1],
      locationId: s.master.location,
    });
    expect(stale.accepted).toBe(false);
    expect(s.storyProgram).toBeUndefined();

    const unavailable = state();
    const nextOpportunity = compileStoryOpportunity(unavailable);
    expect(acceptStorySelection(unavailable, nextOpportunity, {
      setId: nextOpportunity.setId,
      contextHash: nextOpportunity.contextHash,
      rankedCandidateIds: [1, 2],
      actorIds: [2],
      locationId: "森林:入口",
    }).accepted).toBe(false);

    const invalidEffect = buildStoryProgram(state(), 1, [1], "神社:居间", "h-valid");
    const effect = invalidEffect.beats.find((beat) => beat.kind === "runtime-effect")!;
    (effect as { handler: string }).handler = "write-flag";
    expect(validateStoryProgram(invalidEffect)).toContain("story beat time effect handler is not whitelisted");

    const invalidBranch = buildStoryProgram(state(), 1, [1], "神社:居间", "h-valid");
    const choice = invalidBranch.beats.find((beat) => beat.kind === "player-choice")!;
    choice.options[0]!.nextBeatId = "missing";
    expect(validateStoryProgram(invalidBranch)).toContain("story branch missing is unknown");
  });

  it("aborts explicitly without applying later effects", () => {
    const s = state();
    acceptTemplate(s, 1);
    const paused = advanceStoryProgram(s).state;
    paused.narrativeHooks = [{ version: 1, id: "owned", storyId: paused.storyProgram!.id, sceneId: "scene", speakerId: 1,
      revision: 1, priority: 0, objective: "等待玩家回应", guard: {}, factIds: [], status: "pending" },
      { version: 1, id: "other", storyId: "another-story", sceneId: "scene", speakerId: 1,
        revision: 1, priority: 0, objective: "另一个故事", guard: {}, factIds: [], status: "pending" }];
    const aborted = abortStoryProgram(paused);
    expect(aborted.storyProgram?.status).toBe("aborted");
    expect(aborted.narrativeHooks?.map(h => h.status)).toEqual(["cancelled", "pending"]);
    const after = advanceStoryProgram(aborted, "help");
    expect(after.state.time.tickValue).toBe(600);
    expect(after.state.acceptedExperiences).toEqual([]);
  });

  it("fails closed when a persisted program is malformed", () => {
    const s = state();
    s.storyProgram = buildStoryProgram(s, 1, [1], s.master.location, "h-valid");
    (s.storyProgram as unknown as { unexpected: boolean }).unexpected = true;
    const migrated = migrateGameState(s, state());
    expect(migrated.state.storyProgram).toBeNull();
    expect(migrated.warnings).toContain("discarded invalid story program");
  });
});
