/**
 * Phase 7 — COMF320 正常位（相手主導）. 相手主導 family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF320 正常位（相手主導）.ERB`: target
 * SOURCE 快Ｖ 400 + 情愛 300 + 苦痛 500 + 露出 50 (no 反感), master SOURCE
 * 快Ｃ 400, DOWNBASE (master 30/40, target 40/50), EXP grants (愛情経験
 * += 恋慕*3, +10 if 処女+恋慕). Standing-sex arm captured as outcomeMul.
 */
import { describe, it, expect } from "vitest";
import { comf320Def } from "../../../../runtime/command/comf/defs/comf320.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF320 正常位（相手主導） — ComfDef", () => {
  it("params: master DOWNBASE 体力30/気力40", () => {
    expect(comf320Def.commandNo).toBe(320);
    expect(comf320Def.timeCost).toBe(0);
    expect(comf320Def.greatThreshold).toBe(0);
    expect(comf320Def.failThreshold).toBe(101);
    expect(comf320Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side): 快Ｖ400 / 情愛300 / 苦痛500 / 露出50 (no 反感)", () => {
    expect(comf320Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 400,
      [SOURCE_ID.情愛]: 300,
      [SOURCE_ID.苦痛]: 500,
      [SOURCE_ID.露出]: 50,
    });
  });

  it("body: target shares BASE drain 体力-40/気力-50", () => {
    const c = makeComfCtx({});
    comf320Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-40);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-50);
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験/Ｖ性交経験+1, 愛情経験+恋慕*3", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf320Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(6); // 2 * 3
  });

  it("body: 愛情経験 +10 when 処女+恋慕 (320's 処女 bonus is +10, vs 60's +5)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1, [TALENT_ID.処女]: 1 } });
    comf320Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(13); // 1*3 + 10
  });

  it("buildMasterSources: master 快Ｃ 400", () => {
      expect(comf320Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
        [SOURCE_ID.快Ｃ]: 400,
      });
    });

    // Standing-sex arm (露出 50→300, ERB 64-65) is DEFERRED — see def
    // doc comment. Previous outcomeMul was wrong mechanism: TFLAG:193 is
    // entry-decided by IS_STANDING_SEX (deterministic, room furniture),
    // NOT by command RAND outcome. Additionally, 320's maxRoll/great/fail
    // pinning means outcome=0 always, so the factory's outcomeMul guard
    // (`if (outcome !== 0)`) would never fire even with the right model.
    // Previous test (lines 68-73 in the pre-fix version) asserted the
    // outcomeMul shape itself — that was misleading coverage: testing a
    // dead code path. Removed.
  });
