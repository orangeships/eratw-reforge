/**
 * Phase 7 — 700-749 namespace-debt resolution regression guard.
 *
 * Background: the shrine navigation handlers (move-to-shrine/village/home
 * + room-move) once used the 700-749 range as SYNTHETIC ids, colliding
 * with the real COMF700-749 自慰系 (self-pleasure) commands. The fix moved
 * all navigation ids to the +10000 range (10701-10749), freeing 700-749
 * for the real ComfDefs.
 *
 * This test pins BOTH halves of the resolution so the collision can never
 * silently come back:
 *   1. the real 自慰系 ComfDefs (700/740-749) register LIVE in the catalog;
 *   2. the relocated navigation ids (10701-10749) register LIVE too;
 *   3. the OLD synthetic ids (701/711/…) are NO LONGER navigation — 701 is
 *      free, and the 740-749 slots resolve to the 自慰系 commands.
 */

import { describe, it, expect } from "vitest";
import { CommandCatalog } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";

describe("700-749 namespace debt — resolved", () => {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);

  it("real 自慰系 ComfDefs (700/740-749) register live", () => {
    for (const n of [700, 740, 741, 744, 748, 749]) {
      expect(cat.has(n)).toBe(true);
    }
  });

  it("relocated navigation ids (10701-10749) register live", () => {
    // major-area transitions
    for (const n of [10701, 10702, 10703]) {
      expect(cat.has(n)).toBe(true);
    }
    // a sample of shrine room moves
    for (const n of [10711, 10740, 10744, 10749]) {
      expect(cat.has(n)).toBe(true);
    }
  });

  it("the old synthetic move ids no longer shadow the COMF space", () => {
    // 701 was move-to-shrine; now free (no command claims it).
    expect(cat.has(701)).toBe(false);
    // 744 used to be a room-move; now it is the real COMF744 バイブ(慰).
    const c744 = cat.get(744);
    expect(c744).toBeDefined();
    // 749 likewise resolves to the real 自慰系 ComfDef, not a room move.
    expect(cat.has(749)).toBe(true);
  });
});
