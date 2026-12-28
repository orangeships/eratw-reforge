/**
 * Phase 7 — COMF312 キスする. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (params, buildSources, outcomeMul,
 * favorBias, buildMasterSources) read from `COMF312 キスする.ERB`
 * post-check CASE 0 arm.
 */

import { describe, it, expect } from "vitest";
import { comf312Def } from "../../../../runtime/command/comf/defs/comf312.js";
import {
  MUL_NONE,
  MUL_PLEASURE,
  MUL_POSITIVE,
  type OutcomeMul,
} from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, CFLAG_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import { makeComfCtx } from "./_ctx.js";

const ABL_PLAYER_TONGUE = ABL_ID.舌;
const MUL_ROSHUTSU: OutcomeMul = { great: 1.8, fail: 0.4 };

describe("COMF312 キスする — ComfDef", () => {
  it("keeps the RAND:110/base cutoffs while resolving the dynamic failure threshold", () => {
    expect(comf312Def.commandNo).toBe(312);
    expect(typeof comf312Def.timeCost).toBe("function");
    if (typeof comf312Def.timeCost === "function") {
      expect(comf312Def.timeCost(makeComfCtx())).toBe(5);
      expect(comf312Def.timeCost(makeComfCtx({ outcome: 99 }))).toBe(10);
    }
    expect(comf312Def.maxRoll).toBe(110);
    expect(comf312Def.greatThreshold).toBe(30);
    expect(comf312Def.failThreshold).toBe(90);
  });

  it("downbase drains master 気力 100 (target 気力 70 written in body)", () => {
    expect(typeof comf312Def.downbase).toBe("function");
    if (typeof comf312Def.downbase === "function") {
      expect(comf312Def.downbase(makeComfCtx())).toEqual({ [BASE_ID.気力]: 100 });
      expect(comf312Def.downbase(makeComfCtx({ outcome: 99 }))).toEqual({});
    }
  });

  it("buildSources for a clean target (no 親密加成, no 好感加成)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_PLAYER_TONGUE]: 5 } });
    // 親密0 (<=1): 情愛 += 0; 好感0 (<=500): 情愛 += 0
    // 快Ｍ: 5*2+10 = 20
    expect(comf312Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｍ]: 20,
      [SOURCE_ID.歓楽]: 150,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.露出]: 80,
      [SOURCE_ID.反感]: 300,
      [SOURCE_ID.受動]: 150,
      [SOURCE_ID.征服]: 150,
    });
  });

  it("uses only the fixed 反感/恐怖 SOURCE on the REJECT_CHECK arm", () => {
    const c = makeComfCtx({ outcome: 99 });
    expect(comf312Def.buildSources(c)).toEqual({
      [SOURCE_ID.反感]: 500,
      [SOURCE_ID.恐怖]: 300,
    });
  });

  it("buildSources with 親密4/従順2/施虐属性1/好感度600/PLAYER:舌=3", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 4, [ABL_ID.従順]: 2, [ABL_ID.施虐属性]: 1 },
      cflag: { 2: 600 },
      masterAbl: { [ABL_PLAYER_TONGUE]: 3 },
    });
    // 親密4 (<=5): 歓楽 += 300+4*40=460; 情愛 += 280+4*30=400
    // 好感600 (<=5000): 情愛 += 400+trunc(100/5)=420; 歓楽 += 400+trunc(100/4)=425
    // 情愛: 150 + 400 + 420 = 970
    // 歓楽: 150 + 460 + 425 = 1035
    // 受動: 150 + 300*2 = 750
    // 征服: 150 + 300*1 = 450
    // 快Ｍ: 3*2+10 = 16
    expect(comf312Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｍ]: 16,
      [SOURCE_ID.歓楽]: 1035,
      [SOURCE_ID.情愛]: 970,
      [SOURCE_ID.露出]: 80,
      [SOURCE_ID.反感]: 300,
      [SOURCE_ID.受動]: 750,
      [SOURCE_ID.征服]: 450,
    });
  });

  it("buildSources with CFLAG:睡眠 → 反感 = 200 (overrides 300)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.睡眠]: 1 } });
    expect(comf312Def.buildSources(c)[SOURCE_ID.反感]).toBe(200);
  });

  it("buildSources with 好感度=300 (情愛 += 300)", () => {
    const c = makeComfCtx({ cflag: { 2: 300 } });
    expect(comf312Def.buildSources(c)[SOURCE_ID.情愛]).toBe(450); // 150 + 300
  });

  it("buildSources with 好感度=8000 (情愛 += 1200+trunc(3000/7)=1628)", () => {
    const c = makeComfCtx({ cflag: { 2: 8000 } });
    // 情愛: 150 + 1628 = 1778
    expect(comf312Def.buildSources(c)[SOURCE_ID.情愛]).toBe(1778);
  });

  it("buildMasterSources: dual-participant master 快Ｍ (B1b)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_PLAYER_TONGUE]: 5 } });
    expect(comf312Def.buildMasterSources?.(c)).toEqual({ [SOURCE_ID.快Ｍ]: 20 });
  });

  it("outcome multipliers: 歓楽 pleasure, 情愛/征服/受動 positive, 露出 custom, 快Ｍ/反感 MUL_NONE", () => {
    expect(comf312Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf312Def.outcomeMul?.[SOURCE_ID.情愛]).toBe(MUL_POSITIVE);
    expect(comf312Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_POSITIVE);
    expect(comf312Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_POSITIVE);
    expect(comf312Def.outcomeMul?.[SOURCE_ID.露出]).toEqual(MUL_ROSHUTSU);
    expect(comf312Def.outcomeMul?.[SOURCE_ID.快Ｍ]).toBe(MUL_NONE);
    expect(comf312Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NONE);
  });

  it("favorBias: 好感度 penalty brackets (clean=-3, mid=0, asleep=0)", () => {
    expect(comf312Def.favorBias?.(makeComfCtx({}))).toBe(-3);
    expect(comf312Def.favorBias?.(makeComfCtx({ cflag: { 2: 600 } }))).toBe(0);
    // asleep → bias skipped
    expect(comf312Def.favorBias?.(makeComfCtx({ cflag: { [CFLAG_ID.睡眠]: 1 } }))).toBe(0);
  });

  it("REJECT_CHECK favor penalty follows the 500/1000/1500 thresholds", () => {
    expect(comf312Def.favorBias?.(makeComfCtx({ outcome: 99, cflag: { 2: 500 } }))).toBe(-50);
    expect(comf312Def.favorBias?.(makeComfCtx({ outcome: 99, cflag: { 2: 501 } }))).toBe(-30);
    expect(comf312Def.favorBias?.(makeComfCtx({ outcome: 99, cflag: { 2: 1001 } }))).toBe(-10);
    expect(comf312Def.favorBias?.(makeComfCtx({ outcome: 99, cflag: { 2: 1501 } }))).toBe(0);
  });

  it("body: target 気力 -= 70", () => {
    const c = makeComfCtx({});
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf312Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(930);
    expect(getTflag(c.next, TFLAG_ID.理性削り)).toBe(1);
  });
});
