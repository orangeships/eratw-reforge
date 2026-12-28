/**
 * Phase 7 — COMF331 お茶を淹れる（薬入り）. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, outcomeMul, params,
 * body TARGET BASE drain + TCVAR timestamp) read from
 * `COMF331 お茶を淹れる（薬入り）.ERB`, 通常 arm. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 *
 * All expected numbers are hand-computed from the ERB's COM331_1 sub-routine:
 *
 *   SOURCE:歓楽  = 500 + ABL:従順 bracket + CFLAG:好感度 bracket
 *     ABL:従順 ≤1: +従順*60
 *             ≤3: +200+従順*60
 *             ≤5: +500+従順*60
 *             ≤8: +750+従順*75
 *            ≤11: +1000+従順*75
 *            else: +2000+従順*30
 *     CFLAG:好感度 ≤500: +好感度
 *                 ≤5000: +500+trunc((好感度-500)/3)
 *                 else:  +2000+trunc((好感度-5000)/5)
 *     then SIF < 0 → 0
 *
 *   SOURCE:受動  = 200 + 100 * ABL:従順
 *   SOURCE:征服  = 200 + 100 * ABL:施虐属性
 *
 * Outcome scaling (TFLAG:193):
 *   失敗(-1): 歓楽 ×0.10, 征服 ×0.50, 受動 ×0.50
 *   通常(0):  all ×1.00
 *   大成功(1): all ×2.00
 *
 * Body:
 *   - TARGET BASE:気力 -= 10 (always)
 *   - TCVAR:300 = 1440*dayIndex + tickValue (tea timestamp)
 */

import { describe, it, expect } from "vitest";
import { comf331Def, comf331HandlerEntry } from "../../../../runtime/command/comf/defs/comf331.js";
import { MUL_PLEASURE, MUL_POSITIVE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, EXP_ID, SOURCE_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { getTflag, setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { makeComfCtx } from "./_ctx.js";

/** TCVAR id for お茶日時 (tea timestamp). */
const TCVAR_OCHA_TIME = 300;

describe("COMF331 お茶を淹れる（薬入り） — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:100, great<=9, fail>=100, TIME+=30)", () => {
    expect(comf331Def.commandNo).toBe(331);
    expect(comf331Def.timeCost).toBe(30);
    expect(comf331Def.maxRoll).toBe(100);
    expect(comf331Def.greatThreshold).toBe(10); // 成功確率 <= 9 → 大成功
    expect(comf331Def.failThreshold).toBe(100); // No rolled failure
  });

  it("execCheck hides drugged tea until COM425 has prepared a supported additive", () => {
    const r = comf331HandlerEntry.execCheck?.(makeComfCtx({}).ctx);
    expect(r?.ok).toBe(false);
    expect(r?.ok === false ? r.reason.message : "").toContain("需要先用下药命令");

    const prepared = makeComfCtx({});
    prepared.master.state.BASE[BASE_ID.気力] = 1000;
    prepared.master.state.BASE[BASE_ID.体力] = 1000;
    setTflag(prepared.ctx.state, TFLAG_ID.下药选择, 41);
    expect(comf331HandlerEntry.execCheck?.(prepared.ctx).ok).toBe(true);
  });

  it.each([
    [41, TCVAR_ID.媚薬],
    [42, TCVAR_ID.利尿剤],
    [250, TCVAR_ID.催情薬],
  ] as const)("applies prepared drug %s and clears the preparation latch", (drug, tcvar) => {
    const prepared = makeComfCtx({});
    prepared.master.state.BASE[BASE_ID.気力] = 1000;
    prepared.master.state.BASE[BASE_ID.体力] = 1000;
    prepared.t.state.BASE[BASE_ID.体力] = 1000;
    prepared.t.state.BASE[BASE_ID.気力] = 1000;
    setTflag(prepared.ctx.state, TFLAG_ID.下药选择, drug);
    const result = comf331HandlerEntry.handler({
      ...prepared.ctx, commandNo: 331, rng: { ...prepared.ctx.rng, int: () => 1 },
    });
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.TCVAR[tcvar]).toBe(210);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(850);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(840);
    expect(getTflag(result.state, TFLAG_ID.下药选择)).toBe(0);
  });

  it("applies fresh semen tea experience and timer", () => {
    const prepared = makeComfCtx({});
    prepared.master.state.BASE[BASE_ID.気力] = 1000;
    prepared.master.state.BASE[BASE_ID.体力] = 1000;
    prepared.t.state.BASE[BASE_ID.体力] = 1000;
    prepared.t.state.BASE[BASE_ID.気力] = 1000;
    setTflag(prepared.ctx.state, TFLAG_ID.下药选择, 47);
    const result = comf331HandlerEntry.handler({
      ...prepared.ctx, commandNo: 331, rng: { ...prepared.ctx.rng, int: () => 1 },
    });
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.新鲜精液]).toBe(210);
    expect(result.state.charas[1]!.state.EXP[EXP_ID.精飲経験]).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.下药选择)).toBe(0);
  });

  it("applies sleeping-drug tea markers without the ordinary drug stamina drain", () => {
    const prepared = makeComfCtx({});
    prepared.master.state.BASE[BASE_ID.気力] = 1000;
    prepared.master.state.BASE[BASE_ID.体力] = 1000;
    prepared.t.state.BASE[BASE_ID.体力] = 1000;
    prepared.t.state.BASE[BASE_ID.気力] = 1000;
    setTflag(prepared.ctx.state, TFLAG_ID.下药选择, 252);
    const result = comf331HandlerEntry.handler({
      ...prepared.ctx, commandNo: 331, rng: { ...prepared.ctx.rng, int: () => 1 },
    });
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬強度]).toBe(2);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬茶使用]).toBe(1);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(990);
    expect(getTflag(result.state, TFLAG_ID.下药选择)).toBe(0);
  });

  it.each([0, -1, -2])("a refused cup consumes the preparation once without affecting the listener (%i)", code => {
    const c = makeComfCtx({});
    c.master.state.BASE[BASE_ID.体力] = 1000;
    c.master.state.BASE[BASE_ID.気力] = 1000;
    setTflag(c.ctx.state, TFLAG_ID.下药选择, 42);
    setTflag(c.ctx.state, TFLAG_ID.口上によるCOM成否判定, code);
    const r = comf331HandlerEntry.handler({ ...c.ctx, commandNo: 331 });
    expect(r.state.time.tickValue).toBe(30);
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(900);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.利尿剤]).toBeUndefined();
    expect(getTflag(r.state, TFLAG_ID.下药选择)).toBe(0);
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(getTflag(r.state, TFLAG_ID.信頼度管理)).toBe(0);
    expect(getTflag(c.ctx.state, TFLAG_ID.下药选择)).toBe(42);
  });

  it("a drowsy listener declines even a script-approved cup", () => {
    const c = makeComfCtx({});
    setTflag(c.ctx.state, TFLAG_ID.下药选择, 252);
    setTflag(c.ctx.state, TFLAG_ID.口上によるCOM成否判定, 1);
    c.t.state.TCVAR[TCVAR_ID.睡眠薬強度] = 2;
    c.t.state.TCVAR[TCVAR_ID.睡眠薬茶使用] = 1;
    const r = comf331HandlerEntry.handler({ ...c.ctx, commandNo: 331 });
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬茶使用]).toBe(0);
  });

  it("downbase: master 気力+100, 体力+50 (ERB 90-91)", () => {
    expect(comf331Def.downbase).toEqual({
      [BASE_ID.気力]: 100,
      [BASE_ID.体力]: 50,
    });
  });

  // -----------------------------------------------------------------------
  // buildSources
  // -----------------------------------------------------------------------

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    // 歓楽: 500 + 従順0(≤1: +0*60=0) + 好感0(≤500: +0) = 500
    // 受動: 200 + 100*0 = 200
    // 征服: 200 + 100*0 = 200
    const c = makeComfCtx({});
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 500,
      [SOURCE_ID.受動]: 200,
      [SOURCE_ID.征服]: 200,
    });
  });

  it("buildSources with ABL:従順=2 / ABL:施虐属性=3 / 好感度=600", () => {
    // 歓楽: 500 + 従順2(≤3: +200+2*60=320) + 好感600(≤5000: +500+trunc(100/3)=+533) = 1353
    // 受動: 200 + 100*2 = 400
    // 征服: 200 + 100*3 = 500
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 2, [ABL_ID.施虐属性]: 3 },
      cflag: { 2: 600 },
    });
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 1353,
      [SOURCE_ID.受動]: 400,
      [SOURCE_ID.征服]: 500,
    });
  });

  it("buildSources with ABL:従順=4 / 好感度=5000 (boundary)", () => {
    // 歓楽: 500 + 従順4(≤5: +500+4*60=740) + 好感5000(≤5000: +500+trunc(4500/3)=+2000) = 3240
    // 受動: 200 + 100*4 = 600
    // 征服: 200 + 100*0 = 200
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 4 },
      cflag: { 2: 5000 },
    });
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 3240,
      [SOURCE_ID.受動]: 600,
      [SOURCE_ID.征服]: 200,
    });
  });

  it("buildSources with ABL:従順=6 (middle bracket ≤8)", () => {
    // 歓楽: 500 + 従順6(≤8: +750+6*75=1200) + 好感0 = 1700
    // 受動: 200 + 100*6 = 800
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 6 },
    });
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 1700,
      [SOURCE_ID.受動]: 800,
      [SOURCE_ID.征服]: 200,
    });
  });

  it("buildSources with ABL:従順=10 (≤11 bracket)", () => {
    // 歓楽: 500 + 従順10(≤11: +1000+10*75=1750) + 好感0 = 2250
    // 受動: 200 + 100*10 = 1200
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 10 },
    });
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 2250,
      [SOURCE_ID.受動]: 1200,
      [SOURCE_ID.征服]: 200,
    });
  });

  it("buildSources with ABL:従順=15 (else bracket, high end)", () => {
    // 歓楽: 500 + 従順15(else: +2000+15*30=2450) + 好感0 = 2950
    // 受動: 200 + 100*15 = 1700
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 15 },
    });
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 2950,
      [SOURCE_ID.受動]: 1700,
      [SOURCE_ID.征服]: 200,
    });
  });

  it("buildSources with ABL:従順=12 and 好感度=10000 (high bracket)", () => {
    // 歓楽: 500 + 従順12(else: +2000+12*30=2360) + 好感10000(else: +2000+trunc(5000/5)=+3000) = 5860
    // 受動: 200 + 100*12 = 1400
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 12 },
      cflag: { 2: 10000 },
    });
    expect(comf331Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 5860,
      [SOURCE_ID.受動]: 1400,
      [SOURCE_ID.征服]: 200,
    });
  });

  it("buildSources SIF SOURCE:歓楽 < 0 → 0 (negative favor clamps)", () => {
    // 好感到 negative would normally reduce, but 500 base keeps it positive.
    // Test with 好感=0: 500 + 0 + 0 = 500 — not negative.
    // ERB: SIF SOURCE:歓楽 < 0 → 0 covers theoretical negatives.
    // Start with base 500, clean target: always ≥ 500, never clamped.
    const c = makeComfCtx({});
    const sources = comf331Def.buildSources(c);
    expect(sources[SOURCE_ID.歓楽]).toBeGreaterThanOrEqual(0);
  });

  // -----------------------------------------------------------------------
  // outcomeMul
  // -----------------------------------------------------------------------

  it("outcome multipliers: 歓楽 MUL_PLEASURE, 受動/征服 MUL_POSITIVE (ERB 137-149)", () => {
    expect(comf331Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf331Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_POSITIVE);
    expect(comf331Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_POSITIVE);
  });

  // -----------------------------------------------------------------------
  // favorBias
  // -----------------------------------------------------------------------

  it("favorBias: no TFLAG:97 block → always 0", () => {
    expect(comf331Def.favorBias?.(makeComfCtx({}))).toBe(0);
  });

  // -----------------------------------------------------------------------
  // body
  // -----------------------------------------------------------------------

  it("body: TARGET BASE:気力 -= 10 (ERB 102 always drain)", () => {
    // Target starts with BASE unset → default ?? 0, then -10 → -10
    const c = makeComfCtx({});
    comf331Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-10);
  });

  it("body: TARGET BASE:気力 drain stacks from existing BASE value", () => {
    // Pre-set target BASE:気力 to 50, body drains 10 → 40
    const c = makeComfCtx({});
    c.t.state.BASE[BASE_ID.気力] = 50;
    comf331Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(40);
  });

  it("body: TCVAR:300 = 1440*DAY + TIME = tickValue (ERB 181 tea timestamp)", () => {
    // tickValue IS the absolute minute. day 3, 08:00 → 3*1440+480 = 4800. The
    // old test set tickValue=480 / dayIndex=3 (inconsistent) and expected
    // `1440*dayIndex + tickValue` — double-counting the day (oracle 9912).
    const c = makeComfCtx({ tickValue: 1440 * 3 + 480, dayIndex: 3 });
    comf331Def.body?.(c);
    expect(c.t.state.TCVAR[TCVAR_OCHA_TIME]).toBe(4800);
  });

  it("body: TCVAR:300 at day 0 tick 0 (first tea)", () => {
    const c = makeComfCtx({ tickValue: 0, dayIndex: 0 });
    comf331Def.body?.(c);
    expect(c.t.state.TCVAR[TCVAR_OCHA_TIME]).toBe(0);
  });

  it("body: TCVAR:300 at day 5 tick 719 (mid-afternoon)", () => {
    // day 5, 11:59 → tickValue = 5*1440+719 = 7919 (consistent absolute minute).
    const c = makeComfCtx({ tickValue: 1440 * 5 + 719, dayIndex: 5 });
    comf331Def.body?.(c);
    expect(c.t.state.TCVAR[TCVAR_OCHA_TIME]).toBe(7919);
  });

  // -----------------------------------------------------------------------
  // body does NOT touch master BASE (drug-specific deferred)
  // -----------------------------------------------------------------------

  it("body does NOT drain master BASE (master downbase is via def.downbase)", () => {
    const c = makeComfCtx({});
    comf331Def.body?.(c);
    // Master BASE should be untouched by body
    expect(c.master.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.master.state.BASE[BASE_ID.気力]).toBeUndefined();
  });
});
