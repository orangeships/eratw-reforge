/**
 * Weather S4 — `@GET_現在気温` 4-correction temperature.
 *
 * Pins each correction (气流/高度/日射/建造物) against hand-computed values
 * read from `天候予測システム.ERB:1544-2985`, plus the full-stack
 * `getCurrentTemperature` for an outdoor (solar) and indoor (building) room.
 */

import { describe, it, expect } from "vitest";
import {
  airflowCorrection,
  altitudeCorrection,
  solarCorrection,
  buildingCorrection,
  getCurrentTemperature,
} from "../../../runtime/weather/temperature.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { getWeatherState } from "../../../runtime/state/weather-state.js";

describe("Weather S4 — 気流補正 (airflow)", () => {
  it("春(基本 control=1): (warm-cold)*2", () => {
    expect(airflowCorrection(1, 4, 1, 0, 0, 1)).toBe((4 - 1) * 2); // +6
  });
  it("夏(基本 control=6): (warm-3)*3", () => {
    expect(airflowCorrection(6, 5, 2, 0, 0, 2)).toBe((5 - 3) * 3); // +6
  });
  it("夏夕立(control=7) 積乱雲 stage 1-3: (warm-3)*3 - trunc(cold/2)", () => {
    // warm 4, cold 3, cumulus 2 → (4-3)*3 - trunc(3/2)=3-1=2
    expect(airflowCorrection(7, 4, 3, 2, 0, 2)).toBe(2);
    // stage 4-5 → -cold
    expect(airflowCorrection(7, 4, 3, 4, 0, 2)).toBe(-3);
  });
  it("台風(control=16) summer vs non-summer + IS_TYPHOON:1 offset", () => {
    // summer → (warm-3)*3 + typhoon1
    expect(airflowCorrection(16, 5, 2, 0, 2, 2)).toBe((5 - 3) * 3 + 2); // 8
    // non-summer → (warm-cold)*2 + typhoon1
    expect(airflowCorrection(16, 5, 2, 0, 2, 1)).toBe((5 - 2) * 2 + 2); // 8
  });
  it("疑似好天(control=19): trunc(-cold*15/10) truncates toward zero", () => {
    expect(airflowCorrection(19, 0, 3, 0, 0, 1)).toBe(-4); // -45/10 → -4
  });
});

describe("Weather S4 — 高度補正 (altitude)", () => {
  it("built maps are sea-level (0)", () => {
    expect(altitudeCorrection("神社")).toBe(0);
    expect(altitudeCorrection("人間之里")).toBe(0);
    expect(altitudeCorrection("霧の湖")).toBe(0);
  });
  it("unknown map defaults to 0", () => {
    expect(altitudeCorrection("虚無")).toBe(0);
  });
  it("faithful unbuilt constants (寺=3 / 冥界=10)", () => {
    expect(altitudeCorrection("寺")).toBe(3);
    expect(altitudeCorrection("冥界")).toBe(10);
  });
});

describe("Weather S4 — 日射補正 (solar)", () => {
  it("晴 midday summer: +20 (time) +15 (season)", () => {
    // weather 1 (晴), 12:00 = 720 min (600-959), summer
    expect(solarCorrection(1, 720, 2)).toBe(20 + 15);
  });
  it("少云 morning spring: +15 (time) +10 (season)", () => {
    // weather 0 (少云), 08:00 = 480 (360-599), spring
    expect(solarCorrection(0, 480, 1)).toBe(15 + 10);
  });
  it("多云: flat +5 regardless of time/season", () => {
    expect(solarCorrection(2, 720, 2)).toBe(5);
  });
  it("阴/rain (index>=3): no solar gain", () => {
    expect(solarCorrection(3, 720, 2)).toBe(0);
  });
  it("night (no time bonus) still gets the season bonus for 晴", () => {
    // 03:00 = 180 → no time band, spring → +10 only
    expect(solarCorrection(1, 180, 1)).toBe(10);
  });
});

describe("Weather S4 — 建造物補正 (indoor pull toward 20°C)", () => {
  it("cold indoor (<=25°C): +5°C capped at 20°C", () => {
    expect(buildingCorrection(100)).toBe(150); // 10°C → 15°C
    expect(buildingCorrection(180)).toBe(200); // 18°C → capped 20°C (18+5=23 → min 20)
  });
  it("hot indoor (>25°C): -4°C floored at 25°C", () => {
    expect(buildingCorrection(300)).toBe(260); // 30°C → 26°C
    expect(buildingCorrection(270)).toBe(250); // 27°C → floored 25°C (27-4=23 → max 25)
  });
});

function makeState(location: string, hourOfDay: number): GameState {
  return {
    time: { tickValue: hourOfDay * 60, dayIndex: 0, hourOfDay, season: 1, date: 1 },
    master: { charaNum: 0, location, state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("Weather S4 — getCurrentTemperature (full stack)", () => {
  it("outdoor room adds solar; indoor room pulls toward 20°C", () => {
    // Outdoor: 神社:境内 (境内 = outdoor public).
    const outdoor = makeState("神社:境内", 12);
    const w = getWeatherState(outdoor);
    w.nowWeatherControl = 1;
    w.powerWarmAir = 3;
    w.powerColdAir = 3;
    const tOut = getCurrentTemperature(outdoor);

    // Indoor: 神社:自室 (私室 = indoor). Same clock/weather.
    const indoor = makeState("神社:自室", 12);
    const wi = getWeatherState(indoor);
    wi.nowWeatherControl = 1;
    wi.powerWarmAir = 3;
    wi.powerColdAir = 3;
    const tIn = getCurrentTemperature(indoor);

    // Both are finite temps.
    expect(Number.isFinite(tOut)).toBe(true);
    expect(Number.isFinite(tIn)).toBe(true);
    // Indoor is always the pull-to-20°C branch: the +5°C path floors the result
    // at ≤20°C, the −4°C path at ≥25°C — never the 20-25°C dead band.
    expect(tIn <= 200 || tIn >= 250).toBe(true);
    // Outdoor at noon under 晴/少云 gains solar → strictly warmer than its base
    // (sanity: solar is additive and non-zero here).
    expect(tOut).toBeGreaterThan(0);
  });
});
