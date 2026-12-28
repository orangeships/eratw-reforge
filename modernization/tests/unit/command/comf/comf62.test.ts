/**
 * Phase 7 — COMF62 正常位アナル. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape read from `COMF62 正常位アナル.ERB`: target
 * SOURCE 快Ａ + 情愛 100 + 苦痛 800 + 露出 60 + 逸脱 200 + 反感 500, master
 * SOURCE 快Ｃ 400, DOWNBASE (master 40/40, target 80/80), self-愛/抵抗
 * branch adds 鬱屈 500, EXP grants. Standing-sex arm captured as
 * outcomeMul.
 */
import { describe, it, expect } from "vitest";
import { comf62Def } from "../../../../runtime/command/comf/defs/comf62.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF62 正常位アナル — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力40", () => {
    expect(comf62Def.commandNo).toBe(62);
    expect(comf62Def.timeCost).toBe(0);
    expect(comf62Def.greatThreshold).toBe(0);
    expect(comf62Def.failThreshold).toBe(101);
    expect(comf62Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side): 快Ａ400 / 情愛100 / 苦痛800 / 露出60 / 逸脱200 / 反感500", () => {
    expect(comf62Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 400,
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.苦痛]: 800,
      [SOURCE_ID.露出]: 60,
      [SOURCE_ID.逸脱]: 200,
      [SOURCE_ID.反感]: 500,
    });
  });

  it("adds 鬱屈 500 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf62Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("adds 鬱屈 500 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf62Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("no 鬱屈 for a clean target", () => {
    expect(comf62Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: target shares BASE drain 体力-80/気力-80", () => {
    const c = makeComfCtx({});
    expect(comf62Def.targetDownbase).toEqual({ [BASE_ID.体力]: 80, [BASE_ID.気力]: 80 });
    comf62Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ａ経験/Ａ性交経験+1, 愛情経験+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 3 } });
    comf62Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(3);
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf62Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });

  it("outcomeMul: standing-sex arm scales 露出 × (300/60)", () => {
    expect(comf62Def.outcomeMul?.[SOURCE_ID.露出]).toEqual({
      great: 300 / 60,
      fail: 1.0,
    });
  });
});
