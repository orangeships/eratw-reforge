/**
 * Phase 7 — COMF68 背面座位. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF68 背面座位.ERB`: target SOURCE
 * 快Ｖ 350 + 快Ｂ 250 + 情愛 350 + 苦痛 400 + 露出 200 + 逸脱 400 + 反感
 * 800, master SOURCE 快Ｃ 400, DOWNBASE (master 40/50, target 50/60),
 * EXP grants (愛情経験 += 恋慕*2, +5 if 処女+恋慕).
 */
import { describe, it, expect } from "vitest";
import { comf68Def } from "../../../../runtime/command/comf/defs/comf68.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF68 背面座位 — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力50", () => {
    expect(comf68Def.commandNo).toBe(68);
    expect(comf68Def.timeCost).toBe(0);
    expect(comf68Def.greatThreshold).toBe(0);
    expect(comf68Def.failThreshold).toBe(101);
    expect(comf68Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target-side): 快Ｖ350 / 快Ｂ250 / 情愛350 / 苦痛400 / 露出200 / 逸脱400 / 反感800", () => {
    expect(comf68Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 350,
      [SOURCE_ID.快Ｂ]: 250,
      [SOURCE_ID.情愛]: 350,
      [SOURCE_ID.苦痛]: 400,
      [SOURCE_ID.露出]: 200,
      [SOURCE_ID.逸脱]: 400,
      [SOURCE_ID.反感]: 800,
    });
  });

  it("body: target shares BASE drain 体力-50/気力-60", () => {
    const c = makeComfCtx({});
    expect(comf68Def.targetDownbase).toEqual({ [BASE_ID.体力]: 50, [BASE_ID.気力]: 60 });
    comf68Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験/Ｖ性交経験+1, 愛情経験+恋慕*2", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf68Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(4);
  });

  it("body: 愛情経験 +5 when 処女+恋慕 (68's 処女 bonus is +5)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1, [TALENT_ID.処女]: 1 } });
    comf68Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(7); // 1*2 + 5
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf68Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
