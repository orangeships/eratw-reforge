/**
 * Phase 7 — `comf702 セルフフェラ(慰)` (self-fellatio) tests.
 *
 * Pins the faithful core (ERB `COMF702 セルフフェラ(慰).ERB`):
 *   - master SOURCE: 快Ｃ 110 base
 *   - 舌使い ×1.5 on 快Ｃ
 *   - 猫舌 ×0.75 on 快Ｃ
 *   - 露出 20, 逸脱 20, 反感 20
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗 (master scope)
 *   - body: CFLAG[347]++, EXP[口淫経験]++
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
import { comf702Def } from "../../../../runtime/command/comf/defs/comf702.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf702 (セルフフェラ(慰)) — self-fellatio", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf702Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5 (ERB 55-56)", () => {
    expect(comf702Def.timeCost).toBe(5);
  });

  it("master SOURCE: 快Ｃ = 110 (base, no 舌使い/猫舌)", () => {
    const c = makeComfCtx();
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(110);
  });

  it("露出=20, 逸脱=20, 反感=20", () => {
    const c = makeComfCtx();
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(20);
  });

  it("舌使い → 快Ｃ ×1.5 = 165", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(165);
  });

  it("猫舌 → 快Ｃ ×0.75 = 82", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(82);
  });

  it("舌使い + 猫舌 → 快Ｃ = trunc(110*1.5*0.75) = 123", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf702Def.buildSources(c);
    // 110 * 1.5 = 165; 165 * 0.75 = 123.75 → trunc = 123
    expect(s[SOURCE_ID.快Ｃ]).toBe(123);
  });

  it("master 自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("master 抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("no 鬱屈 trigger → no 鬱屈 key", () => {
    const c = makeComfCtx();
    const s = comf702Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("downbase: master 体力 -5, 気力 -50", () => {
    expect(comf702Def.downbase).toEqual({
      [BASE_ID.体力]: 5,
      [BASE_ID.気力]: 50,
    });
  });

  it("body: CFLAG[347]++ (自慰过了), EXP[口淫経験]++", () => {
    const c = makeComfCtx();
    comf702Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1); // 自慰过了
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
  });

  it("body: STAIN self-swap — master Ｐ ⇔ master 口 (ERB 49-50)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液; // 4
    c.master.state.STAIN[STAIN_PART.口] = STAIN_BIT.愛液; // 1
    comf702Def.body!(c);
    // Mutual OR: 4|1 = 5 both sides.
    expect(c.master.state.STAIN[STAIN_PART.Ｐ]).toBe(5);
    expect(c.master.state.STAIN[STAIN_PART.口]).toBe(5);
  });
});
