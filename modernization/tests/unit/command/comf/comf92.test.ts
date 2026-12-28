/**
 * Phase 7 — `comf92 Ａ正常位される` (される系 / reverse positions) tests.
 *
 * Pins the faithful core (ERB `COMF92 Ａ正常位される.ERB` normal ELSE):
 *   - target SOURCE: 快Ｃ=400, 情愛=50, 性行動=500, 達成=50,
 *     征服=1000, 逸脱=500, 反感=500
 *   - master SOURCE: 快Ａ = 400
 *   - 鬱屈 +500 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 50 / 気力 150, master 体力 50 / 気力 150
 *   - EXP: Ａ性交経験 master++, 挿入経験 target++
 *   - EXP: 愛情経験 += 恋慕 when 恋慕
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf92Def } from "../../../../runtime/command/comf/defs/comf92.js";

describe("comf92 (Ａ正常位される) — される系 positions", () => {
  it("target SOURCE default: 快Ｃ=400, 情愛=50, 性行動=500, 達成=50, 征服=1000, 逸脱=500, 反感=500", () => {
    const c = makeComfCtx();
    const s = comf92Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(400);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(500);
    expect(s[SOURCE_ID.達成]).toBe(50);
    expect(s[SOURCE_ID.征服]).toBe(1000);
    expect(s[SOURCE_ID.逸脱]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("master SOURCE: 快Ａ = 400 (ERB 43)", () => {
    const c = makeComfCtx();
    const m = comf92Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ａ]).toBe(400);
  });

  it("自己愛<0 → 鬱屈 +500 (ERB 57-58)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf92Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("body: target 体力 -50, 気力 -150, master 体力 -50, 気力 -150 (ERB 39-42)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    c.master.state.BASE[BASE_ID.体力] = 1000;
    c.master.state.BASE[BASE_ID.気力] = 1000;
    comf92Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(950);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(850);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(950);
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(850);
  });

  it("body: EXP Ａ性交経験 master++, 挿入経験 target++ (ERB 70-73)", () => {
    const c = makeComfCtx();
    comf92Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
  });

  it("body: 愛情経験 += 恋慕 when 恋慕 (ERB 80-82)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 3 } });
    comf92Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(3);
  });

  it("body: 愛情経験 not added when 恋慕=0", () => {
    const c = makeComfCtx();
    comf92Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験] ?? 0).toBe(0);
  });
});
