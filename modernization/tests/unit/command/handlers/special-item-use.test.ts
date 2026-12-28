import { describe, expect, it } from "vitest";
import { itemUse490HandlerEntry as entry } from "../../../../runtime/command/handlers/item-use.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { activeGarden, isGardenValid, isHeat } from "../../../../runtime/state/incense.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { computeConsentJudgement } from "../../../../runtime/state/attitude.js";
import { applyNaturalDrift } from "../../../../runtime/state/base-natural-drift.js";
import { settleAmbientScent, settleSourcePalam } from "../../../../runtime/command/source-check.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, PALAM_ID, PALAMLV, TALENT_ID, TCVAR_ID, advanceTimeTicks } from "../../../../runtime/state/settlement.js";
import { ITEM_ID, itemCount } from "../../../../runtime/state/items.js";
import { TFLAG_ID, beginTurnContext, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { COMMISSION_DEFS, COMMISSION_PROGRESS, setNewCommission } from "../../../../runtime/state/commission.js";
import { currentRegionWeather } from "../../../../runtime/weather/region-override.js";
import { WEATHER_ID, WIND_ID } from "../../../../runtime/weather/constants.js";
import { ensureWeatherState } from "../../../../runtime/state/weather-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const zeroRng = { int: () => 0, next: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function seed() {
  const s = buildEmptyGameState();
  s.master.location = "神社:庭";
  s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 };
  s.master.state.MAXBASE[BASE_ID.気力] = 1000;
  s.master.state.BASE[BASE_ID.気力] = 400;
  s.master.state.MAXBASE[BASE_ID.TSP] = 100;
  s.master.state.BASE[BASE_ID.TSP] = 100;
  s.items = { 521: 5, 530: 2, 121: 1, 501: 2, 514: 2 };
  return s;
}

function npc(state = seed(), id: number, location = state.master.location, callName = `角色${id}`) {
  const slot = { charaNum: id, location, callName, state: emptyCharaSlotState() };
  slot.state.MAXBASE[BASE_ID.理性] = 1000;
  slot.state.BASE[BASE_ID.理性] = 300;
  slot.state.MAXBASE[BASE_ID.情緒] = 1000;
  slot.state.BASE[BASE_ID.情緒] = 200;
  slot.state.BASE[BASE_ID.憤怒] = 200;
  state.charas[id] = slot;
  return slot;
}

function ctx(state = seed(), values: (string | number)[] = [], target = 0): CommandContext {
  return { state, actor: 0, target, commandNo: 490, rng: zeroRng, now: () => 0, promptAnswer: { kind: "pick_sequence", values } };
}

describe("COM490 / 516 day-scoped garden", () => {
  function prepared() {
    const s = seed();
    s.master.location = "神社:境内";
    s.items![ITEM_ID.毒气花园] = 2;
    return s;
  }

  it("plants once, marks a room rather than a person and clears at day end", () => {
    const s = prepared();
    const next = entry.handler(ctx(s, ["use:516"])).state;
    expect(getTflag(s, TFLAG_ID.GG設置位置)).toBe(0);
    expect(getTflag(next, TFLAG_ID.GG設置位置)).toBe(2);
    expect(next.time.tickValue).toBe(605);
    expect(itemCount(next, ITEM_ID.毒气花园)).toBe(1);
    expect(entry.handler(ctx(next, ["use:516"])).state).toEqual(next);
    next.master.location = "神社:庭";
    expect(entry.handler(ctx(next, ["use:516"])).state).toEqual(next);
    const visitor = npc(next, 1, "神社:境内");
    expect(isHeat(next, visitor)).toBe(true);
    expect(isGardenValid(next, next.master)).toBe(false);
    expect(isGardenValid(next, npc(next, 2))).toBe(false);
    visitor.state.TALENT[TALENT_ID.人形] = 1;
    expect(isGardenValid(next, visitor)).toBe(false);
    visitor.state.TALENT[TALENT_ID.人形] = 0;
    visitor.state.TALENT[TALENT_ID.薬毒耐性] = 1;
    expect(isGardenValid(next, visitor)).toBe(false);
    visitor.state.TALENT[TALENT_ID.薬毒耐性] = 0;
    runDayEnd(next);
    expect(getTflag(next, TFLAG_ID.GG設置位置)).toBe(0);
    expect(isHeat(next, visitor)).toBe(false);
  });

  it("rejects indoors, unknown places, invalid payloads, witnesses, time-stop observers and AI", () => {
    const s = prepared();
    for (const loc of ["神社:居間", "未知地点"]) {
      s.master.location = loc;
      expect(entry.handler(ctx(s, ["use:516"])).state).toEqual(s);
    }
    s.master.location = "神社:境内";
    expect(entry.handler(ctx(s, ["use:516", "confirm"])).state).toEqual(s);
    s.aiPresentationActive = true;
    expect(entry.prompt!(ctx(s))?.options.find(o => o.id === "use:516")).toMatchObject({ disabled: true, detail: expect.stringContaining("AI") });
    expect(entry.handler(ctx(s, ["use:516"])).state).toEqual(s);
    delete s.aiPresentationActive;
    const other = npc(s, 1);
    expect(entry.handler(ctx(s, ["use:516"])).state).toEqual(s);
    s.flagStore[FLAG_ID.時間停止] = 1;
    other.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    expect(entry.handler(ctx(s, ["use:516"])).state).toEqual(s);
    other.state.CFLAG[CFLAG_ID.時間停止行動] = 0;
    const next = entry.handler(ctx(s, ["use:516"])).state;
    expect(next.master.state.BASE[BASE_ID.TSP]).toBe(95);
    expect(next.time.tickValue).toBe(600);
    expect(itemCount(next, ITEM_ID.毒气花园)).toBe(1);
  });

  it("applies the trait-adjusted home/away rates before checking the heat threshold", () => {
    const s = prepared();
    const visitor = npc(s, 1);
    const v = visitor.state;
    v.BASE[BASE_ID.理性] = 40;
    v.CFLAG[CFLAG_ID.溜まってる度] = 980;
    v.PALAM[PALAM_ID.欲情] = PALAMLV[5]!;
    applyNaturalDrift(visitor, s.master.location, 10, { garden: "home", randomInt: () => 0 });
    expect(v.BASE[BASE_ID.理性]).toBe(0);
    expect(v.CFLAG[CFLAG_ID.溜まってる度]).toBe(1000);
    expect(v.TCVAR[TCVAR_ID.発情]).toBe(1);
    const away = npc(s, 2);
    away.state.TALENT[TALENT_ID.自制心] = 1;
    applyNaturalDrift(away, s.master.location, 10, { garden: "away" });
    expect(away.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(5);
  });

  it("chooses garden before incense for attitude, incense before garden for CUP, and suspends both new modifiers under AI", () => {
    const s = prepared();
    const v = npc(s, 1);
    const score = () => computeConsentJudgement(v, s.master, s);
    const pleasure = () => {
      const slot = structuredClone(v);
      slot.state.CUP[PALAM_ID.快Ｃ] = 100;
      let amount = 0;
      settleSourcePalam(s, slot, s.master, {}, { beforeApply(t) { amount = t.state.CUP[PALAM_ID.快Ｃ]!; } });
      return amount;
    };
    const baseline = score();
    // The original default difficulty applies after the one scent bonus.
    expect(pleasure()).toBe(120);
    setTflag(s, TFLAG_ID.GG設置位置, 2);
    expect(pleasure()).toBe(144);
    setTflag(s, TFLAG_ID.仙香玉兎, 30);
    expect(pleasure()).toBe(156);
    expect(score()).toBe(baseline + 40);
    v.state.TCVAR[TCVAR_ID.催情薬] = 1;
    expect(score()).toBe(baseline + 70);
    v.state.TCVAR[TCVAR_ID.発情] = 1;
    expect(score()).toBe(baseline + 90);
    s.aiPresentationActive = true;
    expect(activeGarden(s, v)).toBe(false);
    expect(isGardenValid(s, v)).toBe(true);
    expect(score()).toBe(baseline);
    expect(pleasure()).toBe(100);
  });

  it("settles one exposure per command, including off-room visitors, with no unrelated CUP flush", () => {
    const s = prepared();
    const v = npc(s, 1);
    v.state.CUP[PALAM_ID.好意] = 10;
    setTflag(s, TFLAG_ID.GG設置位置, 2);
    function gain() {
      const next = structuredClone(s);
      next.time.tickValue += 10;
      settleAmbientScent(s, next, zeroRng);
      expect(next.charas[1]!.state.CUP).toEqual(v.state.CUP);
      return next.charas[1]!.state.PALAM[PALAM_ID.欲情] ?? 0;
    }
    const single = gain();
    expect(single).toBeGreaterThan(0);
    setTflag(s, TFLAG_ID.仙香玉兎, 15);
    expect(gain()).toBe(single);
    s.master.location = "神社:居間";
    expect(gain()).toBe(single);
    s.aiPresentationActive = true;
    expect(gain()).toBe(0);
    delete s.aiPresentationActive;
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(gain()).toBe(0);
  });
});

describe("COM490 special item menu", () => {
  it("changes current-region weather once and rejects a second report under the weather lock", () => {
    const state = seed();
    state.items![995] = 2;
    ensureWeatherState(state).gensokyoWindVeSystem[0] = WIND_ID.强风;
    expect(entry.prompt!(ctx(state, ["use:995"]))?.options).toHaveLength(16);
    const incomplete = entry.handler(ctx(state, ["use:995"]));
    expect(incomplete.state).toEqual(state);
    const result = entry.handler(ctx(state, ["use:995", WEATHER_ID.雨]));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 995)).toBe(1);
    expect(currentRegionWeather(result.state)).toMatchObject({ weatherIndex: WEATHER_ID.雨, windIndex: WIND_ID.无风 });
    expect(result.state.weather?.forbiddenChangeWeather).toBe(1);
    expect(entry.handler(ctx(result.state, ["use:995", WEATHER_ID.晴])).state).toEqual(result.state);
    expect(itemCount(state, 995)).toBe(2);
  });
  it("exposes the book in the normal picker and allows self-use while focusing a character", () => {
    const state = seed();
    npc(state, 11);
    expect(entry.stagedPrompt).toBe(true);
    expect(entry.prompt!(ctx(state, [], 11))?.options.some(option => option.id === "self")).toBe(true);
    expect(entry.prompt!(ctx(state, ["self"], 11))?.options.some(option => option.id === "use:521")).toBe(true);
    expect(entry.prompt!(ctx(state, ["self", "use:521"], 11))?.options.some(option => option.id === "luck")).toBe(true);
    expect(entry.handler(ctx(state, ["self", "use:521"], 11)).state).toEqual(state);
    const result = entry.handler(ctx(state, ["self", "use:521", "luck"], 11));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 521)).toBe(4);
    expect(result.state.time.tickValue).toBe(605);
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(3);
    expect(getTflag(beginTurnContext(result.state, 445), TFLAG_ID.幸運補正)).toBe(3);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(521);
    expect(getTflag(result.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(0);
    expect(state.items?.[521]).toBe(5);
  });

  it("supports repeated praise as an ephemeral choice and blocks already-drawn fortune", () => {
    const state = seed();
    expect(entry.prompt!(ctx(state, ["use:521", "praise"]))?.question).toContain("回以一个赞");
    expect(entry.handler(ctx(state, ["use:521", "praise"])).state).toEqual(state);
    state.flagStore[FLAG_ID.おみくじ] = 2;
    expect(entry.prompt!(ctx(state, ["use:521"]))?.options.find(option => option.id === "luck")?.disabled).toBe(true);
    expect(entry.handler(ctx(state, ["use:521", "luck"])).state).toEqual(state);
    const result = entry.handler(ctx(state, ["use:521", "praise", "praise", "offering"]));
    expect(result.state.master.state.MAXBASE[BASE_ID.TSP]).toBe(200);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(200);
    expect(result.state.master.state.BUFF[BASE_ID.TSP]).toBe(100);
    expect(itemCount(result.state, 521)).toBe(4);
  });

  it("automatically resolves the book when Reimu is present, affecting only characters in the current room", () => {
    const state = seed();
    npc(state, 1);
    npc(state, 11);
    npc(state, 14, "神社:境内");
    expect(entry.prompt!(ctx(state, ["use:521"]))).toBeNull();
    const result = entry.handler(ctx(state, ["use:521"]));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, ITEM_ID.易書)).toBe(4);
    expect(result.state.charas[11]!.state.BASE[BASE_ID.理性]).toBe(1000);
    expect(result.state.charas[11]!.state.BASE[BASE_ID.情緒]).toBe(0);
    expect(result.state.charas[14]!.state.BASE[BASE_ID.理性]).toBe(300);
  });

  it("reveals an existing available commission without accepting or creating a request", () => {
    const state = seed();
    npc(state, 10, "神社:境内", "萃香");
    const def = COMMISSION_DEFS.find(entry => entry.clientId === 10 && entry.localId === 101)!;
    expect(setNewCommission(state, 10, def, COMMISSION_PROGRESS.Offered)).toBe(true);
    const result = entry.handler(ctx(state, ["use:521", "help"]));
    expect(result.outcome).toBe("ok");
    expect(result.events.some(event => "text" in event && event.text.includes("萃香正在寻求帮助"))).toBe(true);
    expect(result.state.charas[10]!.state.CFLAG[CFLAG_ID.依頼状況]).toBe(COMMISSION_PROGRESS.Offered);
    expect(result.state.commissions?.slots).toEqual([]);
  });

  it("the book's grooming action spends TSP and restores the authored fraction of energy", () => {
    const state = seed();
    const result = entry.handler(ctx(state, ["use:521", "nails"]));
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(440);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(80);
    state.master.state.BASE[BASE_ID.TSP] = 19;
    expect(entry.handler(ctx(state, ["use:521", "nails"])).state).toEqual(state);
  });

  it("applies a miracle stone only to a selected eligible character, then supports the book's exact removal cost", () => {
    const state = seed();
    npc(state, 11, "神社:境内");
    npc(state, 14).state.CFLAG[CFLAG_ID.出禁] = 1;
    npc(state, 20).state.CFLAG[CFLAG_ID.体目当て] = 1;
    const prompt = entry.prompt!(ctx(state, ["use:530"]));
    expect(prompt?.options.map(option => option.id)).toEqual(["recipient:11"]);
    expect(entry.handler(ctx(state, ["use:530", "recipient:14"])).state).toEqual(state);
    const applied = entry.handler(ctx(state, ["use:530", "recipient:11"]));
    expect(applied.outcome).toBe("ok");
    expect(applied.state.charas[11]!.state.CFLAG[CFLAG_ID.体目当て]).toBe(1);
    expect(itemCount(applied.state, 530)).toBe(1);
    expect(entry.handler(ctx(applied.state, ["use:521", "remove", "recipient:11"])).state).toEqual(applied.state);
    applied.state.casinoChips = 100;
    expect(entry.prompt!(ctx(applied.state, ["use:521", "remove"]))?.options.map(option => option.id)).toContain("recipient:11");
    const removed = entry.handler(ctx(applied.state, ["use:521", "remove", "recipient:11"]));
    expect(removed.outcome).toBe("ok");
    expect(removed.state.charas[11]!.state.CFLAG[CFLAG_ID.体目当て]).toBe(0);
    expect(removed.state.charas[20]!.state.CFLAG[CFLAG_ID.体目当て]).toBe(1);
    expect(removed.state.casinoChips).toBe(0);
    expect(removed.state.time.tickValue).toBe(635);
    expect(itemCount(removed.state, 521)).toBe(4);
  });

  it("respects the stone's existing relationship branch without setting a persistent mark", () => {
    const state = seed();
    npc(state, 11).state.TALENT[TALENT_ID.恋慕] = 1;
    const result = entry.handler(ctx(state, ["use:530", "recipient:11"]));
    expect(result.state.charas[11]!.state.TCVAR[TCVAR_ID.発情]).toBe(1);
    expect(result.state.charas[11]!.state.CFLAG[CFLAG_ID.体目当て]).toBeUndefined();
  });

  it("uses ordinary items during time stop for TSP while the book remains gated", () => {
    const state = seed();
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(entry.handler(ctx(state, ["use:521", "luck"])).state).toEqual(state);
    const result = entry.handler(ctx(state, ["use:501"]));
    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(600);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(95);
    expect(itemCount(result.state, 501)).toBe(1);
  });

  it("guards remote or sleeping recipients and the corresponding hunger clocks", () => {
    const state = seed();
    npc(state, 11, "神社:境内");
    expect(entry.handler(ctx(state, ["use:501"], 11)).state).toEqual(state);
    state.charas[11]!.location = state.master.location;
    state.charas[11]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(entry.handler(ctx(state, ["use:501"], 11)).state).toEqual(state);
    state.master.state.TCVAR[TCVAR_ID.甜点空腹時刻] = 700;
    expect(entry.handler(ctx(state, ["use:121"])).state).toEqual(state);
  });

  it("applies incense only to same-room susceptible characters and expires exactly once", () => {
    const state = seed();
    const local = npc(state, 11);
    const remote = npc(state, 12, "神社:境内");
    const immune = npc(state, 13);
    immune.state.TALENT[TALENT_ID.薬毒耐性] = 1;
    const result = entry.handler(ctx(state, ["use:514"]));
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.仙香玉兎)).toBe(235);
    expect(result.state.charas[11]!.state.BASE[BASE_ID.情緒]).toBeGreaterThan(local.state.BASE[BASE_ID.情緒]!);
    expect(result.state.charas[11]!.state.BASE[BASE_ID.理性]).toBeLessThan(local.state.BASE[BASE_ID.理性]!);
    expect(result.state.charas[12]!.state.BASE[BASE_ID.情緒]).toBe(remote.state.BASE[BASE_ID.情緒]);
    expect(result.state.charas[13]!.state.BASE[BASE_ID.情緒]).toBe(immune.state.BASE[BASE_ID.情緒]);
    const long = structuredClone(result.state);
    const split = structuredClone(result.state);
    advanceTimeTicks(long, 20);
    advanceTimeTicks(split, 7);
    advanceTimeTicks(split, 13);
    expect(long.charas[11]!.state.BASE).toEqual(split.charas[11]!.state.BASE);
    expect(getTflag(long, TFLAG_ID.仙香玉兎)).toBe(215);
    advanceTimeTicks(long, 215);
    expect(getTflag(long, TFLAG_ID.仙香玉兎)).toBe(0);
    expect(entry.handler(ctx(long, ["use:514"])).outcome).toBe("ok");
  });
});
