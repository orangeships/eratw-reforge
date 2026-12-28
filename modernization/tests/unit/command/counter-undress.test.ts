import { describe, expect, it } from "vitest";
import { counterActionById } from "../../../runtime/command/counter/counter-actions.js";
import {
  applyCounterUndressLate,
  counterUndressPrelude,
} from "../../../runtime/command/counter/counter-undress.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { recomputeExposure } from "../../../runtime/state/clothing-write.js";
import { EQUIP_SLOT, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function stateWithTarget() {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "神社",
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("COUNTER DATUI intent and late clothing commit", () => {
  it("renders the pre-change garment, strips the master, and clears the intent", () => {
    const state = stateWithTarget();
    state.master.state.EQUIP[EQUIP_SLOT.上身衣服１] = 1;
    recomputeExposure(state.master);

    const action = counterActionById(59)!;
    action.apply(state, 1);

    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.脱衣主角上半身]).toBe(1);
    expect(state.master.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(1);
    expect(counterUndressPrelude(state, 1, 59, {
      targetName: "灵梦",
      masterName: "主人公",
    })[0]).toContain("灵梦解开了主人公的");

    const settled = applyCounterUndressLate(state, 1, 59);
    expect(settled.master.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(0);
    expect(settled.master.state.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBe(0);
    expect(settled.charas[1]!.state.TCVAR[TCVAR_ID.脱衣主角上半身]).toBe(0);
  });

  it("keeps DATUI_BOTTOM_T from stripping the target after a counter pose is set", () => {
    const state = stateWithTarget();
    state.master.state.EQUIP[EQUIP_SLOT.下半身内衣１] = 1;
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣１] = 1;
    recomputeExposure(state.master);
    recomputeExposure(state.charas[1]!);

    counterActionById(85)!.apply(state, 1);

    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.体位]).toBe(3);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.脱衣主角下半身]).toBe(1);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.脱衣目标下半身] ?? 0).toBe(0);
    const settled = applyCounterUndressLate(state, 1, 85);
    expect(settled.master.state.EQUIP[EQUIP_SLOT.下半身内衣１]).toBe(0);
    expect(settled.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣１]).toBe(1);
  });
});
