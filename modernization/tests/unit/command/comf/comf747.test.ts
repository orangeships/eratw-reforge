/**
 * Phase 7 — `comf747 ニプルキャップ(慰)` (self/auto toy family) tests.
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf747Def } from "../../../../runtime/command/comf/defs/comf747.js";

describe("comf747 (ニプルキャップ(慰)) — self/auto toy family", () => {
  it("requiresTarget: false", () => {
    expect(comf747Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf747Def.timeCost).toBe(5);
  });

  it("downbase: master 体力 10, 気力 80", () => {
    expect(comf747Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 80,
    });
  });

  it("master SOURCE: 快Ｂ 200, 露出 20, 逸脱 30, 反感 30", () => {
    const c = makeComfCtx();
    const s = comf747Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(30);
  });

  it("master 自己愛<0 → 鬱屈 +30", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf747Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("body: 自慰过了 PLAYER++, 道具使用経験 PLAYER++", () => {
    const c = makeComfCtx();
    comf747Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});
