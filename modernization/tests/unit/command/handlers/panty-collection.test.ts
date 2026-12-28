import { describe, expect, it } from "vitest";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { comf401HandlerEntry } from "../../../../runtime/command/handlers/panty-collection.js";
import { comf430HandlerEntry } from "../../../../runtime/command/handlers/panty-change.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { charaStatsToSlotState } from "../../../../runtime/state/load-chara.js";
import { CFLAG_ID, EQUIP_SLOT } from "../../../../runtime/state/settlement.js";
import {
  addPantsTemp,
  getCollectionCount,
  getPantsTemp,
} from "../../../../runtime/state/panty-collection.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function context(state: ReturnType<typeof buildEmptyGameState>, commandNo: number, promptAnswer?: CommandContext["promptAnswer"]): CommandContext {
  return { state, actor: 0, target: 0, commandNo, rng, now: () => 0, promptAnswer };
}

function withTransit() {
  const state = buildEmptyGameState();
  state.homeLocation = "home";
  state.master.location = "home";
  state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
  const slotState = charaStatsToSlotState({
    id: 1,
    name: "target",
    callName: "target",
    BASE: {},
    ABL: {},
    TALENT: {},
    CFLAG: {},
    EXP: {},
  });
  state.charas[1] = { charaNum: 1, callName: "target", location: "home", state: slotState };
  addPantsTemp(state, 1, 5);
  return state;
}

describe("COMF401 / COMF430 panty collection commands", () => {
  it("COMF401 moves carried panties into permanent storage at home", () => {
    const state = withTransit();
    const result = comf401HandlerEntry.handler(context(state, 401));

    expect(result.outcome).toBe("ok");
    expect(getCollectionCount(result.state, 1, 5)).toBe(1);
    expect(getPantsTemp(result.state, 1, 5)).toBe(0);
    expect(result.state.flagStore[700]).toBe(1);
    expect(state.pantsTemp?.[1]?.[5]).toBe(1);
  });

  it("COMF430 equips one carried panty and advances ordinary time", () => {
    const state = withTransit();
    state.master.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 2;
    const result = comf430HandlerEntry.handler(context(
      state,
      430,
      { kind: "pick_one", value: 105 },
    ));

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(5);
    expect(result.state.master.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(0);
    expect(getPantsTemp(result.state, 1, 5)).toBe(0);
    expect(result.state.time.tickValue).toBe(state.time.tickValue + 3);
    expect(state.master.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(2);
  });

  it("both commands expose complete gate metadata instead of the old disabled stub", () => {
    expect(comf401HandlerEntry.gateStatus).toBe("complete");
    expect(comf430HandlerEntry.gateStatus).toBe("complete");
  });
});
