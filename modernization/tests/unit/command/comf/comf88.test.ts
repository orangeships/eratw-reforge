/**
 * Phase 7 — `comf88 バキュームフェラ` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF88 バキュームフェラ.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 110
 *   - target SOURCE: 快Ｍ 80, 情愛 100, 性行動 350, 達成 150, 屈従 800,
 *     逸脱 300, 反感 650
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 30 / 気力 150
 *   - EXP 愛情経験 target++ if 恋慕>0
 *   - EXP 嗜虐快楽経験 master++ if target has 猫舌
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf88Def } from "../../../../runtime/command/comf/defs/comf88.js";

describe("comf88 (バキュームフェラ) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 110", () => {
    const c = makeComfCtx();
    const m = comf88Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(110);
  });

  it("target SOURCE default: 快Ｍ 80, 情愛 100, 性行動 350, 達成 150, 屈従 800, 逸脱 300, 反感 650", () => {
    const c = makeComfCtx();
    const s = comf88Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｍ]).toBe(80);
    expect(s[SOURCE_ID.情愛]).toBe(100);
    expect(s[SOURCE_ID.性行動]).toBe(350);
    expect(s[SOURCE_ID.達成]).toBe(150);
    expect(s[SOURCE_ID.屈従]).toBe(800);
    expect(s[SOURCE_ID.逸脱]).toBe(300);
    expect(s[SOURCE_ID.反感]).toBe(650);
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf88Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -30, 気力 -150, 愛情経験 target++ if 恋慕>0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf88Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(970);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(850);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });

  it("body: 嗜虐快楽経験 master++ if target has 猫舌", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.猫舌]: 1 } });
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf88Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});
