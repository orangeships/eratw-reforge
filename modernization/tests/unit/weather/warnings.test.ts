/**
 * Weather S5 — `GET_WEATHER_WARNING_*` (6 advisories).
 *
 * Each warning gets an active-branch test (reachable via plain WeatherState
 * numeric fields, per `天候予測システム.ERB:956-1160`) plus the "…未発令"
 * fallthrough from an all-zero state.
 */

import { describe, it, expect } from "vitest";
import {
  getWeatherWarningHeavyRain,
  getWeatherWarningHeavySnowfall,
  getWeatherWarningStorm,
  getWeatherWarningLightning,
  getWeatherWarningCold,
  getWeatherWarningAvalanche,
  activeWeatherWarnings,
  isWarningActive,
} from "../../../runtime/weather/warnings.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { getWeatherState } from "../../../runtime/state/weather-state.js";

/** Fresh state; `season`/date pick a benign weather index so the
 *  weather-driven warning branches (weather==大雨/暴雨) don't fire in
 *  fallthrough tests. hour 8 spring → 少云 (index 0). */
function makeState(season = 1, hourOfDay = 8): GameState {
  return {
    time: { tickValue: hourOfDay * 60, dayIndex: 0, hourOfDay, season, date: 1 },
    master: { charaNum: 0, location: "神社:境内", state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("Weather S5 — 大雨 (HEAVY_RAIN)", () => {
  it("continuousRainfall>=15 → 大雨特別警報", () => {
    const s = makeState();
    getWeatherState(s).continuousRainfall = 15;
    expect(getWeatherWarningHeavyRain(s)).toBe("大雨特別警報");
  });
  it("continuousRainfall>=5 → 大雨警報 / >=1 → 大雨注意報", () => {
    const s = makeState();
    getWeatherState(s).continuousRainfall = 5;
    expect(getWeatherWarningHeavyRain(s)).toBe("大雨警報");
    getWeatherState(s).continuousRainfall = 1;
    expect(getWeatherWarningHeavyRain(s)).toBe("大雨注意報");
  });
  it("all-zero → 大雨注意報未発令 (not active)", () => {
    const w = getWeatherWarningHeavyRain(makeState());
    expect(w).toBe("大雨注意報未発令");
    expect(isWarningActive(w)).toBe(false);
  });
});

describe("Weather S5 — 大雪 (HEAVY_SNOWFALL)", () => {
  it("continuousSnowfall>=30 → 大雪特別警報", () => {
    const s = makeState(4);
    getWeatherState(s).continuousSnowfall = 30;
    expect(getWeatherWarningHeavySnowfall(s)).toBe("大雪特別警報");
  });
  it("continuousSnowfall>=15 → 大雪警報 / >=5 → 大雪注意報", () => {
    const s = makeState(4);
    getWeatherState(s).continuousSnowfall = 15;
    expect(getWeatherWarningHeavySnowfall(s)).toBe("大雪警報");
    getWeatherState(s).continuousSnowfall = 5;
    expect(getWeatherWarningHeavySnowfall(s)).toBe("大雪注意報");
  });
  it("all-zero → 大雪注意報未発令", () => {
    expect(getWeatherWarningHeavySnowfall(makeState())).toBe("大雪注意報未発令");
  });
});

describe("Weather S5 — 暴風 (STORM)", () => {
  it("windVelocity>=3 → 暴風特別警報", () => {
    const s = makeState();
    getWeatherState(s).windVelocity = 3;
    expect(getWeatherWarningStorm(s)).toBe("暴風特別警報");
  });
  it("windVelocity>=2 → 暴風警報 / >=1 → 強風注意報", () => {
    const s = makeState();
    getWeatherState(s).windVelocity = 2;
    expect(getWeatherWarningStorm(s)).toBe("暴風警報");
    getWeatherState(s).windVelocity = 1;
    expect(getWeatherWarningStorm(s)).toBe("強風注意報");
  });
  it("all-zero → 強風注意報未発令", () => {
    expect(getWeatherWarningStorm(makeState())).toBe("強風注意報未発令");
  });
});

describe("Weather S5 — 雷 (LIGHTNING)", () => {
  it("梅雨 heat+frontal thunderstorm → 雷注意報", () => {
    const s = makeState();
    const w = getWeatherState(s);
    // isRainySeason1[0]=1 & powerWarmAir>=4 & instability<=0 → heat true;
    // isRainySeason1[1]=1 → frontal true. instability 0 (not <=-2) so it's
    // the plain 雷注意報 branch, not 竜巻.
    w.isRainySeason1 = [1, 1];
    w.powerWarmAir = 4;
    w.atmosphericInstability = 0;
    expect(getWeatherWarningLightning(s)).toBe("雷注意報");
  });
  it("all-zero → 雷注意報未発令", () => {
    expect(getWeatherWarningLightning(makeState())).toBe("雷注意報未発令");
  });
});

describe("Weather S5 — 低温 (COLD)", () => {
  it("powerColdAir==5 & spring → 低温注意報", () => {
    const s = makeState(1);
    getWeatherState(s).powerColdAir = 5;
    expect(getWeatherWarningCold(s)).toBe("低温注意報");
  });
  it("isColdCropDamage>=2 → 低温注意報 (crop-damage fed)", () => {
    const s = makeState(2); // summer, so the powerColdAir branch can't fire
    getWeatherState(s).isColdCropDamage = 2;
    expect(getWeatherWarningCold(s)).toBe("低温注意報");
  });
  it("all-zero → 低温注意報未発令", () => {
    expect(getWeatherWarningCold(makeState())).toBe("低温注意報未発令");
  });
});

describe("Weather S5 — なだれ (AVALANCHE)", () => {
  it("possibilityAvalanche>=1 → なだれ注意報", () => {
    const s = makeState(4);
    getWeatherState(s).possibilityAvalanche = 1;
    expect(getWeatherWarningAvalanche(s)).toBe("なだれ注意報");
  });
  it("snowCoverage+continuousSnowfall>=10 → なだれ注意報", () => {
    const s = makeState(4);
    const w = getWeatherState(s);
    w.snowCoverage = 6;
    w.continuousSnowfall = 4;
    expect(getWeatherWarningAvalanche(s)).toBe("なだれ注意報");
  });
  it("all-zero → なだれ注意報未発令", () => {
    expect(getWeatherWarningAvalanche(makeState())).toBe("なだれ注意報未発令");
  });
});

describe("Weather S5 — activeWeatherWarnings aggregate", () => {
  it("all-zero benign state → no active warnings", () => {
    expect(activeWeatherWarnings(makeState())).toEqual([]);
  });
  it("collects only the active (non-未発令) warnings", () => {
    const s = makeState();
    getWeatherState(s).continuousRainfall = 15; // 大雨特別警報
    getWeatherState(s).windVelocity = 3; // 暴風特別警報
    const active = activeWeatherWarnings(s);
    expect(active).toContain("大雨特別警報");
    expect(active).toContain("暴風特別警報");
    expect(active.every((w) => !w.endsWith("未発令"))).toBe(true);
  });
});
