/**
 * Phase 7 — `comf189 新妻プレイ` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF189 新妻プレイ.ERB`):
 *   - Initial @COM189 has NO SOURCE writes — buildSources returns {}.
 *   - All effects are in EQUIP_COM189 continuation (deferred).
 */

import { describe, it, expect } from "vitest";
import { TEQUIP_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf189Def } from "../../../../runtime/command/comf/defs/comf189.js";

describe("comf189 (新妻プレイ) — 特殊 family sibling", () => {
  it("initial toggle has no SOURCE (empty map)", () => {
    const c = makeComfCtx();
    const s = comf189Def.buildSources(c);
    expect(s).toEqual({});
  });

  it("no body writes (pure toggle)", () => {
    expect(comf189Def.body).toBeUndefined();
  });
  it("Slice D: requiresItem 23 + toggle 新妻PLAY", () => {
    expect(comf189Def.requiresItem).toBe(23);
    expect(comf189Def.toggleTequip).toBe(TEQUIP_ID.新妻PLAY);
  });
});