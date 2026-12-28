/**
 * Phase 7 — `comf13 アナル開帳` (Anal Spreading) tests.
 *
 * Pins the faithful core (ERB `COMF13 アナル開帳.ERB` normal ELSE branch):
 *   - target SOURCE: 快Ａ 43, 達成 20, 恐怖 120, 液体 10, 露出 300, 屈従 450,
 *     逸脱 150, 反感 150
 *   - 鬱屈 +150 if 自己愛<0 || 抵抗
 *   - 処女 (==1 or ==-1) → 恐怖/屈従/反感 ×1.20, 露出 +300
 *   - 貞操 (>0) → 露出/逸脱 ×2.00 (stacks with 処女)
 *   - body: target 体力 -50 / 気力 -90 drain,
 *     自慰経験 target++ if 露出癖 >= 3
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
import { comf13Def } from "../../../../runtime/command/comf/defs/comf13.js";

describe("comf13 (アナル開帳) — H foreplay anal spreading", () => {
  it("target SOURCE base values", () => {
    const c = makeComfCtx();
    const s = comf13Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(43);
    expect(s[SOURCE_ID.達成]).toBe(20);
    expect(s[SOURCE_ID.恐怖]).toBe(120);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(450);
    expect(s[SOURCE_ID.逸脱]).toBe(150);
    expect(s[SOURCE_ID.反感]).toBe(150);
    // 液体 = 10 (ERB 31, flat base). Restored from deferred: SOURCE_ID.液体=9
    // exists in settlement.ts enum; earlier subagent wrongly marked it
    // "id not modeled" and dropped it (M2 — same shape as e4a233b's comf88 fix).
    expect(s[SOURCE_ID.液体]).toBe(10);
    // Magic-number guard: pin the id so a future regression to a bare number
    // (e.g. sources[14]=10 which is 恐怖, not 液体) is caught — parallels the
    // comf21 液体→恐怖 leak that e4a233b fixed.
    expect(SOURCE_ID.液体).toBe(9);
  });

  it("自己愛<0 → 鬱屈 +150", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf13Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(150);
  });

  it("抵抗 → 鬱屈 +150", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf13Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(150);
  });

  it("no 鬱屈 when 自己愛>=0 and !抵抗", () => {
    const c = makeComfCtx();
    const s = comf13Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("処女 == 1 → 恐怖/屈従/反感 ×1.20, 露出 +300", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: 1 } });
    const s = comf13Def.buildSources(c);
    // 恐怖: 120 * 1.2 = 144
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    // 屈従: 450 * 1.2 = 540
    expect(s[SOURCE_ID.屈従]).toBe(540);
    // 反感: 150 * 1.2 = 180
    expect(s[SOURCE_ID.反感]).toBe(180);
    // 露出: 300 + 300 = 600
    expect(s[SOURCE_ID.露出]).toBe(600);
  });

  it("処女 == -1 (broken hymen) → same virgin-like modifier", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: -1 } });
    const s = comf13Def.buildSources(c);
    // Same as 処女==1: 恐怖 ×1.20, 屈従 ×1.20, 反感 ×1.20, 露出 +300
    expect(s[SOURCE_ID.恐怖]).toBe(144);
    expect(s[SOURCE_ID.屈従]).toBe(540);
    expect(s[SOURCE_ID.反感]).toBe(180);
    expect(s[SOURCE_ID.露出]).toBe(600);
  });

  it("処女 == 0 → no extra modifier", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: 0 } });
    const s = comf13Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(120);
    expect(s[SOURCE_ID.屈従]).toBe(450);
    expect(s[SOURCE_ID.反感]).toBe(150);
    expect(s[SOURCE_ID.露出]).toBe(300);
  });

  it("貞操 > 0 → 露出/逸脱 ×2.00", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.貞操]: 1 } });
    const s = comf13Def.buildSources(c);
    // 露出: 300 * 2 = 600
    expect(s[SOURCE_ID.露出]).toBe(600);
    // 逸脱: 150 * 2 = 300
    expect(s[SOURCE_ID.逸脱]).toBe(300);
  });

  it("処女 + 貞操 stacking: 露出 gets +300 then ×2.00", () => {
    const c = makeComfCtx({
      talent: { [TALENT_ID.処女]: 1, [TALENT_ID.貞操]: 1 },
    });
    const s = comf13Def.buildSources(c);
    // 露出: (300 + 300) * 2 = 1200
    expect(s[SOURCE_ID.露出]).toBe(1200);
    // 逸脱: 150 * 2 = 300 (貞操 only)
    expect(s[SOURCE_ID.逸脱]).toBe(300);
    // 恐怖: 120 * 1.2 = 144 (処女 only)
    expect(s[SOURCE_ID.恐怖]).toBe(144);
  });

  it("body: target BASE drain 体力 -50 / 気力 -90", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf13Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(950);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(910);
  });

  it("body: 自慰経験 target++ if 露出癖 >= 3", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.露出癖]: 3 } });
    comf13Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.自慰経験]).toBe(1);
  });

  it("body: no 自慰経験 if 露出癖 < 3", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.露出癖]: 2 } });
    comf13Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.自慰経験] ?? 0).toBe(0);
  });
});
