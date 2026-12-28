/**
 * Phase 7 — `comf91 アナル舐めされる` (される系) tests.
 *
 * Pins the faithful core (ERB `COMF91 アナル舐めされる.ERB` normal):
 *   - target SOURCE: 情愛=300, 性行動=300, 屈従=300, 征服=900,
 *     逸脱=600, 反感=600
 *   - master SOURCE: 快Ａ = 100
 *   - 鬱屈 +1200 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 100
 *   - body: 嗜虐快楽経験 master++ if 猫舌
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf91Def } from "../../../../runtime/command/comf/defs/comf91.js";

describe("comf91 (アナル舐めされる) — される系", () => {
  it("target SOURCE default: 情愛=300, 性行動=300, 屈従=300, 征服=900, 逸脱=600, 反感=600", () => {
    const c = makeComfCtx();
    const s = comf91Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(300);
    expect(s[SOURCE_ID.性行動]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(300);
    expect(s[SOURCE_ID.征服]).toBe(900);
    expect(s[SOURCE_ID.逸脱]).toBe(600);
    expect(s[SOURCE_ID.反感]).toBe(600);
  });

  it("master SOURCE: 快Ａ = 100 (ERB 25)", () => {
    const c = makeComfCtx();
    const m = comf91Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ａ]).toBe(100);
  });

  it("自己愛<0 → 鬱屈 +1200 (ERB 39-40)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf91Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(1200);
  });

  it("body: target 体力 -10, 気力 -100 (ERB 23-24)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf91Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
  });

  it("body: 猫舌 → 嗜虐快楽経験 master++ (ERB 108-109)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.猫舌]: 1 } });
    comf91Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});
