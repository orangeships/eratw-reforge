import { describe, expect, it } from "vitest";
import { createRng } from "../../../runtime/command/rng.js";
import { finishPlayerSleep } from "../../../runtime/command/handlers/sleep.js";
import type { Rng } from "../../../runtime/command/types.js";
import { applyKojoEffectsInPlace } from "../../../runtime/kojo/effects.js";
import { resolveKojoNodeWithChoices } from "../../../runtime/kojo/static-router.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { ITEM_ID as I } from "../../../runtime/state/items.js";
import { canInviteToWorkplace } from "../../../runtime/state/kagerou.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EX_ID, EXP_ID, FLAG_ID, MARK_ID, SAVEDATA_KEY as KEY, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { dailyEventOpportunitySet, runDailyEventTick } from "../../../runtime/world/daily-event.js";
import { runMorning } from "../../../runtime/world/day-cycle.js";
import { applyKagerouStayover, restoreTemporaryStayovers } from "../../../runtime/world/temporary-stay.js";
import { kagerouEvents } from "../../../runtime/world/daily-kagerou.js";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function setup(ai = false) {
  const s = buildEmptyGameState();
  s.time.dayIndex = 33;
  s.time.date = 2;
  s.homeLocation = s.master.location = "神社:自室";
  if (ai) s.aiPresentationActive = true;
  for (const id of [63, 73, 93]) {
    const state = emptyCharaSlotState();
    s.charas[id] = { charaNum: id, state, location: "神社:境内" };
    state.ABL[ABL_ID.親密] = 2;
  }
  s.charas[63]!.state.CFLAG[CFLAG_ID.认识] = 1;
  s.charas[63]!.state.TALENT[TALENT_ID.思慕] = 1;
  return s;
}

function rank(s: GameState, eventId: number) {
  const set = dailyEventOpportunitySet(s);
  s.acceptedEventRankings = [{ setId: set.setId, contextHash: set.contextHash, channel: "daily",
    dayIndex: set.dayIndex, candidateIds: [eventId], acceptedAtTick: s.time.tickValue }];
}

function rng(draws: readonly number[] = []): Rng {
  let n = 0;
  return { next: () => 0, int: (max) => ++n <= 39 ? max - 1 : (draws[n - 40] ?? 0) % max, pick: v => v[0]! };
}

function tick(s: GameState, pick?: number, draws?: readonly number[]) {
  const result = runDailyEventTick(s, rng(draws), { sleepSeed: 53,
    ...(pick !== undefined ? { answer: { kind: "pick_one", value: pick } } : {}) });
  if (result.pending) s.dailyEventSession = result.pending.session;
  return result;
}

const node = parseFunc(extractFuncs("@M_KOJO_MESSAGE_COM_K63_300\nIF K63_CAN_KENGAKU()\nCALL K63_職場見学\nENDIF")[0]!).body;
function invitation(s: GameState, answers: number[]) {
  return resolveKojoNodeWithChoices(node, 63, s, rng(), [], answers, { commandNo: 300 });
}

describe("Kagerou's night visits", () => {
  it("checks acquaintance, relationship, privacy, work and local event settings before drawing", () => {
    const s = setup();
    const ready = () => kagerouEvents[0]!.condition(s, { ...rng(), int: () => { throw Error("unexpected roll"); } });
    const wolf = s.charas[63]!.state;
    expect(ready()).toBe(true);
    for (const [map, id] of [[wolf.CFLAG, CFLAG_ID.影狼事件停止], [wolf.MARK, MARK_ID.反発刻印],
      [wolf.TALENT, TALENT_ID.妊娠], [wolf.TALENT, TALENT_ID.育児中], [s.flagStore, FLAG_ID.一時滞在]] as const) {
      map[id] = 1;
      expect(ready()).toBe(false);
      map[id] = 0;
    }
    s.charas[73]!.homeLocation = s.homeLocation;
    expect(ready()).toBe(false);
    delete s.charas[73]!.homeLocation;
    wolf.CFLAG[CFLAG_ID.认识] = 0;
    expect(ready()).toBe(false);
    wolf.CFLAG[CFLAG_ID.认识] = 1;
    wolf.TALENT[TALENT_ID.思慕] = 0;
    expect(ready()).toBe(false);
  });

  it.each([false, true])("EV28 is replayable with no early rewards and no duplicate trigger, AI %s", (ai) => {
    const s = setup(ai);
    rank(s, 28);
    expect(tick(s).pending?.eventId).toBe(28);
    expect(tick(s, 1).pending?.prompt.options[0]?.label).toBe("随时欢迎");
    expect(s.items?.[I.野雞肉]).toBeUndefined();
    expect(s.dailyEventFlags?.[28]).toBeFalsy();
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    if (ai) restored.aiPresentationActive = true;
    expect(restored.dailyEventSession?.prompt?.opening?.length).toBe(2);
    const result = tick(restored, 0);
    expect(result.firedEventId).toBe(28);
    expect(result.events.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("非常感谢"))).toBe(true);
    expect(restored.items?.[I.野雞肉] ?? 0).toBe(ai ? 0 : 5);
    expect(restored.master.state.BUFF[BASE_ID.精力] ?? 0).toBe(ai ? 0 : 300);
    expect(restored.charas[63]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(ai ? 0 : 150);
    expect(restored.charas[63]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(ai ? 0 : 50);
    expect(restored.dailyEventFlags?.[28]).toBe(1);
    expect(tick(restored).events).toHaveLength(0);
    expect(canInviteToWorkplace(restored)).toBe(true);
  });

  it("uses the capped repeat chance, a real bottle and the prior meal's bonus gift", () => {
    const s = setup();
    s.dailyEventFlags = { 28: 3 };
    s.items = { [I.红酒]: 1 };
    const flags = s.charas[63]!.state.CFLAG;
    flags[CFLAG_ID.影狼来訪補正] = 50;
    flags[CFLAG_ID.影狼土産] = 1;
    expect(kagerouEvents[0]!.condition(s, { ...rng(), int: max => { expect(max).toBe(5); return 1; } })).toBe(false);
    rank(s, 28);
    expect(tick(s).pending?.prompt.options[0]?.label).toBe("老实打开");
    expect(tick(s, 0).pending?.prompt.options[1]?.label).toBe("赏月酒");
    expect(s.items?.[I.龍之爪]).toBeUndefined();
    expect(tick(s, 1).firedEventId).toBe(28);
    expect(s.items?.[I.红酒] ?? 0).toBe(0);
    expect(s.items?.[I.龍之爪]).toBe(1);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.影狼土産]).toBe(0);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.影狼来訪補正]).toBe(0);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.好感度]).toBe(300);
  });

  it("binds the invitation only to the real conversation choice and preserves the worker's TCVAR", () => {
    const s = setup();
    s.charas[63]!.state.TCVAR[354] = 41;
    expect(canInviteToWorkplace(s)).toBe(false);
    s.dailyEventFlags = { 28: 1 };
    s.time.date = 15;
    expect(canInviteToWorkplace(s)).toBe(false);
    s.time.date = 16;
    s.charas[73]!.state.ABL[ABL_ID.親密] = 1;
    expect(canInviteToWorkplace(s)).toBe(false);
    s.charas[73]!.state.ABL[ABL_ID.親密] = 2;
    expect(invitation(s, []).pending?.options).toHaveLength(2);
    expect(s.dlcSavedata?.[KEY.K63_KENGAKU]).toBeFalsy();
    applyKojoEffectsInPlace(s, invitation(s, [1]).effects);
    expect(canInviteToWorkplace(s)).toBe(false);
    expect(s.dlcSavedata?.[KEY.K63_KENGAKU]).toBeFalsy();
    s.time.dayIndex++;
    const accepted = invitation(s, [0]);
    expect(accepted.lines.at(-1)?.text).toContain("结束后");
    applyKojoEffectsInPlace(s, accepted.effects);
    expect(s.dlcSavedata?.[KEY.K63_KENGAKU]).toBe(1);
    expect(s.charas[63]!.state.TCVAR[354]).toBe(41);
    expect(s.charas[63]!.state.TALENT[TALENT_ID.心情]).toBe(1);
  });

  it.each([[false,false], [true,true], [true,false], [false,true]])(
    "EV29 debits one paid meal only for an uninterrupted offline visit, start AI %s, finish AI %s", (start, finish) => {
      const s = setup(start);
      s.money = 20000;
      s.dailyEventFlags = { 28: 1 };
      applyKojoEffectsInPlace(s, invitation(s, [0]).effects);
      expect(s.charas[63]!.state.TALENT[TALENT_ID.心情] ?? 0).toBe(start ? 0 : 1);
      rank(s, 29);
      expect(tick(s).pending?.eventId).toBe(29);
      expect(tick(s, 1).pending?.prompt.options).toHaveLength(3);
      expect(tick(s, 0).pending?.eventId).toBe(29);
      expect(s.money).toBe(20000);
      expect(s.charas[73]!.state.CFLAG[CFLAG_ID.好感度]).toBeFalsy();
      if (finish) s.aiPresentationActive = true;
      else delete s.aiPresentationActive;
      const r = tick(s, 0);
      expect(r.firedEventId).toBe(29);
      expect(s.money).toBe(start || finish ? 20000 : 10000);
      expect(s.charas[73]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(start || finish ? 0 : 150);
      expect(s.dlcSavedata?.[KEY.K63_KENGAKU]).toBe(0);
      expect(s.dailyEventFlags?.[29]).toBe(1);
      s.time.dayIndex += 9;
      expect(canInviteToWorkplace(s)).toBe(false);
      s.time.dayIndex++;
      expect(invitation(s, []).lines[0]?.text).toContain("上次那家店");
    });

  it("retains an unpaid tab, resumes after loading and clears the previous bill exactly once", () => {
    const s = setup();
    s.dailyEventFlags = { 28: 1 };
    s.money = 0;
    applyKojoEffectsInPlace(s, invitation(s, [0]).effects);
    rank(s, 29);
    tick(s);
    tick(s, 1);
    expect(tick(s, 2).pending?.prompt.options[0]?.disabled).toBe(true);
    const bad = structuredClone(s);
    expect(tick(bad, 0).diagnostics[0]?.phase).toBe("effect");
    expect(bad.money).toBe(0);
    expect(bad.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBeFalsy();
    const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    expect(tick(loaded, 1).pending?.prompt.options[0]?.label).toBe("马上还你");
    expect(loaded.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBeFalsy();
    expect(tick(loaded, 1).firedEventId).toBe(29);
    expect(loaded.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(10000);
    loaded.time.dayIndex += 10;
    loaded.money = 22000;
    applyKojoEffectsInPlace(loaded, invitation(loaded, [0]).effects);
    rank(loaded, 29);
    expect(tick(loaded).pending?.eventId).toBe(29);
    expect(tick(loaded, 2).pending?.prompt.options[0]?.label).toBe("全部还清");
    expect(tick(loaded, 0).firedEventId).toBe(29);
    expect(loaded.money).toBe(2000);
    expect(loaded.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(0);
    expect(loaded.charas[63]!.state.CFLAG[CFLAG_ID.影狼土産]).toBe(1);
  });
});

function repeatedVisit(ai = false) {
  const s = setup(ai);
  s.homeLocation = s.master.location = "神社:霊夢私室";
  s.master.state.CFLAG[CFLAG_ID.初期位置] = s.master.state.CFLAG[CFLAG_ID.現在位置] = 15;
  s.master.state.BASE[BASE_ID.体力] = 2000;
  s.master.state.BASE[BASE_ID.気力] = 2000;
  s.master.state.BASE[BASE_ID.TSP] = 500;
  s.master.state.BASE[BASE_ID.精力] = 1000;
  s.master.state.TALENT[TALENT_ID.性別] = 2;
  s.charas[63]!.state.TALENT[TALENT_ID.性別] = 1;
  s.charas[63]!.homeLocation = "迷途竹林:影狼的家";
  s.charas[63]!.state.CFLAG[CFLAG_ID.初期位置] = 432;
  s.charas[63]!.state.TALENT[TALENT_ID.恋慕] = 1;
  s.dailyEventFlags = { 28: 1 };
  s.items = { [I.红酒]: 1 };
  rank(s, 28);
  return s;
}

// EV28 eligible, ordinary arrival, cinnabar (no meal), wine follow-up, carry.
const carryDraws = [0, 1, 1, 0, 1];
const danceDraws = [0, 1, 1, 0, 0];

describe("EV28 cooking and returned hunting gifts", () => {
  it.each([[false, false], [true, true], [false, true], [true, false]])(
    "carries the entire soup bonus through the lap menu, AI %s -> %s", (start, end) => {
      const s = repeatedVisit(start);
      const player = s.master.state;
      player.BASE[BASE_ID.体力] = 0;
      player.BASE[BASE_ID.TSP] = 0;
      player.ABL[ABL_ID.料理技能] = player.ABL[ABL_ID.教養] = 2;
      const play = (answer?: number) => tick(s, answer, [0, 1, 3, 0, 1]);
      expect(play().pending?.previewEvents.some(e => e.text?.includes("血豆腐"))).toBe(true);
      play(1);
      expect(play(0).pending?.prompt.options.map(o => o.disabled)).toEqual([false, true, true]);
      expect(play(0).pending?.prompt.options[0]?.disabled).toBe(true);
      expect(s.master.state.BASE[BASE_ID.体力]).toBe(0);
      s.aiPresentationActive = end;
      expect(play(2).firedEventId).toBe(28);
      const settle = !start && !end;
      expect(s.master.state.BASE[BASE_ID.体力]).toBe(settle ? 100 : 0);
      expect(s.master.state.BUFF[BASE_ID.精力] ?? 0).toBe(settle ? 200 : 0);
      expect(s.master.state.EXP[EXP_ID.料理経験] ?? 0).toBe(settle ? 1 : 0);
      expect(s.charas[63]!.state.EXP[EXP_ID.料理経験] ?? 0).toBe(settle ? 1 : 0);
      expect(s.items?.[I.獣肉] ?? 0).toBe(settle ? 1 : 0);
    });

  it("uses the decoy's name only in the variant that kept it, with no coop side effect", () => {
    const s = repeatedVisit();
    s.kojoMemory = { 63: { firstTime: {}, once: {}, progress: { "0:K63_CHICKENNAME": "鸡胗" } } };
    const draws = [0, 1, 3];
    expect(tick(s, undefined, draws).pending?.previewEvents.some(e => e.text?.includes("鸡胗"))).toBe(true);
    expect(tick(s, 0, draws).firedEventId).toBe(28);
    expect(s.items?.[I.鳥肉]).toBe(3);
    expect(s.master.state.BUFF[BASE_ID.体力]).toBe(200);
    expect(s.chickenCoop).toBeUndefined();
    s.selectedKojoVariants = { 63: "alt" };
    s.time.dayIndex++;
    rank(s, 28);
    expect(tick(s, undefined, draws).pending?.previewEvents.some(e => e.text?.includes("鸡胗"))).toBe(false);
    expect(tick(s, 0, draws).firedEventId).toBe(28);
    expect(s.items?.[I.獣肉]).toBe(1);
  });

  it.each([true, false])("draws seven times from one stock snapshot, only after the final answer, AI %s", ai => {
    const s = repeatedVisit(ai);
    s.kojoMemory = { 63: { firstTime: {}, once: {}, progress: { "0:K63_KNACKER": 20 } } };
    for (let id = 600; id < 700; id++) s.items![id] = 99;
    s.items![604] = 0; // 3000, excluded even though common commissions offer it.
    s.items![614] = 98; // 1000, included in all seven draws.
    const draws = [0, 1, 1];
    const offer = tick(s, undefined, draws).pending;
    expect(offer?.prompt.options[1]?.label).toBe("这算免费提供吗？");
    expect(offer?.previewEvents.some(e => e.text?.includes("彼岸花 ×7"))).toBe(!ai);
    expect(tick(s, 1, draws).pending?.prompt.options[0]?.label).toBe("闲聊");
    expect(s.items![614]).toBe(98);
    expect(s.kojoMemory?.[63]?.firstTime['"互惠经济"']).toBeUndefined();
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    restored.aiPresentationActive = ai;
    expect(tick(restored, 0, draws).firedEventId).toBe(28);
    expect(restored.items?.[614]).toBe(ai ? 98 : 105);
    expect(restored.items?.[604] ?? 0).toBe(0);
    expect(restored.kojoMemory?.[63]?.progress?.["0:K63_KNACKER"]).toBe(ai ? 20 : 0);
    expect(restored.kojoMemory?.[63]?.firstTime['"互惠经济"']).toBe(true);
    expect(tick(restored, 0, draws).firedEventId).toBeUndefined();
    expect(restored.items?.[614]).toBe(ai ? 98 : 105);
  });

  it("checks the 20-point threshold, and still resets an earned gift if stock is full", () => {
    const s = repeatedVisit();
    s.kojoMemory = { 63: { firstTime: {}, once: {}, progress: { "0:K63_KNACKER": 19 } } };
    const draws = [0, 1, 1];
    expect(tick(s, undefined, draws).pending?.prompt.options[0]?.label).toBe("闲聊");
    expect(tick(s, 0, draws).firedEventId).toBe(28);
    expect(s.kojoMemory?.[63]?.progress?.["0:K63_KNACKER"]).toBe(19);
    s.time.dayIndex++;
    rank(s, 28);
    s.kojoMemory![63]!.progress!["0:K63_KNACKER"] = 22;
    for (let id = 600; id < 700; id++) s.items![id] = 99;
    const offer = tick(s, undefined, draws).pending;
    expect(offer?.prompt.options[0]?.label).toBe("是做饭吗？");
    expect(offer?.previewEvents.some(e => e.text?.includes("妖怪们的回礼"))).toBe(false);
    tick(s, 0, draws);
    expect(tick(s, 0, draws).firedEventId).toBe(28);
    expect(s.kojoMemory?.[63]?.progress?.["0:K63_KNACKER"]).toBe(0);
  });
});

describe("EV28 night continuations", () => {
  it.each([true, false])("resumes repeated music requests, settles one dance and no premature gifts, AI %s", ai => {
    const s = repeatedVisit(ai);
    expect(tick(s, undefined, danceDraws).pending?.eventId).toBe(28);
    expect(tick(s, 1, danceDraws).pending?.prompt.options[2]?.label).toBe("演奏音乐");
    for (let i = 0; i < 12; i++) {
      const pending = tick(s, 2, danceDraws).pending;
      expect(pending?.session.data?.history).toBe("1");
      expect(pending?.previewEvents.some(e => e.text?.includes("隔壁"))).toBe(true);
    }
    expect(s.items?.[I.红酒]).toBe(1);
    expect(s.items?.[I.辰砂]).toBeUndefined();
    expect(s.charas[63]!.state.TALENT[TALENT_ID.心情] ?? 0).toBe(0);
    const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    loaded.aiPresentationActive = ai;
    expect(tick(loaded, 1, danceDraws).firedEventId).toBe(28);
    expect(loaded.items?.[I.红酒] ?? 0).toBe(ai ? 1 : 0);
    expect(loaded.items?.[I.辰砂] ?? 0).toBe(ai ? 0 : 1);
    expect(loaded.charas[63]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(ai ? 0 : 600);
    expect(loaded.charas[63]!.state.TALENT[TALENT_ID.心情] ?? 0).toBe(ai ? 0 : 1);
    expect(loaded.kojoMemory?.[63]?.firstTime['"nightdance"']).toBe(true);
    expect(loaded.master.state.BUFF[BASE_ID.気力] ?? 0).toBe(ai ? 0 : 600);
  });

  it.each([[false, false], [true, true], [true, false], [false, true]])(
    "charges only completed laps, AI %s -> %s", (start, end) => {
      const s = repeatedVisit(start);
      const play = (answer?: number) => tick(s, answer, carryDraws);
      expect(play().pending?.eventId).toBe(28);
      expect(play(1).pending?.prompt.options[1]?.label).toBe("公主抱");
      expect(play(0).pending?.prompt.options[2]?.disabled).toBe(true);
      expect(play(0).pending?.prompt.question).toContain("2 圈");
      expect(play(1).pending?.prompt.question).toContain("3 圈");
      expect(s.master.state.BASE[BASE_ID.体力]).toBe(2000);
      s.aiPresentationActive = end;
      expect(play(2).firedEventId).toBe(28);
      const paid = !start && !end;
      const wolf = s.charas[63]!.state;
      expect(s.master.state.BASE[BASE_ID.体力]).toBe(paid ? 1800 : 2000);
      expect(s.master.state.BASE[BASE_ID.TSP]).toBe(paid ? 300 : 500);
      expect(wolf.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(paid ? 730 : 0);
      expect(wolf.CFLAG[CFLAG_ID.翌日来訪] ?? 0).toBe(paid ? 1 : 0);
      expect(s.items?.[I.红酒] ?? 0).toBe(paid ? 0 : 1);
      expect(s.flagStore[FLAG_ID.一時滞在] ?? 0).toBe(0);
    });

  it("uses strict stamina and TSP thresholds without trapping an exhausted player", () => {
    const s = repeatedVisit();
    s.master.state.BASE[BASE_ID.体力] = 100;
    s.master.state.BASE[BASE_ID.TSP] = 100;
    tick(s, undefined, carryDraws);
    tick(s, 1, carryDraws);
    const menu = tick(s, 0, carryDraws).pending?.prompt;
    expect(menu?.options.map(o => o.disabled)).toEqual([true, true, false]);
    expect(tick(s, 2, carryDraws).firedEventId).toBe(28);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100);
  });

  it("revalidates earlier answers before spending and rejects a forged lap", () => {
    const s = repeatedVisit();
    tick(s, undefined, carryDraws);
    tick(s, 1, carryDraws);
    tick(s, 0, carryDraws);
    s.dailyEventSession!.data!.history = "100";
    s.master.state.BASE[BASE_ID.体力] = 50;
    const rejected = tick(s, 0, carryDraws);
    expect(rejected.diagnostics).toHaveLength(1);
    expect(s.items?.[I.红酒]).toBe(1);
    expect(s.items?.[I.辰砂]).toBeUndefined();
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(50);
  });

  it.each([true, false])("orders the whole night once across a saved invitation, AI %s", ai => {
    const s = repeatedVisit(ai);
    s.time.tickValue = 33 * 1440 + 1200;
    s.master.homeLocation = s.homeLocation;
    s.masterWakeMinute = 480;
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 480, forced: false };
    s.time.dayIndex = 34;
    rank(s, 28);
    s.time.dayIndex = 33;
    // The scheduler also consumes draws before the 40-slot night shuffle.
    const settle = (game: GameState, value?: number) => finishPlayerSleep(game, () => 0, undefined, createRng(732), {
      sleepSeed: 732, ...(value !== undefined ? { answer: { kind: "pick_one" as const, value } } : {}),
    });
    const pending = settle(s).pendingDailyEvent;
    expect(pending?.eventId).toBe(28);
    expect(pending?.session.originalNight).toBe(!ai);
    expect(s.time.dayIndex).toBe(33);
    s.dailyEventSession = pending!.session;
    const next = settle(s, 1).pendingDailyEvent;
    expect(next?.prompt.options[2]?.label).toBe("演奏音乐");
    expect(s.items?.[I.红酒]).toBe(1);
    s.dailyEventSession = next!.session;
    const saved = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    saved.aiPresentationActive = ai;
    expect(saved.dailyEventSession?.originalNight).toBe(!ai);
    expect(saved.dailyEventSession?.dailyEventDraw).toEqual(expect.any(Number));
    expect(saved.dailyEventSession?.dailyEventDraw).toBe(pending?.session.dailyEventDraw);
    const end = settle(saved, 0);
    expect(end.pendingDailyEvent).toBeUndefined();
    expect(end.dailyEventDiagnostics).toBeUndefined();
    expect(saved.time.dayIndex).toBe(34);
    expect(saved.dailyEventLastRunDay).toBe(34);
    expect(saved.items?.[I.红酒] ?? 0).toBe(ai ? 1 : 0);
    expect(saved.charas[63]!.state.TALENT[TALENT_ID.心情] ?? 0).toBe(ai ? 0 : 1);
  });

  it("sends the two later visits down the authored wish and neighbor routes", () => {
    const s = repeatedVisit();
    const wolf = s.charas[63]!.state;
    wolf.CFLAG[CFLAG_ID.允许无套] = 2;
    s.kojoMemory = { 63: { firstTime: {}, once: {}, progress: { "0:K63_SAILOR_CALLNAME": "着ない" } } };
    expect(tick(s, undefined, carryDraws).pending?.prompt.options[0]?.label).toBe("有孩子会很开心");
    expect(tick(s, 1, carryDraws).firedEventId).toBe(28);
    expect(s.charas[63]!.state.TALENT[TALENT_ID.妊娠願望]).toBe(1);
    expect(s.charas[63]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(10);
    restoreTemporaryStayovers(s);
    s.time.dayIndex++;
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 230;
    s.master.state.BASE[BASE_ID.精力] = 1000;
    s.master.state.BASE[BASE_ID.体力] = 2000;
    rank(s, 28);
    expect(tick(s, undefined, carryDraws).pending?.prompt.options[2]?.label).toBe("狩猎大灰狼");
    expect(tick(s, 2, carryDraws).pending?.prompt.options[0]?.label).toBe("常有的事");
    expect(tick(s, 0, carryDraws).firedEventId).toBe(28);
    expect(s.charas[73]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(500);
    expect(s.charas[73]!.state.TALENT[TALENT_ID.心情]).toBe(-1);
    expect(s.dailyEventFlags?.[28]).toBe(3);
    expect(s.master.state.CFLAG[CFLAG_ID.徹夜]).toBe(1);
  });

  it("falls asleep after four laps, greets once, follows and returns to the original address", () => {
    const s = repeatedVisit();
    const play = (answer?: number) => tick(s, answer, carryDraws);
    play(); play(1); play(2);
    for (let i = 0; i < 3; i++) expect(play(0).pending?.eventId).toBe(28);
    expect(s.flagStore[FLAG_ID.一時滞在]).toBeUndefined();
    expect(play(0).firedEventId).toBe(28);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(s.flagStore[FLAG_ID.一時滞在]).toBe(63);
    const wolf = s.charas[63]!;
    const flags = wolf.state.CFLAG;
    expect(flags[CFLAG_ID.本来の初期位置]).toBe(432);
    expect(flags[CFLAG_ID.初期位置]).toBe(15);
    const greetings = runMorning(s, { now: () => 77, rng: rng() });
    expect(greetings.filter(e => e.kind === "DIALOGUE_LINE" && e.text.includes("早上好"))).toHaveLength(1);
    expect(runMorning(s, { now: () => 78, rng: rng() })).toEqual([]);
    expect(wolf.location).toBe("神社:霊夢私室");
    expect(wolf.state.EXP[EXP_ID.接吻経験]).toBe(1);
    expect(wolf.state.TCVAR[TCVAR_ID.K63_留宿问候]).toBe(1);
    expect(flags[CFLAG_ID.影狼留宿]).toBe(0);
    expect(flags[CFLAG_ID.同行]).toBe(600);
    expect(restoreTemporaryStayovers(s)).toBe(1);
    expect(flags[CFLAG_ID.初期位置]).toBe(432);
    expect(flags[CFLAG_ID.神社在住]).toBe(0);
    expect(wolf.homeLocation).toBe("迷途竹林:影狼的家");
    expect(restoreTemporaryStayovers(s)).toBe(0);
  });

  it("does not replace a prior guest or a return address, and handles the bamboo forest locally", () => {
    const s = repeatedVisit();
    s.flagStore[FLAG_ID.一時滞在] = 73;
    expect(applyKagerouStayover(s)).toBe(false);
    expect(s.flagStore[FLAG_ID.一時滞在]).toBe(73);
    s.flagStore[FLAG_ID.一時滞在] = 0;
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 416;
    expect(applyKagerouStayover(s)).toBe(true);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.影狼留宿]).toBe(1);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.初期位置]).toBe(432);
    expect(s.flagStore[FLAG_ID.一時滞在]).toBe(0);
  });

  it.each([true, false])("keeps the chosen form of address and delegates night changes exactly once, AI %s", ai => {
    const s = repeatedVisit(ai);
    s.charas[63]!.state.CFLAG[CFLAG_ID.允许无套] = 2;
    expect(tick(s).pending?.prompt.question).toContain("裙摆");
    expect(tick(s, 0).pending?.eventId).toBe(28);
    expect(tick(s, 1).pending?.prompt.options).toHaveLength(4);
    expect(s.items?.[I.野雞肉]).toBeUndefined();
    expect(tick(s, 1).firedEventId).toBe(28);
    expect(s.kojoMemory?.[63]?.progress?.["0:K63_SAILOR_CALLNAME"]).toBe("前辈");
    expect(s.items?.[I.野雞肉] ?? 0).toBe(ai ? 0 : 2);
    const t = s.charas[63]!.state;
    expect(t.EXP[EXP_ID.Ｖ性交経験] ?? 0).toBe(ai ? 0 : 7);
    expect(t.EXP[EXP_ID.Ｃ絶頂経験] ?? 0).toBe(ai ? 0 : 3);
    expect(t.EXP[EXP_ID.Ｖ絶頂経験] ?? 0).toBe(ai ? 0 : 21);
    expect(t.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(ai ? 0 : 140);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(ai ? 2000 : 800);
    expect(s.master.state.BASE[BASE_ID.精力]).toBe(ai ? 1000 : 580);
    expect(t.EX[EX_ID.膣内精液] ?? 0).toBe(ai ? 0 : 420);
    expect(t.EX[EX_ID.子宮内精液] ?? 0).toBe(ai ? 0 : 135);
    expect(t.CFLAG[2000] ?? 0).toBe(ai ? 0 : 135);
    expect(s.flagStore[FLAG_ID.一時滞在] ?? 0).toBe(ai ? 0 : 63);
  });
});

function repeatWorkplace(ai = false, debt = 0) {
  const s = repeatedVisit(ai);
  s.money = 35_000;
  s.time.season = 1;
  s.dailyEventFlags![29] = debt ? 3 : 1;
  s.dlcSavedata = { [KEY.K63_KENGAKU]: 1, [KEY.FLAG_DAILY_EV29_DEBT]: debt };
  rank(s, 29);
  return s;
}

describe("EV29 return visits and payment continuations", () => {
  it("restores a first unpaid bill through the real sleep continuation, advancing only one day", () => {
    const s = repeatWorkplace();
    delete s.dailyEventFlags![29];
    s.money = 0;
    s.time.tickValue = 33 * 1440 + 1200;
    s.master.homeLocation = s.homeLocation;
    s.masterWakeMinute = 480;
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 480, forced: false };
    s.time.dayIndex = 34;
    rank(s, 29);
    s.time.dayIndex = 33;
    const advance = (state: GameState, value?: number) => finishPlayerSleep(state, () => 0, undefined, createRng(732), {
      sleepSeed: 732, ...(value !== undefined ? { answer: { kind: "pick_one" as const, value } } : {}),
    });
    for (const answer of [undefined, 0, 1, 1]) {
      const result = advance(s, answer);
      expect(result.dailyEventDiagnostics).toBeUndefined();
      expect(result.pendingDailyEvent?.eventId).toBe(29);
      expect(s.time.dayIndex).toBe(33);
      expect(s.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(0);
      expect(s.dlcSavedata?.[KEY.K63_KENGAKU]).toBe(1);
      s.dailyEventSession = result.pendingDailyEvent!.session;
    }
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    expect(restored.dailyEventSession?.prompt?.options[0]?.label).toBe("马上还你");
    const end = advance(restored, 0);
    expect(end.dailyEventDiagnostics).toBeUndefined();
    expect(end.pendingDailyEvent).toBeUndefined();
    expect(restored.time.dayIndex).toBe(34);
    expect(restored.dailyEventLastRunDay).toBe(34);
    expect(restored.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(10_000);
    expect(restored.dlcSavedata?.[KEY.K63_KENGAKU]).toBe(0);
    expect(restored.dlcSavedata?.[KEY.FLAG_DAILY_EV29_LASTTIME]).toBe(34);
  });

  it.each([[0, 5_000, 0, 2, 200], [1, 25_000, 20_000, 2, 100], [2, 35_000, 30_000, 0, 0]])(
    "rechecks an outstanding invoice and applies answer %i once", (answer, money, debt, paid, favor) => {
      const s = repeatWorkplace(false, 20_000);
      tick(s);
      expect(tick(s, 2).pending?.prompt.options.map(o => o.label)).toEqual(["全部还清", "只付今天的账单", "赊账"]);
      expect(s.money).toBe(35_000);
      const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
      expect(tick(loaded, answer).firedEventId).toBe(29);
      expect(loaded.money).toBe(money);
      expect(loaded.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(debt);
      expect(loaded.dlcSavedata?.[KEY.FLAG_DAILY_EV29_PAID] ?? 0).toBe(paid);
      expect(loaded.charas[73]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(favor);
      expect(loaded.master.state.BUFF[BASE_ID.体力]).toBe(150);
      expect(tick(loaded, answer).firedEventId).toBeUndefined();
      expect(loaded.money).toBe(money);
    });

  it("finish of a legacy invoice does not reinterpret a saved answer as the extra question", () => {
    const s = repeatWorkplace();
    tick(s); tick(s, 0);
    delete s.dailyEventSession!.data!.extended;
    delete s.dailyEventSession!.data!.invoice;
    expect(tick(s, 1).firedEventId).toBe(29);
    expect(s.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(10_000);
  });

  it("keeps the first borrowing exchange at the deepest order loop and commits after loading", () => {
    const s = repeatWorkplace();
    s.dlcSavedata![KEY.DAILY_EV29_NIKOMI] = 4;
    expect(tick(s).pending?.prompt.options[4]?.disabled).toBe(false);
    tick(s, 4); tick(s, 4);
    expect(tick(s, 4).pending?.prompt.options[4]?.disabled).toBe(true);
    const bad = structuredClone(s);
    expect(tick(bad, 4).diagnostics[0]?.phase).toBe("effect");
    expect(bad.charas[63]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBeUndefined();
    expect(tick(s, 3).pending?.prompt.options[0]?.label).toBe("好吃");
    expect(tick(s, 0).pending?.prompt.options[1]?.label).toBe("不支付");
    expect(tick(s, 1).pending?.session.data?.history).toBe("444301");
    expect(s.dlcSavedata?.[KEY.DAILY_EV29_NIKOMI]).toBe(4);
    expect(s.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(0);
    expect(s.master.state.BUFF[BASE_ID.体力]).toBeUndefined();
    const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    expect(tick(loaded, 0).firedEventId).toBe(29);
    expect(loaded.charas[63]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(200);
    expect(loaded.dlcSavedata?.[KEY.DAILY_EV29_NIKOMI]).toBe(5);
    expect(loaded.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(10_000);
    expect(loaded.money).toBe(35_000);
    expect(loaded.dailyEventFlags?.[29]).toBe(3);
  });

  it("can disable AI after a payment question without restoring a suspended charge", () => {
    const s = repeatWorkplace();
    tick(s); tick(s, 0);
    s.aiPresentationActive = true;
    expect(tick(s, 1).pending?.prompt.options[0]?.label).toBe("马上还你");
    delete s.aiPresentationActive;
    expect(tick(s, 1).firedEventId).toBe(29);
    expect(s.money).toBe(35_000);
    expect(s.dlcSavedata?.[KEY.FLAG_DAILY_EV29_DEBT]).toBe(0);
    expect(s.charas[73]!.state.CFLAG[CFLAG_ID.好感度]).toBeUndefined();
    expect(s.master.state.BUFF[BASE_ID.体力]).toBeUndefined();
  });

  it.each([true, false])("keeps a valid overnight branch after two touches, AI %s", ai => {
    const s = repeatWorkplace(ai);
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 416;
    s.homeLocation = s.master.location = "迷途竹林:自室";
    s.charas[63]!.state.CFLAG[CFLAG_ID.允许无套] = 2;
    s.charas[63]!.state.CFLAG[CFLAG_ID.溜まってる度] = 1100;
    rank(s, 29);
    expect(tick(s).pending?.eventId).toBe(29);
    expect(tick(s, 4).pending?.eventId).toBe(29);
    expect(tick(s, 4).pending?.eventId).toBe(29);
    expect(tick(s, 1).pending?.eventId).toBe(29);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(1100);
    const result = tick(s, 0);
    expect(result.firedEventId).toBe(29);
    expect(result.events.some(e => e.text?.includes("两个人独处"))).toBe(true);
    expect(s.charas[63]!.state.EXP[EXP_ID.Ｖ性交経験] ?? 0).toBe(ai ? 0 : 4);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.影狼留宿] ?? 0).toBe(ai ? 0 : 1);
    expect(s.charas[63]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(ai ? 1100 : 0);
    expect(s.money).toBe(ai ? 35_000 : 25_000);
  });
});
