/**
 * Phase 7 — `comf180 ローション` (特殊 family) tests.
 *
 * Pins the faithful no-chocolate core (ERB `COMF180 ローション.ERB`):
 *   - SOURCE: 露出 100 (no-time-stop branch, ERB 67)
 */

import { describe, it, expect } from "vitest";
import { SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf180Def } from "../../../../runtime/command/comf/defs/comf180.js";

describe("comf180 (ローション) — 特殊 family sibling", () => {
  it("SOURCE:露出 100 (ERB 67, non-time-stop)", () => {
    const c = makeComfCtx();
    const s = comf180Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(100);
  });

  it("no downbase (ERB 51-52: 体力/気力 = 0)", () => {
    expect(comf180Def.downbase).toEqual({});
  });

  it("consumes 潤滑液 (ITEM 40) — Slice B", () => {
    expect(comf180Def.consumeItem).toEqual({ id: 40 });
  });
});
