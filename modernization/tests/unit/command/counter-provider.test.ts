/**
 * EVENT_COUNTER provider-seam tests — deterministic draw parity, the
 * validation gate for AI picks, and abstain-to-fallback behaviour.
 */

import { describe, expect, it } from "vitest";
import {
  createDeterministicCounterProvider,
  validateCounterSelection,
  type CounterCandidateSnapshot,
} from "../../../runtime/command/counter/provider.js";
import { selectCounterAction, counterActionById } from "../../../runtime/command/counter/counter.js";
import type { Rng } from "../../../runtime/command/types.js";

const POOL: readonly CounterCandidateSnapshot[] = [
  { id: 1, label: "距離が近い", family: "soft", weight: 10 },
  { id: 11, label: "近寄ってくる", family: "soft", weight: 90 },
];

const rng = (draw: number): Rng => ({
  next: () => 0,
  int: () => draw,
  pick: <T,>(values: readonly T[]) => values[0]!,
});

describe("deterministic counter provider", () => {
  it("matches the bare ARRAY_HIT draw for the same rng", () => {
    const provider = createDeterministicCounterProvider();
    const viaProvider = provider.select(POOL, rng(50));
    const viaBare = selectCounterAction(
      POOL.map((c) => ({ def: counterActionById(c.id)!, weight: c.weight })),
      rng(50),
    );
    expect(viaProvider?.actionId).toBe(viaBare?.def.id);
    expect(viaProvider?.origin).toBe("deterministic");
  });

  it("abstains on an empty pool without consuming a draw", () => {
    const draws: number[] = [];
    const counting: Rng = {
      next: () => 0,
      int: (max: number) => {
        draws.push(max);
        return 0;
      },
      pick: <T,>(values: readonly T[]) => values[0]!,
    };
    expect(createDeterministicCounterProvider().select([], counting)).toBeNull();
    expect(draws).toEqual([]);
  });
});

describe("validateCounterSelection (AI pick gate)", () => {
  const able = (id: number) => id !== 11; // pretend 11 lost its gate

  it("accepts a pool member that still passes its gate", () => {
    const pick = validateCounterSelection({ actionId: 1 }, POOL, able);
    expect(pick).toEqual({ actionId: 1, origin: "ai" });
  });

  it("rejects pool members whose gate re-check fails", () => {
    expect(validateCounterSelection({ actionId: 11 }, POOL, able)).toBeNull();
  });

  it("rejects ids outside the pool", () => {
    expect(validateCounterSelection({ actionId: 999 }, POOL, () => true)).toBeNull();
  });

  it("rejects malformed selections", () => {
    expect(validateCounterSelection(null, POOL, () => true)).toBeNull();
    expect(validateCounterSelection("3", POOL, () => true)).toBeNull();
    expect(validateCounterSelection({ actionId: "3" }, POOL, () => true)).toBeNull();
    expect(validateCounterSelection({ actionId: 1.5 }, POOL, () => true)).toBeNull();
  });
});

describe("AI provider abstain semantics", () => {
  it("falls back to the deterministic draw when the AI abstains", () => {
    const abstaining = { kind: "ai" as const, select: () => null };
    const fallback = createDeterministicCounterProvider();
    const provided = abstaining.select(POOL, rng(0));
    expect(provided).toBeNull();
    // Caller-side composition (mirrors with-counter): abstain → bare draw.
    const viaBare = selectCounterAction(
      POOL.map((c) => ({ def: counterActionById(c.id)!, weight: c.weight })),
      rng(0),
    );
    expect(fallback.select(POOL, rng(0))?.actionId).toBe(viaBare?.def.id);
  });
});
