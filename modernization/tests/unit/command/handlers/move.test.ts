/**
 * Phase 5B — `move` handler (`COMF400 移動`) settlement tests.
 *
 * Pins the canonical direct-move path:
 *   - `CFLAG:MASTER:現在位置` cycles through `[310, 311, 312]`.
 *   - `state.time.tickValue` advances by 2.
 *   - One `Narration` event emitted.
 *   - Handler does NOT mutate input state; returns a fresh clone.
 *
 * Companion / short-stature / time-stop / pitfall branches are
 * Phase 7+; not exercised here.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type ResolverDeps,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

describe("command/handlers/move (COMF400)", () => {
  it("cycles master CFLAG[現在位置] through the mock room set and advances time by 2", () => {
    const state = buildEmptyGameState();
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 310;
    const intent = mockIssueCommandIntent(0, 400);
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(311);
    expect(result.state.time.tickValue).toBe(2);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    if (result.events[0]?.kind === "NARRATION") {
      expect(result.events[0].timestamp).toBe(1700000000000);
      expect(result.events[0].text).toMatch(/moved to/);
      expect(result.events[0].text).toContain("<311>");
    }
    // Handler did NOT mutate the input.
    expect(state.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(310);
    expect(state.time.tickValue).toBe(0);
    // result.state is a fresh clone, not the input reference.
    expect(result.state).not.toBe(state);
  });

  it("wraps around the cycle: 310 → 311 → 312 → 310", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 0 };

    let state = buildEmptyGameState();
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 310;
    const intent = mockIssueCommandIntent(0, 400);

    const r1 = resolveCommand(intent, state, deps);
    expect(r1.state.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(311);
    expect(r1.state.time.tickValue).toBe(2);

    // Continue cycling — re-resolve using r1.state as input.
    const r2 = resolveCommand(intent, r1.state, deps);
    expect(r2.state.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(312);
    expect(r2.state.time.tickValue).toBe(4);

    const r3 = resolveCommand(intent, r2.state, deps);
    expect(r3.state.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(310);
    expect(r3.state.time.tickValue).toBe(6);
  });

  it("falls back to the first mock room when the current location is unknown", () => {
    const state = buildEmptyGameState();
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 999; // not in MOCK_CYCLE
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 400),
      state,
      { catalog: cat, now: () => 0 },
    );

    expect(result.state.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(310);
    expect(result.state.time.tickValue).toBe(2);
  });

  it("emits exactly one Narration event per call", () => {
    const state = buildEmptyGameState();
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 310;
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 400),
      state,
      { catalog: cat, now: () => 0 },
    );

    expect(result.events).toHaveLength(1);
    expect(result.failReason).toBeUndefined();
  });

  it("registerDailyHandlers registers move (400)", () => {
    // This test owns only move's own registration. The full roster
    // (count + every commandNo) is asserted in ONE place —
    // `work.test.ts` — so adding a handler in 5D/5E touches a single
    // file, not every handler test (5C-review Issue 1).
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(400)).toBe(true);
  });
});