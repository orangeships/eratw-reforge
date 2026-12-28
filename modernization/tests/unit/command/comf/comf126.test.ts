/**
 * Phase 7 — `comf126 乳の揉み合い` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF126 乳の揉み合い.ERB` normal):
 *   - master SOURCE: 快Ｂ = 200
 *   - target SOURCE: 快Ｂ 200, 性行動 150, 露出 50, 不潔 30, 逸脱 100, 反感 200
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 7 / 気力 70
 *   - No EXP with existing IDs
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf126Def } from "../../../../runtime/command/comf/defs/comf126.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf126 (乳の揉み合い) — oral/hand family", () => {
  it("master SOURCE: 快Ｂ = 200", () => {
    const c = makeComfCtx();
    const m = comf126Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｂ]).toBe(200);
  });

  it("target SOURCE default: 快Ｂ 200, 性行動 150, 露出 50, 不潔 30, 逸脱 100, 反感 200", () => {
    const c = makeComfCtx();
    const s = comf126Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(200);
    expect(s[SOURCE_ID.性行動]).toBe(150);
    expect(s[SOURCE_ID.露出]).toBe(50);
    expect(s[SOURCE_ID.不潔]).toBe(30);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(200);
  });

  it("自己愛<0 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf126Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("body: target 体力 -7, 気力 -70", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf126Def.targetDownbase).toEqual({ [BASE_ID.体力]: 7, [BASE_ID.気力]: 70 });
    comf126Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("body: double STAIN swap — master 手 ⇔ target Ｂ, master Ｂ ⇔ target 手 (ERB 57-61)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    c.t.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.精液; // 4
    c.master.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳; // 16
    c.t.state.STAIN[STAIN_PART.手] = STAIN_BIT.肛門; // 8
    comf126Def.body!(c);
    // 手⇔Ｂ first: master 手 |= target Ｂ → 1|4=5; target Ｂ |= old master 手 → 4|1=5.
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(5);
    expect(c.t.state.STAIN[STAIN_PART.Ｂ]).toBe(5);
    // Ｂ⇔手 second: master Ｂ |= target 手 → 16|8=24; target 手 |= old master Ｂ → 8|16=24.
    expect(c.master.state.STAIN[STAIN_PART.Ｂ]).toBe(24);
    expect(c.t.state.STAIN[STAIN_PART.手]).toBe(24);
  });
});
