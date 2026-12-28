/**
 * Parity QA Wave 7 batch 3 — deterministic weather + air-temperature.
 *
 * Pins:
 *   - `getTerm` (`@GET_TERM`): date → term 1..6, 31→30.
 *   - `baseTemperature` / `baseTemperatureNow`: real eraTW 気温_<季節>_<T>_<N>時
 *     values from 天候システム.ERH (spot-checked against source).
 *   - `currentTimezone` (`@CHANGE_TIMEzone` 8-division 現在時間帯).
 *   - `weatherIndexApprox` / `weatherNameNow`: deterministic (same inputs →
 *     same weather), season-appropriate (winter pool is snow-only).
 *   - `formatTemperature` (`@INFO_現在の気温`): trunc / + ABS % .
 *   - `temperatureColor` (`@GetColorTemperature`): exact band thresholds +
 *     colors from 天候システム.ERH.
 */
import { describe, it, expect } from "vitest";
import {
  getTerm,
  baseTemperature,
  baseTemperatureNow,
  currentTimezone,
  timezoneName,
  weatherIndexApprox,
  weatherIndexNow,
  weatherNameNow,
  weatherName,
  formatTemperature,
  temperatureColor,
  skySceneText,
  skySceneTextFromState,
  WEATHER_NAMES,
} from "../../../runtime/state/weather.js";
import type { TimeSlot, GameState } from "../../../runtime/state/game-state.js";

function time(season: number, date: number, hour: number): TimeSlot {
  return { tickValue: 0, dayIndex: 0, hourOfDay: hour, season, date };
}

describe("getTerm — @GET_TERM (天候予測システム.ERB:4)", () => {
  it("((date-1)/5)+1, integer truncation", () => {
    expect(getTerm(1)).toBe(1); // (0/5)+1
    expect(getTerm(5)).toBe(1); // (4/5)+1 = 1
    expect(getTerm(6)).toBe(2); // (5/5)+1 = 2
    expect(getTerm(10)).toBe(2);
    expect(getTerm(11)).toBe(3);
    expect(getTerm(15)).toBe(3);
    expect(getTerm(16)).toBe(4);
    expect(getTerm(20)).toBe(4);
    expect(getTerm(21)).toBe(5);
    expect(getTerm(25)).toBe(5);
    expect(getTerm(26)).toBe(6);
    expect(getTerm(30)).toBe(6); // (29/5)+1 = 5+1
  });
  it("date 31 collapses to 30 (SIF ARG==31 ARG=30)", () => {
    expect(getTerm(31)).toBe(getTerm(30));
    expect(getTerm(31)).toBe(6);
  });
});

describe("baseTemperature — 気温_<季節>_<T>_<N>時 (天候システム.ERH)", () => {
  // Spot-checked against the source constants. date→term via getTerm.
  it("spring date1 (term1) 14時 = 75 (7.5°C)", () => {
    expect(baseTemperature(1, 1, 14)).toBe(75);
  });
  it("spring term1 0時 = 14", () => {
    expect(baseTemperature(1, 1, 0)).toBe(14);
  });
  it("spring date14 (term3) 14時 = 141", () => {
    expect(baseTemperature(1, 14, 14)).toBe(141);
  });
  it("summer date16 (term4) 14時 = 295 (29.5°C)", () => {
    expect(baseTemperature(2, 16, 14)).toBe(295);
  });
  it("winter date1 (term1) 14時 = 74", () => {
    expect(baseTemperature(4, 1, 14)).toBe(74);
  });
  it("winter date16 (term4) 5時 = -29", () => {
    expect(baseTemperature(4, 16, 5)).toBe(-29);
  });
  it("term follows date: spring date26 (term6) 14時 = 225", () => {
    expect(baseTemperature(1, 26, 14)).toBe(225);
  });
  it("out-of-range season → 0 (defensive)", () => {
    expect(baseTemperature(9, 1, 0)).toBe(0);
  });
});

describe("baseTemperatureNow — over TimeSlot", () => {
  it("reads season/date/hourOfDay", () => {
    expect(baseTemperatureNow(time(1, 1, 14))).toBe(75);
    expect(baseTemperatureNow(time(2, 16, 14))).toBe(295);
  });
  it("defaults season=1 date=1 when unset", () => {
    expect(baseTemperatureNow({ tickValue: 0, dayIndex: 0, hourOfDay: 0 })).toBe(14);
  });
});

describe("currentTimezone — @CHANGE_TIMEzone 8-division", () => {
  it("hour → timeband 1..8", () => {
    expect(currentTimezone(0)).toBe(1); // 未明
    expect(currentTimezone(2)).toBe(1);
    expect(currentTimezone(3)).toBe(2); // 明け方
    expect(currentTimezone(5)).toBe(2);
    expect(currentTimezone(6)).toBe(3); // 朝
    expect(currentTimezone(8)).toBe(3);
    expect(currentTimezone(9)).toBe(4); // 昼前
    expect(currentTimezone(11)).toBe(4);
    expect(currentTimezone(12)).toBe(5); // 昼過ぎ
    expect(currentTimezone(14)).toBe(5);
    expect(currentTimezone(15)).toBe(6); // 夕方
    expect(currentTimezone(17)).toBe(6);
    expect(currentTimezone(18)).toBe(7); // 夜のはじめ頃
    expect(currentTimezone(20)).toBe(7);
    expect(currentTimezone(21)).toBe(8); // 夜遅く
    expect(currentTimezone(23)).toBe(8);
  });

  it("displays the upstream time bands in Simplified Chinese", () => {
    expect(Array.from({ length: 8 }, (_, index) => timezoneName(index + 1))).toEqual([
      "凌晨", "黎明", "早晨", "上午", "午后", "傍晚", "入夜", "深夜",
    ]);
  });
});

describe("weatherIndexApprox — deterministic approximation", () => {
  it("same (season,date,timeband) → same weather", () => {
    const a = weatherIndexApprox(2, 14, 5);
    const b = weatherIndexApprox(2, 14, 5);
    expect(a).toBe(b);
  });
  it("winter pool is snow/overcast only (indices ⊆ {2,3,8,9,10,11,12})", () => {
    const allowed = new Set([2, 3, 8, 9, 10, 11, 12]);
    for (let d = 1; d <= 30; d++) {
      for (let tz = 1; tz <= 8; tz++) {
        const w = weatherIndexApprox(4, d, tz);
        expect(allowed.has(w)).toBe(true);
      }
    }
  });
  it("summer pool contains no snow", () => {
    const snow = new Set([8, 9, 10, 11, 12, 13]);
    for (let d = 1; d <= 30; d++) {
      for (let tz = 1; tz <= 8; tz++) {
        expect(snow.has(weatherIndexApprox(2, d, tz))).toBe(false);
      }
    }
  });
  it("weather index is always a valid 0..15 table entry", () => {
    for (const season of [1, 2, 3, 4]) {
      for (let d = 1; d <= 30; d++) {
        for (let tz = 1; tz <= 8; tz++) {
          const w = weatherIndexApprox(season, d, tz);
          expect(w).toBeGreaterThanOrEqual(0);
          expect(w).toBeLessThanOrEqual(15);
        }
      }
    }
  });
});

describe("weather display — @GET_WEATHER non-DLC table", () => {
  it("16-state table", () => {
    expect(WEATHER_NAMES).toHaveLength(16);
    expect(WEATHER_NAMES[0]).toBe("少云");
    expect(WEATHER_NAMES[5]).toBe("大雨");
    expect(WEATHER_NAMES[15]).toBe("冰雹");
  });
  it("weatherName maps index → name", () => {
    expect(weatherName(0)).toBe("少云");
    expect(weatherName(8)).toBe("雪");
  });
  it("weatherNameNow is deterministic + valid", () => {
    const t = time(2, 14, 14);
    expect(WEATHER_NAMES).toContain(weatherNameNow(t));
    expect(weatherNameNow(t)).toBe(weatherNameNow(t));
  });
  it("weatherIndexNow ties to season/date/timezone", () => {
    const t = time(4, 10, 6);
    expect(weatherIndexNow(t)).toBe(weatherIndexApprox(4, 10, currentTimezone(6)));
  });
});

describe("formatTemperature — @INFO_現在の気温", () => {
  it("trunc / for whole, ABS for fractional digit", () => {
    expect(formatTemperature(75)).toBe("气温7.5℃");
    expect(formatTemperature(295)).toBe("气温29.5℃");
    expect(formatTemperature(0)).toBe("气温0.0℃");
    expect(formatTemperature(14)).toBe("气温1.4℃");
  });
  it("negatives: whole trunc toward 0, frac via ABS", () => {
    // -24 → trunc(-2.4)=-2, ABS(-24%10)=4 → 气温-2.4℃
    expect(formatTemperature(-24)).toBe("气温-2.4℃");
    expect(formatTemperature(-50)).toBe("气温-5.0℃");
    // eraTW quirk: for -1°C<N<0 (N in -9..-1), trunc(N/10)=0 drops the sign
    // and ABS(N%10) can't restore it → renders as "0.X℃" (no minus). This
    // faithfully mirrors @INFO_現在の気温's 気温{N/10}.{ABS(N%10)}℃ format.
    expect(formatTemperature(-7)).toBe("气温0.7℃");
    expect(formatTemperature(-1)).toBe("气温0.1℃");
  });
});

describe("temperatureColor — @GetColorTemperature", () => {
  it("band thresholds (>=), high→low scan", () => {
    expect(temperatureColor(400)).toBe("#b40068"); // >=350 猛暑
    expect(temperatureColor(350)).toBe("#b40068");
    expect(temperatureColor(349)).toBe("#ff2800"); // >=300 真夏
    expect(temperatureColor(300)).toBe("#ff2800");
    expect(temperatureColor(299)).toBe("#fa9900"); // >=250 夏
    expect(temperatureColor(250)).toBe("#fa9900");
    expect(temperatureColor(249)).toBe("#faf500"); // >=200 暖
    expect(temperatureColor(200)).toBe("#faf500");
    expect(temperatureColor(199)).toBe("#ffff96"); // >=150 温
    expect(temperatureColor(150)).toBe("#ffff96");
    expect(temperatureColor(149)).toBe("#fffff0"); // >=100 涼
    expect(temperatureColor(100)).toBe("#fffff0");
    expect(temperatureColor(99)).toBe("#b9ebff"); // >=50 冷
    expect(temperatureColor(50)).toBe("#b9ebff");
    expect(temperatureColor(49)).toBe("#0096ff"); // >=0 寒
    expect(temperatureColor(0)).toBe("#0096ff");
    expect(temperatureColor(-1)).toBe("#0041ff"); // >=-50 冬
    expect(temperatureColor(-50)).toBe("#0041ff");
    expect(temperatureColor(-51)).toBe("#002080"); // < 酷寒
    expect(temperatureColor(-3000)).toBe("#002080");
  });
});

describe("skySceneText — real-weather scenery helper", () => {
  // A caller that explicitly asks for weather scenery must not display a
  // formula-derived weather report that conflicts with the simulation.
  // legacy `skySceneText(time)` 用 weatherIndexApprox 公式查表，与
  // `runWeatherSystemTick` 模拟的 gensokyoWeatherSystem[regionId] 完全脱节。
  // COMF495 intentionally does not use this helper; this test pins both the
  // legacy fallback and the real-weather path for callers that do.

  it("legacy skySceneText(time) reads the approximation table (still deterministic)", () => {
    // Spring, day 5, 7am (清晨 timeband 3) → approximation gives some index.
    const txt = skySceneText(time(1, 5, 7));
    expect(txt).toMatch(/清晨，.{2,12}。$/);
  });

  it("skySceneTextFromState reads the simulated regional weather (regression)", () => {
    const baseState = {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 7, season: 1, date: 5 },
      master: { location: "神社:居間" },
      flagStore: {},
    } as unknown as GameState;
    // Master at 神社 = mapId 0 → index 0 in gensokyoWeatherSystem.
    // Stage a deliberate "暴雨(14)" at the master's region; the scenery
    // MUST report 暴雨如注 regardless of what the approximation says.
    const simulated = makeStateWithWeather(0, 14);
    const txt = skySceneTextFromState(simulated);
    expect(txt).toContain("暴雨如注");

    // Negative case: stage 晴(1), the approximation might suggest something
    // else — verify the regional simulated weather wins, not the formula.
    const sunny = makeStateWithWeather(0, 1);
    const sunnyTxt = skySceneTextFromState(sunny);
    expect(sunnyTxt).toContain("晴空万里");

    // Falls back to the approximation when no regional weather has been
    // recorded yet (empty array on a brand-new game).
    const fresh = {
      ...baseState,
      weather: { gensokyoWeatherSystem: new Array(10).fill(0) },
    } as unknown as GameState;
    const freshTxt = skySceneTextFromState(fresh);
    expect(freshTxt).toMatch(/清晨，.{2,12}。$/);
  });
});

/** Build a GameState where `getWeatherState()` would surface the given
 *  weatherId at the given regionId. The runtime derives weatherState from
 *  state.weather + ensures the bucket is materialized, so we attach a
 *  weather-state slice directly. */
function makeStateWithWeather(regionId: number, weatherId: number): GameState {
  const buckets = new Array(10).fill(0);
  buckets[regionId] = weatherId;
  // weather-state.ts stores an object with gensokyoWeatherSystem + companions.
  // We shape just enough to satisfy getWeatherState's read path.
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 7, season: 1, date: 5 },
    master: { location: "神社:居間" },
    flagStore: {},
    weather: {
      gensokyoWeatherSystem: buckets,
      gensokyoWindVeSystem: new Array(10).fill(0),
      gensokyoRainbowSystem: new Array(10).fill(0),
    },
  } as unknown as GameState;
}
