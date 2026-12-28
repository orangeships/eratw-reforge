/**
 * Phase 7 — `comf121 貝あわせ` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF121 貝あわせ.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 200
 *   - target SOURCE: 快Ｃ 200, 性行動 200, 達成 100, 露出 50, 屈従 400, 逸脱 400, 反感 400
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 30 / 気力 90
 *   - EXP: 愛情経験 target += 2*恋慕 if 恋慕>0
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf121Def } from "../../../../runtime/command/comf/defs/comf121.js";

describe("comf121 (貝あわせ) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 200", () => {
    const c = makeComfCtx();
    const m = comf121Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(200);
  });

  it("target SOURCE default: 快Ｃ 200, 性行動 200, 達成 100, 露出 50, 屈従 400, 逸脱 400, 反感 400", () => {
    const c = makeComfCtx();
    const s = comf121Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(200);
    expect(s[SOURCE_ID.性行動]).toBe(200);
    expect(s[SOURCE_ID.達成]).toBe(100);
    expect(s[SOURCE_ID.露出]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(400);
    expect(s[SOURCE_ID.逸脱]).toBe(400);
    expect(s[SOURCE_ID.反感]).toBe(400);
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf121Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -30, 気力 -90", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf121Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(970);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(910);
  });

  it("body: EXP愛情経験 += 2*恋慕 if 恋慕>0", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.恋慕] = 1;
    comf121Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(2);
  });

  it("body: no EXP愛情経験 if 恋慕=0", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.恋慕] = 0;
    comf121Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBeUndefined();
  });
});
