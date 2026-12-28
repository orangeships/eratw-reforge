/**
 * Phase 7A — COMF307 頬をつまむ (捏臉蛋). Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, sleep effect,
 * favorBias, params) read from `COMF307 頬をつまむ.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 */

import { describe, it, expect } from "vitest";
import { comf307Def } from "../../../../runtime/command/comf/defs/comf307.js";
import {
  MUL_NEGATIVE,
  MUL_NONE,
  MUL_PLEASURE,
  MUL_POSITIVE,
} from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, CFLAG_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF307 頬をつまむ — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:110, great<=9, fail>=90, TIME+=10)", () => {
    expect(comf307Def.commandNo).toBe(307);
    expect(comf307Def.timeCost).toBe(10);
    expect(comf307Def.maxRoll).toBe(110);
    expect(comf307Def.greatThreshold).toBe(10); // LOCAL <= LOCAL:2(=9)
    expect(comf307Def.failThreshold).toBe(90); // 90 + GET_SUCCESS_RATE()/5, deferred → 90
  });

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    const c = makeComfCtx({});
    expect(comf307Def.buildSources(c)).toEqual({
      // 親密0 → 歓楽 +=100+0=100, 情愛 +=150+0=150 ; 好感0 → 歓楽 +=0
      [SOURCE_ID.歓楽]: 200, // 100 + 100
      [SOURCE_ID.情愛]: 150, // 0 + 150
      [SOURCE_ID.苦痛]: 150,
      [SOURCE_ID.反感]: 120,
    });
  });

  it("buildSources with 親密4 / 好感度600 (middle brackets)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 4 },
      cflag: { 2: 600 }, // CFLAG:好感度
    });
    expect(comf307Def.buildSources(c)).toEqual({
      // 親密4 (<=5): 歓楽 +=300+4*40=460 ; 情愛 +=350+4*30=470
      // 好感600 (<=5000): 歓楽 +=200+trunc((600-500)/3)=200+33=233
      [SOURCE_ID.歓楽]: 793, // 100 + 460 + 233
      [SOURCE_ID.情愛]: 470, //   0 + 470
      [SOURCE_ID.苦痛]: 150,
      [SOURCE_ID.反感]: 120,
    });
  });

  it("sleep effect: 歓楽/=2, 情愛/=2, 反感*=2 when target asleep", () => {
    const c = makeComfCtx({
      cflag: { [CFLAG_ID.睡眠]: 1 }, // 親密0/好感0
    });
    expect(comf307Def.buildSources(c)).toEqual({
      // pre-sleep: 歓楽 200, 情愛 150, 苦痛 150, 反感 120
      [SOURCE_ID.歓楽]: 100, // trunc(200/2)
      [SOURCE_ID.情愛]: 75, //  trunc(150/2)
      [SOURCE_ID.苦痛]: 150, // unchanged
      [SOURCE_ID.反感]: 240, // 120*2
    });
  });

  it("outcome multipliers: 歓楽 pleasure, 情愛 positive, 反感 negative, 苦痛 flat", () => {
    expect(comf307Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf307Def.outcomeMul?.[SOURCE_ID.情愛]).toBe(MUL_POSITIVE);
    expect(comf307Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NEGATIVE);
    expect(comf307Def.outcomeMul?.[SOURCE_ID.苦痛]).toBe(MUL_NONE);
  });

  it("favorBias: 親密/好感 penalty brackets (clean → -6, mid → 0, asleep → 0)", () => {
    expect(comf307Def.favorBias?.(makeComfCtx({}))).toBe(-6); // 親密0(-3) + 好感0(-3)
    expect(
      comf307Def.favorBias?.(makeComfCtx({ abl: { [ABL_ID.親密]: 4 }, cflag: { 2: 600 } })),
    ).toBe(0);
    // asleep → whole penalty block skipped, even though 親密0/好感0 would be -6
    expect(comf307Def.favorBias?.(makeComfCtx({ cflag: { [CFLAG_ID.睡眠]: 1 } }))).toBe(0);
  });
});
