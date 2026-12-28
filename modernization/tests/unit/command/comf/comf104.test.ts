/**
 * Phase 7 — `comf104 アイマスク` (SM family) tests.
 *
 * Pins the faithful core (ERB `COMF104 アイマスク.ERB` ELSE branch):
 *   - target SOURCE: 恐怖 700, 露出 100, 逸脱 300, 反感 600
 *   - target 気力 -80
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf104Def } from "../../../../runtime/command/comf/defs/comf104.js";

describe("comf104 (アイマスク) — SM family sibling", () => {
  it("target SOURCE defaults: 恐怖 700, 露出 100, 逸脱 300, 反感 600", () => {
    const c = makeComfCtx();
    const s = comf104Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(700);
    expect(s[SOURCE_ID.露出]).toBe(100);
    expect(s[SOURCE_ID.逸脱]).toBe(300);
    expect(s[SOURCE_ID.反感]).toBe(600);
  });

  it("body: 緊縛経験 0 → 気力 -80; 緊縛経験 += 2 (ERB 23-24, 51)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf104Def.targetDownbase?.(c)).toEqual({ [BASE_ID.気力]: 80 });
    comf104Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    // 体力 unchanged (ERB: DOWNBASE:体力 += 0)
    expect(c.t.state.EXP[EXP_ID.緊縛経験]).toBe(2);
  });

  it("緊縛経験 ≥ 50 → 気力 drain ×0.70 (times(80,0.7)=56)", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.緊縛経験] = 50;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf104Def.targetDownbase?.(c)).toEqual({ [BASE_ID.気力]: 56 });
    comf104Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.t.state.EXP[EXP_ID.緊縛経験]).toBe(52);
  });
});
