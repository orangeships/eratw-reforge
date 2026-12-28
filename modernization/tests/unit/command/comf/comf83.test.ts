/**
 * Phase 7 — `comf83 素股` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF83 素股.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 150
 *   - target SOURCE: 快Ｃ 150, 情愛 80, 性行動 250, 達成 50, 屈従 500,
 *     逸脱 120, 反感 120
 *   - 鬱屈 +300 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 40 / 気力 130
 *   - No body EXP (HETEROSEX deferred)
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf83Def } from "../../../../runtime/command/comf/defs/comf83.js";

describe("comf83 (素股) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 150", () => {
    const c = makeComfCtx();
    const m = comf83Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(150);
  });

  it("target SOURCE default: 快Ｃ 150, 情愛 80, 性行動 250, 達成 50, 屈従 500, 逸脱 120, 反感 120", () => {
    const c = makeComfCtx();
    const s = comf83Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(150);
    expect(s[SOURCE_ID.情愛]).toBe(80);
    expect(s[SOURCE_ID.性行動]).toBe(250);
    expect(s[SOURCE_ID.達成]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(500);
    expect(s[SOURCE_ID.逸脱]).toBe(120);
    expect(s[SOURCE_ID.反感]).toBe(120);
  });

  it("自己愛<0 → 鬱屈 +300", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf83Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(300);
  });

  it("body: target 体力 -40, 気力 -130, no EXP", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf83Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(960);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(870);
  });
});
