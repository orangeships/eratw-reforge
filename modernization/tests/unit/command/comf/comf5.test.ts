/**
 * Phase 7 — `comf5 アナル愛撫` tests.
 *
 * Pins the faithful core (ERB `COMF5 アナル愛撫.ERB` normal ELSE branch):
 *   - SOURCE: 快Ａ 100, 苦痛 100, 屈従 100, 逸脱 80, 反感 60
 *   - 器用な指 (master) → 快Ａ +20
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗
 *   - body: 手淫経験 PLAYER++
 */

import { describe, it, expect } from "vitest";
import {
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf5Def } from "../../../../runtime/command/comf/defs/comf5.js";

describe("comf5 (アナル愛撫) — anal caress", () => {
  it("base SOURCE: 快Ａ 100, 苦痛 100, 屈従 100, 逸脱 80, 反感 60", () => {
    const c = makeComfCtx();
    const s = comf5Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(100);
    expect(s[SOURCE_ID.苦痛]).toBe(100);
    expect(s[SOURCE_ID.屈従]).toBe(100);
    expect(s[SOURCE_ID.逸脱]).toBe(80);
    expect(s[SOURCE_ID.反感]).toBe(60);
  });

  it("器用な指 (master) → 快Ａ +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf5Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(120);
  });

  it("自己愛<0 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf5Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("抵抗 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf5Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    const s = comf5Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: master 手淫経験 ++", () => {
    const c = makeComfCtx();
    comf5Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
