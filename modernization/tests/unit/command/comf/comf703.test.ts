/**
 * Phase 7 — `comf703 指挿れ(慰)` (finger insertion) tests.
 *
 * Pins the faithful core (ERB `COMF703 指挿れ(慰).ERB`):
 *   - Non-virgin: 快Ｖ 120, 苦痛 15, 露出 10, 逸脱 20, 反感 20
 *   - Virgin: 快Ｖ 60, 苦痛 10, 露出 30, 逸脱 30, 反感 30
 *   - 器用な指: 快Ｖ += 20
 *   - 快Ｖ += ABL:指 * 5
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗, extra +10 if virgin
 *   - body: CFLAG[347]++, EXP[Ｖ経験]++, EXP[手淫経験]++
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
import { comf703Def } from "../../../../runtime/command/comf/defs/comf703.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf703 (指挿れ(慰)) — finger insertion self-pleasure", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf703Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5 (ERB 62-63)", () => {
    expect(comf703Def.timeCost).toBe(5);
  });

  // --- Non-virgin branch (処女 undefined, 0, or -1) ---

  it("non-virgin (!処女): 快Ｖ=120 + ABL:指*5, 苦痛=15, 露出=10, 逸脱=20, 反感=20", () => {
    // TALENT:処女 undefined → isVirgin=false (non-virgin branch).
    const c = makeComfCtx();
    const s = comf703Def.buildSources(c);
    // 快Ｖ = 120 + ABL:指(0)*5 = 120
    expect(s[SOURCE_ID.快Ｖ]).toBe(120);
    expect(s[SOURCE_ID.苦痛]).toBe(15);
    expect(s[SOURCE_ID.露出]).toBe(10);
    expect(s[SOURCE_ID.逸脱]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(20);
  });

  it("non-virgin: 快Ｖ += ABL:指 * 5", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    const s = comf703Def.buildSources(c);
    // 120 + 3*5 = 135
    expect(s[SOURCE_ID.快Ｖ]).toBe(135);
  });

  it("non-virgin + 器用な指: 快Ｖ = 120 + 20 + ABL:指*5", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf703Def.buildSources(c);
    // 120 + 20 + 3*5 = 155
    expect(s[SOURCE_ID.快Ｖ]).toBe(155);
  });

  // --- Virgin branch (処女 == 1) ---

  it("virgin (処女=1): 快Ｖ=60, 苦痛=10, 露出=30, 逸脱=30, 反感=30", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(60);
    expect(s[SOURCE_ID.苦痛]).toBe(10);
    expect(s[SOURCE_ID.露出]).toBe(30);
    expect(s[SOURCE_ID.逸脱]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(30);
  });

  it("virgin + ABL:指=3: 快Ｖ = 60 + 3*5 = 75", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(75);
  });

  it("virgin + 器用な指 + ABL:指=3: 快Ｖ = 60+20+15 = 95", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(95);
  });

  // --- 鬱屈 (master scope) ---

  it("non-virgin + 自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("non-virgin + 抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("virgin + 自己愛<0 → 鬱屈 +20 + extra +10 = 30", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("virgin + 抵抗 → 鬱屈 +20 + extra +10 = 30", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("virgin, no 鬱屈 trigger → no 鬱屈 key", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("処女==-1 uses non-virgin branch: 快Ｖ=120", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = -1;
    const s = comf703Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(120);
    expect(s[SOURCE_ID.露出]).toBe(10);
  });

  // --- downbase ---

  it("downbase: master 体力 -30, 気力 -80", () => {
    expect(comf703Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 80,
    });
  });

  // --- body ---

  it("body: CFLAG[347]++, EXP[Ｖ経験]++, EXP[手淫経験]++", () => {
    const c = makeComfCtx();
    comf703Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("body: STAIN self-swap — master 膣内 ⇔ master 手 (ERB 57-58)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.膣内] = STAIN_BIT.破瓜之血; // 64
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    comf703Def.body!(c);
    // Mutual OR: 64|1 = 65 both sides.
    expect(c.master.state.STAIN[STAIN_PART.膣内]).toBe(65);
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(65);
  });
});
