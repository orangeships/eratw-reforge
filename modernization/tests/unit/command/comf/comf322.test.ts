/**
 * Phase 7 — COMF322 相手主導後背位. 相手主導 family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF322 相手主導後背位.ERB`: target
 * SOURCE 快Ｖ 500 + 情愛 200 + 苦痛 300 + 露出 150 (no 反感), master SOURCE
 * 快Ｃ 450, DOWNBASE (master 30/40, target 40/50), EXP grants. Standing-sex
 * arm captured as outcomeMul.
 */
import { describe, it, expect } from "vitest";
import { comf322Def } from "../../../../runtime/command/comf/defs/comf322.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF322 相手主導後背位 — ComfDef", () => {
  it("params: master DOWNBASE 体力30/気力40", () => {
    expect(comf322Def.commandNo).toBe(322);
    expect(comf322Def.timeCost).toBe(0);
    expect(comf322Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side): 快Ｖ500 / 情愛200 / 苦痛300 / 露出150 (no 反感)", () => {
    expect(comf322Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 500,
      [SOURCE_ID.情愛]: 200,
      [SOURCE_ID.苦痛]: 300,
      [SOURCE_ID.露出]: 150,
    });
  });

  it("body: target shares BASE drain 体力-40/気力-50", () => {
    const c = makeComfCtx({});
    comf322Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-40);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-50);
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験/Ｖ性交経験+1, 愛情経験+恋慕*3", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf322Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(6);
  });

  it("body: 愛情経験 +10 when 処女+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1, [TALENT_ID.処女]: 1 } });
    comf322Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(13);
  });

  it("buildMasterSources: master 快Ｃ 450", () => {
    expect(comf322Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 450,
    });
  });

  it("outcomeMul: standing-sex arm scales 露出 × (300/150)", () => {
    expect(comf322Def.outcomeMul?.[SOURCE_ID.露出]).toEqual({
      great: 300 / 150,
      fail: 1.0,
    });
  });
});
