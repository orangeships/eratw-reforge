/**
 * Phase 7B — COMF314 アナル愛撫. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, params)
 * read from `COMF314 アナル愛撫.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 *
 * All expected numbers are hand-computed from the ERB's 通常 arm
 * (ELSE block, TFLAG:192 == 0):
 *
 *   SOURCE:快Ａ  = 80 + ABL:PLAYER:指 bonus (>=4→+50, else+指*10)
 *   SOURCE:苦痛  = 50
 *   SOURCE:屈従  = 100
 *   SOURCE:露出  = 500
 *   SOURCE:欲情  = 170
 *   SOURCE:歓楽  = 50
 *   SOURCE:逸脱  = 80
 *   SOURCE:反感  = 1000
 *   SOURCE:受動  = 150 + 300*ABL:従順
 *   SOURCE:鬱屈  = 0 normally, 100 if TALENT:自己愛<0 || TALENT:抵抗!=0
 */

import { describe, it, expect } from "vitest";
import { comf314Def } from "../../../../runtime/command/comf/defs/comf314.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

/** ABL id for 指 (finger technique). */
const ABL_YUBI = 50;
/** TALENT id for 自己愛 (self-love/narcissism). */
const TALENT_JIKOAI = 31;
/** TALENT id for 抵抗 (resistance). */
const TALENT_TEIKOU = 32;

describe("COMF314 アナル愛撫 — ComfDef", () => {
  it("params: command 314, timeCost 5, default outcome roll", () => {
    expect(comf314Def.commandNo).toBe(314);
    expect(comf314Def.timeCost).toBe(5);
    expect(comf314Def.maxRoll).toBe(100);
    expect(comf314Def.greatThreshold).toBe(5);
    expect(comf314Def.failThreshold).toBe(90);
  });

  it("buildSources clean target (all ABL/CFLAG/TALENT 0, master ABL 0)", () => {
    // 快Ａ: 80 + (0<4 → +0*10=0) = 80
    // 受動: 150 + 300*0 = 150
    // 鬱屈: 自己愛=0 not<0, 抵抗=0 → false → 0
    const c = makeComfCtx({});
    expect(comf314Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ａ]: 80,
      [SOURCE_ID.苦痛]: 50,
      [SOURCE_ID.屈従]: 100,
      [SOURCE_ID.露出]: 500,
      [SOURCE_ID.欲情]: 170,
      [SOURCE_ID.歓楽]: 50,
      [SOURCE_ID.逸脱]: 80,
      [SOURCE_ID.反感]: 1000,
      [SOURCE_ID.受動]: 150,
      [SOURCE_ID.鬱屈]: 0,
    });
  });

  it("buildSources with ABL:従順=3 / master ABL:指=2 / TALENT:自己愛=-1", () => {
    // 受動: 150 + 300*3 = 1050
    // 快Ａ: 80 + (2<4 → +2*10=20) = 100
    // 鬱屈: 自己愛=-1 < 0 → 100
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 3 },
      masterAbl: { [ABL_YUBI]: 2 },
      talent: { [TALENT_JIKOAI]: -1 },
    });
    expect(comf314Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ａ]: 100,
      [SOURCE_ID.苦痛]: 50,
      [SOURCE_ID.屈従]: 100,
      [SOURCE_ID.露出]: 500,
      [SOURCE_ID.欲情]: 170,
      [SOURCE_ID.歓楽]: 50,
      [SOURCE_ID.逸脱]: 80,
      [SOURCE_ID.反感]: 1000,
      [SOURCE_ID.受動]: 1050,
      [SOURCE_ID.鬱屈]: 100,
    });
  });

  it("buildSources with master ABL:指=5 / TALENT:抵抗=1", () => {
    // 快Ａ: 80 + (5>=4 → +50) = 130
    // 受動: 150 + 300*0 = 150
    // 鬱屈: 自己愛=0 not<0 but 抵抗=1 ≠ 0 → 100
    const c = makeComfCtx({
      masterAbl: { [ABL_YUBI]: 5 },
      talent: { [TALENT_TEIKOU]: 1 },
    });
    expect(comf314Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ａ]: 130,
      [SOURCE_ID.苦痛]: 50,
      [SOURCE_ID.屈従]: 100,
      [SOURCE_ID.露出]: 500,
      [SOURCE_ID.欲情]: 170,
      [SOURCE_ID.歓楽]: 50,
      [SOURCE_ID.逸脱]: 80,
      [SOURCE_ID.反感]: 1000,
      [SOURCE_ID.受動]: 150,
      [SOURCE_ID.鬱屈]: 100,
    });
  });

  it("buildSources with master ABL:指=4 (boundary >=4) / TALENT:自己愛=1 (解放, not trigger)", () => {
    // 快Ａ: 80 + (4>=4 → +50) = 130
    // 鬱屈: 自己愛=1 not<0, 抵抗=0 → 0
    const c = makeComfCtx({
      masterAbl: { [ABL_YUBI]: 4 },
      talent: { [TALENT_JIKOAI]: 1 },
    });
    expect(comf314Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ａ]: 130,
      [SOURCE_ID.苦痛]: 50,
      [SOURCE_ID.屈従]: 100,
      [SOURCE_ID.露出]: 500,
      [SOURCE_ID.欲情]: 170,
      [SOURCE_ID.歓楽]: 50,
      [SOURCE_ID.逸脱]: 80,
      [SOURCE_ID.反感]: 1000,
      [SOURCE_ID.受動]: 150,
      [SOURCE_ID.鬱屈]: 0,
    });
  });

  it("outcomeMul: all sources are MUL_NONE (no outcome-based TIMES in ERB)", () => {
    const om = comf314Def.outcomeMul!;
    expect(om[SOURCE_ID.快Ａ]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.苦痛]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.屈従]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.露出]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.欲情]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.歓楽]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.逸脱]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.反感]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.受動]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.鬱屈]).toBe(MUL_NONE);
  });

  it("favorBias is undefined (no TFLAG:97 pre-seed brackets in ERB)", () => {
    expect(comf314Def.favorBias).toBeUndefined();
  });

  it("body: STAIN swap default finger branch — master 手 ⇔ target Ａ + 腸内 (ERB 95-98)", () => {
    const c = makeComfCtx({});
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    c.t.state.STAIN[STAIN_PART.Ａ] = STAIN_BIT.肛門; // 8
    c.t.state.STAIN[STAIN_PART.腸内] = STAIN_BIT.精液; // 4
    comf314Def.body!(c);
    // master 手 |= target Ａ | target 腸内 → 1|8|4 = 13.
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(13);
    // target Ａ |= master 手 (post-update is 13, but ERB assigns sequentially
    // using the just-written 手 value) → 8|13 = 13.
    expect(c.t.state.STAIN[STAIN_PART.Ａ]).toBe(13);
    // target 腸内 |= master 手 → 4|13 = 13.
    expect(c.t.state.STAIN[STAIN_PART.腸内]).toBe(13);
  });
});
