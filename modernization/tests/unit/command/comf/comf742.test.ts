/**
 * Phase 7 — `comf742 クリキャップ(慰)` tests.
 *
 * Pins the faithful core (ERB COMF742.ERB):
 *   - master SOURCE: 快Ｃ 200, 露出 20, 逸脱 30, 反感 30
 *   - 鬱屈 +30 if 自己愛<0 || 抵抗
 *   - body: 道具使用経験 PLAYER++, 自慰过了 PLAYER++ (CFLAG:347)
 *   - downbase: 体力 10, 気力 80
 *   - timeCost: 5
 *   - requiresTarget: false
 *   - DEFERRED: TEQUIP toggle (陰蒂夾), EQUIP_COM742 continuation
 */

import { describe, it, expect } from "vitest";
import { BASE_ID, EXP_ID, SOURCE_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf742Def } from "../../../../runtime/command/comf/defs/comf742.js";

describe("comf742 (クリキャップ(慰))", () => {
  it("requiresTarget: false", () => {
    expect(comf742Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf742Def.timeCost).toBe(5);
  });

  it("downbase: 体力 10, 気力 80", () => {
    expect(comf742Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 80,
    });
  });

  it("buildSources: base values", () => {
    const c = makeComfCtx();
    const s = comf742Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(30);
  });

  it("鬱屈 +30 when 自己愛<0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf742Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("鬱屈 +30 when 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf742Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = 0;
    const s = comf742Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: CFLAG[347]++, EXP[道具使用経験]++", () => {
    const c = makeComfCtx();
    comf742Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});
