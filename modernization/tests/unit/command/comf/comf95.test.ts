/**
 * Phase 7 — `comf95 疑似挿入` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF95 疑似挿入.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 120
 *   - target SOURCE: 快Ｖ 100, 情愛 150, 苦痛 500, 露出 50, 逸脱 20, 反感 100
 *   - 処女 → 恐怖 +500
 *   - DOWNBASE: target 体力 50 / 気力 60, master 体力 10 / 気力 20
 *   - EXP: Ｖ経験 target++
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf95Def } from "../../../../runtime/command/comf/defs/comf95.js";

describe("comf95 (疑似挿入) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 120", () => {
    const c = makeComfCtx();
    const m = comf95Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(120);
  });

  it("target SOURCE default: 快Ｖ 100, 情愛 150, 苦痛 500, 露出 50, 逸脱 20, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf95Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(100);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.苦痛]).toBe(500);
    expect(s[SOURCE_ID.露出]).toBe(50);
    expect(s[SOURCE_ID.逸脱]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("処女 == 1 → 恐怖 +500", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.処女] = 1;
    const s = comf95Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(500);
  });

  it("処女 == -1 → 恐怖 +500", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.処女] = -1;
    const s = comf95Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(500);
  });

  it("non-virgin → no 恐怖", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.処女] = 0;
    const s = comf95Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBeUndefined();
  });

  it("body: target 体力 -50, 気力 -60; master 体力 -10, 気力 -20; Ｖ経験 target++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    c.master.state.BASE[BASE_ID.体力] = 1000;
    c.master.state.BASE[BASE_ID.気力] = 1000;
    expect(comf95Def.downbase).toEqual({ [BASE_ID.体力]: 10, [BASE_ID.気力]: 20 });
    expect(comf95Def.targetDownbase).toEqual({ [BASE_ID.体力]: 50, [BASE_ID.気力]: 60 });
    comf95Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
  });
});
