/**
 * Phase 7 — COMF69 対面座位アナル. Positions family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF69 対面座位アナル.ERB`: target
 * SOURCE 快Ａ 350 + 情愛 350 + 苦痛 800 + 恭順 300 + 逸脱 800 + 反感 1200
 * (no 露出), master SOURCE 快Ｃ 400, DOWNBASE (master 40/50, target
 * 70/80), EXP grants. 自己愛<0/抵抗 → 鬱屈 900.
 */
import { describe, it, expect } from "vitest";
import { comf69Def } from "../../../../runtime/command/comf/defs/comf69.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF69 対面座位アナル — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力50", () => {
    expect(comf69Def.commandNo).toBe(69);
    expect(comf69Def.timeCost).toBe(0);
    expect(comf69Def.greatThreshold).toBe(0);
    expect(comf69Def.failThreshold).toBe(101);
    expect(comf69Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 50,
    });
  });

  it("buildSources (target-side): 快Ａ350 / 情愛350 / 苦痛800 / 恭順300 / 逸脱800 / 反感1200 (no 露出)", () => {
    expect(comf69Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 350,
      [SOURCE_ID.情愛]: 350,
      [SOURCE_ID.苦痛]: 800,
      [SOURCE_ID.恭順]: 300,
      [SOURCE_ID.逸脱]: 800,
      [SOURCE_ID.反感]: 1200,
    });
  });

  it("adds 鬱屈 900 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf69Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(900);
  });

  it("no 鬱屈 for a clean target", () => {
    expect(comf69Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: target shares BASE drain 体力-70/気力-80", () => {
    const c = makeComfCtx({});
    expect(comf69Def.targetDownbase).toEqual({ [BASE_ID.体力]: 70, [BASE_ID.気力]: 80 });
    comf69Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ａ経験/Ａ性交経験+1, 愛情経験+恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf69Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(2);
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
    expect(comf69Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});
