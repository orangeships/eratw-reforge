/**
 * Phase 7 — `comf709 手淫(慰)` (self-pleasure: masturbate) tests.
 *
 * Pins the faithful core (ERB `COMF709 手淫(慰).ERB`):
 *   - master SOURCE: 情愛 50, 性行動 250, 達成 50, 屈従 350,
 *     逸脱 100, 反感 100, 不潔 60
 *   - 鬱屈 +200 if 自己愛<0 || 抵抗 (master scope)
 *   - body: CFLAG[347]++, EXP[手淫経験]++
 *   - TIME += 5, requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf709Def } from "../../../../runtime/command/comf/defs/comf709.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf709 (手淫(慰)) — self/auto family", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf709Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf709Def.timeCost).toBe(5);
  });

  it("always 通常 outcome (greatThreshold=0, failThreshold=101)", () => {
    expect(comf709Def.maxRoll).toBe(100);
    expect(comf709Def.greatThreshold).toBe(0);
    expect(comf709Def.failThreshold).toBe(101);
  });

  it("downbase: master 体力 -10, 気力 -100", () => {
    expect(comf709Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 100,
    });
  });

  it("base SOURCE values (no 鬱屈)", () => {
    const c = makeComfCtx();
    const s = comf709Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(250);
    expect(s[SOURCE_ID.達成]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(350);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(100);
    expect(s[SOURCE_ID.不潔]).toBe(60);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("鬱屈 +200 when 自己愛<0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf709Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(200);
  });

  it("鬱屈 +200 when 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf709Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(200);
  });

  it("body: CFLAG[347]++ and EXP[手淫経験]++", () => {
    const c = makeComfCtx();
    comf709Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("body accumulates on repeated calls", () => {
    const c = makeComfCtx();
    comf709Def.body!(c);
    comf709Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(2);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(2);
  });

  it("body: STAIN self-swap — master 手 ⇔ master Ｐ (ERB 49-50)", () => {
    const c = makeComfCtx();
    c.master.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    c.master.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液; // 4
    comf709Def.body!(c);
    // Mutual OR: 1|4 = 5 both sides.
    expect(c.master.state.STAIN[STAIN_PART.手]).toBe(5);
    expect(c.master.state.STAIN[STAIN_PART.Ｐ]).toBe(5);
  });
});
