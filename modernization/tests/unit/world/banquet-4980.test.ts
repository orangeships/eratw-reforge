import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { createRng } from "../../../runtime/command/rng.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { ABL_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { getWeatherState } from "../../../runtime/state/weather-state.js";
import { weatherForecast1Day } from "../../../runtime/weather/prediction.js";
import { currentRegionWeather, qolRegionChangeWeatherSystem } from "../../../runtime/weather/region-override.js";
import { regionIdOfLocation } from "../../../runtime/weather/region-system.js";
import { advanceBanquetsInPlace, scheduleBanquet, supplyShrineBanquet } from "../../../runtime/world/banquet.js";

function roster(ids: number[], day = 5, season = 1, date = 1) {
  const s = buildSeededGameState();
  s.time = { dayIndex: day, tickValue: day * 1440 + 360, hourOfDay: 6, season, date };
  s.charas = {};
  for (const id of ids) {
    s.charas[id] = { charaNum: id, callName: "来客" + id, state: emptyCharaSlotState(), location: "神社:境内" };
  }
  return s;
}

function current(s: GameState) {
  const e = s.worldEvents!.find(event => event.kind === "banquet")!;
  if (e.kind !== "banquet") throw new Error("no party");
  return e;
}

describe("4980 ENKAI_ENTRY reuses the scheduled draw", () => {
  function shrine() {
    const s = roster([1, 2, 10, 11, 12, 13, 14, 15, 16, 97]);
    const rolls = [6, 7, 11, 12, 8];
    return scheduleBanquet(s, { ...createRng(4), int: n => n === 1500 ? 1499 : n === 100 ? rolls.shift()! : 0 }).state;
  }

  it.each([false, true])("materializes the 7 to 12 percent expansion at 2500 once, AI %s", ai => {
    const base = shrine();
    const s = migrateGameState(JSON.parse(JSON.stringify(base)), base).state;
    const event = current(s);
    expect(event.participants).toEqual([1, 2, 10, 11, 12]);
    expect(event.additionalInvitees).toEqual([13, 14, 16]);
    s.charas[16]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    if (ai) s.aiPresentationActive = true;
    s.time.tickValue = event.scheduledStartTick - 14;
    advanceBanquetsInPlace(s);
    const before = current(s);
    const arrival = structuredClone(before.program!.beats[0]);
    const draws: number[] = [];
    const rng = { int(n: number) { draws.push(n); return 1; } };
    expect(supplyShrineBanquet(s, 51, rng)).toBe(1);
    expect(supplyShrineBanquet(s, 51, rng)).toBeUndefined();
    expect(draws).toEqual([1000]);
    expect(before.initialScale).toBe(2500);
    expect(before.program!.beats[0]).toEqual(arrival);
    expect(before.participants).toEqual(ai ? [1, 2, 10, 11, 12] : [1, 2, 10, 11, 12, 13, 14]);
    expect(before.additionalInvitees).toBeUndefined();
    expect(s.flagStore[FLAG_ID.宴会参加者数]).toBe(before.participants.length);
    expect(before.workRemaining[13]).toBe(ai ? undefined : 2500);
    expect(current(migrateGameState(s, base).state).participants).toEqual(before.participants);
  });

  it("never redraws the roster below threshold or for saves lacking a draw", () => {
    for (const legacy of [false, true]) {
      const s = shrine();
      const e = current(s);
      if (legacy) delete e.additionalInvitees;
      const original = e.participants.slice();
      supplyShrineBanquet(s, 561, { int: () => legacy ? 50 : 0 });
      expect(e.participants).toEqual(original);
    }
  });

  it("uses numeric residences across region prefixes for the harvest hosts", () => {
    const s = roster([1, 15, 33, 77, 78], 2, 3, 20);
    s.charas[1]!.state.CFLAG[CFLAG_ID.自宅位置] = 203;
    s.charas[15]!.homeLocation = "人間之里:中央広場";
    s.charas[15]!.state.CFLAG[CFLAG_ID.自宅位置] = 309;
    const e = scheduleBanquet(s, createRng(1)).instance!;
    expect(e.hosts).toEqual([1]);
    expect(e.guests).toEqual([77, 78]);
  });

  it("prefers 恋慕 to 思慕 in the moon-viewing invitation and falls back to Eirin", () => {
    const s = roster([52, 53, 62, 72, 75], 1, 3, 10);
    const schedule = () => scheduleBanquet(s, createRng(14)).events;
    expect(schedule()).toContainEqual(expect.objectContaining({ text: expect.stringContaining("来客72请你") }));
    s.charas[53]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(schedule()).toContainEqual(expect.objectContaining({ text: expect.stringContaining("来客53请你") }));
    s.charas[62]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(schedule()).toContainEqual(expect.objectContaining({ text: expect.stringContaining("来客62请你") }));
  });

  it("admits Shinmyoumaru only on draw zero and keeps the guest out of sleeping dialogue", () => {
    for (const [draw, sleeping, ai] of [[0, 0, false], [1, 0, false], [0, 1, false], [0, 0, true]] as const) {
      const s = roster([71, 97], 1, 1, 8);
      if (ai) s.aiPresentationActive = true;
      s.charas[97]!.state.ABL[ABL_ID.親密] = 8;
      s.charas[71]!.state.CFLAG[CFLAG_ID.睡眠] = sleeping;
      const r = scheduleBanquet(s, { ...createRng(2), int: n => n === 4 ? draw : 0 });
      const invited = draw === 0 && !ai;
      expect(r.instance!.guests).toEqual(invited ? [71] : []);
      r.state.time.tickValue = r.instance!.scheduledStartTick;
      r.state.master.location = r.instance!.venue;
      const events = advanceBanquetsInPlace(r.state).events;
      expect(events.some(e => e.kind === "NARRATION" && e.text.includes("来客71"))).toBe(invited && !sleeping);
    }
  });

  it("uses the rotating host and present leaders, with no disabled police interlude", () => {
    const s = roster([130, 133, 143, 153, 154, 155], 1, 1, 4);
    s.charas[133]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const r = scheduleBanquet(s, createRng(1));
    expect(r.events).toContainEqual(expect.objectContaining({ text: expect.stringContaining("来客155主持") }));
    r.state.time.tickValue = r.instance!.scheduledStartTick;
    r.state.master.location = r.instance!.venue;
    const start = advanceBanquetsInPlace(r.state).events;
    expect(start).toContainEqual(expect.objectContaining({ text: expect.stringContaining("来客130、来客143") }));
    r.state.time.tickValue += r.instance!.program!.beats[5]!.offsetMinutes;
    const later = advanceBanquetsInPlace(r.state).events;
    expect(later.some(e => e.kind === "NARRATION" && /警察|来客133/.test(e.text))).toBe(false);
  });
});

describe("ENKAI_SINKOU Tenshi and the existing weather owner", () => {
  function rainy() {
    const s = roster([1, 34]);
    const w = getWeatherState(s);
    w.gensokyoWeatherSystem.fill(5);
    w.gensokyoWindVeSystem.fill(2);
    const { state, instance } = scheduleBanquet(s, { ...createRng(3), int: () => 0 });
    state.time.tickValue = instance!.scheduledStartTick;
    state.time.dayIndex = Math.floor(state.time.tickValue / 1440);
    state.master.location = instance!.venue;
    return state;
  }

  it("clears only the banquet region once, stays clear through a load and releases the lock the next morning", () => {
    const s = rainy();
    const region = regionIdOfLocation(current(s).venue);
    expect(advanceBanquetsInPlace(s).events.some(e => e.kind === "NARRATION" && e.text.includes("天子"))).toBe(true);
    expect(current(s).phase).toBe("active");
    expect(currentRegionWeather(s)).toMatchObject({ weatherIndex: 0, windIndex: 0 });
    expect(s.weather!.gensokyoWeatherSystem[(region + 1) % 10]).toBe(5);
    expect(s.weather!.forbiddenChangeWeather).toBe(1);
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), s).state;
    restored.weather!.gensokyoWeatherSystem.fill(5);
    qolRegionChangeWeatherSystem(restored);
    expect(currentRegionWeather(restored).weatherIndex).toBe(0);
    expect(advanceBanquetsInPlace(restored, 0).events).toEqual([]);
    weatherForecast1Day(restored, createRng(2));
    expect(restored.weather!.forbiddenChangeWeather).toBe(0);
    expect(restored.weather!.banquetClearDay).toBeUndefined();
  });

  it.each(["sleep", "away", "banned", "ai", "incident", "spell"])("does not override %s", mode => {
    const s = rainy();
    if (mode === "sleep") s.charas[34]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    if (mode === "away") s.charas[34]!.state.CFLAG[CFLAG_ID.同行] = 1;
    if (mode === "banned") s.charas[34]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    if (mode === "ai") s.aiPresentationActive = true;
    if (mode === "spell") s.weather!.forbiddenChangeWeather = 1;
    if (mode === "incident") s.scheduledWeatherIncidents = [{ version: 1, id: "rain", optionId: "rain",
      startTick: s.time.tickValue, endTick: s.time.tickValue + 60, label: "阵雨", weatherId: 5, windId: 2,
      status: "scheduled", idempotencyKey: "rain" }];
    advanceBanquetsInPlace(s);
    expect(current(s).phase).toBe("cancelled");
    expect(currentRegionWeather(s).weatherIndex).toBe(5);
    expect(s.weather!.banquetClearDay).toBeUndefined();
  });
});
