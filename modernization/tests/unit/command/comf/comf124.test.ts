/**
 * Phase 7 — `comf124 手淫する` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF124 手淫する.ERB` normal ELSE):
 *   - target SOURCE: 快Ｃ 80, 情愛 50, 性行動 250, 達成 50, 屈従 350, 逸脱 100, 反感 100
 *   - 鬱屈 +200 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 気力 50, master 体力 10 / 気力 50
 *   - EXP: 手淫経験 master++
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf124Def } from "../../../../runtime/command/comf/defs/comf124.js";

describe("comf124 (手淫する) — oral/hand family", () => {
  it("target SOURCE default: 快Ｃ 80, 情愛 50, 性行動 250, 達成 50, 屈従 350, 逸脱 100, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf124Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(80);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(250);
    expect(s[SOURCE_ID.達成]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(350);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("自己愛<0 → 鬱屈 +200", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf124Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(200);
  });

  it("body: target 気力 -50; master 体力 -10, 気力 -50; 手淫経験 master++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.気力] = 1000;
    c.master.state.BASE[BASE_ID.体力] = 1000;
    c.master.state.BASE[BASE_ID.気力] = 1000;
    comf124Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(950);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(950);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
