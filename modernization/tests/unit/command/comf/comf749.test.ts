/**
 * Phase 7 — `comf749 乳首ローター(慰)` tests.
 *
 * Pins the faithful core (ERB `COMF749 乳首ローター(慰).ERB`):
 *   - master SOURCE: 快Ｂ 250, 露出 20, 逸脱 30, 反感 30
 *   - 鬱屈 +30 if 自己愛<0 || 抵抗
 *   - body: 道具使用経験 PLAYER++, 自慰过了 PLAYER++
 *   - TIME += 5
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf749Def } from "../../../../runtime/command/comf/defs/comf749.js";

describe("comf749 (乳首ローター(慰)) — self/auto family sibling", () => {
  it("requiresTarget: false", () => {
    expect(comf749Def.requiresTarget).toBe(false);
  });

  it("master SOURCE: 快Ｂ 250, 露出 20, 逸脱 30, 反感 30 (ERB 24-27)", () => {
    const c = makeComfCtx();
    const s = comf749Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(250);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(30);
  });

  it("自己愛<0 → 鬱屈 +30 (ERB 32-33)", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf749Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("downbase: master 体力 -10, 気力 -80 (ERB 21-22)", () => {
    expect(comf749Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 80,
    });
  });

  it("body: 道具使用経験 PLAYER++, 自慰过了 PLAYER++ (ERB 40-41)", () => {
    const c = makeComfCtx();
    comf749Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
    expect(c.master.state.CFLAG[347]).toBe(1);
  });
});
