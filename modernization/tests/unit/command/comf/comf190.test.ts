/**
 * Phase 7 — `comf190 エプロン` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF190 エプロンを着ける.ERB`):
 *   - Initial @COM190 has NO SOURCE writes — buildSources returns {}.
 *   - All effects are in EQUIP_COM190 continuation (deferred).
 */

import { describe, it, expect } from "vitest";
import { TEQUIP_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf190Def } from "../../../../runtime/command/comf/defs/comf190.js";

describe("comf190 (エプロン) — 特殊 family sibling", () => {
  it("initial toggle has no SOURCE (empty map)", () => {
    const c = makeComfCtx();
    const s = comf190Def.buildSources(c);
    expect(s).toEqual({});
  });

  it("no body writes (pure toggle)", () => {
    expect(comf190Def.body).toBeUndefined();
  });
  it("Slice D: requiresItem 23 + toggle 圍裙", () => {
    expect(comf190Def.requiresItem).toBe(23);
    expect(comf190Def.toggleTequip).toBe(TEQUIP_ID.圍裙);
  });
});