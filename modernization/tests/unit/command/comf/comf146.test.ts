/**
 * Phase 7 (Wave 4a) — `comf146 浣腸器＋プラグ` (enema + plug) tests.
 *
 * Pins the faithful normal-mode core (ERB `COMF146 浣腸器＋プラグ.ERB` ELSE):
 *   - SOURCE target: 快Ａ 300, 苦痛 500, 露出 300, 屈従 200, 不潔 500,
 *     逸脱 500, 反感 500
 *   - 鬱屈 +500 if 自己愛<0 || 抵抗
 *   - body: target 体力 -60, 気力 -150, Ａ経験 +4
 *   - STAIN self-swap target 腸内 ⇔ target Ａ (ERB 53-54)
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf146Def } from "../../../../runtime/command/comf/defs/comf146.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf146 (浣腸器＋プラグ) — enema + plug", () => {
  it("base SOURCE: 快Ａ 300, 苦痛 500, 露出 300, 屈従 200, 不潔 500, 逸脱 500, 反感 500", () => {
    const c = makeComfCtx();
    const s = comf146Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(300);
    expect(s[SOURCE_ID.苦痛]).toBe(500);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(200);
    expect(s[SOURCE_ID.不潔]).toBe(500);
    expect(s[SOURCE_ID.逸脱]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("自己愛<0 → 鬱屈 +500", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf146Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("body: target 体力 -60, 気力 -150, Ａ経験 +4", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf146Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(940);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(850);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(4);
  });

  it("body: STAIN self-swap — target 腸内 ⇔ target Ａ (ERB 53-54)", () => {
    const c = makeComfCtx();
    c.t.state.STAIN[STAIN_PART.腸内] = STAIN_BIT.精液; // 4
    c.t.state.STAIN[STAIN_PART.Ａ] = STAIN_BIT.肛門; // 8
    comf146Def.body!(c);
    // Mutual OR: 4|8 = 12 both sides.
    expect(c.t.state.STAIN[STAIN_PART.腸内]).toBe(12);
    expect(c.t.state.STAIN[STAIN_PART.Ａ]).toBe(12);
  });
});
