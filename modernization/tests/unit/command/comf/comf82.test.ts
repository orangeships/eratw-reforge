/**
 * Phase 7 — `comf82 パイズリ` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF82 パイズリ.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 110 + MIN(ABL:胸*25, 100)
 *   - target SOURCE: 快Ｂ 50, 情愛 150, 性行動 400, 達成 200, 屈従 1000,
 *     逸脱 500, 反感 500
 *   - 鬱屈 +600 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 100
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
import { comf82Def } from "../../../../runtime/command/comf/defs/comf82.js";

describe("comf82 (パイズリ) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 110 + MIN(ABL:胸*25, 100) — capped at 210", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.胸]: 10 } });
    const m = comf82Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(210); // 110 + 100 (capped)
  });

  it("master SOURCE: 快Ｃ = 110 + ABL:胸*25 when below cap", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.胸]: 2 } });
    const m = comf82Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(160); // 110 + 50
  });

  it("target SOURCE default: 快Ｂ 50, 情愛 150, 性行動 400, 達成 200, 屈従 1000, 逸脱 500, 反感 500", () => {
    const c = makeComfCtx();
    const s = comf82Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(50);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.性行動]).toBe(400);
    expect(s[SOURCE_ID.達成]).toBe(200);
    expect(s[SOURCE_ID.屈従]).toBe(1000);
    expect(s[SOURCE_ID.逸脱]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("自己愛<0 → 鬱屈 +600", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf82Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(600);
  });

  it("body: target 体力 -10, 気力 -100, 愛情経験 target++ if 恋慕>0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf82Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });
});
