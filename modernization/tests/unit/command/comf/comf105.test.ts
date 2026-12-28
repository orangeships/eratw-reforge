/**
 * Phase 7 — `comf105 縄` (SM family) tests.
 *
 * Pins the faithful core (ERB `COMF105 縄.ERB` ELSE branch):
 *   - target SOURCE: 苦痛 300, 恐怖 900, 露出 200, 屈従 250, 逸脱 300, 反感 700
 *   - target 体力 -30, 気力 -120
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf105Def } from "../../../../runtime/command/comf/defs/comf105.js";

describe("comf105 (縄) — SM family sibling", () => {
  it("target SOURCE defaults: 苦痛 300, 恐怖 900, 露出 200, 屈従 250, 逸脱 300, 反感 700", () => {
    const c = makeComfCtx();
    const s = comf105Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(300);
    expect(s[SOURCE_ID.恐怖]).toBe(900);
    expect(s[SOURCE_ID.露出]).toBe(200);
    expect(s[SOURCE_ID.屈従]).toBe(250);
    expect(s[SOURCE_ID.逸脱]).toBe(300);
    expect(s[SOURCE_ID.反感]).toBe(700);
  });

  it("body: 緊縛経験 0 → full drain 体力 -30, 気力 -120; 緊縛経験 += 5 (ERB 28-29, 61)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf105Def.targetDownbase?.(c)).toEqual({ [BASE_ID.体力]: 30, [BASE_ID.気力]: 120 });
    comf105Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.t.state.EXP[EXP_ID.緊縛経験]).toBe(5);
  });

  it("緊縛経験 ≥ EXPLV:4 (50) → drain ×0.70 (ERB 48-50)", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.緊縛経験] = 50; // ≥ EXPLV:4 → ×0.7
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf105Def.targetDownbase?.(c)).toEqual({ [BASE_ID.体力]: 21, [BASE_ID.気力]: 84 });
    comf105Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.t.state.EXP[EXP_ID.緊縛経験]).toBe(55); // 50 + 5
  });

  it("緊縛経験 in EXPLV:3..4 (20-49) → drain ×0.90 (ERB 45-47)", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.緊縛経験] = 20; // ≥ EXPLV:3 (20), < EXPLV:4 (50)
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf105Def.targetDownbase?.(c)).toEqual({ [BASE_ID.体力]: 27, [BASE_ID.気力]: 108 });
    comf105Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });
});
