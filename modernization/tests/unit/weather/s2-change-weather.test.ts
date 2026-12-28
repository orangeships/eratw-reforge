/**
 * Weather-system S2 slice tests.
 *
 * Covers the first traced state machine:
 * `qol_CHANGE_WEATHER_SYSTEM_1` from
 * `魔改内容/qol/qol_天候管理拡張.ERB:4-113`.
 */

import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import type { Rng } from "../../../runtime/command/rng.js";
import { advanceClock } from "../../../runtime/world/clock.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { FLAG_ID } from "../../../runtime/state/settlement.js";
import { COMMON_REGION, RAINBOW_ID, WEATHER_ID, WIND_ID } from "../../../runtime/weather/constants.js";
import {
  qolChangeWeatherSystem1,
  runQolChangeWeatherSystem,
} from "../../../runtime/weather/change-weather.js";
import { qolContinuousRainfallCounter } from "../../../runtime/weather/rainfall-counter.js";

function seqRng(values: number[]): Rng {
  let i = 0;
  return {
    next: () => 0,
    int: (max: number) => {
      const raw = values[i++] ?? 0;
      return ((raw % max) + max) % max;
    },
    pick: <T>(arr: readonly T[]) => arr[0]!,
  };
}

function stateForWeather() {
  const s = buildEmptyGameState();
  s.time = { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 };
  s.master.location = "神社:境内";
  const w = ensureWeatherState(s);
  w.nowWeatherControl = 1;
  w.nowTerm = 2;
  w.powerWarmAir = 3;
  return { s, w };
}

describe("qol_CHANGE_WEATHER_SYSTEM_1 (S2)", () => {
  it("少云 with first RAND:5 hit becomes 晴 and clears wind/rainbow", () => {
    const { s, w } = stateForWeather();
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.少云;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.强风;
    w.gensokyoRainbowSystem[COMMON_REGION] = RAINBOW_ID.彩虹;

    qolChangeWeatherSystem1(s, false, seqRng([0]));

    expect(w.gensokyoWeatherSystem[COMMON_REGION]).toBe(WEATHER_ID.晴);
    expect(w.gensokyoWindVeSystem[COMMON_REGION]).toBe(WIND_ID.无风);
    expect(w.gensokyoRainbowSystem[COMMON_REGION]).toBe(RAINBOW_ID.无虹);
    expect(w.continuousRainfall).toBe(0);
  });

  it("雨 can clear to 少云, set rainbow, open 市場の神, and reset rain counter", () => {
    const { s, w } = stateForWeather();
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.雨;
    w.continuousRainfall = 2;

    // rain branch: RAND:2 consumed but ignored for plain 雨, then
    // RAND:4 != 0, RAND:10 != 0, RAND:100 >= 5.
    qolChangeWeatherSystem1(s, false, seqRng([1, 1, 99, 99]));

    expect(w.gensokyoWeatherSystem[COMMON_REGION]).toBe(WEATHER_ID.少云);
    expect(w.gensokyoRainbowSystem[COMMON_REGION]).toBe(RAINBOW_ID.彩虹);
    expect(s.flagStore[FLAG_ID.市場の神]).toBe(1);
    expect(w.continuousRainfall).toBe(0);
  });

  it("spring term <=2 updates snow coverage and avalanche flag after snow clears", () => {
    const { s, w } = stateForWeather();
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.雪;
    w.continuousSnowfall = 18;

    // snow branch: RAND:2 == 0, RAND:4 != 0, RAND:100 >= 5
    qolChangeWeatherSystem1(s, false, seqRng([0, 1, 99]));

    expect(w.gensokyoWeatherSystem[COMMON_REGION]).toBe(WEATHER_ID.少云);
    expect(w.gensokyoRainbowSystem[COMMON_REGION]).toBe(RAINBOW_ID.钻石尘);
    expect(w.continuousSnowfall).toBe(0);
    expect(w.snowCoverage).toBe(15);
    expect(w.possibilityAvalanche).toBe(2);
  });

  it("non-spring or later terms use qol_NO_AVALANCHE", () => {
    const { s, w } = stateForWeather();
    s.time.season = 3;
    w.nowTerm = 3;
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.多云;
    w.continuousSnowfall = 5;
    w.snowCoverage = 8;
    w.possibilityAvalanche = 2;

    qolChangeWeatherSystem1(s, false, seqRng([0]));

    expect(w.continuousSnowfall).toBe(0);
    expect(w.snowCoverage).toBe(0);
    expect(w.possibilityAvalanche).toBe(0);
  });
});

describe("S2 helper counters", () => {
  it("qolContinuousRainfallCounter follows ERB increments and decay", () => {
    const { s, w } = stateForWeather();
    w.continuousRainfall = 1;
    qolContinuousRainfallCounter(s, WEATHER_ID.大雨);
    expect(w.continuousRainfall).toBe(2);
    qolContinuousRainfallCounter(s, WEATHER_ID.暴雨);
    expect(w.continuousRainfall).toBe(5);
    qolContinuousRainfallCounter(s, WEATHER_ID.阴);
    expect(w.continuousRainfall).toBe(4);
    qolContinuousRainfallCounter(s, WEATHER_ID.晴);
    expect(w.continuousRainfall).toBe(0);
  });
});

describe("qol_CHANGE_WEATHER_SYSTEM_N coverage pins (S2)", () => {
  const cases: Array<{
    control: number;
    initial: number;
    rng: number[];
    setup?: (s: ReturnType<typeof stateForWeather>["s"], w: ReturnType<typeof stateForWeather>["w"]) => void;
    expectWeather?: number;
    expectWind?: number;
  }> = [
    { control: 1, initial: WEATHER_ID.少云, rng: [0], expectWeather: WEATHER_ID.晴, expectWind: WIND_ID.无风 },
    { control: 2, initial: WEATHER_ID.晴, rng: [], expectWeather: WEATHER_ID.少云 },
    { control: 3, initial: WEATHER_ID.雨, rng: [1, 9], expectWeather: WEATHER_ID.少云 },
    { control: 4, initial: WEATHER_ID.多云, rng: [0], expectWeather: WEATHER_ID.雨 },
    { control: 5, initial: WEATHER_ID.阴, rng: [0], setup: (_s, w) => { w.powerWarmAir = 1; }, expectWeather: WEATHER_ID.冰霰, expectWind: WIND_ID.强风 },
    { control: 6, initial: WEATHER_ID.少云, rng: [], setup: (_s, w) => { w.powerWarmAir = 2; }, expectWeather: WEATHER_ID.晴, expectWind: WIND_ID.无风 },
    { control: 7, initial: WEATHER_ID.晴, rng: [], setup: (_s, w) => { w.canCumulus = [1, 0, 0]; }, expectWeather: WEATHER_ID.少云 },
    { control: 8, initial: WEATHER_ID.少云, rng: [0], setup: (_s, w) => { w.canCumulus = [2, 0, 0]; }, expectWeather: WEATHER_ID.雨 },
    { control: 9, initial: WEATHER_ID.晴, rng: [1], expectWeather: WEATHER_ID.少云 },
    { control: 10, initial: WEATHER_ID.晴, rng: [], expectWeather: WEATHER_ID.少云 },
    { control: 11, initial: WEATHER_ID.少云, rng: [], setup: (_s, w) => { w.powerColdAir = 4; }, expectWeather: WEATHER_ID.大雪 },
    { control: 12, initial: WEATHER_ID.晴, rng: [], expectWeather: WEATHER_ID.阴 },
    { control: 13, initial: WEATHER_ID.阴, rng: [0], expectWeather: WEATHER_ID.冰霰, expectWind: WIND_ID.强风 },
    { control: 14, initial: WEATHER_ID.晴, rng: [], expectWeather: WEATHER_ID.多云, expectWind: WIND_ID.无风 },
    { control: 15, initial: WEATHER_ID.阴, rng: [0], setup: (_s, w) => { w.powerWarmAir = 5; }, expectWeather: WEATHER_ID.大雨 },
    { control: 16, initial: WEATHER_ID.阴, rng: [0], expectWeather: WEATHER_ID.大雨, expectWind: WIND_ID.强风 },
    { control: 17, initial: WEATHER_ID.雨, rng: [], setup: (_s, w) => { w.isTyphoon = [1, 2, 0, 0]; }, expectWeather: WEATHER_ID.多云, expectWind: WIND_ID.无风 },
    { control: 18, initial: WEATHER_ID.雾, rng: [], setup: (s) => { s.time.season = 4; }, expectWeather: WEATHER_ID.细雪 },
    { control: 19, initial: WEATHER_ID.雨, rng: [], expectWeather: WEATHER_ID.晴, expectWind: WIND_ID.无风 },
    { control: 20, initial: WEATHER_ID.大雨, rng: [0], expectWeather: WEATHER_ID.暴雨 },
    { control: 21, initial: WEATHER_ID.阴, rng: [0], setup: (_s, w) => { w.isTyphoon = [1, 5, 2, 0]; w.powerColdAir = 1; w.powerWarmAir = 5; }, expectWeather: WEATHER_ID.大雨, expectWind: WIND_ID.飓风 },
  ];

  for (const c of cases) {
    it(`dispatches control ${c.control}`, () => {
      const { s, w } = stateForWeather();
      w.nowWeatherControl = c.control;
      w.gensokyoWeatherSystem[COMMON_REGION] = c.initial;
      w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.无风;
      c.setup?.(s, w);
      const handled = runQolChangeWeatherSystem(s, false, seqRng(c.rng));
      expect(handled).toBe(true);
      if (c.expectWeather !== undefined) {
        expect(w.gensokyoWeatherSystem[COMMON_REGION]).toBe(c.expectWeather);
      }
      if (c.expectWind !== undefined) {
        expect(w.gensokyoWindVeSystem[COMMON_REGION]).toBe(c.expectWind);
      }
    });
  }
});

describe("weather-system S2 integration", () => {
  it("advanceClock dispatches migrated control 1 on hour-band crossing", () => {
    const { s, w } = stateForWeather();
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.少云;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.强风;

    advanceClock(s, 240, () => 1);

    expect(w.weatherTimezone).toBeGreaterThan(0);
    expect(w.gensokyoWindVeSystem[COMMON_REGION]).toBe(WIND_ID.无风);
  });
});
