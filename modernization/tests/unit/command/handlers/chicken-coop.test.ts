import { describe, expect, it } from "vitest";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { chickenCoop499HandlerEntry as coop } from "../../../../runtime/command/handlers/chicken-coop-499.js";
import { comf448HandlerEntry as hunt } from "../../../../runtime/command/handlers/bug-catching.js";
import { compoundingHandlerEntry } from "../../../../runtime/command/handlers/compounding.js";
import { COOP_FEEDS, COOP_SPECIES, buyCoopChicken, cleanChickenCoop, progressChickenCoop, raiseHuntedAnimal, readChickenCoop } from "../../../../runtime/state/chicken-coop.js";
import { ABL_ID, BASE_ID, EXP_ID, FLAG_ID, TALENT_ID, advanceTimeTicks } from "../../../../runtime/state/settlement.js";
import { itemCount, addItem } from "../../../../runtime/state/items.js";
import { placeHuntingTrap } from "../../../../runtime/state/hunting.js";
import { ensureWeatherState } from "../../../../runtime/state/weather-state.js";
import { migrateGameState, GAME_STATE_SCHEMA_VERSION } from "../../../../runtime/state/game-state-migration.js";
import { liveAvailableCommands } from "../../../../runtime/intent/apply-intent.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const zeroRng = { int: () => 0, next: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function seed() {
  const state = buildEmptyGameState();
  state.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 };
  state.master.location = "神社:庭";
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.BASE[BASE_ID.TSP] = 900;
  state.money = 10000;
  state.items = { 83: 2, 132: 1 };
  const weather = ensureWeatherState(state);
  weather.gensokyoWeatherSystem.fill(1);
  weather.gensokyoWindVeSystem.fill(0);
  return state;
}

function ctx(state = seed(), values: (string | number)[] = [], commandNo = 499): CommandContext {
  return { state, actor: 0, target: 0, commandNo, rng: zeroRng, now: () => 0, promptAnswer: { kind: "pick_sequence", values } };
}

describe("COM499 chicken coop", () => {
  it("uses all 8 authored species and 35 feed items through the public garden command", () => {
    const state = seed();
    expect(COOP_SPECIES).toHaveLength(8);
    expect(COOP_FEEDS).toHaveLength(35);
    expect(liveAvailableCommands(state, 0).find(action => action.commandNo === 499)?.usable).toBe(true);
    expect(coop.prompt!(ctx(state))?.options.filter(option => String(option.id).startsWith("cage:"))).toHaveLength(3);
    expect(coop.prompt!(ctx(state, ["cage:0"]))?.options[0]?.id).toBe("buy");
    expect(state.chickenCoop).toBeUndefined();
  });

  it("buys a chicken into a specific empty cage, pays once and settles 60 minutes", () => {
    const state = seed();
    const result = coop.handler(ctx(state, ["cage:1", "buy"]));
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(5000);
    expect(result.state.time.tickValue).toBe(660);
    expect(result.state.chickenCoop?.cages).toEqual([null, { critterId: 50, affection: 0, daysToEgg: 3, eggs: 0 }, null]);
    expect(state.chickenCoop).toBeUndefined();
    expect(state.money).toBe(10000);
    expect(coop.handler(ctx(result.state, ["cage:1", "buy"])).outcome).toBe("blocked");
  });

  it("requires complete, enabled and current picker answers; keeps an uncommitted state intact", () => {
    const state = seed();
    for (const choices of [["cage:1"], ["cage:4", "buy"], ["feed", "feed:132"], ["collect"], ["clean"], ["cage:0", "buy", "extra"]]) {
      const result = coop.handler(ctx(state, choices));
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(state);
    }
    state.money = 4999;
    expect(coop.handler(ctx(state, ["cage:0", "buy"])).state).toEqual(state);
    state.master.location = "神社:境内";
    expect(coop.handler(ctx(state, ["feed", "feed:83"])).outcome).toBe("blocked");
  });

  it("feeds exactly one item, accelerates egg production and increases preference-weighted affection", () => {
    const state = seed();
    buyCoopChicken(state, 0);
    const fed = coop.handler(ctx(state, ["feed", "feed:83"]));
    expect(fed.outcome).toBe("ok");
    expect(itemCount(fed.state, 83)).toBe(1);
    expect(fed.state.time.tickValue).toBe(620);
    expect(fed.state.chickenCoop?.feedItemId).toBe(83);
    expect(coop.handler(ctx(fed.state, ["feed", "feed:83"])).outcome).toBe("blocked");
    fed.state.time.dayIndex = 1;
    progressChickenCoop(fed.state, zeroRng);
    expect(fed.state.chickenCoop?.cages[0]).toEqual({ critterId: 50, eggs: 1, daysToEgg: 3, affection: 9 });
    expect(fed.state.chickenCoop?.dung).toBe(1);
    expect(fed.state.chickenCoop?.feedItemId).toBeUndefined();
    progressChickenCoop(fed.state, zeroRng);
    expect(fed.state.chickenCoop?.cages[0]?.eggs).toBe(1);
  });

  it("produces both kinds of eggs, caps stock at five and collects them without double collection", () => {
    const state = seed();
    raiseHuntedAnimal(state, 50);
    raiseHuntedAnimal(state, 20);
    state.chickenCoop!.cages[0]!.eggs = 4;
    state.chickenCoop!.cages[0]!.daysToEgg = 1;
    state.chickenCoop!.cages[1]!.eggs = 5;
    state.chickenCoop!.cages[1]!.daysToEgg = 1;
    state.time.dayIndex = 1;
    progressChickenCoop(state, zeroRng);
    expect(state.chickenCoop!.cages[0]!.eggs).toBe(5);
    expect(state.chickenCoop!.cages[1]!.eggs).toBe(5);
    const result = coop.handler(ctx(state, ["collect"]));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 711)).toBe(5);
    expect(itemCount(result.state, 712)).toBe(5);
    expect(result.state.chickenCoop!.cages[0]!.eggs).toBe(0);
    expect(result.state.chickenCoop!.cages[1]!.eggs).toBe(0);
    expect(coop.handler(ctx(result.state, ["collect"])).outcome).toBe("blocked");
  });

  it("progresses through the normal clock and reuses manure as a real fertilizer ingredient", () => {
    const state = seed();
    buyCoopChicken(state, 0);
    state.chickenCoop!.cages[0]!.daysToEgg = 1;
    state.time.tickValue = 1439;
    state.time.hourOfDay = 23;
    advanceTimeTicks(state, 2);
    expect(state.chickenCoop!.lastProgressDay).toBe(1);
    expect(state.chickenCoop!.cages[0]!.eggs).toBe(1);
    expect(state.chickenCoop!.dung).toBe(1);
    const cleaned = coop.handler(ctx(state, ["clean"]));
    expect(cleaned.outcome).toBe("ok");
    expect(cleaned.state.chickenCoop!.dung).toBe(0);
    expect(cleaned.state.master.state.EXP[EXP_ID.清掃経験]).toBe(1);
    expect(itemCount(cleaned.state, 636)).toBe(1);
    cleaned.state.homeLocation = cleaned.state.master.location;
    cleaned.state.master.state.TALENT[TALENT_ID.調合Lv] = 1;
    addItem(cleaned.state, 29, 1);
    addItem(cleaned.state, 631, 1);
    const fertilizer = compoundingHandlerEntry.handler(ctx(cleaned.state, [191, 1911, 1, "commit"], 446));
    expect(fertilizer.outcome).toBe("ok");
    expect(itemCount(fertilizer.state, 636)).toBe(0);
    expect(itemCount(fertilizer.state, 191)).toBe(1);
  });

  it("preserves all five dung tiers, cleaning cost and affection; time stop spends TSP", () => {
    for (const [dung, eggs, cost] of [[1, 1, 10], [7, 2, 20], [11, 3, 40], [15, 4, 50], [19, 5, 60]] as const) {
      const state = seed();
      buyCoopChicken(state, 0);
      state.chickenCoop!.dung = dung;
      expect(cleanChickenCoop(state)?.minutes).toBe(cost);
      expect(itemCount(state, 636)).toBe(eggs);
      expect(state.chickenCoop!.cages[0]!.affection).toBe(1);
      expect(state.chickenCoop!.dung).toBe(0);
    }
    const state = seed();
    state.flagStore[FLAG_ID.時間停止] = 1;
    const result = coop.handler(ctx(state, ["cage:0", "buy"]));
    expect(result.state.time.tickValue).toBe(600);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(720);
  });

  it("raises a captured eligible animal and preserves prior eggs when replacing a full cage", () => {
    const state = seed();
    state.master.location = "魔法之森:菌菇群生地";
    state.master.state.ABL[ABL_ID.教養] = 5;
    const trap = placeHuntingTrap(state, 132, 5)!;
    trap.caughtId = 20;
    trap.caughtDay = 0;
    expect(hunt.prompt!(ctx(state, [], 448))?.options.some(option => option.id === "raise")).toBe(true);
    const raised = hunt.handler(ctx(state, ["raise"], 448));
    expect(raised.outcome).toBe("ok");
    expect(raised.state.chickenCoop?.cages[0]?.critterId).toBe(20);
    expect(itemCount(raised.state, 132)).toBe(1);
    expect(raised.state.huntingCaptures?.[20]).toBe(1);
    expect(itemCount(raised.state, 702)).toBe(0);
    // Full coop: a stale incomplete raise cannot discard the captured animal.
    raiseHuntedAnimal(state, 50);
    raiseHuntedAnimal(state, 51);
    raiseHuntedAnimal(state, 52);
    state.chickenCoop!.cages[1]!.eggs = 2;
    state.chickenCoop!.cages[1]!.affection = 9;
    expect(hunt.prompt!(ctx(state, ["raise"], 448))?.options.some(option => option.id === "replace:1")).toBe(true);
    expect(hunt.handler(ctx(state, ["raise"], 448)).state).toEqual(state);
    const replaced = hunt.handler(ctx(state, ["raise", "replace:1"], 448));
    expect(replaced.state.chickenCoop!.cages[1]).toEqual({ critterId: 20, eggs: 0, affection: 0, daysToEgg: 5 });
    expect(itemCount(replaced.state, 711)).toBe(2);
    expect(itemCount(replaced.state, 712)).toBe(0);
  });

  it("releases animals or takes their base meat and remaining eggs with the source time cost", () => {
    const state = seed();
    raiseHuntedAnimal(state, 50);
    raiseHuntedAnimal(state, 20);
    state.chickenCoop!.cages[0]!.eggs = 2;
    state.chickenCoop!.cages[1]!.eggs = 3;
    const harvested = coop.handler(ctx(state, ["cage:0", "harvest"]));
    expect(harvested.state.time.tickValue).toBe(660);
    expect(harvested.state.chickenCoop!.cages[0]).toBeNull();
    expect(itemCount(harvested.state, 703)).toBe(2);
    expect(itemCount(harvested.state, 711)).toBe(2);
    const released = coop.handler(ctx(harvested.state, ["cage:1", "release"]));
    expect(released.state.time.tickValue).toBe(670);
    expect(released.state.chickenCoop!.cages[1]).toBeNull();
    expect(itemCount(released.state, 712)).toBe(3);
  });

  it("retains captive animals and feed in current saves, filters malformed records and initializes legacy saves lazily", () => {
    const state = seed();
    raiseHuntedAnimal(state, 24);
    state.chickenCoop!.feedItemId = 83;
    state.chickenCoop!.dung = 12;
    state.chickenCoop!.cages[0]!.eggs = 4;
    state.schemaVersion = GAME_STATE_SCHEMA_VERSION;
    expect(migrateGameState(state, seed()).state.chickenCoop).toEqual(state.chickenCoop);
    state.chickenCoop!.cages[1] = { critterId: 999, eggs: 999, affection: 0, daysToEgg: 0 };
    state.chickenCoop!.feedItemId = 999;
    const repaired = migrateGameState(state, seed()).state.chickenCoop!;
    expect(repaired.cages[1]).toBeNull();
    expect(repaired.feedItemId).toBeUndefined();
    const old = seed();
    old.schemaVersion = 50;
    const migrated = migrateGameState(old, seed()).state;
    expect(migrated.chickenCoop).toBeUndefined();
    expect(readChickenCoop(migrated).cages).toEqual([null, null, null]);
  });
});
