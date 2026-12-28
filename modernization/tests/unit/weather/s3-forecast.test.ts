/**
 * Weather-system S3 tests — low-pressure prediction and derived selectors.
 */

import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import type { Rng } from "../../../runtime/command/rng.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { getFarm } from "../../../runtime/state/farm.js";
import { runDayEnd } from "../../../runtime/state/day-end.js";
import { advanceClock } from "../../../runtime/world/clock.js";
import { COMMON_REGION, WEATHER_ID } from "../../../runtime/weather/constants.js";
import {
  calculateAddTerm,
  calculateAddTime,
} from "../../../runtime/weather/calendar-math.js";
import {
  generateLinerRainband,
  getLocationAreaTyphoon,
  getLocationCumulus,
  getLocationLinerRainband,
  getLocationLow,
} from "../../../runtime/weather/low-pressure.js";
import {
  weatherForecast1Day,
  weatherForecast1Term,
  weatherForecast1Year,
} from "../../../runtime/weather/prediction.js";
import { getFrontalThunderstorm, getHeatThunderstorm, getWeatherThunderstorm } from "../../../runtime/weather/thunderstorm.js";
import { selectWeatherControl } from "../../../runtime/weather/weather-control.js";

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

function stateAt(season: number, date: number, minute: number = 720) {
  const s = buildEmptyGameState();
  s.time = {
    tickValue: minute,
    dayIndex: 0,
    hourOfDay: Math.trunc(minute / 60),
    season,
    date,
  };
  s.master.location = "神社:境内";
  ensureWeatherState(s);
  return s;
}

describe("weather S3 calendar math", () => {
  it("calculateAddTime wraps across season and year", () => {
    expect(calculateAddTime(1, 31, 1430, 20)).toEqual([2, 1, 10]);
    expect(calculateAddTime(4, 31, 1430, 20)).toEqual([1, 1, 10]);
  });

  it("calculateAddTerm wraps season terms", () => {
    expect(calculateAddTerm(1, 6, 1)).toEqual([2, 1]);
    expect(calculateAddTerm(4, 6, 1)).toEqual([1, 1]);
  });
});

describe("weather S3 low-pressure locations", () => {
  it("classifies typhoon lifecycle by timestamp windows", () => {
    const s = stateAt(2, 10, 600);
    const w = ensureWeatherState(s);
    w.isTyphoon = [1, 4, 2, 0];
    w.timeEnterTerritoryTyphoon = [2, 10, 700];
    w.timeEnterWindZoneTyphoon = [2, 10, 800];
    w.timeEnterStormAreaTyphoon = [2, 10, 900];
    w.timeClosestTyphoon = [2, 10, 1000];
    w.timePassageEyeTyphoon = [2, 10, 1040];
    w.timePassageStormAreaTyphoon = [2, 10, 1100];
    w.timePassageWindZoneTyphoon = [2, 10, 1200];

    expect(getLocationLow(s)).toBe("台風遠方");
    s.time.hourOfDay = 13; // 780
    expect(getLocationLow(s)).toBe("台風勢力圏");
    s.time.hourOfDay = 15; // 900
    expect(getLocationLow(s)).toBe("台風接近暴風域");
    s.time.hourOfDay = 17; // 1020
    expect(getLocationLow(s)).toBe("台風最接近");
    s.time.hourOfDay = 18; // 1080
    expect(getLocationLow(s)).toBe("台風通過暴風域");
    expect(getLocationAreaTyphoon(s)).toBe(true);
  });

  it("generates and locates a linear rainband", () => {
    const s = stateAt(2, 5, 600);
    generateLinerRainband(s, seqRng([0, 10, 30]), 2, 5, 600);
    const w = ensureWeatherState(s);

    expect(w.isLinerRainband).toEqual([1, 2]);
    expect(w.timeEnterTerritoryLinerRainband).toEqual([2, 5, 630]);
    expect(w.timePassageLinerRainband).toEqual([2, 5, 1060]);
    expect(getLocationLinerRainband(s)).toBe("線状降水帯遠方");
    s.time.hourOfDay = 11; // 660
    expect(getLocationLinerRainband(s)).toBe("線状降水帯勢力圏");
  });
});

describe("weather S3 forecasts", () => {
  it("WEATHER_FORECAST_1YEAR follows El Nino / La Nina progression", () => {
    const s = stateAt(1, 1);
    const w = ensureWeatherState(s);
    w.yearWeatherControl = 2;
    weatherForecast1Year(s, seqRng([]));
    expect(w.yearWeatherControl).toBe(3);
    weatherForecast1Year(s, seqRng([]));
    expect(w.yearWeatherControl).toBe(4);
    weatherForecast1Year(s, seqRng([]));
    expect(w.yearWeatherControl).toBe(1);
  });

  it("WEATHER_FORECAST_1TERM creates cold low timing when cold air is max", () => {
    const s = stateAt(1, 6, 480);
    const w = ensureWeatherState(s);
    w.yearWeatherControl = 1;
    w.nowTerm = 1;
    // powerCold=5, powerWarm=2, cold low enter date +1 at minute 300.
    weatherForecast1Term(s, seqRng([4, 1, 1, 300, 0, 1200]));

    expect(w.nowTerm).toBe(2);
    expect(w.powerColdAir).toBe(5);
    expect(w.isColdLow).toBe(1);
    expect(w.timeEnterTerritoryColdLow).toEqual([1, 7, 300]);
    expect(w.timePassageTerritoryColdLow).toEqual([1, 9, 300]);
    expect(getLocationLow(s)).toBe("寒冷渦遠方");
  });

  it("WEATHER_FORECAST_1DAY creates direct-hit cumulonimbus and thunderstorm predicates", () => {
    const s = stateAt(2, 8, 900);
    const w = ensureWeatherState(s);
    w.yearWeatherControl = 1;
    w.powerWarmAir = 5;
    w.powerColdAir = 5;

    // stratus miss, instability rand 0 => -3, direct-hit rng 0,
    // enter 840, closest 870, passage 930.
    weatherForecast1Day(s, seqRng([1, 0, 0, 0, 0, 0]));

    expect(w.atmosphericInstability).toBe(-3);
    expect(w.canCumulus[0]).toBe(3);
    expect(w.canCumulus[1]).toBe(1);
    expect(getLocationCumulus(s)).toBe("積乱雲直下");
    expect(getHeatThunderstorm(s)).toBe(true);
  });
});

describe("weather S3 control and integration", () => {
  it("selectWeatherControl picks rainband and thunderstorm controls", () => {
    const s = stateAt(2, 5, 660);
    const w = ensureWeatherState(s);
    w.isLinerRainband = [1, 2];
    w.timeEnterTerritoryLinerRainband = [2, 5, 600];
    w.timePassageLinerRainband = [2, 5, 900];
    expect(selectWeatherControl(s)).toBe(20);
  });

  it("day-end advances calendar and refreshes weather forecasts", () => {
    const s = stateAt(1, 31, 1380);
    s.time.tickValue = 31 * 1440;
    const w = ensureWeatherState(s);
    expect(w.yearWeatherControl).toBe(0);

    runDayEnd(s);

    expect(s.time.season).toBe(2);
    expect(s.time.date).toBe(1);
    expect(w.yearWeatherControl).toBeGreaterThan(0);
    expect(w.nowTerm).toBe(1);
  });

  it("day-end applies term-boundary crop effects through the forecast lifecycle", () => {
    const s = stateAt(2, 5, 1380);
    s.time.tickValue = 5 * 1440;
    const w = ensureWeatherState(s);
    w.yearWeatherControl = 1;
    w.nowTerm = 1;
    w.isRainySeason1 = [1, 0];
    Object.assign(getFarm(s)[0], { type: 162, name: "番茄", grow: 4, dry: 1 });

    runDayEnd(s);

    expect(s.time.date).toBe(6);
    expect(w.nowTerm).toBe(2);
    expect(getFarm(s)[0].grow).toBe(6);
  });

  it("advanceClock uses forecast-selected control on hour-band crossing", () => {
    const s = stateAt(2, 5, 480);
    s.time.tickValue = 480;
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.少云;
    w.isLinerRainband = [1, 2];
    w.timeEnterTerritoryLinerRainband = [2, 5, 600];
    w.timePassageLinerRainband = [2, 5, 900];

    advanceClock(s, 240, () => 1);

    expect(w.nowWeatherControl).toBe(20);
  });

  it("weather thunderstorm respects forbidden-change and current weather", () => {
    const s = stateAt(2, 8, 900);
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.雨;
    w.canCumulus = [4, 1, 1];
    w.timeEnterTerritoryCumulus = 840;
    w.timeClosestCumulus = 870;
    w.timePassageCumulus = 930;
    w.atmosphericInstability = -7;

    expect(getHeatThunderstorm(s)).toBe(true);
    expect(getFrontalThunderstorm(s)).toBe(false);
    expect(getWeatherThunderstorm(s)).toBe(true);
    w.forbiddenChangeWeather = 1;
    expect(getWeatherThunderstorm(s)).toBe(false);
  });
});
