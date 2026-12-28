import { afterEach, describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { recordPublicActionResult, relayOrdinaryNews } from "../../../runtime/agent/social-knowledge.js";
import { compileObservations } from "../../../runtime/agent/observation-compiler.js";
import { acceptExperience, formatExperiencesForL1, getVisibleExperiences, observedActionPayload,
  reportedObservationPayload, selectRelevantExperiencesForL1 } from "../../../runtime/experience.js";
import { setRelationTable } from "../../../runtime/world/relation.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { applyIntent } from "../../../runtime/intent/apply-intent.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import type { ObservationEvent } from "../../../schemas/types.js";
import { selectL1Background } from "../../../../web/app/ai/kojo-context-policy.js";

const publicRoom = "神社:境内";
const otherRoom = "神社:庭";
const miss: ObservationEvent[] = [{ kind: "NARRATION", timestamp: 1,
  text: "模型或原文可能带有不应转述的额外细节。", commandResult: { commandNo: 449, catcherId: null } }];

function fixture(): GameState {
  const s = buildSeededGameState();
  s.schemaVersion = GAME_STATE_SCHEMA_VERSION;
  s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 };
  s.master.location = publicRoom;
  s.master.callName = "主人公";
  s.agentRuntime = createAgentRuntimeState();
  s.agentRuntime.settings.masterEnabled = true;
  for (const [id, name] of [[501, "甲"], [502, "乙"], [503, "丙"], [504, "丁"], [505, "戊"]] as const) {
    const slot = emptyCharaSlotState();
    slot.CFLAG[CFLAG_ID.认识] = 1;
    s.charas[id] = { charaNum: id, callName: name, location: publicRoom, state: slot };
  }
  return s;
}

function place(s: GameState, ids: number[], room = otherRoom) {
  for (const slot of Object.values(s.charas)) slot.location = ids.includes(slot.charaNum) ? room : publicRoom;
}

function setTick(s: GameState, tick: number) {
  s.time.tickValue = tick;
  s.time.hourOfDay = Math.floor(tick / 60) % 24;
  s.time.dayIndex = Math.floor(tick / 1440);
}

function witnessed() {
  const before = fixture();
  before.charas[502]!.state.CFLAG[CFLAG_ID.认识] = 0;
  before.charas[503]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
  before.charas[504]!.location = otherRoom;
  const state = structuredClone(before);
  setTick(state, 610);
  state.charas[504]!.location = publicRoom;
  state.charas[505]!.location = otherRoom;
  recordPublicActionResult(before, state, 449, miss);
  return { before, state };
}

function reports(s: GameState) {
  return (s.acceptedExperiences ?? []).filter(e => e.kind === "reported-observation");
}

afterEach(() => setRelationTable(undefined));

describe("observed actions and actual NPC news exchanges", () => {
  it("keeps one action origin with identified and anonymous views, with no unseen or arbitrary prose", () => {
    const { before, state } = witnessed();
    expect(state.acceptedExperiences).toHaveLength(2);
    expect(state.agentRuntime?.pendingWorldEvidence).toEqual(expect.arrayContaining(state.acceptedExperiences!));
    const direct = getVisibleExperiences(state.acceptedExperiences!, 501);
    const anonymous = getVisibleExperiences(state.acceptedExperiences!, 502);
    expect(observedActionPayload(direct[0]!)).toMatchObject({
      detailGrade: "identified", fact: { action: "catch-bug", catcherId: null }, summary: "主人公捕虫时一无所获。",
    });
    expect(observedActionPayload(anonymous[0]!)).toMatchObject({
      detailGrade: "anonymous", activity: "catch-bug", sharePolicy: "local-only",
      originId: observedActionPayload(direct[0]!)!.originId,
    });
    expect(anonymous[0]!.participantIds).toEqual([502]);
    expect(anonymous[0]!.payload.summary).not.toContain("主人公");
    for (const id of [503, 504, 505]) expect(getVisibleExperiences(state.acceptedExperiences!, id)).toEqual([]);
    expect(JSON.stringify(state.acceptedExperiences)).not.toContain("额外细节");
    const conflicting = structuredClone(direct[0]!);
    conflicting.id = "conflicting-slice";
    conflicting.sourceIds = ["conflicting-slice"];
    conflicting.visibility = { participantIds: [], witnessIds: [504], public: false };
    conflicting.payload.summary = "主人公其实捕到了甲虫。";
    expect(acceptExperience(state.acceptedExperiences!, conflicting).diagnostics).toContain("observation scopes disagree about the originating action");
    recordPublicActionResult(before, state, 449, miss);
    expect(state.acceptedExperiences).toHaveLength(2);
    expect(state.agentRuntime?.pendingWorldEvidence).toHaveLength(2);
    expect(compileObservations(state, 502)[0]).toMatchObject({ participants: [502], factTags: expect.arrayContaining(["anonymous-sighting"]) });
  });

  it("does not infer knowledge from unsupported results, private rooms, stopped time or zero world time", () => {
    const before = fixture();
    const state = structuredClone(before);
    recordPublicActionResult(before, state, 449, miss);
    setTick(state, 610);
    recordPublicActionResult(before, state, 449, [{ kind: "NARRATION", timestamp: 1, text: "捕虫失败。" }]);
    recordPublicActionResult(before, state, 416, [{ kind: "NARRATION", timestamp: 1, text: "演奏了吉他。",
      commandResult: { commandNo: 416, listenerId: 501, instrument: "吉他", grade: 1, part: 0 } }]);
    before.flagStore[FLAG_ID.時間停止] = 1;
    recordPublicActionResult(before, state, 449, miss);
    before.flagStore[FLAG_ID.時間停止] = 0;
    before.master.homeLocation = publicRoom;
    recordPublicActionResult(before, state, 449, miss);
    before.master.homeLocation = undefined;
    before.master.location = state.master.location = "地灵殿:恋私室";
    before.charas[501]!.location = state.charas[501]!.location = before.master.location;
    recordPublicActionResult(before, state, 449, miss);
    expect(state.acceptedExperiences ?? []).toEqual([]);
  });

  it("splits a crowded action into bounded visible scopes without giving its participant duplicate copies", () => {
    const before = fixture();
    for (let id = 510; id < 540; id++) {
      const slot = emptyCharaSlotState();
      slot.CFLAG[CFLAG_ID.认识] = 1;
      before.charas[id] = { charaNum: id, callName: `角色${id}`, location: publicRoom, state: slot };
    }
    const state = structuredClone(before);
    setTick(state, 610);
    recordPublicActionResult(before, state, 449, miss);
    expect(state.acceptedExperiences?.length).toBeGreaterThan(1);
    expect(new Set(state.acceptedExperiences?.map(entry => observedActionPayload(entry)?.originId)).size).toBe(1);
    expect(getVisibleExperiences(state.acceptedExperiences!, 0)).toHaveLength(1);
    for (let id = 510; id < 540; id++) expect(getVisibleExperiences(state.acceptedExperiences!, id)).toHaveLength(1);
    expect(state.acceptedExperiences?.every(entry => entry.visibility.witnessIds.length <= 16)).toBe(true);
  });

  it("records public cooking and contest outcomes without quality, rewards, or hidden details", () => {
    const before = fixture();
    const cooked = structuredClone(before);
    setTick(cooked, 660);
    recordPublicActionResult(before, cooked, 413, [{ kind: "NARRATION", timestamp: 2, text: "品质和材料", commandResult: {
      commandNo: 413, helperId: 501, dish: "竹笋汤", quality: 500, practice: true,
    } }]);
    expect(getVisibleExperiences(cooked.acceptedExperiences!, 501)[0]?.payload.summary).toContain("和甲一起练习制作竹笋汤");
    expect(JSON.stringify(cooked.acceptedExperiences)).not.toContain("quality");
    const duel = structuredClone(before);
    setTick(duel, 660);
    recordPublicActionResult(before, duel, 483, [{ kind: "NARRATION", timestamp: 3, text: "比赛记录", commandResult: {
      commandNo: 483, opponentId: 501, playerWon: false, rounds: 8, playerLead: "甲虫", opponentLead: "别的虫",
    } }]);
    expect(getVisibleExperiences(duel.acceptedExperiences!, 501)[0]?.payload.summary).toContain("甲获胜");
    expect(JSON.stringify(duel.acceptedExperiences)).not.toContain("playerLead");
  });

  it("shares only the identified source in an actual idle compatible encounter, then at most two hops", () => {
    const { state } = witnessed();
    const source = getVisibleExperiences(state.acceptedExperiences!, 501)[0]!;
    setRelationTable({ 501: { 503: 150, 502: 130 }, 503: { 501: 150, 504: 160 }, 504: { 503: 130 }, 502: { 501: 120 } });
    state.charas[503]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    place(state, [501, 503]);
    state.master.location = otherRoom;
    setTick(state, 720);
    const visible = relayOrdinaryNews(state, 719, 720, () => 7);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toMatchObject({ kind: "NARRATION", presentation: "ambient" });
    const first = reports(state)[0]!;
    expect(reportedObservationPayload(first)).toMatchObject({
      rootSliceId: source.id, parentId: source.id, tellerId: 501, recipientId: 503, hop: 1, originTick: 610, viaIds: [501],
    });
    expect(getVisibleExperiences(state.acceptedExperiences!, 503)).toEqual([first]);
    expect(getVisibleExperiences(state.acceptedExperiences!, 504)).toEqual([]);
    expect(selectRelevantExperiencesForL1(state, { observerIds: [501], relatedCharacterIds: [0, 501] })).toEqual([first, source]);
    expect(compileObservations(state, 501).some(entry => entry.factTags.includes("transmitted-news"))).toBe(true);
    expect(formatExperiencesForL1([first])[0]).toContain("实际转述");
    expect(selectL1Background(state, 503, { cue: "听说我捕虫了？", openConversation: true, recentText: "", rotation: 0 }).experiences[0]).toContain("实际转述");
    expect(selectL1Background(state, 504, { cue: "听说我捕虫了？", openConversation: true, recentText: "", rotation: 0 }).experiences).toEqual([]);
    const projection = compileObservations(state, 503);
    expect(projection.some(entry => entry.factTags.includes("reported-speech"))).toBe(true);
    expect(compileObservations(state, 503)).toEqual([]);
    expect(relayOrdinaryNews(state, 719, 720, () => 8)).toEqual([]);
    expect(reports(state)).toHaveLength(1);
    place(state, [503, 504]);
    state.master.location = publicRoom;
    setTick(state, 1560);
    expect(relayOrdinaryNews(state, 1500, 1560, () => 9)).toEqual([]);
    const second = reports(state)[1]!;
    expect(reportedObservationPayload(second)).toMatchObject({
      parentId: first.id, rootSliceId: source.id, hop: 2, viaIds: [501, 503], recipientId: 504,
      reportedContent: source.payload.summary,
    });
    expect(getVisibleExperiences(state.acceptedExperiences!, 504)).toEqual([second]);
    expect(getVisibleExperiences(state.acceptedExperiences!, 0)).not.toContainEqual(second);
    setTick(state, 3000);
    place(state, [504, 505]);
    setRelationTable({ 504: { 505: 150 }, 505: { 504: 150 } });
    relayOrdinaryNews(state, 2940, 3000, () => 10);
    expect(reports(state)).toHaveLength(2);
  });

  it("validates report ancestry and preserves an actual relay through migration without disclosing it", () => {
    const { state } = witnessed();
    setRelationTable({ 501: { 503: 150 }, 503: { 501: 150 } });
    state.charas[503]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    place(state, [501, 503]);
    state.master.location = otherRoom;
    setTick(state, 720);
    relayOrdinaryNews(state, 700, 720, () => 1, false);
    const first = reports(state)[0]!;
    expect(first.visibility.witnessIds).toEqual([]);
    const forged = structuredClone(first);
    forged.id = "forged-report";
    forged.sourceIds = ["forged-report"];
    const payload = reportedObservationPayload(forged)!;
    payload.parentId = "unobserved-root";
    expect(acceptExperience(state.acceptedExperiences!, forged).accepted).toBe(false);
    const save = migrateGameState(JSON.parse(JSON.stringify(state)), fixture()).state;
    expect(reports(save)).toEqual([first]);
    expect(getVisibleExperiences(save.acceptedExperiences!, 504)).toEqual([]);
  });

  it("suppresses transfer when the source actor is occupied or the recipient only shares a room", () => {
    const { state } = witnessed();
    state.charas[503]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    place(state, [501, 503]);
    setTick(state, 720);
    relayOrdinaryNews(state, 719, 720, () => 1);
    expect(reports(state)).toHaveLength(0);
    setRelationTable({ 501: { 503: 150 }, 503: { 501: 150 } });
    state.charas[501]!.state.CFLAG[CFLAG_ID.行动] = 5;
    relayOrdinaryNews(state, 719, 720, () => 1);
    expect(reports(state)).toHaveLength(0);
    state.charas[501]!.state.CFLAG[CFLAG_ID.行动] = 0;
    setTick(state, 721);
    relayOrdinaryNews(state, 720, 721, () => 1);
    expect(reports(state)).toHaveLength(0);
  });

  it("runs real news settlement through the world scheduler before movement", () => {
    const { state } = witnessed();
    state.charas[503]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    setRelationTable({ 501: { 503: 150 }, 503: { 501: 150 } });
    place(state, [501, 503]);
    state.master.location = otherRoom;
    setTick(state, 720);
    const events = reprojectSchedules(state, 719, 720, () => 20);
    expect(reports(state)).toHaveLength(1);
    expect(events.some(e => e.kind === "NARRATION" && e.presentation === "ambient" && e.text.includes("捕虫扑了个空"))).toBe(true);
    expect(reports(state)[0]?.locationIds).toEqual([otherRoom]);
  });

  it("materializes the actual COM449 result from the canonical command dispatcher", () => {
    const s = fixture();
    s.items = { 25: 1 };
    s.master.state.BASE[BASE_ID.体力] = s.master.state.BASE[BASE_ID.気力] = 2000;
    s.master.state.TALENT[TALENT_ID.採集Lv] = 0;
    s.master.state.CFLAG[CFLAG_ID.今日の運勢] = 1;
    for (const slot of Object.values(s.charas)) slot.state.CFLAG[CFLAG_ID.延迟] = 120;
    const result = applyIntent(s, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 449 }, () => 1);
    expect(result.commandOutcome).toBe("ok");
    const outcome = result.appended.find(e => e.kind === "NARRATION" && e.commandResult?.commandNo === 449);
    expect(outcome).toBeDefined();
    const known = getVisibleExperiences(result.state.acceptedExperiences ?? [], 501);
    expect(known.some(e => observedActionPayload(e)?.detailGrade === "identified")).toBe(true);
    expect(s.acceptedExperiences ?? []).toEqual([]);
  });

  it("keeps accepted evidence across hot-ring eviction and a serialized load before archive publication", () => {
    const s = fixture();
    place(s, [502, 503, 504, 505]);
    for (let i = 0; i < 263; i++) {
      const before = structuredClone(s);
      setTick(s, 601 + i);
      recordPublicActionResult(before, s, 449, miss);
    }
    expect(s.acceptedExperiences).toHaveLength(256);
    expect(s.agentRuntime!.pendingWorldEvidence).toHaveLength(263);
    const first = s.agentRuntime!.pendingWorldEvidence![0]!;
    expect(s.acceptedExperiences!.some(e => e.id === first.id)).toBe(false);
    const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), fixture()).state;
    expect(loaded.agentRuntime!.pendingWorldEvidence).toHaveLength(263);
    expect(loaded.agentRuntime!.pendingWorldEvidence![0]).toEqual(first);
    // A legacy save can recover the still surviving ring, without inventing
    // the older seven results that had already been lost in that version.
    s.schemaVersion = 48;
    delete s.agentRuntime!.pendingWorldEvidence;
    expect(migrateGameState(s, fixture()).state.agentRuntime!.pendingWorldEvidence).toHaveLength(256);
  });
});
