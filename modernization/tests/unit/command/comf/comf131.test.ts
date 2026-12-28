/**
 * Phase 7 — COMF131 後背位される. される系 family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF131 後背位される.ERB`: target SOURCE
 * (快Ｃ 400 + 性行動 500 + 屈従 1000 + 逸脱 500 + 反感 500), master SOURCE
 * (快Ｖ 450), DOWNBASE (master 40/60, target 40/120), EXP grants.
 */
import { describe, it, expect } from "vitest";
import { comf131Def } from "../../../../runtime/command/comf/defs/comf131.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF131 後背位される — ComfDef", () => {
  it("params: master DOWNBASE 体力40/気力60", () => {
    expect(comf131Def.commandNo).toBe(131);
    expect(comf131Def.timeCost).toBe(0);
    expect(comf131Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 60,
    });
  });

  it("buildSources (target): 快Ｃ400 / 性行動500 / 屈従1000 / 逸脱500 / 反感500", () => {
    expect(comf131Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
      [SOURCE_ID.性行動]: 500,
      [SOURCE_ID.屈従]: 1000,
      [SOURCE_ID.逸脱]: 500,
      [SOURCE_ID.反感]: 500,
    });
  });

  it("adds 鬱屈 700 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf131Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("body: target shares BASE drain 体力-40/気力-120", () => {
    const c = makeComfCtx({});
    comf131Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-40);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-120);
  });

  it("body EXP: master Ｖ性交経験+1; target 挿入経験+1", () => {
    const c = makeComfCtx({});
    comf131Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
  });

  it("buildMasterSources: master 快Ｖ 450 (131's 快Ｖ is higher than 130's 300)", () => {
    expect(comf131Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 450,
    });
  });
});
