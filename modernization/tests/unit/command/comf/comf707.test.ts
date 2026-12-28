/**
 * Phase 7 — `comf707 乳首責め(慰)` (nipple torment self-pleasure) tests.
 *
 * Pins the faithful core (ERB `COMF707 乳首責め(慰).ERB`):
 *   - master SOURCE: 快Ｂ 80, 情愛 30, 苦痛 10, 露出 10, 不潔 10, 反感 10
 *   - 器用な指: 快Ｂ += 15
 *   - ABL:受虐属性 > 2: 快Ｂ += 受虐属性 * 5, 情愛 += 受虐属性 * 5
 *   - 快Ｂ += ABL:指 * 12
 *   - 鬱屈 +10 if 自己愛<0 || 抵抗 (master scope)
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
import { comf707Def } from "../../../../runtime/command/comf/defs/comf707.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf707 (乳首責め(慰)) — nipple torment self-pleasure", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf707Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5 (ERB 47-48)", () => {
    expect(comf707Def.timeCost).toBe(5);
  });

  it("master SOURCE base (no modifiers): 快Ｂ=80, 情愛=30, 苦痛=10, 露出=10, 不潔=10, 反感=10", () => {
    const c = makeComfCtx();
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(80); // ABL:指=0 → no bonus
    expect(s[SOURCE_ID.情愛]).toBe(30);
    expect(s[SOURCE_ID.苦痛]).toBe(10);
    expect(s[SOURCE_ID.露出]).toBe(10);
    expect(s[SOURCE_ID.不潔]).toBe(10);
    expect(s[SOURCE_ID.反感]).toBe(10);
  });

  // --- 器用な指 ---

  it("器用な指 → 快Ｂ = 80 + 15 = 95", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(95);
  });

  // --- ABL:指 ---

  it("ABL:指 = 3 → 快Ｂ = 80 + 3*12 = 116", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(116);
  });

  it("ABL:指 = 5 → 快Ｂ = 80 + 5*12 = 140", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(140);
  });

  // --- ABL:受虐属性 ---

  it("ABL:受虐属性 = 3 (above threshold) → 快Ｂ = 80 + 3*5 = 95, 情愛 = 30 + 3*5 = 45", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.受虐属性]: 3 } });
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(95);
    expect(s[SOURCE_ID.情愛]).toBe(45);
  });

  it("ABL:受虐属性 = 5 → 快Ｂ = 80 + 5*5 = 105, 情愛 = 30 + 5*5 = 55", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.受虐属性]: 5 } });
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(105);
    expect(s[SOURCE_ID.情愛]).toBe(55);
  });

  it("ABL:受虐属性 = 2 (at threshold, not above) → no bonus", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.受虐属性]: 2 } });
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(80);
    expect(s[SOURCE_ID.情愛]).toBe(30);
  });

  it("ABL:受虐属性 = 0 → no bonus", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.受虐属性]: 0 } });
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(80);
    expect(s[SOURCE_ID.情愛]).toBe(30);
  });

  // --- combined ---

  it("器用な指 + ABL:指=2 + 受虐属性=4: 快Ｂ = 80+15 + 4*5 + 2*12 = 80+15+20+24 = 139, 情愛 = 30+20 = 50", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.指]: 2, [ABL_ID.受虐属性]: 4 },
    });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(139);
    expect(s[SOURCE_ID.情愛]).toBe(50);
  });

  // --- 鬱屈 (master scope) ---

  it("master 自己愛<0 → 鬱屈 +10", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(10);
  });

  it("master 抵抗 → 鬱屈 +10", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(10);
  });

  it("no 鬱屈 trigger → no 鬱屈 key", () => {
    const c = makeComfCtx();
    const s = comf707Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  // --- downbase ---

  it("downbase: master 体力 -5, 気力 -30", () => {
    expect(comf707Def.downbase).toEqual({
      [BASE_ID.体力]: 5,
      [BASE_ID.気力]: 30,
    });
  });

  // --- body ---

  it("body: CFLAG[347]++, EXP[手淫経験]++", () => {
    const c = makeComfCtx();
    comf707Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("body: STAIN self-swap — master Ｂ ⇔ master 手 (ERB 42-43)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳; // 16
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.精液; // 4
    comf707Def.body!(c);
    // Mutual OR: 16|4 = 20 both sides.
    expect(c.master.state.STAIN[STAIN_PART.Ｂ]).toBe(20);
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(20);
  });
});
