/**
 * Phase 7 — `comf705 アナル愛撫(慰)` (anal caress self-pleasure) tests.
 *
 * Pins the faithful core (ERB `COMF705 アナル愛撫(慰).ERB`):
 *   - master SOURCE: 快Ａ 100, 苦痛 100, 屈従 100, 逸脱 80, 反感 60
 *   - 器用な指: 快Ａ += 20
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗 (master scope)
 *   - body: CFLAG[347]++, EXP[手淫経験]++
 *   - TIME += 5
 *   - requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";
import { comf705Def } from "../../../../runtime/command/comf/defs/comf705.js";

describe("comf705 (アナル愛撫(慰)) — anal caress self-pleasure", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf705Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5 (ERB 47-48)", () => {
    expect(comf705Def.timeCost).toBe(5);
  });

  it("master SOURCE: 快Ａ=100, 苦痛=100, 屈従=100, 逸脱=80, 反感=60", () => {
    const c = makeComfCtx();
    const s = comf705Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(100);
    expect(s[SOURCE_ID.苦痛]).toBe(100);
    expect(s[SOURCE_ID.屈従]).toBe(100);
    expect(s[SOURCE_ID.逸脱]).toBe(80);
    expect(s[SOURCE_ID.反感]).toBe(60);
  });

  it("器用な指 → 快Ａ = 100 + 20 = 120", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf705Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(120);
  });

  it("master 自己愛<0 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf705Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("master 抵抗 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf705Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("no 鬱屈 trigger → no 鬱屈 key", () => {
    const c = makeComfCtx();
    const s = comf705Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("downbase: master 体力 -40, 気力 -100", () => {
    expect(comf705Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 100,
    });
  });

  it("body: CFLAG[347]++, EXP[手淫経験]++", () => {
    const c = makeComfCtx();
    comf705Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("body: STAIN self-swap — master 手 ⇔ master Ａ + 腸内 (ERB 40-43)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    c.master.state.STAIN[STAIN_PART.Ａ] = STAIN_BIT.肛門; // 8
    c.master.state.STAIN[STAIN_PART.腸内] = STAIN_BIT.精液; // 4
    comf705Def.body!(c);
    // ERB order: 手 |= Ａ |= 腸内 → 1|8|4=13; then Ａ |= 手 → 8|13=13;
    // 腸内 |= 手 → 4|13=13.
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(13);
    expect(c.master.state.STAIN[STAIN_PART.Ａ]).toBe(13);
    expect(c.master.state.STAIN[STAIN_PART.腸内]).toBe(13);
  });
});
