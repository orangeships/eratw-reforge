/**
 * Phase 7 — COMF132 対面座位される. される系 family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF132 対面座位される.ERB`: target
 * SOURCE (快Ｃ 400 — overwrites 250 on ERB 41, last assignment wins +
 * 性行動 500 + 屈従 1000 + 逸脱 500 + 反感 500), master SOURCE (快Ｖ 350),
 * DOWNBASE (master 20/50, target 40/120), EXP grants.
 */
import { describe, it, expect } from "vitest";
import { comf132Def } from "../../../../runtime/command/comf/defs/comf132.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF132 対面座位される — ComfDef", () => {
  it("params: master DOWNBASE 体力20/気力50", () => {
    expect(comf132Def.commandNo).toBe(132);
    expect(comf132Def.timeCost).toBe(0);
    expect(comf132Def.downbase).toEqual({
      [BASE_ID.体力]: 20,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target): 快Ｃ400 / 性行動500 / 屈従1000 / 逸脱500 / 反感500", () => {
    // ERB 41 sets 快Ｃ=250, but ERB 43 OVERWRITES with 快Ｃ=400.
    // The factory reproduces this by writing the final value.
    expect(comf132Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
      [SOURCE_ID.性行動]: 500,
      [SOURCE_ID.屈従]: 1000,
      [SOURCE_ID.逸脱]: 500,
      [SOURCE_ID.反感]: 500,
    });
  });

  it("adds 鬱屈 700 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf132Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("body: target shares BASE drain 体力-40/気力-120", () => {
    const c = makeComfCtx({});
    comf132Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-40);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-120);
  });

  it("body EXP: master Ｖ性交経験+1; target 挿入経験+1", () => {
    const c = makeComfCtx({});
    comf132Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
  });

  it("buildMasterSources: master 快Ｖ 350", () => {
    expect(comf132Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 350,
    });
  });
});
