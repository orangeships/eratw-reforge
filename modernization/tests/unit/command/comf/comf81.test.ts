/**
 * Phase 7 — `comf81 フェラチオ` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF81 フェラチオ.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 110 + 100 (ABL:舌>=4) or 110 + ABL:舌*25 (<4)
 *   - target SOURCE: 快Ｍ 50, 情愛 100, 性行動 300, 達成 150, 屈従 700,
 *     反感 400, 逸脱 100
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 80
 *   - EXP 愛情経験 target++ if 恋慕>0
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
import { comf81Def } from "../../../../runtime/command/comf/defs/comf81.js";

describe("comf81 (フェラチオ) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 110 + 100 when ABL:舌 >= 4", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.舌]: 5 } });
    const m = comf81Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(210); // 110 + 100
  });

  it("master SOURCE: 快Ｃ = 110 + ABL:舌*25 when ABL:舌 < 4", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.舌]: 3 } });
    const m = comf81Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(185); // 110 + 75
  });

  it("target SOURCE default: 快Ｍ 50, 情愛 100, 性行動 300, 達成 150, 屈従 700, 反感 400, 逸脱 100", () => {
    const c = makeComfCtx();
    const s = comf81Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｍ]).toBe(50);
    expect(s[SOURCE_ID.情愛]).toBe(100);
    expect(s[SOURCE_ID.性行動]).toBe(300);
    expect(s[SOURCE_ID.達成]).toBe(150);
    expect(s[SOURCE_ID.屈従]).toBe(700);
    expect(s[SOURCE_ID.反感]).toBe(400);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf81Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -10, 気力 -80, 口淫経験 target += 3 (ERB 112-113)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf81Def.body!(c);
    expect(comf81Def.targetDownbase).toEqual({ [BASE_ID.体力]: 10, [BASE_ID.気力]: 80 });
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    // ERB 113: 口淫経験 += 3 (NOT the 愛情経験/恋慕 grant an earlier port
    // invented — COMF81's ERB has no such line; that belongs to COMF82/88).
    expect(c.t.state.EXP[EXP_ID.口淫経験]).toBe(3);
  });

  it("master 快Ｃ ×1.5 with target 舌使い (ERB 82-84)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.舌]: 4 }, talent: { [TALENT_ID.舌使い]: 1 } });
    const m = comf81Def.buildMasterSources!(c);
    // 110 + 100 = 210, ×1.5 = 315
    expect(m[SOURCE_ID.快Ｃ]).toBe(315);
  });
});
