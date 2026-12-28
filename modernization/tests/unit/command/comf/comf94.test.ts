/**
 * Phase 7 — `comf94 Ａ騎乗位する` (される系 / reverse positions) tests.
 *
 * Pins the faithful core (ERB `COMF94 Ａ騎乗位する.ERB` normal ELSE):
 *   - target SOURCE: 快Ｃ=400, 情愛=100, 性行動=400, 征服=1000,
 *     逸脱=500, 反感=500
 *   - master SOURCE: 快Ａ = 500
 *   - 鬱屈 +500 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 40 / 気力 120, master 体力 60 / 気力 180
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
import { comf94Def } from "../../../../runtime/command/comf/defs/comf94.js";

describe("comf94 (Ａ騎乗位する) — される系 positions", () => {
  it("target SOURCE default: 快Ｃ=400, 情愛=100, 性行動=400, 征服=1000, 逸脱=500, 反感=500", () => {
    const c = makeComfCtx();
    const s = comf94Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(400);
    expect(s[SOURCE_ID.情愛]).toBe(100);
    expect(s[SOURCE_ID.性行動]).toBe(400);
    expect(s[SOURCE_ID.征服]).toBe(1000);
    expect(s[SOURCE_ID.逸脱]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("master SOURCE: 快Ａ = 500 (ERB 48)", () => {
    const c = makeComfCtx();
    const m = comf94Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ａ]).toBe(500);
  });

  it("自己愛<0 → 鬱屈 +500 (ERB 62-63)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf94Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("body: target 体力 -40, 気力 -120, master 体力 -60, 気力 -180 (ERB 44-47)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    c.master.state.BASE[BASE_ID.体力] = 1000;
    c.master.state.BASE[BASE_ID.気力] = 1000;
    comf94Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(960);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(880);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(940);
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(820);
  });

  it("body: EXP Ａ性交経験 master++, 挿入経験 target++ (ERB 76-79)", () => {
    const c = makeComfCtx();
    comf94Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
  });

  it("body: 愛情経験 += 恋慕 when 恋慕 (ERB 86-88)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 3 } });
    comf94Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(3);
  });
});
