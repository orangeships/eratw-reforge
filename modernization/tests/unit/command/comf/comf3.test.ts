/**
 * Phase 7 — `comf3 指挿れ` (finger insertion) tests.
 *
 * Pins the faithful core (ERB `COMF3 指挿れ.ERB` normal ELSE branch,
 * non-virgin path):
 *   - target SOURCE 快Ｖ = 120 + ABL:指*5 (+20 if 器用な指)
 *   - tail: 苦痛 15, 露出 10, 逸脱 20, 反感 20
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗 (non-virgin path: no extra +10)
 *   - No buildMasterSources
 *   - body: target 体力 -30 / 気力 -80, Ｖ経験 TARGET++, 手淫経験 PLAYER++
 *
 * DEFERRED: 処女 (virgin) branch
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
import { comf3Def } from "../../../../runtime/command/comf/defs/comf3.js";

describe("comf3 (指挿れ) — finger insertion", () => {
  it("default non-virgin: 快Ｖ=120, 苦痛=15, 露出=10, 逸脱=20, 反感=20", () => {
    const c = makeComfCtx();
    const s = comf3Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(120);
    expect(s[SOURCE_ID.苦痛]).toBe(15);
    expect(s[SOURCE_ID.露出]).toBe(10);
    expect(s[SOURCE_ID.逸脱]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(20);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("器用な指 → 快Ｖ +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf3Def.buildSources(c);
    // 120 + 20 = 140
    expect(s[SOURCE_ID.快Ｖ]).toBe(140);
  });

  it("ABL:PLAYER:指 = 5 → 快Ｖ +25", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    const s = comf3Def.buildSources(c);
    // 120 + 5*5 = 145
    expect(s[SOURCE_ID.快Ｖ]).toBe(145);
  });

  it("器用な指 + ABL:PLAYER:指=5 → 快Ｖ = 120+20+25 = 165", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf3Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(165);
  });

  it("自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf3Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf3Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("no buildMasterSources", () => {
    expect(comf3Def.buildMasterSources).toBeUndefined();
  });

  it("body: target 体力 -30, 気力 -80, Ｖ経験 TARGET++, 手淫経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf3Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(970);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(920);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
