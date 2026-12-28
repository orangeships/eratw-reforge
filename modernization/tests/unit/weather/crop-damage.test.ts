/**
 * Weather S5 — crop damage for kitchen garden (家庭菜園 COMF418).
 *
 * Tests verify per‑plot effects (grow / dry / wither) of weather events
 * on the kitchen garden, replacing the old abstract FLAG:田地工作的成果 model.
 * Dormant when nothing is planted.
 */

import { describe, it, expect } from "vitest";
import {
  qolWeatherForecast1TermToCrop,
  qolWeatherChangeToCropStorm,
  hasPlantedCrops,
} from "../../../runtime/weather/crop-damage.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { getFarm } from "../../../runtime/state/farm.js";
import { getWeatherState } from "../../../runtime/state/weather-state.js";
import { qolDownburstGeneration } from "../../../runtime/weather/downburst.js";
import {
  qolChangeWeatherSystem8,
  qolChangeWeatherSystem21,
} from "../../../runtime/weather/change-weather.js";
import { COMMON_REGION, WIND_ID } from "../../../runtime/weather/constants.js";

function plantPlot(s: GameState, index: number, name = "番茄", grow = 4) {
  const farm = getFarm(s);
  Object.assign(farm[index], { type: 162 + index, days: 3, grow, dry: 1, food: 0, name });
}

function makeState(season = 1): GameState {
  return {
    time: { tickValue: 8 * 60, dayIndex: 0, hourOfDay: 8, season, date: 1 },
    master: { charaNum: 0, location: "神社:境内", state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

/** Deterministic rng: int() always returns the given value. */
function fixedRng(intVal: number) {
  return { next: () => 0, int: () => intVal, pick: <T>(a: readonly T[]) => a[0]! };
}

describe("Weather S5 — crop-damage gate (kitchen garden)", () => {
  it("hasPlantedCrops: false when farm is empty", () => {
    const s = makeState(1);
    expect(hasPlantedCrops(s)).toBe(false);
  });

  it("hasPlantedCrops: true when any plot is planted", () => {
    const s = makeState(1);
    plantPlot(s, 0);
    expect(hasPlantedCrops(s)).toBe(true);
  });

  it("no planted crops → all functions no-op (no crash, no mutation)", () => {
    const s = makeState(1);
    getWeatherState(s).powerColdAir = 5;
    const w = getWeatherState(s);
    w.amountColdCropDamage = 0;

    qolWeatherForecast1TermToCrop(s, fixedRng(0));
    qolWeatherChangeToCropStorm(s);

    expect(w.amountColdCropDamage).toBe(0); // counter not touched
    expect(w.isStormCropDamage).toBe(0);
    expect(s.farm).toBeUndefined();
  });
});

describe("Weather S5 — 気温 effects on kitchen garden", () => {
  it("warm air 3/4 in spring → each planted plot grow +1", () => {
    const s = makeState(1);
    plantPlot(s, 0, "西瓜", 4);
    plantPlot(s, 1, "番茄", 6);
    getWeatherState(s).powerWarmAir = 4;
    qolWeatherForecast1TermToCrop(s, fixedRng(1));
    expect(getFarm(s)[0].grow).toBe(5);
    expect(getFarm(s)[1].grow).toBe(7);
  });

  it("cold air 5 in spring → each planted plot grow -1 + AMOUNT_COLD +10", () => {
    const s = makeState(1);
    plantPlot(s, 0, "甜菜", 4);
    const w = getWeatherState(s);
    w.powerColdAir = 5;
    qolWeatherForecast1TermToCrop(s, fixedRng(1));
    expect(getFarm(s)[0].grow).toBe(3);
    expect(w.amountColdCropDamage).toBe(10);
  });

  it("cold air: grow floor at 0 (no negative grow)", () => {
    const s = makeState(1);
    plantPlot(s, 0, "甜菜", 0);
    getWeatherState(s).powerColdAir = 5;
    qolWeatherForecast1TermToCrop(s, fixedRng(1));
    expect(getFarm(s)[0].grow).toBe(0);
  });
});

describe("Weather S5 — 梅雨 effects on kitchen garden", () => {
  it("term 1 (early rain) → each planted plot grow +2", () => {
    const s = makeState(2);
    plantPlot(s, 0, "卷心菜", 3);
    const w = getWeatherState(s);
    w.isRainySeason1 = [1, 0];
    w.nowTerm = 1;
    qolWeatherForecast1TermToCrop(s, fixedRng(1));
    expect(getFarm(s)[0].grow).toBe(5);
  });

  it("term 5 (late rain, cold) → each planted plot grow -2 + cold counter", () => {
    const s = makeState(2);
    plantPlot(s, 0, "草莓", 5);
    const w = getWeatherState(s);
    w.isRainySeason1 = [1, 0];
    w.nowTerm = 5;
    qolWeatherForecast1TermToCrop(s, fixedRng(1));
    expect(getFarm(s)[0].grow).toBe(3);
    expect(w.isColdCropDamage).toBe(1);
  });

  it("term 6 → grow -2 per plot", () => {
    const s = makeState(2);
    plantPlot(s, 0, "番茄", 2);
    const w = getWeatherState(s);
    w.isRainySeason1 = [1, 0];
    w.nowTerm = 6;
    qolWeatherForecast1TermToCrop(s, fixedRng(1));
    expect(getFarm(s)[0].grow).toBe(0); // floored
    expect(w.isColdCropDamage).toBe(1);
  });
});

describe("Weather S5 — flood on kitchen garden", () => {
  it("rain>=20 & rng hits → all planted plots wither (dry=5)", () => {
    const s = makeState(2);
    plantPlot(s, 0, "葱", 6);
    plantPlot(s, 1, "番茄", 8);
    plantPlot(s, 2, "西瓜", 4);
    getWeatherState(s).continuousRainfall = 20;
    // denom = max(1, trunc((40-20)/5)) = 4; rng.int(4)==0 → flood.
    qolWeatherForecast1TermToCrop(s, fixedRng(0));
    expect(getWeatherState(s).isFloodCropDamage).toBe(1);
    // All wither: dry set to 5
    expect(getFarm(s)[0].dry).toBe(5);
    expect(getFarm(s)[1].dry).toBe(5);
    expect(getFarm(s)[2].dry).toBe(5);
  });

  it("rain>=20 but rng misses → no flood, plots untouched", () => {
    const s = makeState(2);
    plantPlot(s, 0, "葱", 6);
    getWeatherState(s).continuousRainfall = 20;
    qolWeatherForecast1TermToCrop(s, fixedRng(3)); // int(4)=3 ≠ 0
    expect(getWeatherState(s).isFloodCropDamage).toBe(0);
    expect(getFarm(s)[0].dry).toBe(1); // unchanged
  });
});

describe("Weather S5 — storm on kitchen garden", () => {
  it("storm → each planted plot grow -2 + IS_STORM_CROP_DAMAGE++", () => {
    const s = makeState(2);
    plantPlot(s, 0, "南瓜", 5);
    plantPlot(s, 1, "西瓜", 7);
    qolWeatherChangeToCropStorm(s);
    expect(getFarm(s)[0].grow).toBe(3);
    expect(getFarm(s)[1].grow).toBe(5);
    expect(getWeatherState(s).isStormCropDamage).toBe(1);
  });

  it("storm with empty garden → no-op", () => {
    const s = makeState(2);
    qolWeatherChangeToCropStorm(s);
    expect(getWeatherState(s).isStormCropDamage).toBe(0);
  });

  it("downburst production transition damages once when wind first reaches storm", () => {
    const s = makeState(2);
    plantPlot(s, 0, "南瓜", 6);
    const w = getWeatherState(s);
    w.atmosphericInstability = -2;
    w.windVelocity = WIND_ID.无风;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.无风;

    qolDownburstGeneration(s);
    expect(getFarm(s)[0].grow).toBe(4);
    expect(w.isStormCropDamage).toBe(1);

    qolDownburstGeneration(s);
    expect(getFarm(s)[0].grow).toBe(4);
    expect(w.isStormCropDamage).toBe(1);
  });

  it("direct-hit cumulonimbus production transition applies storm damage", () => {
    const s = makeState(2);
    plantPlot(s, 0, "西瓜", 7);
    const w = getWeatherState(s);
    w.canCumulus = [3, 1, 2];
    w.windVelocity = WIND_ID.强风;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.强风;

    qolChangeWeatherSystem8(s, false, fixedRng(1));

    expect(w.gensokyoWindVeSystem[COMMON_REGION]).toBe(WIND_ID.暴风);
    expect(getFarm(s)[0].grow).toBe(5);
    expect(w.isStormCropDamage).toBe(1);
  });

  it("direct-hit typhoon production transition applies storm damage", () => {
    const s = makeState(2);
    plantPlot(s, 0, "西瓜", 7);
    const w = getWeatherState(s);
    w.isTyphoon = [1, 4, 2, 0];
    w.windVelocity = WIND_ID.强风;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.强风;

    qolChangeWeatherSystem21(s, false, fixedRng(1));

    expect(w.gensokyoWindVeSystem[COMMON_REGION]).toBe(WIND_ID.暴风);
    expect(getFarm(s)[0].grow).toBe(5);
    expect(w.isStormCropDamage).toBe(1);
  });

  it("hurricane-strength typhoon production transition applies storm damage", () => {
    const s = makeState(2);
    plantPlot(s, 0, "西瓜", 7);
    const w = getWeatherState(s);
    w.isTyphoon = [1, 5, 0, 0];
    w.nowWeatherControl = 21; // zero timestamps + control 21 = 台風最接近
    w.powerColdAir = 1;
    w.powerWarmAir = 5;
    w.windVelocity = WIND_ID.暴风;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.暴风;

    qolChangeWeatherSystem21(s, false, fixedRng(1));

    expect(w.gensokyoWindVeSystem[COMMON_REGION]).toBe(WIND_ID.飓风);
    expect(getFarm(s)[0].grow).toBe(5);
    expect(w.isStormCropDamage).toBe(1);
  });
});
