/**
 * palam-level pure functions — sample for local-model batch 04.
 */
import { describe, it, expect } from "vitest";
import { PALAMLV, getPalamLv, palamLvBar } from "../../../runtime/state/palam-level.js";
import { PALAMLV as RUNTIME_PALAMLV, palamLv } from "../../../runtime/state/settlement.js";

describe("getPalamLv", () => {
  it("returns 0 below the first rung", () => {
    expect(getPalamLv(0)).toBe(0);
    expect(getPalamLv(99)).toBe(0);
  });
  it("returns the rung index at/above each threshold", () => {
    expect(getPalamLv(100)).toBe(1);
    expect(getPalamLv(499)).toBe(1);
    expect(getPalamLv(500)).toBe(2);
    expect(getPalamLv(400000)).toBe(10);
  });
  it("clamps to rungs", () => {
    expect(getPalamLv(999999)).toBe(10);
    expect(getPalamLv(999999, 5)).toBe(5);
  });
  it("shares the runtime threshold table and orgasm threshold", () => {
    expect(PALAMLV).toBe(RUNTIME_PALAMLV);
    expect(getPalamLv(palamLv(4) - 1)).toBe(3);
    expect(getPalamLv(palamLv(4))).toBe(4);
  });
});

describe("palamLvBar", () => {
  it("level 0 at value 0", () => {
    expect(palamLvBar(0)).toEqual({ level: 0, value: 0, fill01: 0 });
  });
  it("level 1, zero fill at the first threshold", () => {
    expect(palamLvBar(100)).toEqual({ level: 1, value: 100, fill01: 0 });
  });
  it("half fill midway between rung 1 and 2", () => {
    expect(palamLvBar(300).level).toBe(1);
    expect(palamLvBar(300).fill01).toBeCloseTo(0.5);
  });
  it("full fill at the top rung", () => {
    expect(palamLvBar(400000)).toEqual({ level: 10, value: 400000, fill01: 1 });
  });
});
