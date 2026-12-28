import { describe, expect, it } from "vitest";
import { materialPurchaseHandlerEntry as entry, materialSellerSpot, materialSellersForItem } from "../../../../runtime/command/handlers/material-purchase.js";
import { liveAvailableCommands } from "../../../../runtime/intent/apply-intent.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { CFLAG_ID, EXP_ID, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { itemCount } from "../../../../runtime/state/items.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { gatheringItemsForSpot } from "../../../../runtime/state/gathering.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/types.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };

function seed(level = 5) {
  const state = buildEmptyGameState();
  state.master.location = "神社:居間";
  state.money = 5000;
  state.time.season = 1;
  const seller = emptyCharaSlotState();
  seller.CFLAG[CFLAG_ID.素材販売] = 63;
  seller.TALENT[TALENT_ID.採集Lv] = level;
  state.charas[11] = { charaNum: 11, callName: "魔理沙", location: state.master.location, state: seller };
  return state;
}

function context(state = seed(), answer = "buy"): CommandContext {
  return { state, actor: 0, target: 11, commandNo: 365, rng, now: () => 0, promptAnswer: pickOneAnswer(answer) };
}

describe("COM365 material purchases", () => {
  it("shows the actual command for a nearby CSV seller", () => {
    const state = seed();
    expect(materialSellerSpot(state, 11)).toBe(63);
    expect(liveAvailableCommands(state, 11).find(command => command.commandNo === 365)?.usable).toBe(true);
    const item = gatheringItemsForSpot(63)[0]!;
    expect(materialSellersForItem(state, item.id)).toEqual(["魔理沙"]);
    delete state.charas[11]!.state.CFLAG[CFLAG_ID.素材販売];
    expect(materialSellerSpot(state, 11)).toBe(63);
    state.charas[11]!.state.CFLAG[CFLAG_ID.素材販売] = 0;
    expect(entry.execCheck!(context(state)).ok).toBe(false);
  });

  it("draws three results from the seller's authored pool, pays once and advances five minutes", () => {
    const state = seed();
    const result = entry.handler(context(state));
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(2000);
    const granted = Object.entries(result.state.items ?? {}).filter(([, count]) => count > 0);
    expect(granted.reduce((sum, [, count]) => sum + count, 0)).toBe(3);
    expect(granted.every(([id]) => gatheringItemsForSpot(63).some(item => item.id === Number(id)))).toBe(true);
    expect(result.state.charas[11]!.state.EXP[EXP_ID.採集経験]).toBe(3);
    expect(result.state.time.tickValue).toBe(5);
    expect(result.state.charas[11]!.state.TCVAR[TCVAR_ID.素材購入済み]).toBe(1);
    expect(entry.execCheck!(context(result.state)).ok).toBe(false);
    expect(state.money).toBe(5000);
    expect(state.items).toBeUndefined();
    runDayEnd(result.state);
    expect(entry.execCheck!(context(result.state)).ok).toBe(true);
  });

  it("does not charge for failed draws but grants daily gathering experience", () => {
    const state = seed(0);
    const result = entry.handler(context(state));
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(5000);
    expect(result.state.charas[11]!.state.TCVAR[TCVAR_ID.素材購入済み]).toBe(1);
    expect(result.state.charas[11]!.state.EXP[EXP_ID.採集経験]).toBe(10);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
  });

  it("refuses remote, sleeping, duplicate, forged and unaffordable attempts", () => {
    const state = seed();
    state.charas[11]!.location = "神社:境内";
    expect(entry.handler(context(state)).outcome).toBe("blocked");
    state.charas[11]!.location = state.master.location;
    state.charas[11]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(entry.handler(context(state)).outcome).toBe("blocked");
    delete state.charas[11]!.state.CFLAG[CFLAG_ID.睡眠];
    state.money = 2999;
    expect(entry.handler(context(state)).state).toEqual(state);
    state.money = 5000;
    expect(entry.handler(context(state, "forged")).state).toEqual(state);
    expect(entry.handler(context(state, "cancel")).state).toEqual(state);
  });

  it("respects material inventory caps and preserves the purchase money on an entirely full pool", () => {
    const state = seed();
    state.items = Object.fromEntries(gatheringItemsForSpot(63).map(item => [item.id, 999]));
    const result = entry.handler(context(state));
    expect(result.state.money).toBe(5000);
    expect(Object.keys(state.items).every(id => itemCount(result.state, Number(id)) === 999)).toBe(true);
  });
});
