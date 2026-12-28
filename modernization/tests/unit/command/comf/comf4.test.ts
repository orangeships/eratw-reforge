/**
 * Phase 7 — `comf4 アナル舐め` (anal licking) tests.
 *
 * Pins the faithful core (ERB `COMF4 アナル舐め.ERB` normal ELSE branch):
 *   - target SOURCE 快Ａ = 50 + ABL:舌*2
 *   - 液体 50, 逸脱 40, 反感 30
 *   - 鬱屈 +50 if 自己愛<0 || 抵抗 (stronger than comf1/2's +20)
 *   - 舌使い ×1.5 on 快Ａ
 *   - 猫舌 ×0.75 on 快Ａ
 *   - No buildMasterSources
 *   - body: target 体力 -5 / 気力 -50, 口淫経験 PLAYER++, 嗜虐快楽経験 if 猫舌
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
import { comf4Def } from "../../../../runtime/command/comf/defs/comf4.js";

describe("comf4 (アナル舐め) — anal licking", () => {
  it("default: 快Ａ=50, 液体=50, 逸脱=40, 反感=30", () => {
    const c = makeComfCtx();
    const s = comf4Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(50);
    expect(s[SOURCE_ID.液体]).toBe(50);
    expect(s[SOURCE_ID.逸脱]).toBe(40);
    expect(s[SOURCE_ID.反感]).toBe(30);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("ABL:PLAYER:舌 = 5 → 快Ａ +10", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 5 } });
    const s = comf4Def.buildSources(c);
    // 50 + 5*2 = 60
    expect(s[SOURCE_ID.快Ａ]).toBe(60);
  });

  it("ABL:PLAYER:舌 = 0 → 快Ａ = 50", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 0 } });
    const s = comf4Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(50);
  });

  it("舌使い → 快Ａ ×1.5", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf4Def.buildSources(c);
    // Math.trunc(50 * 1.5) = 75
    expect(s[SOURCE_ID.快Ａ]).toBe(75);
  });

  it("猫舌 → 快Ａ ×0.75", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf4Def.buildSources(c);
    // Math.trunc(50 * 0.75) = 37
    expect(s[SOURCE_ID.快Ａ]).toBe(37);
  });

  it("舌使い + 猫舌 → 快Ａ ×1.5 ×0.75", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf4Def.buildSources(c);
    // Math.trunc(Math.trunc(50 * 1.5) * 0.75) = Math.trunc(75 * 0.75) = 56
    expect(s[SOURCE_ID.快Ａ]).toBe(56);
  });

  it("舌使い + ABL:舌=5 → 快Ａ = Math.trunc((50+10)*1.5) = 90", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 5 } });
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf4Def.buildSources(c);
    // 50 + 5*2 = 60; Math.trunc(60 * 1.5) = 90
    expect(s[SOURCE_ID.快Ａ]).toBe(90);
  });

  it("自己愛<0 → 鬱屈 +50 (stronger penalty than comf1/2)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf4Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(50);
  });

  it("抵抗 → 鬱屈 +50", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf4Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(50);
  });

  it("no buildMasterSources", () => {
    expect(comf4Def.buildMasterSources).toBeUndefined();
  });

  it("body: target 体力 -5, 気力 -50, 口淫経験 PLAYER++, no 嗜虐快楽 (no 猫舌)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf4Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(995);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(950);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBeUndefined();
  });

  it("body: 猫舌 → 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf4Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});
