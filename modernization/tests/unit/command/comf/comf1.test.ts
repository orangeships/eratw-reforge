/**
 * Phase 7 — `comf1 クンニ` (cunnilingus) tests.
 *
 * Pins the faithful core (ERB `COMF1 クンニ.ERB` normal ELSE branch):
 *   - target SOURCE 快Ｃ = 80 + ABL:舌 bonus, 液体 = 1000 + ABL:舌 bonus
 *   - tail: 露出 10, 逸脱 15, 反感 15
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗
 *   - 性技補正: 舌 >= 4 → 快Ｃ+100, 液体+400; else 快Ｃ+ABL*20, 液体+ABL*80
 *   - 舌使い ×1.5 on 快Ｃ and 液体
 *   - 猫舌 ×0.75 on 快Ｃ only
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
import { comf1Def } from "../../../../runtime/command/comf/defs/comf1.js";

describe("comf1 (クンニ) — cunnilingus", () => {
  it("default: 快Ｃ=80, 液体=1000, 露出=10, 逸脱=15, 反感=15", () => {
    const c = makeComfCtx();
    const s = comf1Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(80);
    expect(s[SOURCE_ID.液体]).toBe(1000);
    expect(s[SOURCE_ID.露出]).toBe(10);
    expect(s[SOURCE_ID.逸脱]).toBe(15);
    expect(s[SOURCE_ID.反感]).toBe(15);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("性技補正: ABL:PLAYER:舌 >= 4 → 快Ｃ+100, 液体+400", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 5 } });
    const s = comf1Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(180); // 80 + 100
    expect(s[SOURCE_ID.液体]).toBe(1400); // 1000 + 400
  });

  it("性技補正: ABL:PLAYER:舌 = 3 → 快Ｃ+60, 液体+240", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 3 } });
    const s = comf1Def.buildSources(c);
    // 80 + 3*20 = 140
    expect(s[SOURCE_ID.快Ｃ]).toBe(140);
    // 1000 + 3*80 = 1240
    expect(s[SOURCE_ID.液体]).toBe(1240);
  });

  it("舌使い → 快Ｃ ×1.5, 液体 ×1.5", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf1Def.buildSources(c);
    // 80 * 1.5 = 120
    expect(s[SOURCE_ID.快Ｃ]).toBe(120);
    // 1000 * 1.5 = 1500
    expect(s[SOURCE_ID.液体]).toBe(1500);
  });

  it("猫舌 → 快Ｃ ×0.75 (液体 unchanged)", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf1Def.buildSources(c);
    // 80 * 0.75 = 60
    expect(s[SOURCE_ID.快Ｃ]).toBe(60);
    // 液体 still 1000
    expect(s[SOURCE_ID.液体]).toBe(1000);
  });

  it("舌使い + 猫舌 → 快Ｃ ×1.5 ×0.75 = 90, 液体 ×1.5 = 1500", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf1Def.buildSources(c);
    // Math.trunc(Math.trunc(80 * 1.5) * 0.75) = Math.trunc(120 * 0.75) = 90
    expect(s[SOURCE_ID.快Ｃ]).toBe(90);
    // Math.trunc(1000 * 1.5) = 1500
    expect(s[SOURCE_ID.液体]).toBe(1500);
  });

  it("自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf1Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf1Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("buildMasterSources: 快Ｍ 50 (constant)", () => {
    const c = makeComfCtx();
    const m = comf1Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｍ]).toBe(50);
  });

  it("body: target 体力 -5, 気力 -50, 口淫経験 PLAYER++, no 嗜虐快楽 (no 猫舌)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf1Def.targetDownbase).toEqual({ [BASE_ID.体力]: 5, [BASE_ID.気力]: 50 });
    comf1Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBeUndefined();
  });

  it("body: 猫舌 → 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf1Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});
