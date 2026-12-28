import { describe, expect, it } from "vitest";

import type { CharaSlotState, GameState } from "../../../runtime/state/game-state.js";
import { ensureWeatherState, REGION_ID } from "../../../runtime/state/weather-state.js";
import { FLAG_ID } from "../../../runtime/state/settlement.js";
import { COMMON_REGION, RAINBOW_ID, WEATHER_ID, WIND_ID } from "../../../runtime/weather/constants.js";
import {
  isAsamajouezan,
  isJigoku,
  isKyuujigoku,
  isSanzukawa,
  isTsukimiyako,
  isYumesekai,
  regionIdOfLocation,
} from "../../../runtime/weather/region-system.js";
import {
  currentRegionWeather,
  formatRegionWeather,
  formatRegionWind,
  qolForceSetRegionWeatherSystem,
  qolRegionChangeWeatherSystem,
  qolSetRegionWeather,
} from "../../../runtime/weather/region-override.js";
import {
  WEATHER_MAP_COLORS,
  weatherBackgroundColor,
  weatherBackgroundColorFor,
  weatherBackgroundStyle,
} from "../../../runtime/weather/background-color.js";

function emptyState(): CharaSlotState {
  return {
    CFLAG: {},
    TALENT: {},
    ABL: {},
    EXP: {},
    PALAM: {},
    BASE: {},
    MAXBASE: {},
    TCVAR: {},
    EX: {},
    EQUIP: {},
    MARK: {},
    CUP: {},
    CDOWN: {},
    STAIN: {},
  };
}

function makeState(location = "神社:境内"): GameState {
  return {
    time: { tickValue: 8 * 60, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "你", location, state: emptyState() },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
}

describe("weather S6 region-system", () => {
  it("ports the qol_weather.ERB region predicates over modern location strings", () => {
    expect(isSanzukawa("中有之道")).toBe(true);
    expect(regionIdOfLocation("三途之川")).toBe(REGION_ID.三途);
    expect(regionIdOfLocation("白玉楼庭")).toBe(REGION_ID.冥界);
    expect(isJigoku("畜生界")).toBe(true);
    expect(isKyuujigoku("地底:街道")).toBe(true);
    expect(regionIdOfLocation("地底:街道")).toBe(REGION_ID.旧狱);
    expect(isYumesekai("槐安通路")).toBe(true);
    expect(isTsukimiyako("槐安通路")).toBe(false);
    expect(isTsukimiyako("月都:正門")).toBe(true);
    expect(regionIdOfLocation("魔界:入口")).toBe(REGION_ID.魔界);
    expect(isAsamajouezan("浅间净秽山")).toBe(true);
    expect(regionIdOfLocation("浅间净秽山")).toBe(REGION_ID.通用);
  });

  it.each([
    ["月之世界", REGION_ID.梦境],
    ["哆来咪宅:哆来咪宅・居間", REGION_ID.梦境],
    ["月之世界:月之都", REGION_ID.月都],
    ["绵月亭:一階回廊", REGION_ID.月都],
    ["纯狐邸:屋上", REGION_ID.月都],
  ] as const)("projects the upstream lunar area at %s without exposing surface weather", (location, region) => {
    const s = makeState();
    expect(regionIdOfLocation(location)).toBe(region);
    expect(currentRegionWeather(s, location).weatherVisible).toBe(false);
    expect(currentRegionWeather(s, "神社:参道").weatherVisible).toBe(true);
    expect(regionIdOfLocation("unknown:room")).toBe(REGION_ID.通用);
  });

  it("refreshes all GENSOKYO region weather arrays from common weather", () => {
    const s = makeState();
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.暴雨;
    w.gensokyoRainbowSystem[COMMON_REGION] = RAINBOW_ID.流星;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.暴风;

    qolRegionChangeWeatherSystem(s);

    expect(w.gensokyoWeatherSystem[REGION_ID.三途]).toBe(WEATHER_ID.雨);
    expect(w.gensokyoWindVeSystem[REGION_ID.三途]).toBe(WIND_ID.无风);
    expect(w.gensokyoWeatherSystem[REGION_ID.彼岸]).toBe(WEATHER_ID.阴);
    expect(w.gensokyoWeatherSystem[REGION_ID.冥界]).toBe(WEATHER_ID.暴雨);
    expect(w.gensokyoRainbowSystem[REGION_ID.冥界]).toBe(RAINBOW_ID.流星);
    expect(w.gensokyoWindVeSystem[REGION_ID.冥界]).toBe(WIND_ID.暴风);
    expect(w.gensokyoWeatherSystem[REGION_ID.地狱]).toBe(WEATHER_ID.雾);
    expect(w.gensokyoWeatherSystem[REGION_ID.旧狱]).toBe(WEATHER_ID.阴);
    expect(w.gensokyoWeatherSystem[REGION_ID.天界]).toBe(WEATHER_ID.晴);
    expect(w.gensokyoRainbowSystem[REGION_ID.天界]).toBe(RAINBOW_ID.流星);
    expect(w.gensokyoWeatherSystem[REGION_ID.月都]).toBe(WEATHER_ID.晴);
    expect(w.gensokyoRainbowSystem[REGION_ID.月都]).toBe(RAINBOW_ID.流星群);
    expect(w.gensokyoWeatherSystem[REGION_ID.魔界]).toBe(WEATHER_ID.阴);
    expect(w.gensokyoWindVeSystem[REGION_ID.魔界]).toBe(WIND_ID.强风);
  });

  it("surfaces the current region effects for the frontend", () => {
    const s = makeState("魔界:入口");
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.晴;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.无风;
    qolSetRegionWeather(s);

    const snapshot = currentRegionWeather(s);
    expect(snapshot.regionName).toBe("魔界");
    expect(snapshot.weatherName).toBe("阴");
    expect(snapshot.windName).toBe("强风");
    expect(formatRegionWeather(snapshot)).toBe("天候不可知");
    expect(formatRegionWind(snapshot)).toBe("强风");
    expect(w.windVelocity).toBe(WIND_ID.强风);
  });

  it("lets force-set helpers override a region array", () => {
    const s = makeState("天界:天上");
    ensureWeatherState(s);
    qolForceSetRegionWeatherSystem(s, WEATHER_ID.大雨);

    const snapshot = currentRegionWeather(s);
    expect(snapshot.regionId).toBe(REGION_ID.天界);
    expect(snapshot.weatherIndex).toBe(WEATHER_ID.大雨);
    expect(snapshot.weatherName).toBe("大雨");
  });
});

describe("weather S6 background color", () => {
  it("ports representative @SET_MAP_WEATHER_BGCOLOR time/weather branches", () => {
    expect(weatherBackgroundColorFor(WEATHER_ID.雾, 300, "神社:境内")).toBe(WEATHER_MAP_COLORS.fogNight);
    expect(weatherBackgroundColorFor(WEATHER_ID.雨, 500, "神社:境内")).toBe(WEATHER_MAP_COLORS.rainDay);
    expect(weatherBackgroundColorFor(WEATHER_ID.晴, 800, "神社:境内")).toBe(WEATHER_MAP_COLORS.fineDay);
    expect(weatherBackgroundColorFor(WEATHER_ID.大雪, 1300, "神社:境内")).toBe(WEATHER_MAP_COLORS.snowNight);
  });

  it("applies special area color overrides and exposes CSS variables", () => {
    const s = makeState("彼岸:花畑");
    s.time.tickValue = 13 * 60;
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.晴;
    qolSetRegionWeather(s);

    expect(weatherBackgroundColor(s)).toBe(WEATHER_MAP_COLORS.sunsetNormal);
    expect(weatherBackgroundStyle(s)["--era-weather-bg-rgb"]).toBe("25, 16, 0");
  });

  it("honors explicit background disabled and time-stop flags", () => {
    const s = makeState();
    ensureWeatherState(s);
    s.flagStore[FLAG_ID.背景色推移] = 0;
    expect(weatherBackgroundColor(s)).toBeNull();

    delete s.flagStore[FLAG_ID.背景色推移];
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(weatherBackgroundColor(s)).toBeNull();
  });
});
