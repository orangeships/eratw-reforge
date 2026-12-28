/**
 * Phase 7 — `comf84 泡踊り` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF84 泡踊り.ERB` normal branch):
 *   - master SOURCE: 快Ｃ = 200 (快Ｂ for female master deferred)
 *   - target SOURCE: 快Ｃ 200, 快Ｂ 200, 情愛 150, 性行動 450, 達成 250,
 *     屈従 1200, 逸脱 600, 反感 600
 *   - 鬱屈 +1000 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 50 / 気力 180
 *   - EXP 愛情経験 target++ if 恋慕>0
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf84Def } from "../../../../runtime/command/comf/defs/comf84.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf84 (泡踊り) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 200", () => {
    const c = makeComfCtx();
    const m = comf84Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(200);
  });

  it("target SOURCE default: 快Ｃ 200, 快Ｂ 200, 情愛 150, 性行動 450, 達成 250, 屈従 1200, 逸脱 600, 反感 600", () => {
    const c = makeComfCtx();
    const s = comf84Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(200);
    expect(s[SOURCE_ID.快Ｂ]).toBe(200);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.性行動]).toBe(450);
    expect(s[SOURCE_ID.達成]).toBe(250);
    expect(s[SOURCE_ID.屈従]).toBe(1200);
    expect(s[SOURCE_ID.逸脱]).toBe(600);
    expect(s[SOURCE_ID.反感]).toBe(600);
  });

  it("自己愛<0 → 鬱屈 +1000", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf84Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(1000);
  });

  it("body: target 体力 -50, 気力 -180, 愛情経験 target++ if 恋慕>0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf84Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(950);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(820);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });

  it("body: STAIN full reset to bathed baseline — target + master (ERB 57-73)", () => {
    const c = makeComfCtx();
    // Pre-existing dirty state on both slots.
    c.t.state.STAIN[STAIN_PART.口] = STAIN_BIT.精液;
    c.t.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液 | STAIN_BIT.肛門;
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液;
    c.master.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳;
    comf84Def.body!(c);
    // Both reset to baseline: 口/手/Ｂ=0, Ｐ=2, Ｖ=1, Ａ=8, 膣内=0.
    for (const slot of [c.t, c.master]) {
      expect(slot.state.STAIN[STAIN_PART.口]).toBe(0);
      expect(slot.state.STAIN[STAIN_PART.手]).toBe(0);
      expect(slot.state.STAIN[STAIN_PART.Ｐ]).toBe(2);
      expect(slot.state.STAIN[STAIN_PART.Ｖ]).toBe(1);
      expect(slot.state.STAIN[STAIN_PART.Ａ]).toBe(8);
      expect(slot.state.STAIN[STAIN_PART.Ｂ]).toBe(0);
      expect(slot.state.STAIN[STAIN_PART.膣内]).toBe(0);
    }
  });
});
