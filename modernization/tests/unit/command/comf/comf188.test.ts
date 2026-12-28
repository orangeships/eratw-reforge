/**
 * Phase 7 — `comf188 シャワー` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF188 シャワー.ERB`):
 *   - Initial @COM188 has NO SOURCE writes — buildSources returns {}.
 *   - All effects are in EQUIP_COM188 continuation (deferred).
 */

import { describe, it, expect } from "vitest";
import { makeComfCtx } from "./_ctx.js";
import { comf188Def } from "../../../../runtime/command/comf/defs/comf188.js";

describe("comf188 (シャワー) — 特殊 family sibling", () => {
  it("initial toggle has no SOURCE (empty map)", () => {
    const c = makeComfCtx();
    const s = comf188Def.buildSources(c);
    expect(s).toEqual({});
  });

  it("no body writes (pure toggle)", () => {
    expect(comf188Def.body).toBeUndefined();
  });

  it("no downbase", () => {
    expect(comf188Def.downbase).toEqual({});
  });
});
