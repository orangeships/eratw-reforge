/**
 * Phase 7 — COMF70 背面座位アナル. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF70 背面座位アナル.ERB`: target
 * SOURCE 快Ａ 350 + 快Ｂ 250 + 情愛 350 + 苦痛 700 + 露出 200 + 逸脱 800
 * + 反感 1200, master SOURCE 快Ｃ 400, DOWNBASE (master 40/50, target
 * 70/80), EXP grants. 自己愛<0/抵抗 → 鬱屈 900.
 */
import { describe, it, expect } from "vitest";
import { comf70Def } from "../../../../runtime/command/comf/defs/comf70.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF70 背面座位アナル — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力50", () => {
    expect(comf70Def.commandNo).toBe(70);
    expect(comf70Def.timeCost).toBe(0);
    expect(comf70Def.greatThreshold).toBe(0);
    expect(comf70Def.failThreshold).toBe(101);
    expect(comf70Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target-side): 快Ａ350 / 快Ｂ250 / 情愛350 / 苦痛700 / 露出200 / 逸脱800 / 反感1200", () => {
    expect(comf70Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 350,
      [SOURCE_ID.快Ｂ]: 250,
      [SOURCE_ID.情愛]: 350,
      [SOURCE_ID.苦痛]: 700,
      [SOURCE_ID.露出]: 200,
      [SOURCE_ID.逸脱]: 800,
      [SOURCE_ID.反感]: 1200,
    });
  });

  it("adds 鬱屈 900 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf70Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(900);
  });

  it("body: target shares BASE drain 体力-70/気力-80", () => {
    const c = makeComfCtx({});
    expect(comf70Def.targetDownbase).toEqual({ [BASE_ID.体力]: 70, [BASE_ID.気力]: 80 });
    comf70Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ａ経験/Ａ性交経験+1, 愛情経験+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf70Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(2);
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf70Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
