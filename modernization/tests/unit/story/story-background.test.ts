import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import {
  acceptNarrativeSituationChoice, compileNarrativeDirectorRequest, compileNarrativeContinuationRequest,
  computeStoryArcHash, createFreeStoryArcFixture, isStoryBackgroundV1, normalizeStoryArcs,
  type NarrativeSituationOptionV1, type StoryGraphProposalV2,
  selectNarrativeParticipants, unavailableNarrativeIntentCharacters,
  compileRuntimeCapabilityOptions, createWeatherArcFixture, scheduleNarrativeSituations,
  closeUnavailableStoryArcs, advanceStoryProgram, compileStoryGraphProposalV2,
  recordStoryPlayerInteraction, recordStoryExpressionReceipt,
} from "../../../runtime/story/index.js";

function world(): GameState {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.settings.masterEnabled = true;
  agentRuntime.activeRoster = [1];
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 8 * 1440 + 600, dayIndex: 8, hourOfDay: 10, season: 2, date: 8 },
    master: { charaNum: 0, location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社:境内", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], acceptedExperiences: [], narrativeEvents: [], storyArcs: [],
    agentRuntime, readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}
const situation: NarrativeSituationOptionV1 = {
  id: "walk", premise: "灵梦想与人聊聊境内新开的花", characters: [{ characterId: 1, wants: "一起散步看看花" }],
  tension: "她还惦记着未做完的打扫", meetingPoint: "到境内可以回应她的邀请", participantIds: [0, 1], locationIds: ["神社:境内"],
};
function graph(contextHash: string): StoryGraphProposalV2 {
  return { version: 2, proposalId: "background-test", title: "花间小谈", contextHash,
    participantIds: [0, 1], locationIds: situation.locationIds, factIds: [], startNodeId: "talk",
    nodes: [
      { id: "talk", kind: "expression", actorId: 1, objective: "提出观花邀请", fallbackText: "要不要一起看看花？", nextNodeId: "choice" },
      { id: "choice", kind: "player-choice", question: "如何回应？", options: [
        { id: "ask", label: "问问是哪种花", nextNodeId: "ask-end" },
        { id: "later", label: "以后再谈", nextNodeId: "later-end" },
      ] },
      { id: "ask-end", kind: "end", outcomeId: "asked", summary: "交流转向花的来历", continues: true },
      { id: "later-end", kind: "end", outcomeId: "deferred", summary: "观花邀请暂缓", continues: true },
    ] };
}
function accept(state: GameState, playerIntent?: string) {
  const request = compileNarrativeDirectorRequest(state, { generation: 1, allowFree: true, manual: !!playerIntent, playerIntent, chosenSituation: situation })!;
  expect(request).not.toBeNull();
  const accepted = acceptNarrativeSituationChoice(request, situation, graph(request.context.snapshot.contextHash));
  expect(accepted.accepted).toBe(true);
  return { request, state: accepted.state, event: accepted.event! };
}

describe("stable StoryArc background", () => {
  it("keeps weather-only grants out of free stories and retains them for weather Arcs", () => {
    const input = world();
    const arc = createFreeStoryArcFixture(input, [0, 1])!;
    input.storyArcs = [arc];
    const free = compileRuntimeCapabilityOptions(input, [0, 1], { arcId: arc.id });
    expect(free.some(cap => ["record-clue", "set-arc-variable", "reward-bundle", "relationship-event"].includes(cap.kind))).toBe(false);
    expect(free.map(cap => cap.label).join(" ")).not.toContain("调查");
    expect(free.find(cap => cap.kind === "schedule-next-window")).toMatchObject({ locationId: input.master.location });
    expect(free.find(cap => cap.kind === "open-interaction-window")).toMatchObject({ directive: { beatId: "story-interaction:phase:1" } });
    const weather = createWeatherArcFixture(input, true, [0, 1])!;
    input.storyArcs = [weather];
    const grants = compileRuntimeCapabilityOptions(input, [0, 1], { arcId: weather.id, includeWeatherLocations: true });
    expect(grants.some(cap => cap.id === "clue:shrine-trace")).toBe(true);
    expect(grants.some(cap => cap.id === "reward:weather-investigation")).toBe(true);
  });

  it("uses the chosen cast and scene when recompiling rather than drawing a new cast", () => {
    const input = world();
    input.charas[2] = { ...structuredClone(input.charas[1]!), charaNum: 2, callName: "小伞" };
    input.agentRuntime!.activeRoster = [1, 2];
    const chosen = { ...situation, participantIds: [0, 2], characters: [{ characterId: 2, wants: "继续谈出发计划" }], locationIds: ["神社:庭"] };
    const request = compileNarrativeDirectorRequest(input, { generation: 1, manual: true, playerIntent: "继续商量出发计划", chosenSituation: chosen })!;
    expect(request.context.snapshot.characters.map(character => character.id)).toEqual([0, 2]);
    expect(request.workingState.storyArcs![0]!.participantRoles.map(role => role.characterId)).toEqual([0, 2]);
    expect(request.context.capabilities.find(cap => cap.kind === "schedule-next-window")).toMatchObject({ locationId: "神社:庭" });
    input.agentRuntime!.activeRoster = [1];
    expect(compileNarrativeDirectorRequest(input, { generation: 2, manual: true, playerIntent: "继续商量出发计划", chosenSituation: chosen })?.context.snapshot.characters.map(character => character.id)).toEqual([0, 2]);
    delete input.charas[2];
    expect(compileNarrativeDirectorRequest(input, { generation: 3, manual: true, chosenSituation: chosen })).toBeNull();
  });

  it("publishes no draft Arc with a menu and pins every existing Arc even without a promised window", () => {
    const input = world();
    const fresh = compileNarrativeDirectorRequest(input, { generation: 1, allowFree: true })!;
    const second = { ...situation, id: "other" };
    expect(scheduleNarrativeSituations(fresh, [situation, second]).state.storyArcs).toEqual([]);
    const arc = createFreeStoryArcFixture(input, [0, 1])!;
    arc.background = { version: 1, source: "player", text: "只续这条故事", createdAtTick: input.time.tickValue };
    input.storyArcs = [arc];
    const request = compileNarrativeDirectorRequest(input, { generation: 2, allowFree: true })!;
    const published = scheduleNarrativeSituations(request, [situation, second]).state;
    expect(published.narrativeSituationSession!.arcId).toBe(arc.id);
    const competitor = { ...structuredClone(arc), id: "earlier-deadline", deadlineTick: arc.deadlineTick - 60 };
    published.storyArcs!.push(competitor);
    const stageB = compileNarrativeDirectorRequest(published, { generation: 3, allowFree: true,
      pinArcId: published.narrativeSituationSession!.arcId, chosenSituation: situation })!;
    expect(stageB.arcId).toBe(arc.id);
    expect(stageB.context.storyArcId).toBe(arc.id);
  });

  it("archives chosen option meaning and actual presentation and sends the player's words into continuation", () => {
    const input = world();
    const arc = createFreeStoryArcFixture(input, [0, 1])!;
    input.storyArcs = [arc];
    const first = compileNarrativeDirectorRequest(input, { generation: 1, allowFree: true, pinArcId: arc.id })!;
    const proposal = graph(first.context.snapshot.contextHash);
    const compiled = compileStoryGraphProposalV2(proposal, first.context, { createdAtTick: input.time.tickValue, arcId: arc.id });
    expect(compiled.accepted).toBe(true);
    if (!compiled.accepted) return;
    input.storyProgram = compiled.program;
    const start = advanceStoryProgram(input);
    const receipt = { programId: start.state.storyProgram!.id, contextHash: start.state.storyProgram!.contextHash,
      beatId: "talk", fallbackText: "要不要一起看看花？" };
    expect(recordStoryExpressionReceipt(start.state, receipt, ["先别急着答应，我们可以明天再谈。"])).toBe(true);
    const chosen = advanceStoryProgram(start.state, "later").state;
    const program = chosen.storyProgram!;
    expect(program.version).toBe(2);
    if (program.version !== 2) return;
    expect(program.rounds![0]!.selectedChoices).toEqual({ choice: "later" });
    expect(program.rounds![0]!.narration.join(" ")).toContain("以后再谈");
    expect(program.rounds![0]!.narration.join(" ")).toContain("先别急着答应");
    expect(recordStoryPlayerInteraction(chosen, { id: "player-reply", targetId: 1, commandNo: 19986,
      summary: "我想先去看看那个地方，不要再绕回神社争吵。" })).toBe(true);
    const next = compileNarrativeContinuationRequest(chosen, { generation: 2 })!;
    expect(next.context.snapshot.storyContinuation!.playerInteraction!.summary).toContain("不要再绕回神社争吵");
    expect(next.context.snapshot.storyContinuation!.recentRounds[0]!.narration.join(" ")).toContain("以后再谈");
    const saved = { ...chosen, schemaVersion: 39 };
    delete (saved.storyProgram as typeof program).continuationEvidence!.summary;
    const loaded = migrateGameState(JSON.parse(JSON.stringify(saved)), world()).state!;
    expect(loaded.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(loaded.storyProgram!.version).toBe(2);
    expect((loaded.storyProgram as typeof program).continuationEvidence!.summary).toBeUndefined();
  });

  it("keeps provider failure bookkeeping local to the Arc that was requested", () => {
    const input = world();
    const arc = createFreeStoryArcFixture(input, [0, 1])!;
    const other = { ...structuredClone(arc), id: "other-line", providerFailureDays: 2 };
    input.storyArcs = [arc, other];
    const failed = closeUnavailableStoryArcs(input, false, arc.id);
    expect(failed.storyArcs![0]!.providerFailureDays).toBe(1);
    expect(failed.storyArcs![1]!.providerFailureDays).toBe(2);
    const recovered = closeUnavailableStoryArcs(failed, true, arc.id);
    expect(recovered.storyArcs![1]!.providerFailureDays).toBe(2);
  });
  it.each([7, 8])("keeps a manual premise free of automatic weather and festival templates on date %s", date => {
    const input = world();
    input.time.date = date;
    const intent = "灵梦与小伞争执之后，继续小伞陪同主角商量去无缘塚的互动，不调查天气";
    const request = compileNarrativeDirectorRequest(input, { generation: 1, manual: true, playerIntent: intent, forceWeather: true })!;
    expect(request.anchor).toBe("free");
    const arc = request.workingState.storyArcs!.find(entry => entry.id === request.arcId)!;
    expect(arc.templateId).toBe("free-story");
    expect(arc.background!.text).toBe(intent);
    expect(arc.unresolvedThreads.join(" ")).not.toContain("异常天气");
    expect(arc.participantRoles.every(entry => entry.roleId !== "player-investigator")).toBe(true);
    expect(input.storyArcs).toEqual([]);
    const automatic = compileNarrativeDirectorRequest(input, { generation: 2, allowFree: false, forceWeather: true })!;
    expect(automatic.anchor).toBe("free");
    expect(automatic.workingState.storyArcs![0]!.goals).toEqual([]);
    expect(automatic.workingState.storyArcs![0]!.unresolvedThreads).toEqual([]);
    expect(automatic.workingState.storyArcs![0]!.title).toBe("待命名故事");
  });

  it("keeps explicitly named world characters even outside the L2 roster without adding unrelated NPCs", () => {
    const input = world();
    input.charas[2] = { charaNum: 2, callName: "小伞", location: input.master.location, state: emptyCharaSlotState() };
    input.charas[3] = { charaNum: 3, callName: "针妙丸", location: input.master.location, state: emptyCharaSlotState() };
    input.agentRuntime!.activeRoster = [1, 3];
    const intent = "灵梦与小伞争执之后，继续小伞陪同主角出发的互动";
    expect(selectNarrativeParticipants(input, intent)).toEqual([0, 1, 2]);
    expect(unavailableNarrativeIntentCharacters(input, intent)).toEqual([]);
    const request = compileNarrativeDirectorRequest(input, { generation: 1, manual: true, playerIntent: intent })!;
    expect(request.context.unavailableIntentCharacterNames).toEqual([]);
    input.agentRuntime!.activeRoster.push(2);
    expect(selectNarrativeParticipants(input, intent)).toEqual([0, 1, 2]);
    expect(unavailableNarrativeIntentCharacters(input, intent)).toEqual([]);
  });
  it("binds all 10000 characters of manual input and retains them in JSON saves and continuation snapshots", () => {
    const input = "星".repeat(9_988) + "末尾约定：留给玩家选择。";
    expect(input).toHaveLength(10_000);
    const { state, request, event } = accept(world(), input);
    const background = state.storyArcs![0]!.background!;
    expect(background).toMatchObject({ source: "player", text: input });
    expect(background.text.length).toBeGreaterThan(240);
    expect(request.context.storyArcId).toBe(event.arcId);
    expect(request.context.snapshot.activeArcs[0]!.background).toEqual(background);
    expect(normalizeStoryArcs(JSON.parse(JSON.stringify(state.storyArcs)), [])[0]!.background).toEqual(background);
    state.storyProgram = structuredClone(event.program);
    state.storyProgram.status = "awaiting-player";
    const continued = compileNarrativeContinuationRequest(state, { generation: 2 })!;
    expect(continued.context.storyArcId).toBe(event.arcId);
    expect(continued.context.snapshot.activeArcs[0]!.background).toEqual(background);
  });

  it.each([7, 8])("creates a stable generated background and Arc for new automatic stories on date %s", date => {
    const input = world();
    input.time.date = date;
    const { state, event } = accept(input);
    const arc = state.storyArcs![0]!;
    expect(event.arcId).toBe(arc.id);
    expect(arc.background).toMatchObject({ source: "generated" });
    expect(arc.background!.text).toContain(situation.premise);
    expect(arc.background!.text).toContain(situation.characters[0]!.wants);
    expect(arc.background!.text).toContain(situation.tension);
    expect(input.storyArcs).toEqual([]);
  });

  it("preserves the background when an automatic missed-window handoff supplies a different intent", () => {
    const { state, event } = accept(world(), "一定保留花与约定，询问之后再让玩家选择");
    const arc = state.storyArcs![0]!;
    const original = structuredClone(arc.background);
    state.narrativeEvents![0]!.status = "missed";
    state.narrativeEvents![0]!.program.status = "aborted";
    const next = compileNarrativeDirectorRequest(state, { generation: 2, allowFree: true, pinArcId: arc.id,
      chosenSituation: { ...situation, premise: "一次新的互动机会" }, playerIntent: "现在去兑现后台窗口" })!;
    expect(next.workingState.storyArcs![0]!.background).toEqual(original);
    expect(next.context.snapshot.activeArcs[0]!.background).toEqual(original);
    const changed = structuredClone(arc);
    changed.background!.text = "其他背景";
    expect(computeStoryArcHash(changed)).not.toBe(computeStoryArcHash(arc));
  });

  it("migrates a v38 Arc from available records without fabricating a lost full player premise", () => {
    const old = world();
    old.schemaVersion = 38;
    const arc = createFreeStoryArcFixture(old, [0, 1])!;
    arc.goals = ["旧档保留下来的短摘要"];
    old.storyArcs = [arc];
    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), world()).state!;
    expect(migrated.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.storyArcs![0]!.background).toMatchObject({ source: "legacy" });
    expect(migrated.storyArcs![0]!.background!.text).toContain(arc.goals[0]);
    expect(migrated.acceptedExperiences).toEqual(old.acceptedExperiences);
    const reloaded = migrateGameState(JSON.parse(JSON.stringify(migrated)), world()).state!;
    expect(reloaded.storyArcs![0]!.background).toEqual(migrated.storyArcs![0]!.background);
  });

  it("rejects unknown fields, invalid provenance and over-limit backgrounds without discarding the Arc", () => {
    const { state } = accept(world(), "保留背景");
    const background = state.storyArcs![0]!.background!;
    for (const invalid of [{ ...background, effect: "write state" }, { ...background, source: "world-fact" }, { ...background, text: "星".repeat(10001) }]) {
      expect(isStoryBackgroundV1(invalid)).toBe(false);
      const warnings: string[] = [];
      const result = normalizeStoryArcs([{ ...state.storyArcs![0], background: invalid }], warnings);
      expect(result).toHaveLength(1);
      expect(result[0]!.background).toBeUndefined();
      expect(warnings).toContain("discarded invalid story arc background");
    }
  });
});
