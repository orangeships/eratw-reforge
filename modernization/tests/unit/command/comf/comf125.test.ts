/**
 * Phase 7 — `comf125 愛撫させる` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF125 愛撫させる.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 40
 *   - target SOURCE: 情愛 50, 反感 100 (commented-out 性行動/屈従/逸脱 inactive)
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 100
 *   - EXP: 手淫経験 target++
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf125Def } from "../../../../runtime/command/comf/defs/comf125.js";

describe("comf125 (愛撫させる) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 40", () => {
    const c = makeComfCtx();
    const m = comf125Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(40);
  });

  it("target SOURCE default: 情愛 50, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf125Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("target SOURCE: no 性行動/屈従/逸脱 (commented out in ERB)", () => {
    const c = makeComfCtx();
    const s = comf125Def.buildSources(c);
    expect(s[SOURCE_ID.性行動]).toBeUndefined();
    expect(s[SOURCE_ID.屈従]).toBeUndefined();
    expect(s[SOURCE_ID.逸脱]).toBeUndefined();
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf125Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -10, 気力 -100; 手淫経験 target++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf125Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
    expect(c.t.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
