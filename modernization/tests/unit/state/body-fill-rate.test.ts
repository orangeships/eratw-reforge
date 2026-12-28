import { describe, expect, it } from "vitest";
import { bodyFillRate } from "../../../runtime/state/body-fill-rate.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { EX_ID, TALENT_ID } from "../../../runtime/state/settlement.js";

describe("bodyFillRate", () => {
  it("uses current residue by default and truncates the source formula", () => {
    const state = emptyCharaSlotState();
    state.EX[EX_ID.精液残量] = 1200;
    expect(bodyFillRate(state, 1)).toBe(100);
  });

  it("uses accumulated EX slots only when requested", () => {
    const state = emptyCharaSlotState();
    state.EX[EX_ID.精液残量] = 1200;
    state.EX[EX_ID.膣内精液] = 2400;
    expect(bodyFillRate(state, 1, false)).toBe(100);
    expect(bodyFillRate(state, 1, true)).toBe(150);
  });

  it("applies body-size and part-specific capacities", () => {
    const state = emptyCharaSlotState();
    state.TALENT[TALENT_ID.体型] = -5;
    state.EX[EX_ID.精液残量] = 600;
    state.EX[EX_ID.アナル精液残量] = 600;
    state.EX[EX_ID.子宮内精液] = 300;
    expect(bodyFillRate(state, 1)).toBe(150);
    expect(bodyFillRate(state, 3)).toBe(150);
    expect(bodyFillRate(state, 4)).toBe(150);
  });

  it("fails closed for an undefined body-size capacity", () => {
    const state = emptyCharaSlotState();
    state.TALENT[TALENT_ID.体型] = -6;
    expect(bodyFillRate(state, 1)).toBeNull();
  });
});
