/**
 * Phase 5A — Command runtime type contract tests.
 *
 * These tests are not exhaustive — they're smoke tests for the type
 * contracts that every later Phase 5/6/7 slice will conform to.
 * Specifically:
 *
 * - `CommandResult` is JSON-roundtrippable (the persistence contract).
 * - `Outcome` is exhaustive (the switch-coverage guard).
 * - `FailReason` is a proper discriminated union (TS narrowing works).
 * - `failReason` is genuinely optional (the resolver uses this for the
 *   `outcome: "ok"` happy path).
 */

import { describe, it, expect } from "vitest";
import type {
  CommandContext,
  CommandResult,
  FailReason,
  Outcome,
} from "../../../runtime/command/index.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

describe("command/types — CommandResult JSON round-trip", () => {
  it("serializes and deserializes losslessly", () => {
    const state = buildEmptyGameState();
    const result: CommandResult = {
      state,
      events: [
        {
          kind: "COMMAND_ISSUED",
          timestamp: 1718467200000,
          actor: 0,
          commandNo: 300,
        },
      ],
      outcome: "ok",
      transitions: [
        { kind: "command-completed", commandNo: 300, target: 1 },
      ],
    };
    const round = JSON.parse(JSON.stringify(result));
    expect(round).toEqual(result);
  });

  it("preserves failReason when present", () => {
    const state = buildEmptyGameState();
    const result: CommandResult = {
      state,
      events: [],
      outcome: "blocked",
      failReason: {
        kind: "precondition",
        message: "actor 0 not allowed",
      },
    };
    const round = JSON.parse(JSON.stringify(result));
    expect(round).toEqual(result);
  });
});

describe("command/types — Outcome exhaustiveness", () => {
  it("Outcome is exactly the 3 locked strings", () => {
    // Type-level check: assigning a literal not in the union errors.
    // We exercise this via switch exhaustiveness below.
    const outcomes: Outcome[] = ["ok", "blocked", "noop"];
    expect(outcomes).toHaveLength(3);
    expect(new Set(outcomes)).toEqual(new Set(["ok", "blocked", "noop"]));
  });

  it("switch on Outcome narrows to never in the default branch", () => {
    const o: Outcome = "ok";
    let narrowed = "";
    switch (o) {
      case "ok":
        narrowed = "ok-branch";
        break;
      case "blocked":
        narrowed = "blocked-branch";
        break;
      case "noop":
        narrowed = "noop-branch";
        break;
      default: {
        // Exhaustiveness guard: if Outcome ever grows a fourth value,
        // this assignment becomes a type error here.
        const _exhaustive: never = o;
        narrowed = String(_exhaustive);
      }
    }
    expect(narrowed).toBe("ok-branch");
  });
});

describe("command/types — FailReason discriminated union", () => {
  it("com_able exposes code + message", () => {
    const r: FailReason = { kind: "com_able", code: 301, message: "nope" };
    switch (r.kind) {
      case "com_able":
        expect(r.code).toBe(301);
        expect(r.message).toBe("nope");
        break;
      default:
        throw new Error("wrong narrowing");
    }
  });

  it("precondition exposes message only", () => {
    const r: FailReason = { kind: "precondition", message: "actor 0 not allowed" };
    switch (r.kind) {
      case "precondition":
        expect(r.message).toBe("actor 0 not allowed");
        // The next line is the type guard: `code` should NOT be on
        // this branch. Uncomment to confirm the type error.
        // expect(r.code).toBe(0);  // TS: Property 'code' does not exist
        break;
      default:
        throw new Error("wrong narrowing");
    }
  });

  it("unknown_command exposes commandNo only", () => {
    const r: FailReason = { kind: "unknown_command", commandNo: 999 };
    switch (r.kind) {
      case "unknown_command":
        expect(r.commandNo).toBe(999);
        // expect(r.message).toBe("");  // TS: Property 'message' does not exist
        break;
      default:
        throw new Error("wrong narrowing");
    }
  });

  it("discriminator equality works in a generic filter", () => {
    const reasons: FailReason[] = [
      { kind: "com_able", code: 1, message: "a" },
      { kind: "precondition", message: "b" },
      { kind: "unknown_command", commandNo: 999 },
    ];
    const unknownCommands = reasons.filter(
      (r): r is Extract<FailReason, { kind: "unknown_command" }> =>
        r.kind === "unknown_command",
    );
    expect(unknownCommands).toHaveLength(1);
    expect(unknownCommands[0]?.commandNo).toBe(999);
  });
});

describe("command/types — CommandContext shape", () => {
  it("accepts a readonly GameState", () => {
    const state = buildEmptyGameState();
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 0,
      commandNo: 300,
      rng: { next: () => 0.5, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
    };
    expect(ctx.state).toBe(state);
    expect(ctx.commandNo).toBe(300);
    expect(ctx.rng.int(5)).toBe(0);
  });
});
