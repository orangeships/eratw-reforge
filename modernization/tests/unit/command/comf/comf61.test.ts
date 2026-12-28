/**
 * Phase 7 — COMF61 後背位. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape read from `COMF61 後背位.ERB`: target SOURCE
 * (快Ｖ 450 + 情愛 150 + 苦痛 400 + 露出 70 + 反感 600 + 逸脱 200), master
 * SOURCE (快Ｃ 450), DOWNBASE splits (master 40/40, target 50/60), and
 * EXP grants (master 挿入経験 +1, target Ｖ経験/Ｖ性交経験 +1, 愛情経験
 * scaling with 恋慕). Standing-sex arm (TFLAG:193 → 露出 × 4.571) is
 * captured as outcomeMul.
 */
import { describe, it, expect } from "vitest";
import { comf61Def } from "../../../../runtime/command/comf/defs/comf61.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF61 後背位 — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力40", () => {
    expect(comf61Def.commandNo).toBe(61);
    expect(comf61Def.timeCost).toBe(0);
    expect(comf61Def.greatThreshold).toBe(0);
    expect(comf61Def.failThreshold).toBe(101);
    expect(comf61Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side): 快Ｖ450 / 情愛150 / 苦痛400 / 露出70 / 反感600 / 逸脱200", () => {
    expect(comf61Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 450,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 400,
      [SOURCE_ID.露出]: 70,
      [SOURCE_ID.反感]: 600,
      [SOURCE_ID.逸脱]: 200,
    });
  });

  it("body: target shares BASE drain 体力-50/気力-60", () => {
    const c = makeComfCtx({});
    expect(comf61Def.targetDownbase).toEqual({ [BASE_ID.体力]: 50, [BASE_ID.気力]: 60 });
    comf61Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験/Ｖ性交経験+1, 愛情経験+恋慕*2", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf61Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(4); // 2 * 2
  });

  it("body: 愛情経験 +5 when 処女+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1, [TALENT_ID.処女]: 1 } });
    comf61Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(7); // 1*2 + 5
  });

  it("buildMasterSources: master 快Ｃ 450", () => {
    expect(comf61Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 450,
    });
  });

  it("outcomeMul: standing-sex arm scales 露出 × (320/70)", () => {
    expect(comf61Def.outcomeMul?.[SOURCE_ID.露出]).toEqual({
      great: 320 / 70,
      fail: 1.0,
    });
  });
});
