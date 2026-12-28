/**
 * Phase 7A — COMF308 頬をつつく. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, outcomeMul presets,
 * favorBias, params) read from `COMF308 頬をつつく.ERB`, 通常 arm. The
 * shared SOURCE→PALAM→好感 settlement is covered by talk/headpat.
 */

import { describe, it, expect } from "vitest";
import { comf308Def } from "../../../../runtime/command/comf/defs/comf308.js";
import { MUL_NEGATIVE, MUL_PLEASURE, MUL_POSITIVE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF308 頬をつつく — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:110, great<=9, fail>=90, TIME+=10)", () => {
    expect(comf308Def.commandNo).toBe(308);
    expect(comf308Def.timeCost).toBe(10);
    expect(comf308Def.maxRoll).toBe(110);
    expect(comf308Def.greatThreshold).toBe(10); // LOCAL <= 9
    expect(comf308Def.failThreshold).toBe(90); // LOCAL:1 = 90 (GET_SUCCESS_RATE → 0)
  });

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    const c = makeComfCtx({});
    // 親密0 → 歓楽 80+(100+0)=180 ; 情愛 50+(150+0)=200
    // 好感度0 ≤500 → 歓楽 +=0 → 180 ; 受動 100+0
    expect(comf308Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 180,
      [SOURCE_ID.情愛]: 200,
      [SOURCE_ID.反感]: 200,
      [SOURCE_ID.屈従]: 500,
      [SOURCE_ID.受動]: 100,
    });
  });

  it("buildSources with 親密4 / 従順2 / 好感度600 (middle brackets)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 4, [ABL_ID.従順]: 2 },
      cflag: { 2: 600 }, // CFLAG:好感度
    });
    expect(comf308Def.buildSources(c)).toEqual({
      // 親密4 (≤5): 歓楽 80+(300+4*40=460)=540 ; 好感度600 (≤5000): +200+trunc(100/3)=+233 → 773
      [SOURCE_ID.歓楽]: 773,
      // 情愛 50+(350+4*30=470)=520
      [SOURCE_ID.情愛]: 520,
      [SOURCE_ID.反感]: 200,
      [SOURCE_ID.屈従]: 500,
      [SOURCE_ID.受動]: 500, // 100 + 200*2
    });
  });

  it("outcome multipliers: 歓楽 pleasure, 情愛/受動 positive, 屈従 custom(0.5/1.5), 反感 negative", () => {
    expect(comf308Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf308Def.outcomeMul?.[SOURCE_ID.情愛]).toBe(MUL_POSITIVE);
    expect(comf308Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_POSITIVE);
    expect(comf308Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NEGATIVE); // great 0.75 / fail 1.50
    // 屈従: great 0.50 / fail 1.50 — distinct from MUL_NEGATIVE (great 0.75)
    expect(comf308Def.outcomeMul?.[SOURCE_ID.屈従]).toEqual({ great: 0.5, fail: 1.5 });
  });

  it("favorBias is 0 (no TFLAG:97 pre-seed in the 通常 arm)", () => {
    expect(comf308Def.favorBias?.(makeComfCtx({}))).toBe(0);
    expect(
      comf308Def.favorBias?.(makeComfCtx({ abl: { [ABL_ID.親密]: 4 }, cflag: { 2: 600 } })),
    ).toBe(0);
  });

  it("has no body (no TCVAR marker / EXP grant in the 通常 arm)", () => {
    expect(comf308Def.body).toBeUndefined();
  });
});
