/**
 * Phase 7 — `comf100 スパンキング` (SM family exemplar) tests.
 *
 * Pins the faithful core (ERB `COMF100 スパンキング.ERB` normal ELSE):
 *   - target SOURCE: 苦痛 450, 恐怖 400, 逸脱 50, 反感 500
 *   - 幼稚: 苦痛+350, 恐怖+200, 逸脱+50
 *   - 苦痛 *= (10 + 5 * MAX(GETPALAMLV(PALAM:苦痛,5)-1, 0)) / 10
 *   - DOWNBASE: target 体力 60 / 気力 20
 *   - EXP 嗜虐快楽経験 PLAYER++
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf100Def } from "../../../../runtime/command/comf/defs/comf100.js";

describe("comf100 (スパンキング) — SM family exemplar", () => {
  it("target SOURCE defaults: 苦痛 450, 恐怖 400, 逸脱 50, 反感 500", () => {
    const c = makeComfCtx();
    const s = comf100Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(450);
    expect(s[SOURCE_ID.恐怖]).toBe(400);
    expect(s[SOURCE_ID.逸脱]).toBe(50);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("幼稚 → 苦痛+350, 恐怖+200, 逸脱+50 (ERB 36-40)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.幼稚]: 1 } });
    const s = comf100Def.buildSources(c);
    // 450 + 350 = 800 (no PALAM:苦痛 scaling here, default level 0 → ×1)
    expect(s[SOURCE_ID.苦痛]).toBe(800);
    expect(s[SOURCE_ID.恐怖]).toBe(600);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
  });

  it("PALAM:苦痛 level scaling (ERB 46): level 2 → ×1.5, level 4 → ×2", () => {
    // PALAMLV[1] = 100 (level 0 → 0)
    // PALAMLV[1] = 100 (level 1 → value 0..99 → no scaling, ×1)
    // PALAMLV[2] = 1000 (level 2 → value 100..999 → ×1.5)
    // PALAMLV[3] = 5000 (level 3 → ×2)
    // PALAMLV[4] = 30000 (level 4 → ×2.5)
    // PALAMLV[5] = 100000 (level 5 → ×3 capped at 4 in our cap)
    const c1 = makeComfCtx({ cflag: { 0: 0 }, talent: {}, abl: {} });
    c1.t.state.PALAM[PALAM_ID.苦痛] = 500; // level 2 → (10 + 5*1)/10 = 1.5
    const s1 = comf100Def.buildSources(c1);
    expect(s1[SOURCE_ID.苦痛]).toBe(Math.trunc(450 * 1.5)); // 675

    const c2 = makeComfCtx();
    c2.t.state.PALAM[PALAM_ID.苦痛] = 60000; // level 4 → (10 + 5*3)/10 = 2.5
    const s2 = comf100Def.buildSources(c2);
    expect(s2[SOURCE_ID.苦痛]).toBe(Math.trunc(450 * 2.5)); // 1125
  });

  it("body: target 体力 -60, 気力 -20, 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf100Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(940);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(980);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("body writes the V/A command corrections consumed by SOURCE_CHECK", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 4 } });
    comf100Def.body!(c);
    expect(c.t.state.TCVAR[TCVAR_ID.指令Ｖ補正]).toBe(6);
    expect(c.t.state.TCVAR[TCVAR_ID.指令Ａ補正]).toBe(12);
  });
});
