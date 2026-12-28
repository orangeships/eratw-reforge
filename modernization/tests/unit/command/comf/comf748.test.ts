/**
 * Phase 7 — `comf748 搾乳機(慰)` (self/auto toy family) tests.
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf748Def } from "../../../../runtime/command/comf/defs/comf748.js";

describe("comf748 (搾乳機(慰)) — self/auto toy family", () => {
  it("requiresTarget: false", () => {
    expect(comf748Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf748Def.timeCost).toBe(5);
  });

  it("downbase: master 体力 50, 気力 100", () => {
    expect(comf748Def.downbase).toEqual({
      [BASE_ID.体力]: 50,
      [BASE_ID.気力]: 100,
    });
  });

  it("master SOURCE: 快Ｂ 200, 苦痛 100, 露出 30, 屈従 100, 逸脱 100, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf748Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(200);
    expect(s[SOURCE_ID.苦痛]).toBe(100);
    expect(s[SOURCE_ID.露出]).toBe(30);
    expect(s[SOURCE_ID.屈従]).toBe(100);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("master 自己愛<0 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf748Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("body: 自慰过了 PLAYER++, 道具使用経験 PLAYER++", () => {
    const c = makeComfCtx();
    comf748Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});
