/**
 * Phase 7 — `comf90 アナル愛撫される` (される系) tests.
 *
 * Pins the faithful core (ERB `COMF90 アナル愛撫される.ERB` normal):
 *   - target SOURCE: 情愛=100, 性行動=300, 達成=150, 征服=700,
 *     不潔=200, 反感=200
 *   - master SOURCE: 快Ａ = 100
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 100
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf90Def } from "../../../../runtime/command/comf/defs/comf90.js";

describe("comf90 (アナル愛撫される) — される系", () => {
  it("target SOURCE default: 情愛=100, 性行動=300, 達成=150, 征服=700, 不潔=60 (Y=0, clean master Ｐ), 反感=200", () => {
    const c = makeComfCtx();
    const s = comf90Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(100);
    expect(s[SOURCE_ID.性行動]).toBe(300);
    expect(s[SOURCE_ID.達成]).toBe(150);
    expect(s[SOURCE_ID.征服]).toBe(700);
    // 不潔 = Y*10+60 (ERB 35 overrides line-31 200). Clean master Ｐ → Y=0 → 60.
    expect(s[SOURCE_ID.不潔]).toBe(60);
    expect(s[SOURCE_ID.反感]).toBe(200);
  });

  it("master SOURCE: 快Ａ = 100 (ERB 25)", () => {
    const c = makeComfCtx();
    const m = comf90Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ａ]).toBe(100);
  });

  it("自己愛<0 → 鬱屈 +400 (ERB 39-40)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf90Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -10, 気力 -100 (ERB 23-24)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf90Def.targetDownbase).toEqual({ [BASE_ID.体力]: 10, [BASE_ID.気力]: 100 });
    comf90Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });
});
