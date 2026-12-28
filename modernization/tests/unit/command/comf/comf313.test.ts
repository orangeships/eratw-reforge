/**
 * Phase 7A — COMF313 胸愛撫. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, params, favorBias,
 * outcomeMul) read from `COMF313 胸愛撫.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 */

import { describe, it, expect } from "vitest";
import { comf313Def } from "../../../../runtime/command/comf/defs/comf313.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

// ABL:指 = 50; TALENT:炮友 = 185; TALENT:恋慕 = 3
const ABL_PLAYER_FINGER = 50;
const TALENT_RENBO = 3;
const TALENT_FWB = 185;

describe("COMF313 胸愛撫 — ComfDef", () => {
  it("params match the ERB (no outcome roll, greatThreshold=0, failThreshold=100, TIME+=5)", () => {
    expect(comf313Def.commandNo).toBe(313);
    expect(comf313Def.timeCost).toBe(5);
    expect(comf313Def.greatThreshold).toBe(0);
    expect(comf313Def.failThreshold).toBe(100);
  });

  it("buildSources for a clean target (all ABL 0, no talents)", () => {
    const c = makeComfCtx({});
    expect(comf313Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｂ]: 80,   // 80 + 0*10 (finger 0 < 4)
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.欲情]: 50,
      [SOURCE_ID.露出]: 150,
      [SOURCE_ID.反感]: 700,  // 700 - 0*10 (親密=0, <5)
      [SOURCE_ID.受動]: 120,  // 120 + 240*0
      [SOURCE_ID.情愛]: 0,    // not set in <5 arm; MIN(0,300)=0
    });
  });

  it("buildSources with 親密=7, 従順=3, mAbl:指=2 (CASE <10, no talents)", () => {
    const c = makeComfCtx({
      abl: { [10 /* 従順 */]: 3, [9 /* 親密 */]: 7 },
      masterAbl: { [ABL_PLAYER_FINGER]: 2 },
    });
    // 親密=7 → CASE IS < 10:
    //   情愛 += 7*5=35; 欲情 += 7*10=70 (→120); 反感 -= 7*20=140 (→560)
    // 快Ｂ: 80 + 2*10 = 100 (finger < 4)
    // 受動: 120 + 240*3 = 840
    expect(comf313Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｂ]: 100,
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.欲情]: 120,
      [SOURCE_ID.露出]: 150,
      [SOURCE_ID.反感]: 560,
      [SOURCE_ID.受動]: 840,
      [SOURCE_ID.情愛]: 35,
    });
  });

  it("buildSources with 親密=12, no talents, mAbl:指=0 (CASE >=10, !恋慕 && !炮友)", () => {
    const c = makeComfCtx({
      abl: { [9 /* 親密 */]: 12 },
      // 恋慕=0, 炮友=0 (defaults) → !恋慕 && !炮友 → true
    });
    // 親密=12 → CASEELSE (>=10):
    //   情愛 += 12*15=180
    //   !恋慕 && !炮友 → true:
    //     情愛 += 12*5=60 (→240); 欲情 += 12*20=240 (→290); 反感 -= 12*50=600 (→100)
    // Clamps: 欲情=MIN(290,500)=290; 情愛=MIN(240,300)=240; 反感=100 >=0
    expect(comf313Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｂ]: 80,   // 80 + 0 (finger 0 < 4)
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.欲情]: 290,
      [SOURCE_ID.露出]: 150,
      [SOURCE_ID.反感]: 100,
      [SOURCE_ID.受動]: 120,  // 120 + 240*0
      [SOURCE_ID.情愛]: 240,
    });
  });

  it("buildSources with 親密=12, 恋慕=true, mAbl:指=5 (CASE >=10, lover, finger>=4)", () => {
    const c = makeComfCtx({
      abl: { [9 /* 親密 */]: 12 },
      talent: { [TALENT_RENBO]: 1 }, // 恋慕=true
      masterAbl: { [ABL_PLAYER_FINGER]: 5 },
    });
    // 親密=12 → CASEELSE (>=10):
    //   情愛 += 12*15=180
    //   恋慕=true → ELSE branch:
    //     欲情 += 12*15=180 (→230); 反感 -= 12*30=360 (→340)
    // 快Ｂ: 80 + 50 = 130 (finger >= 4)
    expect(comf313Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｂ]: 130,
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.欲情]: 230,
      [SOURCE_ID.露出]: 150,
      [SOURCE_ID.反感]: 340,
      [SOURCE_ID.受動]: 120,
      [SOURCE_ID.情愛]: 180,
    });
  });

  it("outcome multipliers: all MUL_NONE (no outcome scaling in ERB)", () => {
    expect(comf313Def.outcomeMul?.[SOURCE_ID.快Ｂ]).toBe(MUL_NONE);
    expect(comf313Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_NONE);
    expect(comf313Def.outcomeMul?.[SOURCE_ID.欲情]).toBe(MUL_NONE);
    expect(comf313Def.outcomeMul?.[SOURCE_ID.露出]).toBe(MUL_NONE);
    expect(comf313Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NONE);
    expect(comf313Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_NONE);
    expect(comf313Def.outcomeMul?.[SOURCE_ID.情愛]).toBe(MUL_NONE);
  });

  it("favorBias: always 0 (no TFLAG:97 in ERB)", () => {
    expect(comf313Def.favorBias?.(makeComfCtx({}))).toBe(0);
    expect(
      comf313Def.favorBias?.(makeComfCtx({ abl: { [9]: 5 }, cflag: { 2: 500 } })),
    ).toBe(0);
  });

  it("body: STAIN swap — target Ｂ ⇔ master 手 (ERB 97-98)", () => {
    const c = makeComfCtx({});
    c.t.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳; // 16
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    comf313Def.body!(c);
    // Mutual OR: 16|1 = 17 both sides.
    expect(c.t.state.STAIN[STAIN_PART.Ｂ]).toBe(17);
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(17);
  });
});
