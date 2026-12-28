/**
 * Phase 7 — `comf21 何もしない` (H foreplay family) tests.
 *
 * Pins the faithful core (ERB `COMF21 何もしない.ERB` normal ELSE):
 *   - base 情愛 10, 露出 10, 逸脱 10
 *   - 受虐属性 bracket (0..9 table, >=10 → ×3.00/500/500) on 露出/液体/欲情
 *   - 受虐狂 → 露出 ×2.5, 液体 ×1.2, 欲情 ×1.2
 *
 * REGRESSION GUARD: an earlier port wrote 液体 to SOURCE id 14 (= 恐怖) by
 * a hardcoded magic number; this test asserts it lands on SOURCE_ID.液体 (9).
 */

import { describe, it, expect } from "vitest";
import {
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf21Def } from "../../../../runtime/command/comf/defs/comf21.js";

/** ABL id 15 — 受虐属性. */
const ABL_GYAKUTAI = 15;

describe("comf21 (何もしない) — H foreplay sibling", () => {
  it("base sources at 受虐属性 0: 情愛 10, 露出 8 (×0.8), no 液体/欲情", () => {
    const c = makeComfCtx();
    const s = comf21Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(10);
    expect(s[SOURCE_ID.露出]).toBe(8); // 10 × 0.8
    expect(s[SOURCE_ID.逸脱]).toBe(10);
    expect(s[SOURCE_ID.液体]).toBeUndefined();
    expect(s[SOURCE_ID.欲情]).toBeUndefined();
  });

  it("受虐属性 5 → 露出 17 (×1.7), 液体 150, 欲情 250", () => {
    const c = makeComfCtx({ abl: { [ABL_GYAKUTAI]: 5 } });
    const s = comf21Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(17); // trunc(10 × 1.7)
    expect(s[SOURCE_ID.液体]).toBe(150);
    expect(s[SOURCE_ID.欲情]).toBe(250);
  });

  it("受虐属性 >=10 → CASEELSE ×3.0/500/500", () => {
    const c = makeComfCtx({ abl: { [ABL_GYAKUTAI]: 12 } });
    const s = comf21Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(30);
    expect(s[SOURCE_ID.液体]).toBe(500);
    expect(s[SOURCE_ID.欲情]).toBe(500);
  });

  it("液体 lands on SOURCE id 9 (NOT 14/恐怖) — magic-number regression guard", () => {
    const c = makeComfCtx({ abl: { [ABL_GYAKUTAI]: 5 } });
    const s = comf21Def.buildSources(c);
    expect(SOURCE_ID.液体).toBe(9);
    expect(s[9]).toBe(150);
    expect(s[14]).toBeUndefined(); // 恐怖 must NOT be touched
  });

  it("受虐狂 → 露出 ×2.5, 液体 ×1.2, 欲情 ×1.2 on top of bracket", () => {
    const c = makeComfCtx({ abl: { [ABL_GYAKUTAI]: 1 } });
    c.t.state.TALENT[TALENT_ID.受虐狂] = 1;
    const s = comf21Def.buildSources(c);
    // 受虐属性 1: 露出 10×1.0=10, 液体 20, 欲情 30
    // 受虐狂: 露出 10×2.5=25, 液体 20×1.2=24, 欲情 30×1.2=36
    expect(s[SOURCE_ID.露出]).toBe(25);
    expect(s[SOURCE_ID.液体]).toBe(24);
    expect(s[SOURCE_ID.欲情]).toBe(36);
  });
});
