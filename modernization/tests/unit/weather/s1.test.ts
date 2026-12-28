/**
 * Weather-system S1 tests — state shape + abnormal-weather side effects.
 *
 * Coverage:
 *  1. `defaultWeatherState` initializes all fields to 0/empty
 *  2. `getWeatherState(state)` lazily creates the state on first access
 *  3. `regionIdOfLocation` maps location prefixes to region ids (通用/三途/月都...)
 *  4. S6-correct IS_NO_WEATHER_SEE / IS_NO_RAIN / IS_NO_TIME_SEE flags
 *  5. Abnormal-weather overlay: 台風 (9) 户外 理性 -1
 *  6. Abnormal-weather overlay: 暴风雪 (10) 男性跳过
 *  7. Abnormal-weather overlay: 黄沙 (12) 気力 -1
 *  8. Abnormal-weather overlay: 烈日 (13) 体力 -1
 *  9. Abnormal-weather overlay: 极光 (14) TSP -1
 * 10. Abnormal-weather overlay: 7/8/11 (pantsu/pink_wind/diamond_dust) 不扣 BASE
 * 11. Abnormal-weather overlay: 室内 location 不扣 BASE
 * 12. Diamond-dust recovery multiplier: 異常気象=11 → ×0.5
 * 13. Clock advanceClock 跨时段 → 懒初始化 weather + 应用异常气象（S0 后无 event）
 * 14. Clock advanceClock 异常气象副作用在 master 户外时生效
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  defaultWeatherState,
  ensureWeatherState,
} from "../../../runtime/state/weather-state.js";
import {
  applyAbnormalWeather,
  currentAbnormal,
  diamondDustRecoveryMultiplier,
  ABNORMAL_WEATHER,
} from "../../../runtime/weather/abnormal-weather.js";
import {
  regionIdOfLocation,
  isNoWeatherSee,
  isNoRain,
  isNoTimeSee,
  isNoSeasonChange,
  isNoWeatherSeeLocation,
  REGION_ID,
} from "../../../runtime/weather/region-flags.js";
import { FLAG_ID, BASE_ID } from "../../../runtime/state/settlement.js";
import { advanceClock } from "../../../runtime/world/clock.js";
import { emptyCharaSlotState, type GameState, type CharaSlot } from "../../../runtime/state/game-state.js";
import type { ObservationEvent } from "../../../schemas/types.js";
import { currentTimezone } from "../../../runtime/state/weather.js";

/* -------------------------------------------------------------- *
 * Test fixtures                                                   *
 * -------------------------------------------------------------- */

function makeMaster(overrides: Partial<CharaSlot> = {}): CharaSlot {
  return {
    charaNum: 0,
    callName: "你",
    location: "神社:境内",
    state: {
      ...emptyCharaSlotState(),
      BASE: { 0: 1000, 1: 1000, 2: 1000, 11: 800, 8: 500, 6: 800 } as Record<number, number>,
      MAXBASE: { 0: 1000, 1: 1000, 2: 1000, 11: 1000, 8: 1000, 6: 1000 } as Record<number, number>,
      TALENT: {} as Record<number, number>,
    },
    ...overrides,
  };
}

function makeState(masterOverrides: Partial<CharaSlot> = {}): GameState {
  return {
    master: makeMaster(masterOverrides),
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 }, // 08:00 朝
    flagStore: {},
    ex: {},
    tcvar: {},
    eventLog: [],
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    charas: {},
  } as GameState;
}

/* -------------------------------------------------------------- *
 * 1. State shape                                                  *
 * -------------------------------------------------------------- */

describe("weather-state (S1)", () => {
  it("defaultWeatherState initializes all fields to 0/empty", () => {
    const w = defaultWeatherState();
    expect(w.weatherTimezone).toBe(0);
    expect(w.windVelocity).toBe(0);
    expect(w.continuousRainfall).toBe(0);
    expect(w.nowWeatherControl).toBe(0);
    expect(w.nowTerm).toBe(0);
    expect(w.powerColdAir).toBe(0);
    expect(w.powerWarmAir).toBe(0);
    expect(w.yearWeatherControl).toBe(0);
    expect(w.isColdLow).toBe(0);
    expect(w.isSojLow).toBe(0);
    expect(w.isSouthernLow).toBe(0);
    expect(w.isTyphoon).toEqual([0, 0, 0, 0]);
    expect(w.isLinerRainband).toEqual([0, 0]);
    expect(w.canStratus).toBe(0);
    expect(w.canCumulus).toEqual([0, 0, 0]);
    expect(w.gensokyoWeatherSystem).toHaveLength(10);
    expect(w.gensokyoWeatherSystem.every((x) => x === 0)).toBe(true);
    expect(w.gensokyoWindVeSystem).toHaveLength(10);
    expect(w.gensokyoRainbowSystem).toHaveLength(10);
  });

  it("ensureWeatherState lazily creates state on first access", () => {
    const s = makeState();
    expect(s.weather).toBeUndefined();
    const w = ensureWeatherState(s);
    expect(s.weather).toBeDefined();
    expect(w).toBe(s.weather);
    expect(w.weatherTimezone).toBe(0);

    // Second call returns same instance
    const w2 = ensureWeatherState(s);
    expect(w2).toBe(w);
  });
});

/* -------------------------------------------------------------- *
 * 2. Region flags                                                 *
 * -------------------------------------------------------------- */

describe("region-flags (S1)", () => {
  it("regionIdOfLocation maps prefixes correctly", () => {
    expect(regionIdOfLocation("")).toBe(REGION_ID.通用);
    expect(regionIdOfLocation("神社:境内")).toBe(REGION_ID.通用);
    expect(regionIdOfLocation("人間之里:中央広場")).toBe(REGION_ID.通用);
    expect(regionIdOfLocation("三途之川")).toBe(REGION_ID.三途);
    expect(regionIdOfLocation("彼岸:花畑")).toBe(REGION_ID.彼岸);
    expect(regionIdOfLocation("冥界:白玉楼")).toBe(REGION_ID.冥界);
    expect(regionIdOfLocation("死神の部屋")).toBe(REGION_ID.冥界);
    expect(regionIdOfLocation("地狱:旧都")).toBe(REGION_ID.地狱);
    expect(regionIdOfLocation("地底:街道")).toBe(REGION_ID.旧狱);
    expect(regionIdOfLocation("旧地狱:灼熱地獄")).toBe(REGION_ID.旧狱);
    expect(regionIdOfLocation("天界:天上")).toBe(REGION_ID.天界);
    expect(regionIdOfLocation("梦境:夢")).toBe(REGION_ID.梦境);
    expect(regionIdOfLocation("月都:月の都")).toBe(REGION_ID.月都);
    expect(regionIdOfLocation("魔界:魔理沙の家")).toBe(REGION_ID.魔界);
  });

  it("IS_NO_WEATHER_SEE follows qol_weather.ERB S6 rules", () => {
    expect(isNoWeatherSee(REGION_ID.彼岸)).toBe(true);
    expect(isNoWeatherSee(REGION_ID.月都)).toBe(true);
    expect(isNoWeatherSee(REGION_ID.梦境)).toBe(true);
    expect(isNoWeatherSee(REGION_ID.旧狱)).toBe(true);
    expect(isNoWeatherSee(REGION_ID.魔界)).toBe(true);
    expect(isNoWeatherSee(REGION_ID.通用)).toBe(false);
    expect(isNoWeatherSee(REGION_ID.三途)).toBe(false);
    expect(isNoWeatherSee(REGION_ID.地狱)).toBe(false);
    expect(isNoWeatherSeeLocation("浅间净秽山")).toBe(true);
  });

  it("IS_NO_RAIN follows no-rain regions from qol_weather.ERB", () => {
    expect(isNoRain(REGION_ID.彼岸)).toBe(true);
    expect(isNoRain(REGION_ID.地狱)).toBe(true);
    expect(isNoRain(REGION_ID.旧狱)).toBe(true);
    expect(isNoRain(REGION_ID.天界)).toBe(true);
    expect(isNoRain(REGION_ID.月都)).toBe(true);
    expect(isNoRain(REGION_ID.梦境)).toBe(true);
    expect(isNoRain(REGION_ID.魔界)).toBe(true);
    expect(isNoRain(REGION_ID.通用)).toBe(false);
    expect(isNoRain(REGION_ID.三途)).toBe(false);
    expect(isNoRain(REGION_ID.冥界)).toBe(false);
  });

  it("IS_NO_TIME_SEE follows timeless regions from qol_weather.ERB", () => {
    expect(isNoTimeSee(REGION_ID.三途)).toBe(true);
    expect(isNoTimeSee(REGION_ID.彼岸)).toBe(true);
    expect(isNoTimeSee(REGION_ID.地狱)).toBe(true);
    expect(isNoTimeSee(REGION_ID.旧狱)).toBe(true);
    expect(isNoTimeSee(REGION_ID.梦境)).toBe(true);
    expect(isNoTimeSee(REGION_ID.魔界)).toBe(true);
    expect(isNoTimeSee(REGION_ID.通用)).toBe(false);
    expect(isNoTimeSee(REGION_ID.月都)).toBe(false);
  });

  it("IS_NO_SEASON_CHANGE follows no-season regions from qol_weather.ERB", () => {
    expect(isNoSeasonChange(REGION_ID.三途)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.彼岸)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.地狱)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.天界)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.梦境)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.月都)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.魔界)).toBe(true);
    expect(isNoSeasonChange(REGION_ID.通用)).toBe(false);
    expect(isNoSeasonChange(REGION_ID.旧狱)).toBe(false);
  });
});

/* -------------------------------------------------------------- *
 * 3. Abnormal-weather side effects                                *
 * -------------------------------------------------------------- */

describe("abnormal-weather (S1)", () => {
  let s: GameState;

  beforeEach(() => {
    s = makeState();
  });

  function setAbnormal(value: number) {
    s.flagStore[FLAG_ID.異常気象] = value;
  }

  it("abnormal=0 → 不扣 BASE", () => {
    setAbnormal(0);
    const before = s.master.state.BASE![BASE_ID.理性];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(Object.keys(deltas)).toHaveLength(0);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(before);
  });

  it("abnormal=9 台风 户外 → 理性 -1", () => {
    setAbnormal(ABNORMAL_WEATHER.TYPHOON);
    const before = s.master.state.BASE![BASE_ID.理性];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(deltas[BASE_ID.理性]).toBe(-10);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(before - 10);
  });

  it("abnormal=9 台风 室内 → 不扣", () => {
    setAbnormal(ABNORMAL_WEATHER.TYPHOON);
    const before = s.master.state.BASE![BASE_ID.理性];
    // 室内（INROOM() != 0）：神社:居間 有 PLACE_INDOOR → 不受异常气象影响
    const deltas = applyAbnormalWeather(s, s.master, "神社:居間");
    expect(deltas[BASE_ID.理性]).toBeUndefined();
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(before);
  });

  it("abnormal=9 台风 私室（室内）→ 不扣（回归：旧关键字启发漏判 私室 为室外）", () => {
    // 神社:霊夢私室 有 PLACE_INDOOR（INROOM()==1）但房名不含旧启发的任何
    // 关键字（居間/寝室/…/堂/楼）。旧占位启发会把它误判成室外 → 错误扣 BASE；
    // 换成权威 inRoom（读 place-flags 場所_屋内）后正确判为室内 → 不扣。
    setAbnormal(ABNORMAL_WEATHER.TYPHOON);
    const before = s.master.state.BASE![BASE_ID.理性];
    const deltas = applyAbnormalWeather(s, s.master, "神社:霊夢私室");
    expect(deltas[BASE_ID.理性]).toBeUndefined();
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(before);
  });

  it("abnormal=10 暴风雪 男性跳过", () => {
    setAbnormal(ABNORMAL_WEATHER.BLIZZARD);
    s.master.state.TALENT![140] = 1; // 男人
    const before = s.master.state.BASE![BASE_ID.精力];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(deltas[BASE_ID.精力]).toBeUndefined();
    expect(s.master.state.BASE![BASE_ID.精力]).toBe(before);
  });

  it("abnormal=10 暴风雪 女性户外 → 精力 -1", () => {
    setAbnormal(ABNORMAL_WEATHER.BLIZZARD);
    // master 默认无 男人 talent
    const before = s.master.state.BASE![BASE_ID.精力];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(deltas[BASE_ID.精力]).toBe(-10);
    expect(s.master.state.BASE![BASE_ID.精力]).toBe(before - 10);
  });

  it("abnormal=12 黄沙 → 気力 -1", () => {
    setAbnormal(ABNORMAL_WEATHER.SANDSTORM);
    const before = s.master.state.BASE![BASE_ID.気力];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(deltas[BASE_ID.気力]).toBe(-10);
    expect(s.master.state.BASE![BASE_ID.気力]).toBe(before - 10);
  });

  it("abnormal=13 烈日 → 体力 -1", () => {
    setAbnormal(ABNORMAL_WEATHER.SCORCHING);
    const before = s.master.state.BASE![BASE_ID.体力];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(deltas[BASE_ID.体力]).toBe(-10);
    expect(s.master.state.BASE![BASE_ID.体力]).toBe(before - 10);
  });

  it("abnormal=14 极光 → TSP -1", () => {
    setAbnormal(ABNORMAL_WEATHER.AURORA);
    const before = s.master.state.BASE![BASE_ID.TSP];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(deltas[BASE_ID.TSP]).toBe(-10);
    expect(s.master.state.BASE![BASE_ID.TSP]).toBe(before - 10);
  });

  it("abnormal=7 胖次 不扣 BASE", () => {
    setAbnormal(ABNORMAL_WEATHER.PANTSU);
    const beforeRational = s.master.state.BASE![BASE_ID.理性];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(Object.keys(deltas)).toHaveLength(0);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(beforeRational);
  });

  it("abnormal=8 桃色之风 不扣 BASE", () => {
    setAbnormal(ABNORMAL_WEATHER.PINK_WIND);
    const beforeRational = s.master.state.BASE![BASE_ID.理性];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(Object.keys(deltas)).toHaveLength(0);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(beforeRational);
  });

  it("abnormal=11 钻石尘 不扣 BASE", () => {
    setAbnormal(ABNORMAL_WEATHER.DIAMOND_DUST);
    const beforeRational = s.master.state.BASE![BASE_ID.理性];
    const deltas = applyAbnormalWeather(s, s.master, s.master.location);
    expect(Object.keys(deltas)).toHaveLength(0);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(beforeRational);
  });

  it("currentAbnormal: 缺失 → 0", () => {
    expect(currentAbnormal(s)).toBe(0);
    s.flagStore[FLAG_ID.異常気象] = 9;
    expect(currentAbnormal(s)).toBe(9);
  });

  it("diamondDustRecoveryMultiplier: 11 → 0.5; 其他 → 1.0", () => {
    expect(diamondDustRecoveryMultiplier(s)).toBe(1.0);
    setAbnormal(11);
    expect(diamondDustRecoveryMultiplier(s)).toBe(0.5);
    setAbnormal(9);
    expect(diamondDustRecoveryMultiplier(s)).toBe(1.0);
  });
});

/* -------------------------------------------------------------- *
 * 4. Clock integration                                            *
 * -------------------------------------------------------------- */

describe("clock + weather-system integration (S1)", () => {
  it("advanceClock 跨时段 → lazy-init weather state + 应用异常气象", () => {
    // S0 (DAY-CYCLE-PLAN §S0) 删除了 S1 脚手架 `[weather-system] hour-band`
    // 调试 STATUS_MESSAGE，天气 tick 不再发玩家可见 event。本测试改断
    // **状态副作用**（这才是上游忠实行为）：weather 懒初始化、记录新时段、
    // 台风户外扣理性。
    const s = makeState();
    s.master.location = "神社:境内";
    s.flagStore[FLAG_ID.異常気象] = 9; // 台风

    const initialRational = s.master.state.BASE![BASE_ID.理性];
    expect(s.weather).toBeUndefined();

    const t = () => 12345;
    advanceClock(s, 240, t); // +4h, 08→12 跨 9 时段 (朝→昼前)
    expect(s.weather).toBeDefined();
    // weather state 记录新时段
    expect(s.weather!.weatherTimezone).toBe(currentTimezone(12)); // 5 (昼過ぎ)

    // 08:00→12:00 crosses both 09:00 and 12:00 weather boundaries. Long
    // advances must match two ordinary advances, so the outdoor typhoon
    // penalty is applied twice rather than only at the endpoint.
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(initialRational - 20);
  });

  it("advanceClock 不跨时段 → 不发 WEATHER_TICK、不应用异常气象", () => {
    const s = makeState();
    s.master.location = "神社:境内";
    s.flagStore[FLAG_ID.異常気象] = 9;

    const initialRational = s.master.state.BASE![BASE_ID.理性];
    const { events } = advanceClock(s, 30, () => 1); // 08:00 → 08:30 不跨段
    const weatherEvents = events.filter((e) => e.kind === "STATUS_MESSAGE");
    expect(weatherEvents.length).toBe(0);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(initialRational);
  });

  it("long weather advances equal the same elapsed time split at boundaries", () => {
    const oneShot = makeState();
    const stepped = makeState();
    oneShot.master.location = "神社:境内";
    stepped.master.location = "神社:境内";
    oneShot.flagStore[FLAG_ID.異常気象] = 9;
    stepped.flagStore[FLAG_ID.異常気象] = 9;
    const initialRational = oneShot.master.state.BASE![BASE_ID.理性];

    // 08:00→23:00 crosses 09/12/15/18/21. This is the exact shape used by
    // long sleeps and must not be weaker than ordinary one-hour advances.
    advanceClock(oneShot, 900, () => 1);
    for (let i = 0; i < 15; i++) advanceClock(stepped, 60, () => 1);

    expect(oneShot.master.state.BASE![BASE_ID.理性])
      .toBe(stepped.master.state.BASE![BASE_ID.理性]);
    expect(oneShot.master.state.BASE![BASE_ID.理性]).toBe(initialRational - 50);
  });

  it("advanceClock 时间停止 → weather-system 不触发", () => {
    const s = makeState();
    s.master.location = "神社:境内";
    s.flagStore[FLAG_ID.時間停止] = 1;
    s.flagStore[FLAG_ID.異常気象] = 9;
    const initialRational = s.master.state.BASE![BASE_ID.理性];
    const { events } = advanceClock(s, 240, () => 1);
    expect(events.filter((e) => e.kind === "TIME_TICK")).toHaveLength(0);
    expect(events.filter((e) => e.kind === "STATUS_MESSAGE")).toHaveLength(0);
    expect(s.master.state.BASE![BASE_ID.理性]).toBe(initialRational);
  });
});
