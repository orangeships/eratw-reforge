import { describe, expect, it } from "vitest";
import { applyMasterConsumable } from "../../../../runtime/command/handlers/item-use.js";
import { finishPlayerSleep } from "../../../../runtime/command/handlers/sleep.js";
import { itemCount, ITEM_ID } from "../../../../runtime/state/items.js";
import { shopBuy } from "../../../../runtime/state/shop.js";
import { BASE_ID, CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { mapCanMove } from "../../../../runtime/world/map-can-move.js";
import { roomBarrierActive } from "../../../../runtime/world/room-furnishings.js";
import { setSlotLocation } from "../../../../runtime/world/room-id-location.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

function atHome() {
  const state = buildSeededGameState();
  state.homeLocation = state.master.homeLocation = "神社:居間";
  setSlotLocation(state.master, state.homeLocation);
  state.money = 100_000;
  return state;
}

describe("home furnishing item loops", () => {
  it("consumes an instant barrier only in the player's own room and blocks outsider movement until the daily reset", () => {
    const state = atHome();
    const outsider = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    const resident = { charaNum: 2, location: "神社:境内", homeLocation: state.homeLocation, state: emptyCharaSlotState() };
    state.charas = { 1: outsider, 2: resident };
    expect(shopBuy(state, ITEM_ID.即時結界, 2)).toMatchObject({ ok: true, total: 20000 });
    expect(mapCanMove(state, state.master.location, outsider).can).toBe(true);
    setSlotLocation(state.master, "神社:境内");
    expect(applyMasterConsumable(state, ITEM_ID.即時結界).ok).toBe(false);
    expect(itemCount(state, ITEM_ID.即時結界)).toBe(2);
    setSlotLocation(state.master, state.homeLocation!);
    expect(applyMasterConsumable(state, ITEM_ID.即時結界).ok).toBe(true);
    expect(roomBarrierActive(state)).toBe(true);
    expect(itemCount(state, ITEM_ID.即時結界)).toBe(1);
    expect(mapCanMove(state, state.master.location, outsider).can).toBe(false);
    expect(mapCanMove(state, state.master.location, resident).can).toBe(true);
    expect(applyMasterConsumable(state, ITEM_ID.即時結界).ok).toBe(false);
    expect(itemCount(state, ITEM_ID.即時結界)).toBe(1);
    setSlotLocation(state.master, "神社:境内");
    expect(roomBarrierActive(state)).toBe(false);
    setSlotLocation(state.master, state.homeLocation!);
    expect(roomBarrierActive(state)).toBe(true);
    runDayEnd(state);
    expect(roomBarrierActive(state)).toBe(false);
    expect(mapCanMove(state, state.master.location, outsider).can).toBe(true);
  });

  it("purchases reusable soundproofing and grants its comfort bonus only during ordinary sleep at home", () => {
    const sleep = (owned: boolean, away = false) => {
      const state = atHome();
      if (owned) expect(shopBuy(state, ITEM_ID.防音墙, 1)).toMatchObject({ ok: true, total: 9999 });
      if (away) setSlotLocation(state.master, "神社:境内");
      state.time.tickValue = 1200;
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
      state.master.state.BASE[BASE_ID.体力] = 100;
      state.master.state.MAXBASE[BASE_ID.体力] = 2000;
      state.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 480, forced: false };
      const events = finishPlayerSleep(state, () => 0);
      return { state, events };
    };
    const ordinary = sleep(false);
    const soundproofed = sleep(true);
    expect(soundproofed.state.master.state.BASE[BASE_ID.体力]).toBeGreaterThan(ordinary.state.master.state.BASE[BASE_ID.体力]!);
    expect(soundproofed.events.some(e => e.kind === "NARRATION" && e.text.includes("防音墙"))).toBe(true);
    expect(itemCount(soundproofed.state, ITEM_ID.防音墙)).toBe(1);
    expect(sleep(true, true).events.some(e => e.kind === "NARRATION" && e.text.includes("防音墙"))).toBe(false);
  });
});
