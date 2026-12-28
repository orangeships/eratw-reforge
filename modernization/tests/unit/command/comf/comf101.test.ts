/**
 * Phase 7 — `comf101 鞭` (SM family sibling) tests.
 *
 * Pins the faithful core (ERB `COMF101 鞭.ERB` normal ELSE):
 *   - target SOURCE: 苦痛 1500, 恐怖 1200, 逸脱 100, 反感 600
 *   - 苦痛 *= (10 + 5 * MAX(GETPALAMLV(PALAM:苦痛,5)-1, 0)) / 10
 *   - DOWNBASE: target 体力 80 / 気力 50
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
import { comf101Def } from "../../../../runtime/command/comf/defs/comf101.js";

describe("comf101 (鞭) — SM family sibling", () => {
  it("target SOURCE defaults: 苦痛 1500, 恐怖 1200, 逸脱 100, 反感 600", () => {
    const c = makeComfCtx();
    const s = comf101Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(1500);
    expect(s[SOURCE_ID.恐怖]).toBe(1200);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(600);
  });

  it("PALAM:苦痛 level scaling (ERB 33): level 2 → ×1.5, level 4 → ×2.5", () => {
    const c1 = makeComfCtx();
    c1.t.state.PALAM[PALAM_ID.苦痛] = 500; // level 2 → ×1.5
    const s1 = comf101Def.buildSources(c1);
    expect(s1[SOURCE_ID.苦痛]).toBe(Math.trunc(1500 * 1.5)); // 2250

    const c2 = makeComfCtx();
    c2.t.state.PALAM[PALAM_ID.苦痛] = 60000; // level 4 → ×2.5
    const s2 = comf101Def.buildSources(c2);
    expect(s2[SOURCE_ID.苦痛]).toBe(Math.trunc(1500 * 2.5)); // 3750
  });

  it("body: target 体力 -80, 気力 -50, 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf101Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(920);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(950);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});