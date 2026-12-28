/**
 * Phase 7B — COMF315 クリ愛撫. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, outcomeMul, params,
 * body EXP write) read from `COMF315 クリ愛撫.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 *
 * All expected numbers are hand-computed from the ERB's 通常 arm
 * (ELSE block, TFLAG:192 == 0):
 *
 *   SOURCE:歓楽  = 100
 *   SOURCE:情愛  = 150
 *   SOURCE:欲情  = 150
 *   SOURCE:露出  = 250
 *   SOURCE:反感  = 600
 *   SOURCE:快Ｃ  = 80 + ABL:PLAYER:指 bonus (>=4→+50, else+指*10)
 *   SOURCE:受動  = 145 + 270*ABL:従順
 *   SOURCE:鬱屈  = 0 normally, 20 if TALENT:自己愛<0 || TALENT:抵抗!=0
 */

import { describe, it, expect } from "vitest";
import { comf315Def } from "../../../../runtime/command/comf/defs/comf315.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

/** ABL id for 指 (finger technique). */
const ABL_YUBI = 50;
/** TALENT id for 自己愛 (self-love/narcissism). */
const TALENT_JIKOAI = 31;
/** TALENT id for 抵抗 (resistance). */
const TALENT_TEIKOU = 32;
/** EXP id for 手淫経験 (manual experience). */
const EXP_SHUNIN = 24;

describe("COMF315 クリ愛撫 — ComfDef", () => {
  it("params: command 315, timeCost 5, default outcome roll", () => {
    expect(comf315Def.commandNo).toBe(315);
    expect(comf315Def.timeCost).toBe(5);
    expect(comf315Def.maxRoll).toBe(100);
    expect(comf315Def.greatThreshold).toBe(5);
    expect(comf315Def.failThreshold).toBe(100); // no RAND → force always 通常
  });

  it("buildSources clean target (all ABL/CFLAG/TALENT 0, master ABL 0)", () => {
    // 歓楽: 100, 情愛: 150, 欲情: 150, 露出: 250, 反感: 600
    // 快Ｃ: 80 + (0<4 → +0*10=0) = 80
    // 受動: 145 + 270*0 = 145
    // 鬱屈: 自己愛=0 not<0, 抵抗=0 → false → 0
    const c = makeComfCtx({});
    expect(comf315Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.欲情]: 150,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.反感]: 600,
      [SOURCE_ID.快Ｃ]: 80,
      [SOURCE_ID.受動]: 145,
      [SOURCE_ID.鬱屈]: 0,
    });
  });

  it("buildSources with ABL:従順=3 / master ABL:指=2 / TALENT:自己愛=-1", () => {
    // 受動: 145 + 270*3 = 145 + 810 = 955
    // 快Ｃ: 80 + (2<4 → +2*10=20) = 100
    // 鬱屈: 自己愛=-1 < 0 → 20
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 3 },
      masterAbl: { [ABL_YUBI]: 2 },
      talent: { [TALENT_JIKOAI]: -1 },
    });
    expect(comf315Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.欲情]: 150,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.反感]: 600,
      [SOURCE_ID.快Ｃ]: 100,
      [SOURCE_ID.受動]: 955,
      [SOURCE_ID.鬱屈]: 20,
    });
  });

  it("buildSources with master ABL:指=5 / TALENT:抵抗=1", () => {
    // 快Ｃ: 80 + (5>=4 → +50) = 130
    // 受動: 145 + 270*0 = 145
    // 鬱屈: 自己愛=0 not<0 but 抵抗=1 ≠ 0 → 20
    const c = makeComfCtx({
      masterAbl: { [ABL_YUBI]: 5 },
      talent: { [TALENT_TEIKOU]: 1 },
    });
    expect(comf315Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.欲情]: 150,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.反感]: 600,
      [SOURCE_ID.快Ｃ]: 130,
      [SOURCE_ID.受動]: 145,
      [SOURCE_ID.鬱屈]: 20,
    });
  });

  it("buildSources with master ABL:指=4 (boundary >=4) / TALENT:自己愛=1 (positive, not trigger)", () => {
    // 快Ｃ: 80 + (4>=4 → +50) = 130
    // 鬱屈: 自己愛=1 not<0, 抵抗=0 → 0
    const c = makeComfCtx({
      masterAbl: { [ABL_YUBI]: 4 },
      talent: { [TALENT_JIKOAI]: 1 },
    });
    expect(comf315Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.欲情]: 150,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.反感]: 600,
      [SOURCE_ID.快Ｃ]: 130,
      [SOURCE_ID.受動]: 145,
      [SOURCE_ID.鬱屈]: 0,
    });
  });

  it("outcomeMul: all sources are MUL_NONE (no outcome-based TIMES in ERB)", () => {
    const om = comf315Def.outcomeMul!;
    expect(om[SOURCE_ID.歓楽]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.情愛]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.欲情]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.露出]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.反感]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.快Ｃ]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.受動]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.鬱屈]).toBe(MUL_NONE);
  });

  it("favorBias is undefined (no TFLAG:97 pre-seed brackets in ERB)", () => {
    expect(comf315Def.favorBias).toBeUndefined();
  });

  it("body writes EXP:PLAYER:手淫経験 += 1 (EXP id 24)", () => {
    const c = makeComfCtx({});
    // Master EXP starts empty {} → after body: EXP[24] = 1
    comf315Def.body?.(c);
    expect(c.master.state.EXP[EXP_SHUNIN]).toBe(1);
  });
});
