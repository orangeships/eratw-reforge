/**
 * Phase 7 — COMF133 背面座位される. される系 family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF133 背面座位される.ERB`: target
 * SOURCE (快Ｃ 400 + 性行動 500 + 屈従 1000 + 逸脱 500 + 反感 500), master
 * SOURCE (快Ｖ 350 + 快Ｂ 250), DOWNBASE (master 20/50, target 40/220),
 * EXP grants.
 */
import { describe, it, expect } from "vitest";
import { comf133Def } from "../../../../runtime/command/comf/defs/comf133.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF133 背面座位される — ComfDef", () => {
  it("params: master DOWNBASE 体力20/気力50", () => {
    expect(comf133Def.commandNo).toBe(133);
    expect(comf133Def.timeCost).toBe(0);
    expect(comf133Def.downbase).toEqual({
      [BASE_ID.体力]: 20,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target): 快Ｃ400 / 性行動500 / 屈従1000 / 逸脱500 / 反感500", () => {
    expect(comf133Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
      [SOURCE_ID.性行動]: 500,
      [SOURCE_ID.屈従]: 1000,
      [SOURCE_ID.逸脱]: 500,
      [SOURCE_ID.反感]: 500,
    });
  });

  it("adds 鬱屈 700 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf133Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("body: target shares BASE drain 体力-40/気力-220 (highest 気力 cost in される系)", () => {
    const c = makeComfCtx({});
    comf133Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-40);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-220);
  });

  it("body EXP: master Ｖ性交経験+1; target 挿入経験+1", () => {
    const c = makeComfCtx({});
    comf133Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
  });

  it("buildMasterSources: master 快Ｖ 350 + 快Ｂ 250 (133's rear variant adds Ｂ)", () => {
    expect(comf133Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 350,
      [SOURCE_ID.快Ｂ]: 250,
    });
  });
});
