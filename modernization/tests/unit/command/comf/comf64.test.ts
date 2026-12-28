/**
 * Phase 7 — COMF64 逆レイプ. Positions family special-case test.
 *
 * In 64 the **target** penetrates the master. The factory's `buildSources`
 * carries the DOMINANT (target) party's quanta (性行動/屈従/逸脱/反感) —
 * applied to the target's PALAM via `applySourceCheck`. The RECEIVING
 * (master) party's 快Ｖ + 快Ｃ goes on `buildMasterSources` (B1b).
 *
 * Pins: target SOURCE 性行動 500 / 屈従 1000 / 逸脱 500 / 反感 500, master
 * SOURCE 快Ｖ 500 + 快Ｃ 400, DOWNBASE (master 50/80, target 80/40),
 * 自己愛<0/抵抗 → 鬱屈 700, EXP (master Ｖ性交経験 +1, target 挿入経験
 * +1, no 愛情経験 grant).
 */
import { describe, it, expect } from "vitest";
import { comf64Def } from "../../../../runtime/command/comf/defs/comf64.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF64 逆レイプ — ComfDef (target-on-top special case)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力50/気力80", () => {
    expect(comf64Def.commandNo).toBe(64);
    expect(comf64Def.timeCost).toBe(0);
    expect(comf64Def.greatThreshold).toBe(0);
    expect(comf64Def.failThreshold).toBe(101);
    expect(comf64Def.downbase).toEqual({
      [BASE_ID.体力]: 50,
      [BASE_ID.気力]: 80,
    });
  });

  it("buildSources (target / dominant): 性行動500 / 屈従1000 / 逸脱500 / 反感500", () => {
    expect(comf64Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.性行動]: 500,
      [SOURCE_ID.屈従]: 1000,
      [SOURCE_ID.逸脱]: 500,
      [SOURCE_ID.反感]: 500,
    });
  });

  it("adds 鬱屈 700 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf64Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("adds 鬱屈 700 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf64Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("no 鬱屈 for a clean target", () => {
    expect(comf64Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: target (dominant) shares BASE drain 体力-80/気力-40", () => {
    const c = makeComfCtx({});
    comf64Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-80);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-40);
  });

  it("body EXP: master Ｖ性交経験+1; target 挿入経験+1; no 愛情経験", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 5 } });
    comf64Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験] ?? 0).toBe(0);
  });

  it("buildMasterSources: master 快Ｖ 500 + 快Ｃ 400 (target penetrates master)", () => {
    expect(comf64Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 500,
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
