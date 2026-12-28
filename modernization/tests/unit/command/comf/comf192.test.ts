/**
 * Phase 7 — `comf192 排卵誘発剤` (特殊 family) tests.
 *
 * Pins the faithful normal-mode core (ERB `COMF192 排卵誘発剤.ERB`):
 *   - master DOWNBASE: 体力 100 / 気力 100 (no-調合知識, inverted)
 *   - SOURCE: 逸脱 1000
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf192Def } from "../../../../runtime/command/comf/defs/comf192.js";

describe("comf192 (排卵誘発剤) — 特殊 family sibling", () => {
  it("SOURCE:逸脱 1000 (ERB 33)", () => {
    const c = makeComfCtx();
    const s = comf192Def.buildSources(c);
    expect(s[SOURCE_ID.逸脱]).toBe(1000);
  });

  it("master DOWNBASE: 体力 100 / 気力 100 (ERB 25-31, no-調合知識, INVERTED vs 181/182)", () => {
    const db = comf192Def.downbase as Record<number, number>;
    expect(db[BASE_ID.体力]).toBe(100);
    expect(db[BASE_ID.気力]).toBe(100);
  });

  it("consumes 排卵誘発剤 (ITEM 91) + body TCVAR 強制排卵=180 — Slice B", () => {
    expect(comf192Def.consumeItem).toEqual({ id: 91 });
    const c = makeComfCtx();
    comf192Def.body!(c);
    expect(c.t.state.TCVAR[TCVAR_ID.強制排卵]).toBe(180);
  });
});
