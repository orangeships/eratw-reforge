/**
 * Phase 7 — `comf186 羞恥プレイ` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF186 羞恥プレイ.ERB`):
 *   - SOURCE: 恐怖 500, 屈従 300, 逸脱 100, 反感 500
 *   - 露出 += LOCAL where LOCAL = 700 * 受虐属性 multiplier
 *   - 鬱屈 500 if 自己愛<0 or 抵抗
 *   - target 気力 -200
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf186Def } from "../../../../runtime/command/comf/defs/comf186.js";

describe("comf186 (羞恥プレイ) — 特殊 family sibling", () => {
  it("base SOURCE: 恐怖 500, 屈従 300, 逸脱 100, 反感 500; 露出=700*1.0 (受虐属性=1)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 1 } });
    const s = comf186Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(500);
    expect(s[SOURCE_ID.屈従]).toBe(300);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(500);
    expect(s[SOURCE_ID.露出]).toBe(700); // 700 * 1.00
  });

  it("受虐属性=5 → 露出 = 700*1.7 = 1190", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 5 } });
    const s = comf186Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(Math.trunc(700 * 1.70)); // 1190
  });

  it("鬱屈 500 if 自己愛<0 or 抵抗 (ERB 38-39)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    const s = comf186Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("declares target 気力 cost for shared settlement (ERB 25-26)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf186Def.targetDownbase).toEqual({ [BASE_ID.気力]: 200 });
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });
  it("Slice D: requiresItem 21 + toggle 羞耻PLAY", () => {
    expect(comf186Def.requiresItem).toBe(21);
    expect(comf186Def.toggleTequip).toBe(TEQUIP_ID.羞耻PLAY);
  });
});
