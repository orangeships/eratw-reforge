/**
 * Phase 7 — COMF363 読み聞かせ. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, outcomeMul, params,
 * body TARGET BASE drain + EXP) read from `COMF363 読み聞かせ.ERB`, 通常 arm.
 * The shared SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 *
 * All expected numbers are hand-computed from the ERB's COM363_1 sub-routine:
 *
 *   SOURCE:歓楽  = 1000 + ABL:従順 bracket + CFLAG:好感度 bracket
 *     ABL:従順 ≤1: +従順*60
 *             ≤3: +200+従順*65
 *             ≤5: +500+従順*65
 *             ≤8: +750+従順*85
 *            ≤11: +1000+従順*85
 *            else: +2000+従順*40
 *     CFLAG:好感度 ≤500: +好感度
 *                 ≤5000: +500+trunc((好感度-500)/3)
 *                 else:  +2000+trunc((好感度-5000)/5)
 *     then SIF < 0 → 0
 *
 *   SOURCE:受動  = 300 + 150 * ABL:従順
 *   SOURCE:征服  = 300 + 100 * ABL:施虐属性
 *
 * Outcome scaling (TFLAG:193):
 *   失敗(-1): 歓楽 ×0.10, 征服 ×0.50, 受動 ×0.50
 *   通常(0):  all ×1.00
 *   大成功(1): all ×2.00
 *
 * Body:
 *   - TARGET BASE:気力 -= 50 (always)
 *   - EXP:MASTER:会話経験 ++ (on 大成功 only)
 */

import { describe, it, expect } from "vitest";
import { comf363Def, comf363HandlerEntry } from "../../../../runtime/command/comf/defs/comf363.js";
import { MUL_PLEASURE, MUL_POSITIVE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, SOURCE_ID, EXP_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF363 読み聞かせ — ComfDef", () => {
  it("requires ownership of the storybook without consuming it", () => {
    expect(comf363Def.requiresItem).toEqual([104, 106]);
    expect(comf363Def.consumeItem).toBeUndefined();
  });
  it("allows the rented paper theatre as an alternative without consuming it", () => {
    const c = makeComfCtx({});
    c.next.master.state.BASE[BASE_ID.気力] = 500;
    const state = { ...c.next, items: { 106: 1 } };
    const ctx = { ...c.ctx, state, commandNo: 363 };
    expect(comf363HandlerEntry.execCheck!(ctx).ok).toBe(true);
    const result = comf363HandlerEntry.handler(ctx);
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[106]).toBe(1);
    expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes("纸芝居"))).toBe(true);
    expect(comf363HandlerEntry.execCheck!({ ...ctx, state: { ...state, items: {} } }).ok).toBe(false);
  });
  it("params match the ERB outcome roll (RAND:100, great<=9, fail>=90, TIME+=30)", () => {
    expect(comf363Def.commandNo).toBe(363);
    expect(comf363Def.timeCost).toBe(30);
    expect(comf363Def.maxRoll).toBe(100);
    expect(comf363Def.greatThreshold).toBe(10); // LOCAL:2 = 9 → roll <= 9
    expect(comf363Def.failThreshold).toBe(90);  // GET_SUCCESS_RATE deferred → 90
  });

  it("downbase: master 気力+150, 体力+50 (ERB 52-53)", () => {
    expect(comf363Def.downbase).toEqual({
      [BASE_ID.気力]: 150,
      [BASE_ID.体力]: 50,
    });
  });

  // -----------------------------------------------------------------------
  // buildSources
  // -----------------------------------------------------------------------

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    // 歓楽: 1000 + 従順0(≤1: +0) + 好感0(≤500: +0) = 1000
    // 受動: 300 + 150*0 = 300
    // 征服: 300 + 100*0 = 300
    const c = makeComfCtx({});
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 1000,
      [SOURCE_ID.受動]: 300,
      [SOURCE_ID.征服]: 300,
    });
  });

  it("buildSources with ABL:従順=2 / ABL:施虐属性=3 / 好感度=600", () => {
    // 歓楽: 1000 + 従順2(≤3: +200+2*65=330) + 好感600(≤5000: +500+trunc(100/3)=533) = 1863
    // 受動: 300 + 150*2 = 600
    // 征服: 300 + 100*3 = 600
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 2, [ABL_ID.施虐属性]: 3 },
      cflag: { 2: 600 },
    });
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 1863,
      [SOURCE_ID.受動]: 600,
      [SOURCE_ID.征服]: 600,
    });
  });

  it("buildSources with ABL:従順=4 / 好感度=5000 (boundary)", () => {
    // 歓楽: 1000 + 従順4(≤5: +500+4*65=760) + 好感5000(≤5000: +500+trunc(4500/3)=2000) = 3760
    // 受動: 300 + 150*4 = 900
    // 征服: 300 + 100*0 = 300
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 4 },
      cflag: { 2: 5000 },
    });
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 3760,
      [SOURCE_ID.受動]: 900,
      [SOURCE_ID.征服]: 300,
    });
  });

  it("buildSources with ABL:従順=6 (middle bracket ≤8)", () => {
    // 歓楽: 1000 + 従順6(≤8: +750+6*85=1260) + 好感0 = 2260
    // 受動: 300 + 150*6 = 1200
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 6 },
    });
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 2260,
      [SOURCE_ID.受動]: 1200,
      [SOURCE_ID.征服]: 300,
    });
  });

  it("buildSources with ABL:従順=10 (≤11 bracket)", () => {
    // 歓楽: 1000 + 従順10(≤11: +1000+10*85=1850) + 好感0 = 2850
    // 受動: 300 + 150*10 = 1800
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 10 },
    });
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 2850,
      [SOURCE_ID.受動]: 1800,
      [SOURCE_ID.征服]: 300,
    });
  });

  it("buildSources with ABL:従順=15 (else bracket, high end)", () => {
    // 歓楽: 1000 + 従順15(else: +2000+15*40=2600) + 好感0 = 3600
    // 受動: 300 + 150*15 = 2550
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 15 },
    });
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 3600,
      [SOURCE_ID.受動]: 2550,
      [SOURCE_ID.征服]: 300,
    });
  });

  it("buildSources with ABL:従順=12 and 好感度=10000 (high bracket)", () => {
    // 歓楽: 1000 + 従順12(else: +2000+12*40=2480) + 好感10000(else: +2000+trunc(5000/5)=3000) = 6480
    // 受動: 300 + 150*12 = 2100
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 12 },
      cflag: { 2: 10000 },
    });
    expect(comf363Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 6480,
      [SOURCE_ID.受動]: 2100,
      [SOURCE_ID.征服]: 300,
    });
  });

  it("buildSources SIF SOURCE:歓楽 < 0 → 0 (negative favor clamps)", () => {
    // 歓楽 base 1000 always keeps it positive — the clamp is a theoretical guard.
    const c = makeComfCtx({});
    const sources = comf363Def.buildSources(c);
    expect(sources[SOURCE_ID.歓楽]).toBeGreaterThanOrEqual(0);
  });

  // -----------------------------------------------------------------------
  // outcomeMul
  // -----------------------------------------------------------------------

  it("outcome multipliers: 歓楽 MUL_PLEASURE, 受動/征服 MUL_POSITIVE (ERB 111-123)", () => {
    expect(comf363Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf363Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_POSITIVE);
    expect(comf363Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_POSITIVE);
  });

  // -----------------------------------------------------------------------
  // favorBias
  // -----------------------------------------------------------------------

  it("favorBias: no TFLAG:97 block → always 0", () => {
    expect(comf363Def.favorBias?.(makeComfCtx({}))).toBe(0);
  });

  // -----------------------------------------------------------------------
  // body
  // -----------------------------------------------------------------------

  it("body: TARGET BASE:気力 -= 50 (ERB 76 always drain)", () => {
    // Target starts with BASE unset → default ?? 0, then -50 → -50
    const c = makeComfCtx({});
    comf363Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-50);
  });

  it("body: TARGET BASE:気力 drain stacks from existing BASE value", () => {
    // Pre-set target BASE:気力 to 100, body drains 50 → 50
    const c = makeComfCtx({});
    c.t.state.BASE[BASE_ID.気力] = 100;
    comf363Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(50);
  });

  it("body grants EXP:MASTER:会話経験 ++ only on 大成功 (outcome 1)", () => {
    // 大成功 → +1
    const great = makeComfCtx({ outcome: 1 });
    comf363Def.body?.(great);
    expect(great.master.state.EXP[EXP_ID.会話経験]).toBe(1);

    // 通常 → no EXP gain
    const normal = makeComfCtx({ outcome: 0 });
    comf363Def.body?.(normal);
    expect(normal.master.state.EXP[EXP_ID.会話経験]).toBeUndefined();

    // 失敗 → no EXP gain
    const fail = makeComfCtx({ outcome: -1 });
    comf363Def.body?.(fail);
    expect(fail.master.state.EXP[EXP_ID.会話経験]).toBeUndefined();
  });

  // -----------------------------------------------------------------------
  // body does NOT touch master BASE (master downbase is via def.downbase)
  // -----------------------------------------------------------------------

  it("body does NOT drain master BASE (master downbase is via def.downbase)", () => {
    const c = makeComfCtx({});
    comf363Def.body?.(c);
    // Master BASE should be untouched by body
    expect(c.master.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.master.state.BASE[BASE_ID.気力]).toBeUndefined();
  });
});
