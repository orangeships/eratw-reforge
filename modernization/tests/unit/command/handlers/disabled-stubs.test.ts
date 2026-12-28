/**
 * Phase 7 (Wave 2a) — upstream-disabled COMF stubs.
 *
 * ERB audit (2026-06-20): remaining Wave-2 candidates + 1 Wave-3 (613 お金稼ぎ)
 * have `@COM_ABLE<NNN>` leading with an unconditional `RETURN 0`
 * (`;一時停止`). Faithful port = `execCheck → blocked`. Pins that every
 * stub blocks with a precondition reason, that the handler (bypass path)
 * also returns blocked, and that the state is never mutated.
 */
import { describe, it, expect } from "vitest";
import { disabledStubEntries } from "../../../../runtime/command/handlers/disabled-stubs.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

const EXPECTED_NOS = [
  423, 424, 426, 613,
];

function ctx(commandNo: number): CommandContext {
  return {
    state: buildEmptyGameState(),
    actor: 0,
    target: 0,
    commandNo,
    rng: zeroRng,
    now: () => 0,
  };
}

describe("disabled-stubs (Wave 2a/3) — remaining upstream RETURN 0 stubs", () => {
  it("registers exactly the audited command numbers still stubbed", () => {
    expect(disabledStubEntries.map((e) => e.commandNo).sort((a, b) => a - b)).toEqual(
      [...EXPECTED_NOS].sort((a, b) => a - b),
    );
  });

  it("execCheck blocks every stub with a precondition reason", () => {
    for (const entry of disabledStubEntries) {
      const r = entry.execCheck!(ctx(entry.commandNo));
      expect(r.ok, `cmd ${entry.commandNo} should block`).toBe(false);
      if (!r.ok) {
        expect(r.reason.kind).toBe("precondition");
        expect(r.reason).toHaveProperty("message");
      }
    }
  });

  it("handler (bypass path) returns blocked + unmutated state + a NARRATION", () => {
    for (const entry of disabledStubEntries) {
      const before = buildEmptyGameState();
      const result = entry.handler({
        ...ctx(entry.commandNo),
        state: before,
      });
      expect(result.outcome, `cmd ${entry.commandNo}`).toBe("blocked");
      expect(result.events.length).toBeGreaterThan(0);
      expect(result.events[0]!.kind).toBe("NARRATION");
      // State returned is a clone, not the input reference; input untouched.
      expect(before.eventLog).toEqual([]);
    }
  });

  it("each stub's execCheck message names its command (一時停止)", () => {
    for (const entry of disabledStubEntries) {
      const r = entry.execCheck!(ctx(entry.commandNo));
      if (!r.ok) {
        expect(r.reason.message).toMatch(/暂时停用|一時停止/);
      }
    }
  });
});
