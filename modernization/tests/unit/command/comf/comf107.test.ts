/**
 * Phase 7 — `comf107 拘束プレイ` (SM family) tests.
 *
 * Pins the faithful core (ERB `COMF107 拘束プレイ.ERB` normal body):
 *   - target SOURCE: 苦痛 60, 恐怖 180, 屈従 100, 反感 350
 *   - target 体力 -10, 気力 -80
 *   - No 露出/逸脱 in this command
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf107Def } from "../../../../runtime/command/comf/defs/comf107.js";

describe("comf107 (拘束プレイ) — SM family sibling", () => {
  it("target SOURCE defaults: 苦痛 60, 恐怖 180, 屈従 100, 反感 350", () => {
    const c = makeComfCtx();
    const s = comf107Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(60);
    expect(s[SOURCE_ID.恐怖]).toBe(180);
    expect(s[SOURCE_ID.屈従]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(350);
    // No 露出, no 逸脱 in this command.
    expect(s[SOURCE_ID.露出]).toBeUndefined();
    expect(s[SOURCE_ID.逸脱]).toBeUndefined();
  });

  it("body: 緊縛経験 0 → 体力 -10, 気力 -80; 緊縛経験 += 1 (ERB 84-85, 108)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf107Def.targetDownbase?.(c)).toEqual({ [BASE_ID.体力]: 10, [BASE_ID.気力]: 80 });
    comf107Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.t.state.EXP[EXP_ID.緊縛経験]).toBe(1);
  });

  it("緊縛経験 ≥ 50 → drain ×0.70 (体力 times(10,0.7)=7, 気力 times(80,0.7)=56)", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.緊縛経験] = 50;
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf107Def.targetDownbase?.(c)).toEqual({ [BASE_ID.体力]: 7, [BASE_ID.気力]: 56 });
    comf107Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });
});
