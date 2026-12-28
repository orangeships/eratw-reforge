/**
 * Phase 7 — `comf712 胸揉み(慰)` (self-pleasure: breast-rub) tests.
 *
 * Pins the faithful core (ERB `COMF712 胸揉み(慰).ERB`, initial activation):
 *   - master SOURCE: 快Ｂ = ABL:指 * 20 + 30 (×1.50 if 器用な指),
 *     情愛 15 (+ABL:親密*10 if 親密>=7), 露出 20, 逸脱 30, 反感 50
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗 (master scope)
 *   - body: CFLAG[347]++, EXP[手淫経験]++
 *   - TIME += 5, requiresTarget: false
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
import { comf712Def } from "../../../../runtime/command/comf/defs/comf712.js";

describe("comf712 (胸揉み(慰)) — self/auto family", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf712Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf712Def.timeCost).toBe(5);
  });

  it("always 通常 outcome (greatThreshold=0, failThreshold=101)", () => {
    expect(comf712Def.maxRoll).toBe(100);
    expect(comf712Def.greatThreshold).toBe(0);
    expect(comf712Def.failThreshold).toBe(101);
  });

  it("downbase: master 体力 -10, 気力 -50", () => {
    expect(comf712Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 50,
    });
  });

  it("快Ｂ = ABL:指 * 20 + 30 (basic, no 器用な指)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    const s = comf712Def.buildSources(c);
    // 4 * 20 + 30 = 110
    expect(s[SOURCE_ID.快Ｂ]).toBe(110);
  });

  it("快Ｂ = ABL:指 0 → 30", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 0 } });
    const s = comf712Def.buildSources(c);
    // 0 * 20 + 30 = 30
    expect(s[SOURCE_ID.快Ｂ]).toBe(30);
  });

  it("器用な指: 快Ｂ ×1.50", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf712Def.buildSources(c);
    // 110 * 1.5 = 165
    expect(s[SOURCE_ID.快Ｂ]).toBe(165);
  });

  it("情愛 base = 15 (親密 < 7)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.親密]: 6 } });
    const s = comf712Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(15);
  });

  it("情愛 += 親密*10 when 親密 >= 7", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.親密]: 8 } });
    const s = comf712Def.buildSources(c);
    // 15 + 8 * 10 = 95
    expect(s[SOURCE_ID.情愛]).toBe(95);
  });

  it("tail SOURCEs: 露出 20, 逸脱 30, 反感 50", () => {
    const c = makeComfCtx();
    const s = comf712Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(50);
  });

  it("鬱屈 +100 when 自己愛<0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf712Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("鬱屈 +100 when 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf712Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("body: CFLAG[347]++ and EXP[手淫経験]++", () => {
    const c = makeComfCtx();
    comf712Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("body accumulates on repeated calls", () => {
    const c = makeComfCtx();
    comf712Def.body!(c);
    comf712Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(2);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(2);
  });
});
