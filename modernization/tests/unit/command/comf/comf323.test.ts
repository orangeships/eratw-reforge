/**
 * Phase 7 — COMF323 相手主導後背位Ａ. 相手主導 family anal sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF323 相手主導後背位Ａ.ERB`: target
 * SOURCE 快Ａ 500 + 情愛 300 + 苦痛 900 + 露出 100 + 逸脱 200, master SOURCE
 * 快Ｃ 400, DOWNBASE (master 30/50, target 60/60), EXP grants (愛情経験
 * += 恋慕, ×1 not ×2).
 */
import { describe, it, expect } from "vitest";
import { comf323Def } from "../../../../runtime/command/comf/defs/comf323.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF323 相手主導後背位Ａ — ComfDef", () => {
  it("params: master DOWNBASE 体力30/気力50", () => {
    expect(comf323Def.commandNo).toBe(323);
    expect(comf323Def.timeCost).toBe(0);
    expect(comf323Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target-side): 快Ａ500 / 情愛300 / 苦痛900 / 露出100 / 逸脱200", () => {
    expect(comf323Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 500,
      [SOURCE_ID.情愛]: 300,
      [SOURCE_ID.苦痛]: 900,
      [SOURCE_ID.露出]: 100,
      [SOURCE_ID.逸脱]: 200,
    });
  });

  it("body: target shares BASE drain 体力-60/気力-60", () => {
    const c = makeComfCtx({});
    comf323Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-60);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-60);
  });

  it("body EXP: master 挿入経験+1; target Ａ経験/Ａ性交経験+1, 愛情経験+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf323Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(2);
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf323Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
