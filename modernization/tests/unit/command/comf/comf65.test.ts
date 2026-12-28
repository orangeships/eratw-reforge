/**
 * Phase 7 — COMF65 騎乗位. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF65 騎乗位.ERB`: target SOURCE 快Ｖ
 * 500 + 情愛 250 + 性行動 250 + 達成 250 + 苦痛 500 + 露出 120 + 逸脱 600
 * + 反感 800, master SOURCE 快Ｃ 400, DOWNBASE (master 20/40, target
 * 80/50), EXP grants. No 自己愛/抵抗 branch.
 */
import { describe, it, expect } from "vitest";
import { comf65Def } from "../../../../runtime/command/comf/defs/comf65.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF65 騎乗位 — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力20/気力40", () => {
    expect(comf65Def.commandNo).toBe(65);
    expect(comf65Def.timeCost).toBe(0);
    expect(comf65Def.greatThreshold).toBe(0);
    expect(comf65Def.failThreshold).toBe(101);
    expect(comf65Def.downbase).toEqual({
      [BASE_ID.体力]: 20,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side, on top): 快Ｖ500 / 情愛250 / 性行動250 / 達成250 / 苦痛500 / 露出120 / 逸脱600 / 反感800", () => {
    expect(comf65Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 500,
      [SOURCE_ID.情愛]: 250,
      [SOURCE_ID.性行動]: 250,
      [SOURCE_ID.達成]: 250,
      [SOURCE_ID.苦痛]: 500,
      [SOURCE_ID.露出]: 120,
      [SOURCE_ID.逸脱]: 600,
      [SOURCE_ID.反感]: 800,
    });
  });

  it("body: target shares BASE drain 体力-80/気力-50", () => {
    const c = makeComfCtx({});
    expect(comf65Def.targetDownbase).toEqual({ [BASE_ID.体力]: 80, [BASE_ID.気力]: 50 });
    comf65Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験/Ｖ性交経験+1, 愛情経験+恋慕*2", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf65Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(4);
  });

  it("body: 愛情経験 +5 when 処女+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1, [TALENT_ID.処女]: 1 } });
    comf65Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(7);
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf65Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
