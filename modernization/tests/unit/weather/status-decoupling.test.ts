import { describe, expect, it } from "vitest";

import type { GameState } from "../../../runtime/state/game-state.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { WEATHER_ID, COMMON_REGION } from "../../../runtime/weather/constants.js";
import {
  currentRegionWeather,
  formatRegionWeather,
  qolForceSetRegionWeatherSystem,
} from "../../../runtime/weather/region-override.js";
import { weatherStatusShow } from "../../../runtime/weather/display.js";
import { weatherNameNow } from "../../../runtime/state/weather.js";

/**
 * Regression — the status-bar weather NAME must reflect the SIMULATED weather
 * (`gensokyoWeatherSystem`), never the vestigial `weatherIndexApprox` formula.
 *
 * Two readers feed the status bar: the main line (`currentRegionWeather`) and
 * the region-detail line (`weatherStatusShow`). Before this fix they diverged:
 *   - `currentRegionWeather` fell back to the approximation when `state.weather`
 *     was undefined (fresh game / not yet ticked);
 *   - `weatherStatusShow` raw-read the region array and skipped region derivation
 *     (so characteristic regions like 天界 showed 少云 instead of 晴).
 * Both now resolve through the single `currentRegionWeather` selector.
 */

function stateAt(location: string, season = 1, date = 5, hour = 7): GameState {
  return {
    time: { tickValue: hour * 60, dayIndex: 0, hourOfDay: hour, season, date },
    master: { charaNum: 0, callName: "你", location, state: {} },
    charas: {},
    flagStore: {},
  } as unknown as GameState;
}

describe("weather status name — no approximation decoupling", () => {
  it("fresh game (state.weather undefined) shows the sim default, not the approximation", () => {
    const s = stateAt("神社:居間", 1, 5, 7);
    expect(s.weather).toBeUndefined();

    const main = formatRegionWeather(currentRegionWeather(s));
    const detail = weatherStatusShow(s).weatherName;

    // The sim's canonical fresh value is 少云 (ensureWeatherState fills 0).
    expect(main).toBe("少云");
    expect(detail).toBe("少云");
    expect(main).toBe(detail);

    // Guard: the approximation formula for this moment is something else, and
    // MUST NOT leak into the display.
    expect(weatherNameNow(s.time)).not.toBe("少云");
  });

  it("both status readers agree on a characteristic region (天界 derives 晴) even before a tick", () => {
    const s = stateAt("天界:天上");
    const main = formatRegionWeather(currentRegionWeather(s));
    const detail = weatherStatusShow(s).weatherName;
    expect(main).toBe("晴");
    expect(detail).toBe("晴");
  });

  it("a genuinely-simulated weather value drives both readers", () => {
    const s = stateAt("神社:居間");
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.大雨;

    expect(formatRegionWeather(currentRegionWeather(s))).toBe("大雨");
    expect(weatherStatusShow(s).weatherName).toBe("大雨");
  });

  it("a simulated 少云(0) forced at a region is respected, not overwritten", () => {
    const s = stateAt("神社:居間");
    qolForceSetRegionWeatherSystem(s, WEATHER_ID.雨);
    expect(formatRegionWeather(currentRegionWeather(s))).toBe("雨");
    expect(weatherStatusShow(s).weatherName).toBe("雨");
  });
});
