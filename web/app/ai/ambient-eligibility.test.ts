// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { enterHMode } from "../../../modernization/runtime/command/h-mode.js";
import { CFLAG_ID, FLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildInitialState } from "../state/game-state-store.js";
import { ambientEligibleCandidates } from "./ambient-eligibility.js";

describe("ambient eligibility forbidden states", () => {
  function stateWithOnePresent() {
    const state = buildInitialState(1);
    state.charas[1]!.location = state.master.location;
    for (const slot of Object.values(state.charas)) {
      if (slot.charaNum !== 1) slot.location = "别处";
    }
    return state;
  }

  it("requires an enabled, present, awake, non-weakened character", () => {
    const state = stateWithOnePresent();
    expect(ambientEligibleCandidates(state, () => true).map((entry) => entry.participantId)).toEqual([1]);
    expect(ambientEligibleCandidates(state, () => false)).toEqual([]);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(ambientEligibleCandidates(state, () => true)).toEqual([]);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.衰弱] = 1;
    expect(ambientEligibleCandidates(state, () => true)).toEqual([]);
    state.charas[1]!.state.CFLAG[CFLAG_ID.衰弱] = 0;
    state.charas[1]!.location = "别处";
    expect(ambientEligibleCandidates(state, () => true)).toEqual([]);
  });

  it("excludes time stop while keeping H/training participants eligible", () => {
    const timeStop = stateWithOnePresent();
    timeStop.flagStore[FLAG_ID.時間停止] = 1;
    expect(ambientEligibleCandidates(timeStop, () => true)).toEqual([]);

    const hMode = stateWithOnePresent();
    enterHMode(hMode, 1);
    expect(ambientEligibleCandidates(hMode, () => true).map((entry) => entry.participantId)).toEqual([1]);
  });
});
