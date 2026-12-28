/**
 * Phase 7 — `comf80 手淫` (oral/hand family exemplar) tests.
 *
 * Pins the faithful core (ERB `COMF80 手淫.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 80 (ABL:指<4) or ABL:指*20 (≥4)
 *   - target SOURCE: 情愛 50, 性行動 250, 達成 50, 屈従 350, 逸脱 100, 反感 100
 *   - 不潔 = Y*10 + 60 (ERB 46); Y from STAIN:PLAYER:2 + 汚臭耐性 scaling (ERB 224-238)
 *   - 鬱屈 +200 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 60
 *   - EXP 手淫経験 target++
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
import { comf80Def, computeHandjobFuketsu } from "../../../../runtime/command/comf/defs/comf80.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf80 (手淫) — oral/hand family exemplar", () => {
  it("master SOURCE: 快Ｃ = 80 when ABL:指 < 4", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.指]: 3 } });
    const m = comf80Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(80);
  });

  it("master SOURCE: 快Ｃ = ABL:指*20 when ABL:指 ≥ 4", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.指]: 5 } });
    const m = comf80Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(100);
  });

  it("target SOURCE default: 情愛 50, 性行動 250, 達成 50, 屈従 350, 逸脱 100, 反感 100, 不潔 60 (Y=0)", () => {
    const c = makeComfCtx();
    const s = comf80Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(250);
    expect(s[SOURCE_ID.達成]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(350);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(100);
    // Clean master Ｐ → Y=0 → 不潔 = 0*10+60 = 60
    expect(s[SOURCE_ID.不潔]).toBe(60);
  });

  // STAIN-driven 不潔 (slice 2). Y weights: 愛液+1, 精液+3, 肛門+7, 母乳+15; /=3; * (2-汚臭耐性)/2; 不潔=Y*10+60.
  it("不潔 scales with master Ｐ soil (精液+3 → Y=1 after /=3 → 10+60=70)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液; // 4
    const s = comf80Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(70);
  });

  it("不潔 full soil: 愛液+精液+肛門+母乳 → Y=26/3=8 → 80+60=140", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｐ] =
      STAIN_BIT.愛液 | STAIN_BIT.精液 | STAIN_BIT.肛門 | STAIN_BIT.母乳; // 1|4|8|16 = 29
    const s = comf80Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(140);
  });

  it("不潔 × (2-汚臭耐性)/2: 汚臭敏感(-1) → 1.5×", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.汚臭耐性] = -1;
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液;
    const s = comf80Def.buildSources(c);
    // Y = 3 / 3 = 1, × (2-(-1))/2 = × 1.5 → trunc 1 = 1, 不潔 = 1*10+60 = 70
    expect(s[SOURCE_ID.不潔]).toBe(70);
  });

  it("不潔 × (2-汚臭耐性)/2: 汚臭鈍感(+1) → 0.5× → trunc 0 → base 60", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.汚臭耐性] = 1;
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液;
    const s = comf80Def.buildSources(c);
    // Y = 1, × (2-1)/2 = × 0.5 → trunc 0, 不潔 = 0*10+60 = 60
    expect(s[SOURCE_ID.不潔]).toBe(60);
  });

  it("body: target hand ⇔ master Ｐ STAIN swap (ERB 61-62)", () => {
    const c = makeComfCtx();
    c.t.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液; // 4
    comf80Def.body!(c);
    // Mutual OR.
    expect(c.t.state.STAIN[STAIN_PART.手]).toBe(5);
    expect(c.master.state.STAIN[STAIN_PART.Ｐ]).toBe(5);
  });

  it("自己愛<0 → 鬱屈 +200 (ERB 53-54)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf80Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(200);
  });

  it("body: target 体力 -10, 気力 -60, 手淫経験 target++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf80Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(940);
    expect(c.t.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
