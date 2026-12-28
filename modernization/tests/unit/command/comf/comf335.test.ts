/**
 * Phase 7 — COMF335 介抱する. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, no-op favorBias, params,
 * EXP body) read from `COMF335 介抱する.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 */

import { describe, it, expect } from "vitest";
import { comf335Def } from "../../../../runtime/command/comf/defs/comf335.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, EXP_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF335 介抱する — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:100, great<=9, fail>=90, TIME+=30)", () => {
    expect(comf335Def.commandNo).toBe(335);
    expect(comf335Def.timeCost).toBe(30);
    expect(comf335Def.maxRoll).toBe(100);
    expect(comf335Def.greatThreshold).toBe(10); // LOCAL:2 = 9 → roll <= 9
    expect(comf335Def.failThreshold).toBe(90); // GET_SUCCESS_RATE deferred → 90
  });

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    const c = makeComfCtx({});
    expect(comf335Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 400, // 400 + 従順0(0) + 親密0(0) + 好感0(0)
      [SOURCE_ID.受動]: 200, // 200 + 200*0
      [SOURCE_ID.征服]: 40, //  40 + 40*0
    });
  });

  it("buildSources with 従順2 / 親密4 / 施虐属性1 / 好感度600", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 2, [ABL_ID.親密]: 4, [ABL_ID.施虐属性]: 1 },
      cflag: { 2: 600 }, // CFLAG:好感度
    });
    expect(comf335Def.buildSources(c)).toEqual({
      // 400 + 従順2(100+2*40=180) + 親密4(200+4*50=400) + 好感600(500+trunc(100/3)=533)
      [SOURCE_ID.歓楽]: 1513,
      [SOURCE_ID.受動]: 600, // 200 + 200*2
      [SOURCE_ID.征服]: 80, //  40 + 40*1
    });
  });

  it("outcome multipliers: every source MUL_NONE (no TIMES SOURCE block in ERB)", () => {
    expect(comf335Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_NONE);
    expect(comf335Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_NONE);
    expect(comf335Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_NONE);
  });

  it("favorBias: no TFLAG:97 block → always 0 (clean and mid)", () => {
    expect(comf335Def.favorBias?.(makeComfCtx({}))).toBe(0);
    expect(
      comf335Def.favorBias?.(makeComfCtx({ abl: { [ABL_ID.親密]: 4 }, cflag: { 2: 600 } })),
    ).toBe(0);
  });

  it("body grants EXP:MASTER:会話経験 ++ only on 大成功 (outcome 1)", () => {
    // 大成功 → +1
    const great = makeComfCtx({ outcome: 1 });
    comf335Def.body?.(great);
    expect(great.master.state.EXP[EXP_ID.会話経験]).toBe(1);

    // 通常 → no EXP gain
    const normal = makeComfCtx({ outcome: 0 });
    comf335Def.body?.(normal);
    expect(normal.master.state.EXP[EXP_ID.会話経験]).toBeUndefined();

    // 失敗 → no EXP gain
    const fail = makeComfCtx({ outcome: -1 });
    comf335Def.body?.(fail);
    expect(fail.master.state.EXP[EXP_ID.会話経験]).toBeUndefined();
  });
});
