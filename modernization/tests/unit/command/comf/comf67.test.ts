/**
 * Phase 7 — COMF67 対面座位. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF67 対面座位.ERB`: target SOURCE
 * 快Ｖ 350 + 情愛 350 + 恭順 300 + 逸脱 100 + 反感 400 (no 露出), master
 * SOURCE 快Ｃ 400, DOWNBASE (master 40/50, target 50/60), EXP grants
 * (愛情経験 += 恋慕*2, +7 if 処女+恋慕).
 */
import { describe, it, expect } from "vitest";
import { comf67Def } from "../../../../runtime/command/comf/defs/comf67.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF67 対面座位 — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力50", () => {
    expect(comf67Def.commandNo).toBe(67);
    expect(comf67Def.timeCost).toBe(0);
    expect(comf67Def.greatThreshold).toBe(0);
    expect(comf67Def.failThreshold).toBe(101);
    expect(comf67Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target-side): 快Ｖ350 / 情愛350 / 恭順300 / 逸脱100 / 反感400 (no 露出)", () => {
    expect(comf67Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 350,
      [SOURCE_ID.情愛]: 350,
      [SOURCE_ID.恭順]: 300,
      [SOURCE_ID.逸脱]: 100,
      [SOURCE_ID.反感]: 400,
    });
  });

  it("body: target shares BASE drain 体力-50/気力-60", () => {
    const c = makeComfCtx({});
    expect(comf67Def.targetDownbase).toEqual({ [BASE_ID.体力]: 50, [BASE_ID.気力]: 60 });
    comf67Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験/Ｖ性交経験+1, 愛情経験+恋慕*2", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf67Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(4);
  });

  it("body: 愛情経験 +7 when 処女+恋慕 (67's 処女 bonus is +7, not 60's +5)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1, [TALENT_ID.処女]: 1 } });
    comf67Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(9); // 1*2 + 7
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf67Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
