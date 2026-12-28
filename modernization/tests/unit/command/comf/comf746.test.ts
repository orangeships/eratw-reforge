/**
 * Phase 7 — `comf746 アナルビーズ(慰)` (self/auto toy family) tests.
 *
 * Pins the faithful core (ERB `COMF746 アナルビーズ(慰).ERB`):
 *   - master SOURCE: 快Ａ = 150×0.80 = 120, 苦痛 200, 露出 50, 屈従 50, 逸脱 60, 反感 80
 *   - 鬱屈 +70 if 自己愛<0 || 抵抗 (master scope)
 *   - body: 自慰过了 PLAYER++, 道具使用経験 PLAYER++
 *   - TIME += 5
 *   - requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf746Def } from "../../../../runtime/command/comf/defs/comf746.js";

describe("comf746 (アナルビーズ(慰)) — self/auto toy family", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf746Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf746Def.timeCost).toBe(5);
  });

  it("downbase: master 体力 60, 気力 150", () => {
    expect(comf746Def.downbase).toEqual({
      [BASE_ID.体力]: 60,
      [BASE_ID.気力]: 150,
    });
  });

  it("master SOURCE: 快Ａ=120 (150×0.80), 苦痛 200, 露出 50, 屈従 50, 逸脱 60, 反感 80", () => {
    const c = makeComfCtx();
    const s = comf746Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(120);
    expect(s[SOURCE_ID.苦痛]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(50);
    expect(s[SOURCE_ID.逸脱]).toBe(60);
    expect(s[SOURCE_ID.反感]).toBe(80);
  });

  it("master 自己愛<0 → 鬱屈 +70", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf746Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("master 抵抗 → 鬱屈 +70", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf746Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("body: 自慰过了 PLAYER++, 道具使用経験 PLAYER++", () => {
    const c = makeComfCtx();
    comf746Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});
