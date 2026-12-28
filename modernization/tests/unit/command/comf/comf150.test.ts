/**
 * Phase 7 (Wave 4b) — `comf150 胸の谷間を犯す` (titfuck) tests.
 *
 * Pins the faithful normal-mode core (ERB `COMF150 胸の谷間を犯す.ERB` ELSE):
 *   - master SOURCE: 快Ｃ = 110 + MIN(ABL:胸*25, 100)
 *   - target SOURCE: 快Ｂ 150, 情愛 150, 性行動 400, 達成 200, 屈従 1000,
 *     逸脱 400, 反感 400, 不潔 = Y*10+60 (Y = master-Ｐ soil, ×(2-汚臭耐性)/2)
 *   - 鬱屈 +600 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 100
 *   - STAIN swap (ERB 62-63): target Ｂ ⇔ master Ｐ
 *   - EXP 乳交経験 target++; 愛情経験 target++ if 恋慕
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
import { comf150Def, computeTitfuckFuketsu } from "../../../../runtime/command/comf/defs/comf150.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf150 (胸の谷間を犯す) — titfuck", () => {
  it("master SOURCE: 快Ｃ = 110 (clean, ABL:胸 0)", () => {
    const c = makeComfCtx();
    const m = comf150Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(110);
  });

  it("master SOURCE: 快Ｃ = 110 + MIN(ABL:胸*25, 100) capped at 210", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.胸]: 5 } }); // 5*25=125 → cap 100
    const m = comf150Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(210);
  });

  it("target SOURCE default: 快Ｂ 150, 情愛 150, 性行動 400, 達成 200, 屈従 1000, 逸脱 400, 反感 400, 不潔 60 (Y=0)", () => {
    const c = makeComfCtx();
    const s = comf150Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(150);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.性行動]).toBe(400);
    expect(s[SOURCE_ID.達成]).toBe(200);
    expect(s[SOURCE_ID.屈従]).toBe(1000);
    expect(s[SOURCE_ID.逸脱]).toBe(400);
    expect(s[SOURCE_ID.反感]).toBe(400);
    // Clean master Ｐ → Y=0 → 不潔 = 60.
    expect(s[SOURCE_ID.不潔]).toBe(60);
  });

  // 不潔 = Y*10+60, Y = master-Ｐ soil weight (NO /=3 for this command).
  it("不潔 scales with master Ｐ soil: 精液+3 → Y=3 → 30+60=90", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液; // 4
    const s = comf150Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(90);
  });

  it("不潔 full soil: 愛液+精液+肛門+母乳 → Y=26 → 260+60=320", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｐ] =
      STAIN_BIT.愛液 | STAIN_BIT.精液 | STAIN_BIT.肛門 | STAIN_BIT.母乳; // 29
    const s = comf150Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(320);
  });

  it("computeTitfuckFuketsu: 汚臭敏感(-1) → ×1.5", () => {
    // 精液 → Y=3, × (2-(-1))/2 = ×1.5 → trunc 4 (4.5→4), 不潔 = 40+60 = 100.
    expect(computeTitfuckFuketsu(STAIN_BIT.精液, -1)).toBe(100);
  });

  it("computeTitfuckFuketsu: 汚臭鈍感(+1) → ×0.5", () => {
    // 精液 → Y=3, × (2-1)/2 = ×0.5 → trunc 1, 不潔 = 10+60 = 70.
    expect(computeTitfuckFuketsu(STAIN_BIT.精液, 1)).toBe(70);
  });

  it("自己愛<0 → 鬱屈 +600", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf150Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(600);
  });

  it("body: target 体力 -10, 気力 -100, 乳交経験 target++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf150Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
    expect(c.t.state.EXP[EXP_ID.乳交経験]).toBe(1);
  });

  it("body: 愛情経験 target++ only if 恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    comf150Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });

  it("body: STAIN swap — target Ｂ ⇔ master Ｐ (ERB 62-63)", () => {
    const c = makeComfCtx();
    c.t.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳; // 16
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液; // 4
    comf150Def.body!(c);
    // Mutual OR: 16|4 = 20 both sides.
    expect(c.t.state.STAIN[STAIN_PART.Ｂ]).toBe(20);
    expect(c.master.state.STAIN[STAIN_PART.Ｐ]).toBe(20);
  });
});
