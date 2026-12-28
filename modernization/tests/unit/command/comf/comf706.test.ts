/**
 * Phase 7 — `comf706 胸愛撫(慰)` (breast caress self-pleasure) tests.
 *
 * Pins the faithful core (ERB `COMF706 胸愛撫(慰).ERB`):
 *   - master SOURCE: 快Ｂ 100, 情愛 50, 性行動 60, 露出 10, 不潔 20, 反感 20
 *   - ABL:指 >= 4 → 快Ｂ += 70; else 快Ｂ += ABL:指 * 15
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗 (master scope)
 *   - body: CFLAG[347]++, EXP[手淫経験]++
 *   - TIME += 5
 *   - requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf706Def } from "../../../../runtime/command/comf/defs/comf706.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf706 (胸愛撫(慰)) — breast caress self-pleasure", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf706Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5 (ERB 46-47)", () => {
    expect(comf706Def.timeCost).toBe(5);
  });

  it("master SOURCE base: 快Ｂ=100, 情愛=50, 性行動=60, 露出=10, 不潔=20, 反感=20", () => {
    const c = makeComfCtx();
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(100); // ABL:指=0 → no bonus
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(60);
    expect(s[SOURCE_ID.露出]).toBe(10);
    expect(s[SOURCE_ID.不潔]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(20);
  });

  it("ABL:指 >= 4 → 快Ｂ = 100 + 70 = 170", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(170);
  });

  it("ABL:指 >= 4 at level 5 → 快Ｂ = 170 (same +70)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(170);
  });

  it("ABL:指 = 3 → 快Ｂ = 100 + 3*15 = 145", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(145);
  });

  it("ABL:指 = 1 → 快Ｂ = 100 + 1*15 = 115", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 1 } });
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(115);
  });

  it("master 自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("master 抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("no 鬱屈 trigger → no 鬱屈 key", () => {
    const c = makeComfCtx();
    const s = comf706Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("downbase: master 体力 -5, 気力 -50", () => {
    expect(comf706Def.downbase).toEqual({
      [BASE_ID.体力]: 5,
      [BASE_ID.気力]: 50,
    });
  });

  it("body: CFLAG[347]++, EXP[手淫経験]++", () => {
    const c = makeComfCtx();
    comf706Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("body: STAIN self-swap — master Ｂ ⇔ master 手 (ERB 40-41)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳; // 16
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    comf706Def.body!(c);
    // Mutual OR: 16|1 = 17 both sides.
    expect(c.master.state.STAIN[STAIN_PART.Ｂ]).toBe(17);
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(17);
  });
});
