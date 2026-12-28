import type { GameState } from "../state/game-state.js";
import { POOL_MOD, WAKASAGIHIME_ID, poolHasMod } from "../state/pool.js";
import { hasItem, ITEM_ID } from "../state/items.js";
import { currentRegionWeather } from "../weather/region-override.js";

/** Upstream `出掛け先への所要時間.ERB` base matrix for MAPID 0-10. */
const REGION_TRAVEL_MINUTES: readonly (readonly number[])[] = [
  [0, 30, 20, 50, 40, 50, 70, 40, 60, 20, 120],
  [30, 0, 10, 40, 20, 40, 60, 70, 90, 50, 110],
  [20, 10, 0, 30, 20, 30, 50, 60, 80, 40, 100],
  [50, 40, 30, 0, 50, 30, 50, 30, 50, 50, 70],
  [40, 20, 20, 50, 0, 50, 70, 80, 100, 60, 120],
  [50, 40, 30, 30, 50, 0, 20, 60, 80, 70, 100],
  [70, 60, 50, 50, 70, 20, 0, 30, 50, 50, 70],
  [80, 70, 60, 30, 80, 60, 30, 0, 20, 20, 40],
  [100, 90, 80, 50, 100, 80, 50, 20, 0, 40, 20],
  [20, 50, 40, 50, 60, 70, 50, 20, 40, 0, 60],
  [120, 110, 100, 70, 120, 100, 70, 40, 20, 60, 0],
] as const;

const WEATHER_TRAVEL_PERCENT = [100, 100, 100, 100, 120, 200, 120, 150, 150, 300, 120, 150, 120, 150, 400, 200] as const;
const WIND_TRAVEL_PERCENT = [100, 200, 400, 600] as const;

export function dateTravelMinutes(fromMapId: number, toMapId: number, state?: Readonly<GameState>, partner = state?.dateSession?.partner): number | null {
  if (!Number.isInteger(fromMapId) || !Number.isInteger(toMapId) || fromMapId < 0 || fromMapId > 10 || toMapId < 0 || toMapId > 10) return null;
  let minutes = REGION_TRAVEL_MINUTES[fromMapId]![toMapId]!;
  if (state && partner === WAKASAGIHIME_ID && !poolHasMod(state, POOL_MOD.motor)) {
    minutes = Math.trunc(minutes * 3 / 2);
  }
  if (state) {
    const weather = currentRegionWeather(state);
    const base = minutes;
    minutes = Math.trunc(minutes * (WEATHER_TRAVEL_PERCENT[weather.weatherIndex] ?? 100) / 100);
    minutes = Math.trunc(minutes * (WIND_TRAVEL_PERCENT[weather.windIndex] ?? 100) / 100);
    if (hasItem(state, ITEM_ID.レインコート)) minutes -= Math.trunc((minutes - base) / 2);
  }
  if (state && (fromMapId === 10 || toMapId === 10) && hasItem(state, ITEM_ID.月の羽衣)) minutes = Math.min(minutes, 40);
  return minutes;
}

/** Ordinary outings currently have a fixed modern action cost. Lunar journeys
 * additionally pay their original route duration so the robe has its intended effect. */
export function lunarJourneyMinutes(state: Readonly<GameState>, fromMapId: number, toMapId: number): number {
  return fromMapId === 10 || toMapId === 10 ? dateTravelMinutes(fromMapId, toMapId, state) ?? 0 : 0;
}
