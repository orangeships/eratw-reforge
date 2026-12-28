import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { createFreeStoryArcFixture } from "../../../runtime/story/fixtures-v2.js";
import { compileNarrativeArcEvolutionRequest, applyNarrativeArcEvolution, selectDueNarrativeArc, selectServableInteractionWindowArc } from "../../../runtime/story/background-evolution.js";
import { compileNarrativeSnapshot, compileRuntimeCapabilityOptions } from "../../../runtime/story/snapshot.js";
import { compileStoryGraphProposalV2 } from "../../../runtime/story/compiler.js";
import { advanceStoryProgram } from "../../../runtime/story/executor.js";
import { activateReadyNarrativeEvent, refreshNarrativeEvents, scheduleNarrativeEvent } from "../../../runtime/story/lifecycle.js";
import { compileNarrativeDirectorRequest } from "../../../runtime/story/director.js";
import { validateStoryArcInstanceV1, normalizeStoryArcs } from "../../../runtime/story/persistence.js";
import { isAcceptedExperience } from "../../../runtime/experience.js";
import { recordStoryInteraction, storyInteractionGrants, storyInteractionContext, compileStoryInteractionRequest,
  isStoryInteractionState, reserveStoryInteractionAssessment, validateStoryInteractionUpdate } from "../../../runtime/story/interaction-progress.js";
import { recordStoryWorldChanges } from "../../../runtime/story/interaction-progress.js";
import { recordPlayerStoryChoice } from "../../../runtime/story/interaction-progress.js";
import type { NarrativeArcEvolutionProposalV1, StoryInteractionUpdateV1 } from "../../../runtime/story/index.js";

function world() {
  const s = buildEmptyGameState();
  s.schemaVersion = GAME_STATE_SCHEMA_VERSION;
  s.time = { tickValue: 46500, dayIndex: 32, hourOfDay: 7 };
  s.master.location = "神社:倉庫";
  for (const [id, name] of [[10, "萃香"], [71, "针妙丸"]] as const) {
    s.charas[id] = { charaNum: id, callName: name, location: s.master.location, state: emptyCharaSlotState() };
  }
  const arc = createFreeStoryArcFixture(s, [0, 10, 71])!;
  arc.title = "草席下的领地之争";
  s.storyArcs = [arc];
  return s;
}

describe("selected L1 contributions", () => {
  it("marks only the chosen current Arc for assessment and survives serialization", () => {
    const state = world();
    const other = structuredClone(state.storyArcs![0]!);
    other.id += ":other";
    state.storyArcs!.push(other);
    const before = JSON.stringify({ time: state.time, master: state.master, charas: state.charas, money: state.money });
    const grant = storyInteractionGrants(state, 71)[0]!;
    const input = { id: "chosen:1", sessionId: "talk:1", speakerId: 71,
      label: "蹲在草席旁，请她先指给你看最在意的那处破损。", lines: [{ text: "针妙丸指着那根散开的草绳。" }], grant };
    expect(recordPlayerStoryChoice(state, input)).toBe(true);
    expect(state.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    expect(state.storyArcs![1]!.maintenance?.interaction).toBeUndefined();
    expect(JSON.stringify(compileStoryInteractionRequest(state, state.storyArcs![0]!))).toContain(input.label);
    expect(JSON.stringify({ time: state.time, master: state.master, charas: state.charas, money: state.money })).toBe(before);
    const saved = JSON.parse(JSON.stringify(state));
    expect(normalizeStoryArcs(saved.storyArcs)).toEqual(state.storyArcs);
    expect(isAcceptedExperience(saved.acceptedExperiences[0])).toBe(true);
    expect(recordPlayerStoryChoice(state, input)).toBe(false);
  });

  it.each(["stale", "sleep", "away", "paused", "expired"] as const)("rejects a %s menu without producing evidence", reason => {
    const state = world();
    const grant = storyInteractionGrants(state, 71)[0]!;
    if (reason === "stale") grant.revision++;
    if (reason === "sleep") state.charas[71]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    if (reason === "away") state.charas[71]!.location = "神社:居間";
    if (reason === "paused") state.storyArcs![0]!.status = "paused";
    if (reason === "expired") state.time.tickValue = state.storyArcs![0]!.deadlineTick + 1;
    const before = JSON.stringify(state);
    expect(recordPlayerStoryChoice(state, { id: "pick", sessionId: "talk", speakerId: 71,
      label: "先问她最想修哪一处。", lines: [{ text: "她指着席角。" }], grant })).toBe(false);
    expect(JSON.stringify(state)).toBe(before);
  });
});
function speak(s: ReturnType<typeof world>, id = "reply-1", speakerId = 71, signal = true) {
  const grants = storyInteractionGrants(s, speakerId);
  return recordStoryInteraction(s, { id, sessionId: `session:${id}`, speakerId, commandNo: 19986,
    playerText: "她已经出去了，需要我帮忙吗？", lines: [{ text: "她知难而退了！你帮我把杂物收拾一下。" }], grants,
    signals: signal ? [{ ...grants[0], kind: "request", summary: "针妙丸要求玩家帮忙清理", lineIds: ["reply:0"] }] : undefined });
}
function assessment(s: ReturnType<typeof world>, frontier: "keep" | "replan" | "conclude" = "replan") {
  const arc = s.storyArcs![0]!;
  const request = compileNarrativeArcEvolutionRequest(s, { arc, trigger: "important-fact" })!;
  const update: StoryInteractionUpdateV1 = { revision: request.interaction!.revision, evidenceIds: request.interaction!.evidence.map(e => e.id),
    issues: [{ id: "cleanup", description: "针妙丸请求玩家清理；玩家尚未承诺或执行", status: frontier === "conclude" ? "abandoned" : "open", evidenceIds: request.interaction!.evidence.map(e => e.id) }],
    frontier, summary: "现场争执已转入善后请求；不认定双方正式和解。" };
  const proposal: NarrativeArcEvolutionProposalV1 = { version: 1, proposalId: "progress:1", arcId: arc.id, baseArcHash: request.baseArcHash,
    outcome: frontier === "keep" ? "defer" : frontier === "conclude" ? "conclude" : "advance", capabilityIds: [], summary: update.summary, interactionUpdate: update };
  return { request, proposal, update };
}
function activeProgram(s: ReturnType<typeof world>) {
  const caps = compileRuntimeCapabilityOptions(s, [0, 10, 71]);
  const context = compileNarrativeSnapshot(s, caps, [0, 10, 71]);
  const compiled = compileStoryGraphProposalV2({ version: 2, proposalId: "old-scene", title: "原现场", contextHash: context.snapshot.contextHash,
    participantIds: [0, 10, 71], locationIds: [s.master.location], factIds: [], startNodeId: "talk",
    nodes: [{ id: "talk", kind: "dialogue-hook", actorId: 71, objective: "向玩家申诉", nextNodeId: "time" },
      { id: "time", kind: "capability", capabilityId: "time:5", nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "old-ending", summary: "旧结局", continues: true }] }, context, { createdAtTick: s.time.tickValue, arcId: s.storyArcs![0]!.id });
  expect(compiled.accepted, compiled.diagnostics.join()).toBe(true);
  if (!compiled.accepted) throw Error("bad fixture");
  s.storyProgram = compiled.program;
}

describe("published interactions drive the Arc rather than replaying the original dispute", () => {
  it("records private, valid evidence without requiring L2 or a running hook", () => {
    const s = world();
    expect(speak(s)).toBe(true);
    expect(s.agentRuntime).toBeUndefined();
    expect(s.acceptedExperiences).toHaveLength(1);
    expect(isAcceptedExperience(s.acceptedExperiences![0])).toBe(true);
    expect(s.acceptedExperiences![0]!.visibility).toEqual({ participantIds: [0, 71], witnessIds: [], public: false });
    expect(s.storyArcs![0]!.maintenance!.interaction).toMatchObject({ revision: 1, pending: true });
    expect(s.money).toBe(0);
    expect(s.time.tickValue).toBe(46500);
    expect(s.charas[10]!.location).toBe("神社:倉庫");
  });

  it("records ordinary dialogue with no progress signal without scheduling a model call", () => {
    const s = world();
    speak(s, "small-talk", 71, false);
    expect(s.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
    expect(s.storyArcs![0]!.maintenance!.interaction!.signals).toEqual([]);
  });

  it("keeps the actual utterance origin when a subsequent authorized action moved the player", () => {
    const s = world(); const grants = storyInteractionGrants(s, 71);
    const origin = { tick: s.time.tickValue, location: s.master.location };
    s.time.tickValue += 10; s.master.location = "神社:居間";
    expect(recordStoryInteraction(s, { id: "before-walk", sessionId: "before-walk", speakerId: 71, commandNo: 19986,
      lines: [{ text: "等会儿再来。" }], grants, origin })).toBe(true);
    expect(s.acceptedExperiences![0]!.startTick).toBe(origin.tick);
    expect(s.acceptedExperiences![0]!.locationIds).toEqual([origin.location]);
  });

  it("does not infer a spoken decision while the character is asleep", () => {
    const s = world(); s.charas[71]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(storyInteractionGrants(s, 71)).toEqual([]);
    expect(speak(s)).toBe(false);
    expect(s.acceptedExperiences).toBeUndefined();
  });

  it("deduplicates evidence and signals after save/load", () => {
    const s = world(); speak(s);
    const saved = JSON.parse(JSON.stringify(s));
    expect(speak(saved)).toBe(false);
    expect(saved.acceptedExperiences).toHaveLength(1);
    expect(saved.storyArcs[0].maintenance.interaction.revision).toBe(1);
  });

  it("retains material lines late in a long reply with their actual line IDs", () => {
    const s = world(), grants = storyInteractionGrants(s, 71);
    const lines = Array.from({ length: 16 }, (_, index) => ({ text: index === 12 ? "你帮我收拾一下吧。" : `普通话语${index}` }));
    recordStoryInteraction(s, { id: "long-reply", sessionId: "long-reply", speakerId: 71, commandNo: 19986, grants, lines,
      signals: [{ ...grants[0], kind: "request", summary: "请求帮忙整理", lineIds: ["reply:12"] }] });
    expect(s.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    expect(s.acceptedExperiences![0]!.payload).toMatchObject({ truncated: true, lines: expect.arrayContaining([{ id: "reply:12", speaker: "character", text: "你帮我收拾一下吧。" }]) });
  });

  it.each(["unknown line", "forged actor", "unknown effect", "stale revision"])("drops a %s signal while preserving actual dialogue", bad => {
    const s = world(); const grant = storyInteractionGrants(s, 71)[0]!;
    const signal: Record<string, unknown> = { ...grant, kind: "request", summary: "清理请求", lineIds: ["reply:0"] };
    if (bad === "unknown line") signal.lineIds = ["reply:9"];
    if (bad === "forged actor") signal.speakerId = 10;
    if (bad === "unknown effect") signal.money = 999;
    if (bad === "stale revision") signal.revision = 10;
    recordStoryInteraction(s, { id: "bad-sidecar", sessionId: "s", speakerId: 71, commandNo: 19986, lines: [{ text: "收拾一下。" }], grants: [grant], signals: [signal] });
    expect(s.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
    expect(s.acceptedExperiences).toHaveLength(1);
    expect(s.money).toBe(0);
  });

  it("accepts out-of-order, separate conversations without sharing private statements", () => {
    const s = world(); speak(s, "suika-first", 10); speak(s, "shin-second", 71);
    const { request, proposal } = assessment(s);
    proposal.interactionUpdate!.issues[0]!.evidenceIds = ["interaction:shin-second"];
    const result = applyNarrativeArcEvolution(s, request, proposal);
    expect(result.accepted, result.diagnostics.join()).toBe(true);
    expect(storyInteractionContext(result.state, 71)[0]!.issues).toHaveLength(1);
    expect(storyInteractionContext(result.state, 10)[0]!.issues).toHaveLength(0);
  });

  it("keeps collecting evidence after a cancelled opportunity, instead of waiting for awaiting-player", () => {
    const s = world(); activeProgram(s); s.storyProgram!.status = "aborted";
    expect(speak(s)).toBe(true);
    expect(selectDueNarrativeArc(s, "important-fact")?.arc.id).toBe(s.storyArcs![0]!.id);
  });

  it("suspends the obsolete frontier until assessment, then replaces only its unexecuted part", () => {
    const s = world(); activeProgram(s);
    s.storyProgram!.executedNodeIds = ["already-seen"];
    speak(s);
    const waiting = advanceStoryProgram(s);
    expect(waiting.events).toEqual([]);
    expect(waiting.state.time.tickValue).toBe(s.time.tickValue);
    const { request, proposal } = assessment(s);
    const result = applyNarrativeArcEvolution(s, request, proposal);
    expect(result.accepted, result.diagnostics.join()).toBe(true);
    expect(result.state.storyProgram!.status).toBe("aborted");
    expect(result.state.storyProgram!.executedNodeIds).toEqual(["already-seen"]);
    expect(result.state.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
    expect(result.state.storyArcs![0]!.maintenance!.nextChance!.earliestTick).toBe(s.time.tickValue);
    expect(result.state.time.tickValue).toBe(s.time.tickValue);
    expect(result.state.acceptedExperiences).toEqual(s.acceptedExperiences);
  });

  it("archives only played choices and effects across a replan, including when the event mirror lags", () => {
    const s = world(); activeProgram(s);
    const p = s.storyProgram!;
    if (p.version !== 2) throw Error("no V2");
    p.eventId = "dispute";
    p.startNodeId = p.cursorNodeId = "answer";
    p.nodes = [
      { id: "answer", kind: "player-choice", question: "要谈谈吗？", options: [
        { id: "yes", label: "先听听她怎么说", nextNodeId: "time" },
        { id: "no", label: "离开这里", nextNodeId: "end" },
      ] },
      { id: "time", kind: "capability", capabilityId: "time:5", nextNodeId: "talk" },
      { id: "talk", kind: "dialogue-hook", actorId: 71, objective: "谈谈草席", nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "obsolete", summary: "未选的结局" },
    ];
    const scheduled = scheduleNarrativeEvent(s, { program: p, id: p.eventId, title: p.title, arcId: p.arcId,
      windowStartTick: s.time.tickValue, windowEndTick: s.time.tickValue + 120 });
    expect(scheduled.accepted, scheduled.diagnostics.join()).toBe(true);
    scheduled.state.narrativeEvents![0]!.status = "active";
    const played = advanceStoryProgram(scheduled.state, "yes");
    expect(played.diagnostics).toEqual([]);
    played.state.narrativeEvents![0]!.program = structuredClone(p);
    speak(played.state);
    const { request, proposal } = assessment(played.state);
    const replanned = applyNarrativeArcEvolution(played.state, request, proposal);
    expect(replanned.accepted, replanned.diagnostics.join()).toBe(true);
    const saved = migrateGameState(JSON.parse(JSON.stringify(replanned.state)), world()).state;
    expect(saved.narrativeEvents![0]!.program).toMatchObject({ status: "aborted", selectedChoices: { answer: "yes" }, executedNodeIds: ["answer", "time"] });
    const m = saved.storyArcs![0]!.maintenance!;
    expect(m.recentScenes.filter(scene => scene.outcomeId.startsWith("choice:")).map(c => c.summary)).toEqual(["玩家选择「先听听她怎么说」"]);
    expect(m.confirmedChanges).toMatchObject([{ text: "推进 5 分钟" }]);
    expect(m.executedCapabilityIds).toHaveLength(1);
    expect(saved.time.tickValue).toBe(s.time.tickValue + 5);
    expect(saved.storyArcs![0]!.beatHistory).toEqual([]);
    expect(advanceStoryProgram(saved).events).toEqual([]);
  });

  it("rejects stale assessments when another published conversation changed the revision", () => {
    const s = world(); speak(s); const { request, proposal } = assessment(s);
    speak(s, "later", 10);
    expect(applyNarrativeArcEvolution(s, request, proposal).accepted).toBe(false);
    expect(s.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
  });

  it("cannot combine a narrative interpretation with mechanical capabilities", () => {
    const s = world(); speak(s); const { request, proposal } = assessment(s);
    proposal.capabilityIds = [request.capabilities[0]!.id];
    const result = applyNarrativeArcEvolution(s, request, proposal);
    expect(result.accepted).toBe(false);
    expect(result.state.money).toBe(0);
    expect(result.state.time.tickValue).toBe(s.time.tickValue);
  });

  it("requires an assessment for a progress signal and acknowledges the whole captured batch", () => {
    const s = world(); speak(s); speak(s, "second"); const { request, proposal, update } = assessment(s);
    delete proposal.interactionUpdate;
    expect(applyNarrativeArcEvolution(s, request, proposal).accepted).toBe(false);
    update.evidenceIds = update.evidenceIds.slice(0, 1);
    expect(validateStoryInteractionUpdate(update, request.interaction)).not.toEqual([]);
  });

  it("retains unresolved issues instead of silently dropping them on another turn", () => {
    const s = world(); speak(s); const first = assessment(s);
    const next = applyNarrativeArcEvolution(s, first.request, first.proposal).state;
    speak(next, "new-proposal"); const second = assessment(next);
    second.update.issues = [];
    expect(validateStoryInteractionUpdate(second.update, second.request.interaction)).not.toEqual([]);
  });

  it("can explicitly close an abandoned small dispute without fabricating cleanup completion", () => {
    const s = world(); speak(s); const { request, proposal } = assessment(s, "conclude");
    const result = applyNarrativeArcEvolution(s, request, proposal);
    expect(result.accepted, result.diagnostics.join()).toBe(true);
    expect(result.state.storyArcs![0]!.status).toBe("completed");
    const loaded = migrateGameState(JSON.parse(JSON.stringify(result.state)), world()).state;
    expect(loaded.storyArcs![0]!.beatHistory).toHaveLength(1);
    expect(loaded.storyArcs![0]!.maintenance!.interaction!.issues[0]!.status).toBe("abandoned");
    expect(applyNarrativeArcEvolution(loaded, request, proposal).accepted).toBe(false);
    expect(result.state.acceptedExperiences).toEqual(s.acceptedExperiences);
  });

  it("releases a scheduled next scene instead of blocking tomorrow behind an awaiting-player program", () => {
    const s = world(); activeProgram(s);
    const p = s.storyProgram!;
    if (p.version !== 2) throw Error("no V2");
    const arc = s.storyArcs![0]!;
    const window = compileRuntimeCapabilityOptions(s, p.actorIds, { arcId: arc.id }).find(c => c.kind === "schedule-next-window")!;
    p.nodes = [{ id: "book", kind: "capability", capabilityId: window.id, nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "return", summary: "明天再来。", continues: true }];
    p.capabilities = [window]; p.cursorNodeId = p.startNodeId = "book";
    const result = advanceStoryProgram(s);
    expect(result.diagnostics).toEqual([]);
    const restored = migrateGameState(JSON.parse(JSON.stringify(result.state)), world()).state;
    expect(restored.storyProgram?.status).toBe("completed");
    expect(restored.storyArcs![0]).toMatchObject({ status: "active", phase: 2, beatHistory: [{ outcomeId: "return" }] });
    expect(selectServableInteractionWindowArc(restored)).toBeNull();
    restored.time.tickValue = window.earliestTick; restored.time.dayIndex++;
    expect(selectServableInteractionWindowArc(restored)?.id).toBe(arc.id);
    const follow = structuredClone(p);
    follow.eventId = "tomorrow"; follow.id = "new-visit";
    follow.nodes = [{ id: "meeting", kind: "narration", text: "草席还在墙角。", nextNodeId: "finish" },
      { id: "finish", kind: "end", outcomeId: "parted", summary: "两人各自离开。" }];
    follow.startNodeId = follow.cursorNodeId = "meeting"; follow.capabilities = [];
    const scheduled = scheduleNarrativeEvent(restored, { program: follow, id: follow.eventId, title: follow.title,
      arcId: arc.id, windowStartTick: window.earliestTick, windowEndTick: window.latestTick, manual: true });
    expect(scheduled.accepted, scheduled.diagnostics.join()).toBe(true);
    expect(compileNarrativeDirectorRequest(scheduled.state, { generation: 1, pinArcId: arc.id })).toBeNull();
    const arrived = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "arrival"), follow.eventId);
    expect(arrived.accepted, arrived.diagnostics.join()).toBe(true);
    expect(arrived.state.storyArcs![0]!.maintenance!.nextChance).toBeNull();
    const finished = advanceStoryProgram(arrived.state);
    expect(finished.diagnostics).toEqual([]);
    expect(finished.state.storyArcs![0]).toMatchObject({ status: "completed", beatHistory: [{ outcomeId: "return" }, { outcomeId: "parted" }] });
    expect(selectServableInteractionWindowArc(finished.state)).toBeNull();
    restored.storyArcs![0]!.deadlineTick = window.latestTick;
    expect(compileRuntimeCapabilityOptions(restored, p.actorIds, { arcId: arc.id }).some(c => c.kind === "schedule-next-window")).toBe(false);
  });

  it("keeps the final playable minutes and the entire progress ledger after a late miss and reload", () => {
    const s = world(); activeProgram(s);
    const p = s.storyProgram!;
    if (p.version !== 2) throw Error("no V2");
    p.eventId = "last"; delete s.storyProgram;
    const arc = s.storyArcs![0]!;
    arc.deadlineTick = s.time.tickValue + 60;
    arc.maintenance!.executedCapabilityIds = ["time:previous"];
    const scheduled = scheduleNarrativeEvent(s, { program: p, id: p.eventId, title: p.title, arcId: arc.id,
      windowStartTick: s.time.tickValue, windowEndTick: s.time.tickValue + 30 });
    scheduled.state.time.tickValue += 35;
    const missed = refreshNarrativeEvents(scheduled.state, "clock-window");
    expect(validateStoryArcInstanceV1(missed.storyArcs![0])).toEqual([]);
    const saved = migrateGameState(JSON.parse(JSON.stringify(missed)), world()).state;
    expect(saved.storyArcs![0]!.maintenance!.executedCapabilityIds).toEqual(["time:previous"]);
    expect(selectServableInteractionWindowArc(saved)?.id).toBe(arc.id);
    saved.time.tickValue = arc.deadlineTick + 1;
    const expired = refreshNarrativeEvents(saved, "clock-window");
    expect(expired.storyArcs![0]).toMatchObject({ status: "expired", beatHistory: [], maintenance: { nextChance: null } });
  });

  it("does not conclude over unread contributions or let a stale deferred intent block an assessed ending", () => {
    const s = world();
    for (let n = 0; n < 7; n++) speak(s, "talk-" + n);
    const truncated = assessment(s, "conclude");
    expect(applyNarrativeArcEvolution(s, truncated.request, truncated.proposal).accepted).toBe(false);
    const first = assessment(s, "keep");
    const next = applyNarrativeArcEvolution(s, first.request, first.proposal).state;
    next.storyArcs![0]!.maintenance!.evolution!.pendingPlayerIntents = [{ capabilityId: "time:5", reason: "foreground", createdAtTick: s.time.tickValue }];
    const last = assessment(next, "conclude");
    const done = applyNarrativeArcEvolution(next, last.request, last.proposal);
    expect(done.accepted, done.diagnostics.join()).toBe(true);
    expect(done.state.storyArcs![0]).toMatchObject({ status: "completed", nextOpportunities: [], maintenance: { nextChance: null, evolution: { pendingPlayerIntents: [] } } });
    expect(done.state.time).toEqual(s.time);
  });

  it("rejects conclusion while an open request is being ignored", () => {
    const s = world(); speak(s); const { request, proposal } = assessment(s, "conclude");
    proposal.interactionUpdate!.issues[0]!.status = "open";
    expect(applyNarrativeArcEvolution(s, request, proposal).accepted).toBe(false);
  });

  it("keeps an applicable graph without executing it or incrementing the phase", () => {
    const s = world(); activeProgram(s); speak(s); const { request, proposal } = assessment(s, "keep");
    const result = applyNarrativeArcEvolution(s, request, proposal);
    expect(result.accepted, result.diagnostics.join()).toBe(true);
    expect(result.state.storyProgram!.status).toBe("active");
    expect(result.state.storyArcs![0]!.phase).toBe(1);
    expect(result.state.time.tickValue).toBe(s.time.tickValue);
  });

  it("waits for a temporarily absent actor without treating absence as a story rejection", () => {
    const s = world(); activeProgram(s); s.charas[71]!.location = "神社:居間";
    const waiting = advanceStoryProgram(s);
    expect(waiting.state.storyProgram!.status).toBe("active");
    expect(waiting.state.narrativeHooks![0]!.status).toBe("blocked");
    expect(waiting.state.time.tickValue).toBe(s.time.tickValue);
    waiting.state.charas[71]!.location = s.master.location;
    expect(advanceStoryProgram(waiting.state).state.storyProgram!.status).toBe("active");
  });

  it("feeds a witnessed departure into the active Arc without revealing the destination", () => {
    const before = world(); activeProgram(before);
    const after = structuredClone(before);
    after.charas[10]!.location = "神社:大的倉庫";
    expect(recordStoryWorldChanges(before, after, "walk:1")).toBe(true);
    expect(after.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    const e = after.acceptedExperiences![0]!;
    expect(JSON.stringify(e.payload)).not.toContain("神社:大的倉庫");
    expect(e.payload).toMatchObject({ source: "world" });
    expect(e.visibility.participantIds).toEqual([0, 10]);
    expect(after.charas[10]!.location).toBe("神社:大的倉庫");
  });

  it("records a real choice as a player response, not a completed cleanup", () => {
    const s = world(); activeProgram(s); speak(s);
    const { request, proposal } = assessment(s, "keep");
    const assessed = applyNarrativeArcEvolution(s, request, proposal).state;
    if (assessed.storyProgram?.version !== 2) throw Error("no V2");
    const p = assessed.storyProgram;
    p.nodes = [{ id: "choice", kind: "player-choice", question: "愿意帮忙吗？", options: [{ id: "yes", label: "愿意整理", nextNodeId: "end" }, { id: "no", label: "暂时不帮", nextNodeId: "end" }] },
      { id: "end", kind: "end", outcomeId: "responded", summary: "玩家作出回应；清理尚未执行", continues: true }];
    p.cursorNodeId = "choice"; p.startNodeId = "choice"; p.executedNodeIds = [];
    const result = advanceStoryProgram(assessed, "yes");
    expect(result.diagnostics).toEqual([]);
    expect(result.state.acceptedExperiences!.some(e => "source" in e.payload && e.payload.source === "choice")).toBe(true);
    expect(result.state.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    expect(result.state.time).toEqual(s.time);
    expect(result.state.money).toBe(s.money);
  });

  it("does not repeat a time capability after changing the program's graph identity", () => {
    const s = world(); activeProgram(s);
    if (s.storyProgram?.version !== 2) throw Error("no V2");
    s.storyProgram.cursorNodeId = "time"; s.storyProgram.executedNodeIds = ["talk"];
    const savedProgram = structuredClone(s.storyProgram);
    const first = advanceStoryProgram(s);
    expect(first.state.time.tickValue).toBe(s.time.tickValue + 5);
    first.state.storyProgram = { ...savedProgram, id: "new-frontier", status: "active", executedNodeIds: ["talk"], executedCapabilityIds: [] };
    const second = advanceStoryProgram(first.state);
    expect(second.diagnostics).toEqual([]);
    expect(second.state.time.tickValue).toBe(first.state.time.tickValue);
    expect(second.state.storyArcs![0]!.maintenance!.executedCapabilityIds).toHaveLength(1);
  });

  it("budgets failed attempts and backs off the same evidence across a save round trip", () => {
    const s = world(); speak(s); const arc = s.storyArcs![0]!;
    reserveStoryInteractionAssessment(s, arc);
    const restored = JSON.parse(JSON.stringify(s));
    expect(selectDueNarrativeArc(restored, "important-fact")).toBeNull();
    s.time.tickValue += 180;
    expect(selectDueNarrativeArc(s, "important-fact")).not.toBeNull();
    reserveStoryInteractionAssessment(s, arc); s.time.tickValue += 180; reserveStoryInteractionAssessment(s, arc); s.time.tickValue += 180;
    expect(selectDueNarrativeArc(s, "important-fact")).toBeNull();
  });

  it("bounds evidence and validates persistence; legacy saves invent no outcomes", () => {
    const s = world();
    for (let n = 0; n < 30; n++) speak(s, `reply-${n}`);
    const i = s.storyArcs![0]!.maintenance!.interaction!;
    expect(i.evidenceIds).toHaveLength(24);
    expect(isStoryInteractionState(i)).toBe(true);
    expect(validateStoryArcInstanceV1(s.storyArcs![0])).toEqual([]);
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), world()).state;
    expect(restored.storyArcs![0]!.maintenance!.interaction).toEqual(i);
    const old = world(); old.schemaVersion = 42;
    expect(migrateGameState(old, world()).state.storyArcs![0]!.maintenance!.interaction).toBeUndefined();
  });

  it("drops only malformed new metadata instead of losing a valid old Arc", () => {
    const s = world(); speak(s); const raw = JSON.parse(JSON.stringify(s.storyArcs));
    raw[0].maintenance.interaction.revision = -1;
    const warnings: string[] = [];
    const arcs = normalizeStoryArcs(raw, warnings);
    expect(arcs).toHaveLength(1);
    expect(arcs[0]!.maintenance!.interaction).toBeUndefined();
    expect(warnings).toContain("discarded invalid story interaction state");
  });

  it("does not resurrect an Arc ended by the player with a late publication", () => {
    const s = world(); const grants = storyInteractionGrants(s, 71); s.storyArcs![0]!.status = "abandoned";
    expect(recordStoryInteraction(s, { id: "late", sessionId: "late", speakerId: 71, commandNo: 19986, lines: [{ text: "收拾一下" }], grants })).toBe(false);
    expect(compileStoryInteractionRequest(s, s.storyArcs![0]!)).toBeUndefined();
  });
});
