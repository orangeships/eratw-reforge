import { describe, expect, it } from "vitest";
import {
  INSECT_FORAGING_REGIONS,
  insectForagingFee,
  settleInsectForagingMorning,
  startInsectForaging,
} from "../../../runtime/state/insect-foraging.js";
import { addItem, itemCount } from "../../../runtime/state/items.js";
import { CFLAG_ID, MARK_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import type { GameState } from "../../../runtime/state/game-state.js";

const successRng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(items: readonly T[]) => items[0]!,
};

const failureRng = {
  next: () => 0.99,
  int: () => 99,
  pick: <T>(items: readonly T[]) => items[items.length - 1]!,
};

function withWriggle(): GameState {
  const state = buildSeededGameState();
  state.charas[27] = {
    charaNum: 27,
    callName: "莉格露",
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("Wriggle insect-foraging service", () => {
  it("charges the deterministic fee and settles a next-morning collection", () => {
    const state = withWriggle();
    expect(INSECT_FORAGING_REGIONS).not.toContain(2);
    expect(insectForagingFee(state)).toBe(15000);
    expect(startInsectForaging(state, 0, insectForagingFee(state))).toMatchObject({
      region: 0,
      startedDay: 0,
      nextCollectionDay: 1,
    });

    state.time.dayIndex = 1;
    const events = settleInsectForagingMorning(state, successRng, () => 7);

    expect(events.map((event) => event.kind)).toEqual(["NARRATION"]);
    expect(state.insectForaging?.lastCollection).toMatchObject({
      day: 1,
      itemId: 600,
      quantity: 1,
      failed: false,
    });
    expect(itemCount(state, 600)).toBe(1);
    expect(state.insectForaging?.nextCollectionDay).toBe(2);
  });

  it("refunds 1000 yen when the next-morning draw fails", () => {
    const state = withWriggle();
    state.money = 0;
    startInsectForaging(state, 0, 15000);
    state.time.dayIndex = 1;

    settleInsectForagingMorning(state, failureRng, () => 7);

    expect(state.money).toBe(1000);
    expect(state.insectForaging?.lastCollection).toEqual({
      day: 1,
      quantity: 0,
      failed: true,
    });
  });

  it("uses lover, rebellion, and fallen relationship pricing", () => {
    const state = withWriggle();
    state.charas[27]!.state.TALENT[TALENT_ID.恋人] = 1;
    expect(insectForagingFee(state)).toBe(0);
    state.charas[27]!.state.TALENT[TALENT_ID.恋人] = 0;
    state.charas[27]!.state.MARK[MARK_ID.反発刻印] = 2;
    expect(insectForagingFee(state)).toBe(45000);
    state.charas[27]!.state.MARK[MARK_ID.反発刻印] = 0;
    state.charas[27]!.state.TALENT[TALENT_ID.恋慕] = -1;
    expect(insectForagingFee(state)).toBe(7500);
  });

  it("expires a contract without inventing a collection result", () => {
    const state = withWriggle();
    startInsectForaging(state, 0, 15000);
    state.insectForaging!.expiresDay = 1;
    state.time.dayIndex = 2;
    addItem(state, 600, 1);

    const events = settleInsectForagingMorning(state, successRng, () => 7);

    expect(state.insectForaging).toBeUndefined();
    expect(itemCount(state, 600)).toBe(1);
    expect(events[0]).toMatchObject({ kind: "NARRATION", timestamp: 7 });
  });

  it("rejects the village as an insect-foraging region", () => {
    const state = withWriggle();
    expect(startInsectForaging(state, 2, 15000)).toBeNull();
    expect(state.insectForaging).toBeUndefined();
    expect(state.charas[27]!.state.CFLAG[CFLAG_ID.行动]).toBeUndefined();
  });
});
