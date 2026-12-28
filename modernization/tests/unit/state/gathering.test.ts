/**
 * The live upstream COM445 jumps into QOL_Gathering_Drawing. These tests
 * exercise its source-derived spot and season pools, weighted rolls and QTY.
 */
import { describe, expect, it } from "vitest";
import {
  GATHERING_ITEMS,
  GATHERING_SPOT_1_ITEMS,
  gatherDraw,
  gatheringDifficulty,
  gatheringItemInSeason,
  gatheringItemsForSpot,
  gatheringLandBenefit,
  gatheringLocations,
  gatheringPower,
  gatheringSourcesForItem,
  gatheringSpot,
  type GatherRng,
} from "../../../runtime/state/gathering.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { RAW_GATHERING_PRODUCTS } from "../../../runtime/state/gathering-data.generated.js";
import { defaultWeatherState } from "../../../runtime/state/weather-state.js";

const zeroRng: GatherRng = { int: () => 0 };

function seqRng(values: number[]): GatherRng {
  let i = 0;
  return {
    int: (max) => {
      const value = values[i++] ?? 0;
      expect(value).toBeLessThan(max);
      return value;
    },
  };
}

function seedState(lv: number, kyo: number, location = "神社:鎮守之森") {
  const state = buildEmptyGameState();
  state.master.location = location;
  state.time.season = 1;
  state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 500;
  state.master.state.TALENT[TALENT_ID.採集Lv] = lv;
  state.master.state.ABL[ABL_ID.教養] = kyo;
  return state;
}

function capExcept(state: ReturnType<typeof seedState>, ids: number[]) {
  state.items = Object.fromEntries(GATHERING_ITEMS.filter((item) => !ids.includes(item.id)).map((item) => [item.id, 999]));
}

describe("source-derived gathering locations and materials", () => {
  it("imports all 31 product tables and their 48 named materials", () => {
    expect(Object.keys(RAW_GATHERING_PRODUCTS)).toHaveLength(31);
    expect(GATHERING_ITEMS).toHaveLength(48);
    expect(GATHERING_SPOT_1_ITEMS).toHaveLength(17);
    expect(gatheringItemsForSpot(1).map((item) => item.id)).not.toContain(629);
    expect(gatheringItemsForSpot(2).map((item) => item.id)).toContain(629);
    expect(gatheringItemsForSpot(16).map((item) => item.id)).toContain(653);
    expect(gatheringLocations().length).toBeGreaterThan(20);
    expect(gatheringSourcesForItem(629)).toContain("神社:大广场");
  });

  it("resolves canonical and submap rooms across regions", () => {
    expect(gatheringSpot("鎮守之森")).toBe(1);
    expect(gatheringSpot("妖精的大樹")).toBe(1);
    expect(gatheringSpot("神社:鎮守之森")).toBe(1);
    expect(gatheringSpot("霧之湖")).toBe(31);
    expect(gatheringSpot("霧之湖:湖畔")).toBe(31);
    expect(gatheringSpot("迷途竹林:斜角的竹林")).toBe(2);
    expect(gatheringSpot("神社:大广场")).toBe(16);
    expect(gatheringSpot("神社:居間")).toBe(0);
  });
});

describe("season and difficulty", () => {
  it("enforces both the normal season and DAILY_EV24 override", () => {
    const state = seedState(5, 3, "斜角的竹林");
    capExcept(state, [629]);
    expect(gatherDraw(state, zeroRng).id).toBe(629);
    state.time.season = 2;
    expect(gatherDraw(state, zeroRng).id).toBe(0);
    state.gatheringSeason = 1;
    expect(gatherDraw(state, zeroRng).id).toBe(629);
  });

  it("requires autumn with maximum cold air strength for moldy grapes", () => {
    const state = seedState(5, 3);
    state.time.season = 3;
    state.weather = defaultWeatherState();
    expect(gatheringItemInSeason(state, 1, 666)).toBe(false);
    state.weather.powerColdAir = 5;
    expect(gatheringItemInSeason(state, 1, 666)).toBe(true);
  });

  it("allows the special winter pools while keeping ordinary seasonal restrictions", () => {
    const state = seedState(5, 3);
    state.time.season = 4;
    expect(gatheringItemInSeason(state, 63, 603)).toBe(true);
    expect(gatheringItemInSeason(state, 1, 603)).toBe(false);
    expect(gatheringItemInSeason(state, 1, 600)).toBe(true);
  });

  it("uses equipment and the daily fortune separately", () => {
    const state = seedState(3, 4);
    expect(gatheringPower(state)).toBe(60);
    expect(gatheringLandBenefit(state)).toBe(0);
    state.items = { 108: 1, 402: 1 };
    state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
    expect(gatheringPower(state)).toBe(70);
    expect(gatheringLandBenefit(state)).toBe(10);
  });

  it("rejects every item below its actual difficulty", () => {
    const state = seedState(0, 0);
    expect(gatherDraw(state, zeroRng)).toEqual({ id: 0, qty: 0, name: "" });
    const root = GATHERING_SPOT_1_ITEMS.find((item) => item.id === 619)!;
    expect(gatheringDifficulty(state, root)).toBe(63);
    capExcept(state, [619]);
    state.master.state.TALENT[TALENT_ID.採集Lv] = 5;
    expect(gatherDraw(state, zeroRng).id).toBe(0);
    state.master.state.ABL[ABL_ID.教養] = 1;
    expect(gatherDraw(state, zeroRng).id).toBe(619);
  });
});

describe("weighted gathering", () => {
  it("always grants at least one item and skips capped inventory", () => {
    const state = seedState(2, 2);
    expect(gatherDraw(state, zeroRng)).toMatchObject({ id: 600, qty: 1 });
    state.items = { 600: 999 };
    expect(gatherDraw(state, zeroRng)).toMatchObject({ id: 601, qty: 1 });
  });

  it("uses the original total power and level-zero quantity formula", () => {
    const state = seedState(2, 2); // power 40, totalPower 2600, 1 roll
    // floor(sqrt(40)) + floor(2600 / 800) = 9.
    const result = gatherDraw(state, seqRng([0, 8]));
    expect(result).toMatchObject({ id: 600, qty: 9 });
  });

  it("uses the level-two quantity divisor for price-2000 resin", () => {
    const state = seedState(5, 0); // power 60, totalPower 4600.
    capExcept(state, [622]);
    const result = gatherDraw(state, seqRng([0, 4]));
    // floor(sqrt(60)) - 2 + floor(4600 / (800 * 16)) = 5.
    expect(result).toMatchObject({ id: 622, qty: 5 });
  });

  it("keeps the highest-value level from multiple advantage rolls", () => {
    const state = seedState(9, 0); // power 100, totalPower 11000, 2 rolls.
    capExcept(state, [600, 619]);
    // Level-zero weight 100, level-two weight 40.
    expect(gatherDraw(state, seqRng([0, 100, 0]))).toMatchObject({ id: 619, qty: 1 });
  });

  it("drops no material when the current room has no gathering spot", () => {
    expect(gatherDraw(seedState(9, 0, "神社:居間"), zeroRng).id).toBe(0);
  });
});
