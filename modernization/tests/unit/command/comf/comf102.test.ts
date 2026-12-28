/**
 * Phase 7 — `comf102 蝋燭` (SM family sibling) tests.
 *
 * Pins the faithful core (ERB `COMF102 蝋燭.ERB` normal ELSE):
 *   - target SOURCE: 苦痛 2000, 恐怖 3000, 逸脱 150, 反感 700
 *   - 苦痛 *= (10 + 5 * MAX(GETPALAMLV(PALAM:苦痛,5)-1, 0)) / 10
 *   - DOWNBASE: target 体力 40 / 気力 30
 *   - EXP 嗜虐快楽経験 PLAYER++
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf102Def } from "../../../../runtime/command/comf/defs/comf102.js";

describe("comf102 (蝋燭) — SM family sibling", () => {
  it("target SOURCE defaults: 苦痛 2000, 恐怖 3000, 逸脱 150, 反感 700", () => {
    const c = makeComfCtx();
    const s = comf102Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(2000);
    expect(s[SOURCE_ID.恐怖]).toBe(3000);
    expect(s[SOURCE_ID.逸脱]).toBe(150);
    expect(s[SOURCE_ID.反感]).toBe(700);
  });

  it("PALAM:苦痛 level scaling (ERB 39): level 2 → ×1.5", () => {
    const c1 = makeComfCtx();
    c1.t.state.PALAM[PALAM_ID.苦痛] = 500; // level 2 → ×1.5
    const s1 = comf102Def.buildSources(c1);
    expect(s1[SOURCE_ID.苦痛]).toBe(Math.trunc(2000 * 1.5)); // 3000

    const c2 = makeComfCtx();
    c2.t.state.PALAM[PALAM_ID.苦痛] = 60000; // level 4 → ×2.5
    const s2 = comf102Def.buildSources(c2);
    expect(s2[SOURCE_ID.苦痛]).toBe(Math.trunc(2000 * 2.5)); // 5000
  });

  it("body: target 体力 -40, 気力 -30, 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf102Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(960);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(970);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});