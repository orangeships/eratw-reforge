/**
 * Phase 7 — COMF311 抱き付く. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (params, buildSources, outcomeMul,
 * favorBias) read from `COMF311 抱き付く.ERB` post-check arm.
 */

import { describe, it, expect } from "vitest";
import { comf311Def } from "../../../../runtime/command/comf/defs/comf311.js";
import {
  MUL_NONE,
  MUL_PLEASURE,
  MUL_POSITIVE,
  type OutcomeMul,
} from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

const MUL_ROSHUTSU: OutcomeMul = { great: 1.8, normal: 0.9, fail: 0.4 };

describe("COMF311 抱き付く — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:110, great<=9, fail>=90, TIME+=10)", () => {
    expect(comf311Def.commandNo).toBe(311);
    expect(comf311Def.timeCost).toBe(10);
    expect(comf311Def.maxRoll).toBe(110);
    expect(comf311Def.greatThreshold).toBe(10);
    expect(comf311Def.failThreshold).toBe(90);
  });

  it("downbase drains master 気力 50 (target 気力 100 written in body)", () => {
    expect(comf311Def.downbase).toEqual({ [BASE_ID.気力]: 50 });
  });

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    const c = makeComfCtx({});
    // 親密0 (<=1): 情愛 += 0; 露出 stays 100; 好感0 (<=1000): 恭順 stays 0
    expect(comf311Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 120,
      [SOURCE_ID.情愛]: 160,
      [SOURCE_ID.受動]: 120,
      [SOURCE_ID.征服]: 120,
      [SOURCE_ID.反感]: 250,
      [SOURCE_ID.露出]: 100,
    });
  });

  it("buildSources with 親密6/欲望4/従順2/施虐属性1/好感度600", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 6, [ABL_ID.欲望]: 4, [ABL_ID.従順]: 2, [ABL_ID.施虐属性]: 1 },
      cflag: { 2: 600 },
    });
    // 親密6 (<=8): 情愛 += 600 + 6*40=840; 露出 += 200 + 4*15=260 → 360
    // 好感600 (<=1000): 恭順 stays 0
    // 受動: 120 + 240*2 = 600; 征服: 120 + 240*1 = 360
    // 情愛: 160 + 840 = 1000
    expect(comf311Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 120,
      [SOURCE_ID.情愛]: 1000,
      [SOURCE_ID.受動]: 600,
      [SOURCE_ID.征服]: 360,
      [SOURCE_ID.反感]: 250,
      [SOURCE_ID.露出]: 360,
    });
  });

  it("buildSources with 好感度=2000 (恭順 = trunc(2000/5)=400)", () => {
    const c = makeComfCtx({ cflag: { 2: 2000 } });
    expect(comf311Def.buildSources(c)[SOURCE_ID.恭順]).toBe(400);
  });

  it("buildSources with 好感度=8000 (恭順 = 100 + trunc(8000/20)=500)", () => {
    const c = makeComfCtx({ cflag: { 2: 8000 } });
    expect(comf311Def.buildSources(c)[SOURCE_ID.恭順]).toBe(500);
  });

  it("buildSources with 好感度=20000 (恭順 = 350 + trunc(20000/100)=550)", () => {
    const c = makeComfCtx({ cflag: { 2: 20000 } });
    expect(comf311Def.buildSources(c)[SOURCE_ID.恭順]).toBe(550);
  });

  it("outcome multipliers", () => {
    expect(comf311Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf311Def.outcomeMul?.[SOURCE_ID.情愛]).toBe(MUL_POSITIVE);
    expect(comf311Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_POSITIVE);
    expect(comf311Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_POSITIVE);
    expect(comf311Def.outcomeMul?.[SOURCE_ID.露出]).toEqual(MUL_ROSHUTSU);
    expect(comf311Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NONE);
    expect(comf311Def.outcomeMul?.[SOURCE_ID.恭順]).toBe(MUL_NONE);
  });

  it("favorBias: 好感度 penalty brackets (clean=-3, mid=0)", () => {
    expect(comf311Def.favorBias?.(makeComfCtx({}))).toBe(-3);
    expect(comf311Def.favorBias?.(makeComfCtx({ cflag: { 2: 600 } }))).toBe(0);
  });

  it("body: target 気力 -= 100", () => {
    const c = makeComfCtx({});
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf311Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
  });
});
