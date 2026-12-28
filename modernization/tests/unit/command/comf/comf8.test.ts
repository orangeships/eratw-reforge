/**
 * Phase 7 — `comf8 秘貝開帳` tests.
 *
 * Pins the faithful core (ERB `COMF8 秘貝開帳.ERB` normal ELSE branch):
 *   - SOURCE: 快Ｃ 43, 達成 20, 恐怖 120, 液体 10, 露出 300, 屈従 450, 逸脱 150, 反感 150
 *   - 鬱屈 +150 if 自己愛<0 || 抵抗
 *   - 処女 gate (TALENT:処女 == 1 || == -1):
 *     - TIMES 恐怖 ×1.20, 屈従 ×1.20, 反感 ×1.20
 *     - 露出 += 300
 *     - IF 貞操 > 0 (nested inside 処女 gate): TIMES 露出 ×2.00, 逸脱 ×2.00
 *   - body: if ABL:露出癖 >= 3 → 自慰経験 TARGET++
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf8Def } from "../../../../runtime/command/comf/defs/comf8.js";

describe("comf8 (秘貝開帳) — labia spreading", () => {
  it("base SOURCE: 快Ｃ 43, 達成 20, 恐怖 120, 液体 10, 露出 300, 屈従 450, 逸脱 150, 反感 150", () => {
    const c = makeComfCtx();
    const s = comf8Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(43);
    expect(s[SOURCE_ID.達成]).toBe(20);
    expect(s[SOURCE_ID.恐怖]).toBe(120);
    expect(s[SOURCE_ID.液体]).toBe(10);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(450);
    expect(s[SOURCE_ID.逸脱]).toBe(150);
    expect(s[SOURCE_ID.反感]).toBe(150);
  });

  it("自己愛<0 → 鬱屈 +150", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf8Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(150);
  });

  it("抵抗 → 鬱屈 +150", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf8Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(150);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    const s = comf8Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("処女 gate (処女==1, 貞操==0): TIMES ×1.20 on 恐怖/屈従/反感, 露出 +=300", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: 1 } });
    const s = comf8Def.buildSources(c);
    // 恐怖: Math.trunc(120 * 1.2) = 144
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    // 屈従: Math.trunc(450 * 1.2) = 540
    expect(s[SOURCE_ID.屈従]).toBe(540);
    // 反感: Math.trunc(150 * 1.2) = 180
    expect(s[SOURCE_ID.反感]).toBe(180);
    // 露出: 300 + 300 = 600
    expect(s[SOURCE_ID.露出]).toBe(600);
    // 逸脱 unchanged (no 貞操 gate): 150
    expect(s[SOURCE_ID.逸脱]).toBe(150);
  });

  it("処女 gate (処女==-1, same as ==1)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: -1 } });
    const s = comf8Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    expect(s[SOURCE_ID.屈従]).toBe(540);
    expect(s[SOURCE_ID.反感]).toBe(180);
    expect(s[SOURCE_ID.露出]).toBe(600);
  });

  it("処女 gate + 貞操 > 0: TIMES 露出 ×2.00, 逸脱 ×2.00 (nested inside 処女)", () => {
    const c = makeComfCtx({
      talent: { [TALENT_ID.処女]: 1, [TALENT_ID.貞操]: 1 },
    });
    const s = comf8Def.buildSources(c);
    // 恐怖: 144 (same as above)
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    // 屈従: 540
    expect(s[SOURCE_ID.屈従]).toBe(540);
    // 反感: 180
    expect(s[SOURCE_ID.反感]).toBe(180);
    // 露出: (300 + 300) * 2 = 1200
    expect(s[SOURCE_ID.露出]).toBe(1200);
    // 逸脱: Math.trunc(150 * 2.0) = 300
    expect(s[SOURCE_ID.逸脱]).toBe(300);
  });

  it("no 処女 gate when 処女 == 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: 0 } });
    const s = comf8Def.buildSources(c);
    // All base values unchanged
    expect(s[SOURCE_ID.恐怖]).toBe(120);
    expect(s[SOURCE_ID.屈従]).toBe(450);
    expect(s[SOURCE_ID.反感]).toBe(150);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.逸脱]).toBe(150);
  });

  it("body: ABL:露出癖 = 3 → 自慰経験 TARGET++", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.露出癖]: 3 } });
    comf8Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.自慰経験]).toBe(1);
  });

  it("body: ABL:露出癖 = 2 → no 自慰経験 increment", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.露出癖]: 2 } });
    comf8Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.自慰経験]).toBeUndefined();
  });
});
