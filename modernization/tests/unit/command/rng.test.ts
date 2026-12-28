/**
 * Phase 5A — `createRng` contract tests.
 *
 * The parity anchor (test #4) is the most important test in this file:
 * it pins 5 known outputs from `createRng(12345).int(10)` so that any
 * future RNG change breaks the test loudly, forcing a conscious
 * re-pinning decision. 5B+ hand-traced ERB math depends on these
 * exact outputs being reproducible.
 *
 * Why mulberry32 (vs a PRNG class from a library): zero-dependency,
 * 32-bit state, fast, auditable in one screen. Statistical quality
 * is more than enough for a game (not a security boundary).
 */

import { describe, it, expect } from "vitest";
import { createRng } from "../../../runtime/command/rng.js";

describe("command/rng — determinism", () => {
  it("same seed → byte-identical sequence over 1000 calls", () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 1000; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it("different seeds → different sequences (probabilistic)", () => {
    // Not a hard guarantee — but for seed 1 vs seed 2 the first
    // values will differ with overwhelming probability.
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });
});

describe("command/rng — int(max) ERA BASIC parity", () => {
  it("int(max) returns [0, max) — 10k draws all in range", () => {
    const rng = createRng(0);
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 10_000; i++) {
      const v = rng.int(5);
      if (v < min) min = v;
      if (v > max) max = v;
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(5);
    }
    // Sanity: we should hit all 5 values across 10k draws.
    expect(min).toBe(0);
    expect(max).toBe(4);
  });

  it(
    "ERA BASIC parity anchor — createRng(12345).int(10) first 5 draws",
    () => {
      // Computed from the reference mulberry32 implementation in
      // rng.ts. If this changes, every 5B+ hand-traced fixture that
      // relied on this RNG sequence needs re-pinning.
      const rng = createRng(12345);
      const draws = [
        rng.int(10),
        rng.int(10),
        rng.int(10),
        rng.int(10),
        rng.int(10),
      ];
      expect(draws).toEqual([9, 3, 6, 0, 9]);
    },
  );

  it("int(1) always returns 0", () => {
    const rng = createRng(99);
    for (let i = 0; i < 100; i++) {
      expect(rng.int(1)).toBe(0);
    }
  });

  it("int(0) and int(-1) throw", () => {
    const rng = createRng(0);
    expect(() => rng.int(0)).toThrow(/int\(max\) requires max > 0/);
    expect(() => rng.int(-1)).toThrow(/int\(max\) requires max > 0/);
    expect(() => rng.int(1.5)).toThrow(/int\(max\) requires max > 0/);
  });
});

describe("command/rng — pick(arr)", () => {
  it("returns elements uniformly (10k draws, ±5% slack)", () => {
    const rng = createRng(7);
    const counts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (let i = 0; i < 10_000; i++) {
      const v = rng.pick([0, 1, 2, 3]);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    // Binomial CI for 10k draws at 25% expected: 5% slack is generous.
    for (const k of [0, 1, 2, 3]) {
      expect(counts[k]).toBeGreaterThan(2_250);
      expect(counts[k]).toBeLessThan(2_750);
    }
  });

  it("returns the element, not the index", () => {
    const rng = createRng(0);
    const v = rng.pick(["a", "b", "c"]);
    expect(["a", "b", "c"]).toContain(v);
    expect(typeof v).toBe("string");
  });

  it("pick on empty array throws", () => {
    const rng = createRng(0);
    expect(() => rng.pick([])).toThrow(/pick\(arr\) requires non-empty array/);
  });
});

describe("command/rng — next()", () => {
  it("returns float in [0, 1)", () => {
    const rng = createRng(1234);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});