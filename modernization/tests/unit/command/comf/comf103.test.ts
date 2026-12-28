/**
 * Phase 7 — `comf103 針` (SM family sibling) tests.
 *
 * Pins the faithful core (ERB `COMF103 針.ERB` normal ELSE):
 *   - target SOURCE: 苦痛 5000, 恐怖 4000, 逸脱 500, 反感 1200
 *   - 苦痛 *= (10 + 5 * MAX(GETPALAMLV(PALAM:苦痛,5)-1, 0)) / 10
 *   - DOWNBASE: target 体力 120 / 気力 100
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
import { comf103Def } from "../../../../runtime/command/comf/defs/comf103.js";

describe("comf103 (針) — SM family sibling", () => {
  it("target SOURCE defaults: 苦痛 5000, 恐怖 4000, 逸脱 500, 反感 1200", () => {
    const c = makeComfCtx();
    const s = comf103Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(5000);
    expect(s[SOURCE_ID.恐怖]).toBe(4000);
    expect(s[SOURCE_ID.逸脱]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(1200);
  });

  it("PALAM:苦痛 level scaling (ERB 35): level 2 → ×1.5", () => {
    const c1 = makeComfCtx();
    c1.t.state.PALAM[PALAM_ID.苦痛] = 500; // level 2 → ×1.5
    const s1 = comf103Def.buildSources(c1);
    expect(s1[SOURCE_ID.苦痛]).toBe(Math.trunc(5000 * 1.5)); // 7500

    const c2 = makeComfCtx();
    c2.t.state.PALAM[PALAM_ID.苦痛] = 60000; // level 4 → ×2.5
    const s2 = comf103Def.buildSources(c2);
    expect(s2[SOURCE_ID.苦痛]).toBe(Math.trunc(5000 * 2.5)); // 12500
  });

  it("body: target 体力 -120, 気力 -100, 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf103Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(880);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});