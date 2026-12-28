/**
 * Phase 7 — COMF66 騎乗位アナル. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF66 騎乗位アナル.ERB`: target SOURCE
 * 快Ａ 500 + 情愛 250 + 性行動 250 + 達成 250 + 苦痛 800 + 露出 120 + 逸脱
 * 700 + 反感 900, master SOURCE 快Ｃ 400, DOWNBASE (master 20/40, target
 * 90/50), EXP grants. 自己愛<0/抵抗 → 鬱屈 900.
 */
import { describe, it, expect } from "vitest";
import { comf66Def } from "../../../../runtime/command/comf/defs/comf66.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF66 騎乗位アナル — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力20/気力40", () => {
    expect(comf66Def.commandNo).toBe(66);
    expect(comf66Def.timeCost).toBe(0);
    expect(comf66Def.greatThreshold).toBe(0);
    expect(comf66Def.failThreshold).toBe(101);
    expect(comf66Def.downbase).toEqual({
      [BASE_ID.体力]: 20,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side): 快Ａ500 / 情愛250 / 性行動250 / 達成250 / 苦痛800 / 露出120 / 逸脱700 / 反感900", () => {
    expect(comf66Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 500,
      [SOURCE_ID.情愛]: 250,
      [SOURCE_ID.性行動]: 250,
      [SOURCE_ID.達成]: 250,
      [SOURCE_ID.苦痛]: 800,
      [SOURCE_ID.露出]: 120,
      [SOURCE_ID.逸脱]: 700,
      [SOURCE_ID.反感]: 900,
    });
  });

  it("adds 鬱屈 900 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf66Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(900);
  });

  it("body: target shares BASE drain 体力-90/気力-50", () => {
    const c = makeComfCtx({});
    expect(comf66Def.targetDownbase).toEqual({ [BASE_ID.体力]: 90, [BASE_ID.気力]: 50 });
    comf66Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ａ経験/Ａ性交経験+1, 愛情経験+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf66Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(2);
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf66Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
