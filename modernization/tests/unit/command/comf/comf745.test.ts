/**
 * Phase 7 — `comf745 アナルバイブ(慰)` tests.
 *
 * Pins the faithful core (ERB COMF745.ERB):
 *   - master SOURCE: 快Ａ 250, 苦痛 250, 露出 50, 屈従 50, 逸脱 50, 反感 200
 *   - 鬱屈 +70 if 自己愛<0 || 抵抗
 *   - body: EXP[Ａ経験]++, EXP[道具使用経験]++, CFLAG[347]++
 *   - downbase: 体力 60, 気力 150
 *   - timeCost: 5
 *   - requiresTarget: false
 *   - DEFERRED: TEQUIP toggle (肛用振動棒), STAIN, PAIN_CHECK_A, EQUIP_COM745 continuation
 */

import { describe, it, expect } from "vitest";
import { BASE_ID, EXP_ID, SOURCE_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf745Def } from "../../../../runtime/command/comf/defs/comf745.js";

describe("comf745 (アナルバイブ(慰))", () => {
  it("requiresTarget: false", () => {
    expect(comf745Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf745Def.timeCost).toBe(5);
  });

  it("downbase: 体力 60, 気力 150", () => {
    expect(comf745Def.downbase).toEqual({
      [BASE_ID.体力]: 60,
      [BASE_ID.気力]: 150,
    });
  });

  it("buildSources: base values", () => {
    const c = makeComfCtx();
    const s = comf745Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(250);
    expect(s[SOURCE_ID.苦痛]).toBe(250);
    expect(s[SOURCE_ID.露出]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(50);
    expect(s[SOURCE_ID.逸脱]).toBe(50);
    expect(s[SOURCE_ID.反感]).toBe(200);
  });

  it("鬱屈 +70 when 自己愛<0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf745Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("鬱屈 +70 when 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf745Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = 0;
    const s = comf745Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: CFLAG[347]++, EXP[道具使用経験]++, EXP[Ａ経験]++", () => {
    const c = makeComfCtx();
    comf745Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.Ａ経験]).toBe(1);
  });
});
