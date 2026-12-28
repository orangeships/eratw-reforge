/**
 * Phase 7 — `comf2 フェラする` (fellatio) tests.
 *
 * Pins the faithful core (ERB `COMF2 フェラする.ERB` normal ELSE branch):
 *   - target SOURCE 快Ｃ = 110 + ABL:舌 bonus
 *   - tail: 露出 20, 逸脱 20, 反感 20
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗
 *   - 性技補正: 舌 >= 4 → 快Ｃ+100; else 快Ｃ+ABL*25
 *   - 舌使い ×1.5 on 快Ｃ
 *   - 猫舌 ×0.75 on 快Ｃ
 *   - buildMasterSources: 快Ｍ 50 (constant)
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
import { comf2Def } from "../../../../runtime/command/comf/defs/comf2.js";

describe("comf2 (フェラする) — fellatio", () => {
  it("default: 快Ｃ=110, 露出=20, 逸脱=20, 反感=20", () => {
    const c = makeComfCtx();
    const s = comf2Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(110);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(20);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("性技補正: ABL:PLAYER:舌 >= 4 → 快Ｃ+100", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 5 } });
    const s = comf2Def.buildSources(c);
    // 110 + 100 = 210
    expect(s[SOURCE_ID.快Ｃ]).toBe(210);
  });

  it("性技補正: ABL:PLAYER:舌 = 3 → 快Ｃ+75", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 3 } });
    const s = comf2Def.buildSources(c);
    // 110 + 3*25 = 185
    expect(s[SOURCE_ID.快Ｃ]).toBe(185);
  });

  it("舌使い → 快Ｃ ×1.5", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf2Def.buildSources(c);
    // 110 * 1.5 = 165
    expect(s[SOURCE_ID.快Ｃ]).toBe(165);
  });

  it("猫舌 → 快Ｃ ×0.75", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf2Def.buildSources(c);
    // Math.trunc(110 * 0.75) = 82
    expect(s[SOURCE_ID.快Ｃ]).toBe(82);
  });

  it("舌使い + 猫舌 → 快Ｃ ×1.5 ×0.75", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf2Def.buildSources(c);
    // Math.trunc(Math.trunc(110 * 1.5) * 0.75) = Math.trunc(165 * 0.75) = 123
    expect(s[SOURCE_ID.快Ｃ]).toBe(123);
  });

  it("自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf2Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf2Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("buildMasterSources: 快Ｍ 50 (constant)", () => {
    const c = makeComfCtx();
    const m = comf2Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｍ]).toBe(50);
  });

  it("body: target 体力 -5, 気力 -50, 口淫経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf2Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(995);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(950);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBeUndefined();
  });

  it("body: 猫舌 → 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf2Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});
