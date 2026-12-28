import { describe, expect, it } from "vitest";

import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { ABL_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { addItem } from "../../../runtime/state/items.js";
import { WEATHER_ID, WIND_ID, COMMON_REGION } from "../../../runtime/weather/constants.js";
import { weatherStatusShow } from "../../../runtime/weather/display.js";
import { weatherChangeDiaryEvent, weatherChangeText } from "../../../runtime/weather/text-events.js";
import {
  ITEM_BROKEN_UMBRELLA,
  ITEM_FOLDING_UMBRELLA,
  umbrellaDamageForWeather,
  weatherCheckUmbrella,
} from "../../../runtime/weather/umbrella.js";
import { comf496HandlerEntry } from "../../../runtime/command/comf/defs/comf496.js";
import { dragonGodStatue627HandlerEntry } from "../../../runtime/command/handlers/dragon-god-statue.js";
import type { CommandContext } from "../../../runtime/command/types.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function commandCtx(commandNo: number, state = buildEmptyGameState()): CommandContext {
  return { state, actor: 0, target: 0, commandNo, rng: zeroRng, now: () => 0 };
}

describe("weather S7 display + text", () => {
  it("surfaces warning, wind, thunder-capable weather data for player-visible UI", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.time = { tickValue: 8 * 60, dayIndex: 0, hourOfDay: 8, season: 2, date: 1 };
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.暴雨;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.暴风;
    w.continuousRainfall = 16;

    const info = weatherStatusShow(s);

    expect(info.visible).toBe(true);
    expect(info.weatherName).toBe("暴雨");
    expect(info.windName).toBe("暴风");
    expect(info.warnings).toContain("大雨特別警報");
    expect(info.summary).toContain("大雨特別警報");
  });

  it("ports representative weather-change prose and keeps ASK_DIARY as a player diary candidate", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";

    expect(weatherChangeText(s, WEATHER_ID.雨, WEATHER_ID.晴, 4)).toContain("彩虹");

    const diary = weatherChangeDiaryEvent(s, "台风");
    expect(diary.lines.join("\n")).toContain("台风");
    expect(diary.lines.join("\n")).toContain("日记候选");
    expect(diary.label).toBe("台风来袭了");
  });
});

describe("weather S7 umbrella", () => {
  it("matches WEATHERCHECK damage bands", () => {
    expect(umbrellaDamageForWeather(WEATHER_ID.雾雨)).toBe(1);
    expect(umbrellaDamageForWeather(WEATHER_ID.雨夹雪)).toBe(5);
    expect(umbrellaDamageForWeather(WEATHER_ID.雨)).toBe(2);
    expect(umbrellaDamageForWeather(WEATHER_ID.大雨)).toBe(50);
  });

  it("breaks the foldable umbrella and creates a broken umbrella item", () => {
    const s = buildEmptyGameState();
    addItem(s, ITEM_FOLDING_UMBRELLA, 1);
    s.flagStore[FLAG_ID.折畳伞耐久度] = 9990;

    const result = weatherCheckUmbrella(s, { weatherId: WEATHER_ID.大雨, lapse: 1 });

    expect(result.broke).toBe(true);
    expect(result.state.items?.[ITEM_FOLDING_UMBRELLA] ?? 0).toBe(0);
    expect(result.state.items?.[ITEM_BROKEN_UMBRELLA]).toBe(1);
    expect(result.messages.join("\n")).toContain("伞坏掉了");
  });
});

describe("weather S7 command wiring", () => {
  it("COMF496 教養>=2 broadcasts actual weather forecast/warnings", () => {
    const s = buildEmptyGameState();
    s.master.state.ABL[ABL_ID.教養] = 2;
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.暴雨;
    w.continuousRainfall = 16;

    const result = comf496HandlerEntry.handler(commandCtx(496, s));
    const text = result.events[0]?.kind === "NARRATION" ? result.events[0].text : "";

    expect(result.state.time.tickValue).toBe(5);
    expect(text).toContain("天气播报");
    expect(text).toContain("大雨特別警報");
  });

  it("COMF627 is gated to 龍神像 and shows an oracle forecast", () => {
    const s = buildEmptyGameState();
    expect(dragonGodStatue627HandlerEntry.execCheck?.(commandCtx(627, s)).ok).toBe(false);

    s.master.location = "人間之里:龍神像";
    const check = dragonGodStatue627HandlerEntry.execCheck?.(commandCtx(627, s));
    expect(check?.ok).toBe(true);

    const result = dragonGodStatue627HandlerEntry.handler(commandCtx(627, s));
    const text = result.events[0]?.kind === "NARRATION" ? result.events[0].text : "";
    expect(result.state.time.tickValue).toBe(10);
    expect(text).toContain("龍神像");
    expect(text).toContain("预兆");
  });
});
