/**
 * Phase 7 — `comf183 ビデオカメラ` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF183 ビデオカメラ.ERB`):
 *   - Initial @COM183 has NO SOURCE writes — buildSources returns {}.
 *   - All effects are in EQUIP_COM183 continuation (deferred).
 */

import { describe, it, expect } from "vitest";
import { makeComfCtx } from "./_ctx.js";
import { comf183Def } from "../../../../runtime/command/comf/defs/comf183.js";

describe("comf183 (ビデオカメラ) — 特殊 family sibling", () => {
  it("initial toggle has no SOURCE (empty map)", () => {
    const c = makeComfCtx();
    const s = comf183Def.buildSources(c);
    expect(s).toEqual({});
  });

  it("no body writes (pure toggle)", () => {
    expect(comf183Def.body).toBeUndefined();
  });

  it("no downbase", () => {
    expect(comf183Def.downbase).toEqual({});
  });
});
