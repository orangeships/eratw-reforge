/**
 * Phase 7 — `comf191 睡眠薬` (特殊 family) tests.
 *
 * Pins the faithful core (ERB `COMF191 睡眠薬.ERB`):
 *   - No SOURCE writes — buildSources returns {}.
 *   - Pure state-marker command (ITEM/TCVAR writes deferred).
 *   - No DOWNBASE, no body.
 */

import { describe, it, expect } from "vitest";
import { makeComfCtx } from "./_ctx.js";
import { TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { comf191Def } from "../../../../runtime/command/comf/defs/comf191.js";

describe("comf191 (睡眠薬) — 特殊 family sibling", () => {
  it("no SOURCE (empty map) — pure state-marker command", () => {
    const c = makeComfCtx();
    const s = comf191Def.buildSources(c);
    expect(s).toEqual({});
  });

  it("body writes 睡眠薬 markers (TCVAR 睡眠薬強度=3 + 睡眠深度 +=10000)", () => {
    const c = makeComfCtx();
    comf191Def.body!(c);
    expect(c.t.state.TCVAR[TCVAR_ID.睡眠薬強度]).toBe(3);
    expect(c.t.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(10000);
  });

  it("consumes 睡眠薬 (ITEM 252)", () => {
    expect(comf191Def.consumeItem).toEqual({ id: 252 });
  });

  it("no downbase", () => {
    expect(comf191Def.downbase).toEqual({});
  });
});
