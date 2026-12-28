/**
 * Phase 7 — `comf708 秘貝開帳(慰)` (self-pleasure: display vulva) tests.
 *
 * Pins the faithful core (ERB `COMF708 秘貝開帳(慰).ERB`):
 *   - master SOURCE: 快Ｃ 43, 達成 20, 恐怖 120, 露出 300,
 *     屈従 450, 逸脱 150, 反感 150
 *   - 鬱屈 +150 if 自己愛<0 || 抵抗 (master scope)
 *   - VIRGIN branch: 処女(1|-1) → 恐怖/屈従/反感 ×1.20, 露出 +=300
 *   - 貞操>0 nested: 露出 ×2.0, 逸脱 ×2.0
 *   - body: CFLAG[347]++ ONLY if ABL:露出癖 >= 3
 *   - TIME += 5, requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf708Def } from "../../../../runtime/command/comf/defs/comf708.js";

describe("comf708 (秘貝開帳(慰)) — self/auto family", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf708Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf708Def.timeCost).toBe(5);
  });

  it("always 通常 outcome (greatThreshold=0, failThreshold=101)", () => {
    expect(comf708Def.maxRoll).toBe(100);
    expect(comf708Def.greatThreshold).toBe(0);
    expect(comf708Def.failThreshold).toBe(101);
  });

  it("downbase: master 体力 -50, 気力 -90", () => {
    expect(comf708Def.downbase).toEqual({
      [BASE_ID.体力]: 50,
      [BASE_ID.気力]: 90,
    });
  });

  it("base SOURCE values (no virgin, no 鬱屈)", () => {
    const c = makeComfCtx();
    const s = comf708Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(43);
    expect(s[SOURCE_ID.達成]).toBe(20);
    expect(s[SOURCE_ID.恐怖]).toBe(120);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(450);
    expect(s[SOURCE_ID.逸脱]).toBe(150);
    expect(s[SOURCE_ID.反感]).toBe(150);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("鬱屈 +150 when 自己愛<0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf708Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(150);
  });

  it("鬱屈 +150 when 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf708Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(150);
  });

  it("VIRGIN branch: 処女==1 — 恐怖/屈従/反感 ×1.20, 露出 +=300", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    const s = comf708Def.buildSources(c);
    // 120 * 1.2 = 144
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    // 450 * 1.2 = 540
    expect(s[SOURCE_ID.屈従]).toBe(540);
    // 150 * 1.2 = 180
    expect(s[SOURCE_ID.反感]).toBe(180);
    // 300 + 300 = 600
    expect(s[SOURCE_ID.露出]).toBe(600);
    // 逸脱 unchanged (no 貞操)
    expect(s[SOURCE_ID.逸脱]).toBe(150);
  });

  it("処女==-1 also enters virgin branch", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = -1;
    const s = comf708Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    expect(s[SOURCE_ID.屈従]).toBe(540);
    expect(s[SOURCE_ID.反感]).toBe(180);
    expect(s[SOURCE_ID.露出]).toBe(600);
  });

  it("VIRGIN + 貞操>0: 露出 ×2.0, 逸脱 ×2.0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    c.master.state.TALENT[TALENT_ID.貞操] = 1;
    const s = comf708Def.buildSources(c);
    // 恐怖/屈従/反感 still ×1.20 from virgin
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    expect(s[SOURCE_ID.屈従]).toBe(540);
    expect(s[SOURCE_ID.反感]).toBe(180);
    // (300 + 300) * 2.0 = 1200
    expect(s[SOURCE_ID.露出]).toBe(1200);
    // 150 * 2.0 = 300
    expect(s[SOURCE_ID.逸脱]).toBe(300);
  });

  it("貞操>0 without virgin: no effect", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.貞操] = 1;
    // 処女 not set (=0, not 1 or -1)
    const s = comf708Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.逸脱]).toBe(150);
  });

  it("body: CFLAG[347]++ when ABL:露出癖 >= 3", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.露出癖]: 3 } });
    comf708Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
  });

  it("body: no CFLAG[347] change when ABL:露出癖 < 3", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.露出癖]: 2 } });
    comf708Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBeUndefined();
  });
});
