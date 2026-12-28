/** COM445's active QoL gathering pools, seasonal rules and weighted draw. */
import type { CharaSlot, GameState } from "./game-state.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "./settlement.js";
import { hasItem, itemCount } from "./items.js";
import { getTflag, TFLAG_ID } from "./tflag.js";
import { seasonOf } from "../world/calendar.js";
import { locationToRoomId } from "../world/room-id-location.js";
import { ROOM_CATALOG } from "../world/room-catalog.js";
import { getLocationCumulus, getLocationLow } from "../weather/low-pressure.js";
import {
  RAW_GATHERING_ALIAS_SPOTS,
  RAW_GATHERING_ITEMS,
  RAW_GATHERING_PRODUCTS,
  RAW_GATHERING_ROOM_SPOTS,
  RAW_GATHERING_SEASONS,
} from "./gathering-data.generated.js";

export interface GatherRng {
  int(max: number): number;
}

export interface GatherItem {
  id: number;
  name: string;
  price: number;
}

/** All materials listed by the active upstream GATHERING_PRODUCT. */
export const GATHERING_ITEMS: readonly GatherItem[] = RAW_GATHERING_ITEMS;
const itemsById = new Map(GATHERING_ITEMS.map((item) => [item.id, item]));

export function gatheringItemsForSpot(spot: number): readonly GatherItem[] {
  return (RAW_GATHERING_PRODUCTS[spot] ?? []).map((id) => itemsById.get(id)!);
}

/** Kept for callers whose authored rule specifically uses the shrine forest pool. */
export const GATHERING_SPOT_1_ITEMS = gatheringItemsForSpot(1);

/** Resolve numbered rooms first: two maps may use the same room name. */
export function gatheringSpot(location: string): number {
  const roomId = locationToRoomId(location);
  if (roomId !== null && RAW_GATHERING_ROOM_SPOTS[roomId] !== undefined) return RAW_GATHERING_ROOM_SPOTS[roomId]!;
  const name = location.split(":").at(-1) ?? location;
  if (name === "鎮守之森") return 1;
  return RAW_GATHERING_ALIAS_SPOTS[name] ?? 0;
}

export interface GatheringLocationGroup {
  spot: number;
  locations: string[];
  items: readonly GatherItem[];
}

/** Only show existing numbered rooms and authored submap aliases. */
let gatheringLocationCache: readonly GatheringLocationGroup[] | undefined;
export function gatheringLocations(): readonly GatheringLocationGroup[] {
  if (gatheringLocationCache) return gatheringLocationCache;
  const locationsBySpot = new Map<number, string[]>();
  for (const room of ROOM_CATALOG) {
    const spot = gatheringSpot(room.location);
    if (!spot) continue;
    const locations = locationsBySpot.get(spot) ?? [];
    locations.push(room.location);
    locationsBySpot.set(spot, locations);
  }
  gatheringLocationCache = [...locationsBySpot.entries()]
    .map(([spot, locations]) => ({ spot, locations, items: gatheringItemsForSpot(spot) }))
    .sort((a, b) => a.spot - b.spot);
  return gatheringLocationCache;
}

export function gatheringSourcesForItem(id: number): string[] {
  return gatheringLocations().filter(({ items }) => items.some((item) => item.id === id))
    .flatMap(({ locations }) => locations);
}

const [allSeason, spring, summer, autumn, winterSpecial, winter] = RAW_GATHERING_SEASONS.map((ids) => new Set(ids));
const warmWinterSpots = new Set([13, 14, 37, 63, 64, 65, 66, 67, 68]);

/** Active GATHERING_SEASON2, including DAILY_EV24's temporary season override. */
export function gatheringItemInSeason(state: Readonly<GameState>, spot: number, itemId: number): boolean {
  if (allSeason!.has(itemId)) return true;
  if (itemId === 609 && spot === 69) return true;
  switch (state.gatheringSeason ?? seasonOf(state.time)) {
    case 1: return spring!.has(itemId);
    case 2: return summer!.has(itemId);
    case 3: return autumn!.has(itemId) || (itemId === 666 && state.weather?.powerColdAir === 5);
    case 4: return (warmWinterSpots.has(spot) ? winterSpecial! : winter!).has(itemId);
    default: return false;
  }
}

/** Non-MAGIC_DLC 採集パワー. The master-only equipment and luck bonus are
 * evaluated for the player; a companion contributes their own base power. */
export function gatheringPower(state: GameState, gatherer = state.master, assistant?: CharaSlot): number {
  const basePower = (slot: CharaSlot): number => 10 + (slot.state.TALENT[TALENT_ID.採集Lv] ?? 0) * 10 +
    (slot.state.ABL[ABL_ID.教養] ?? 0) * 5;
  const own = basePower(gatherer) + (gatherer === state.master
    ? getTflag(state, TFLAG_ID.幸運補正) * 10 + (hasItem(state, 108) ? 10 : 0) : 0);
  const other = assistant ? basePower(assistant) : 0;
  return Math.max(own, other) + Math.trunc(Math.min(own, other) / 2);
}

/** COM445's daily luck adjustment; missing legacy fortune reads as neutral. */
export function gatheringLandBenefit(state: GameState, gatherer = state.master): number {
  return Math.trunc((gatherer.state.CFLAG[CFLAG_ID.今日の運勢] ?? 500) / 20) - 25 +
    (gatherer === state.master && hasItem(state, 402) ? 5 : 0);
}

/** Active QoL GET_GATHER_DIFFICULTY: rare weather conditions halve the
 * integer square-root threshold, rather than square-rooting half the price. */
export function gatheringDifficulty(state: GameState, item: GatherItem): number {
  const base = Math.floor(Math.sqrt(item.price + 1000));
  if (!state.weather) return base;
  const weatherState = { ...state, weather: { ...state.weather } };
  const low = getLocationLow(weatherState);
  if (item.id === 609 && (low === "寒冷渦通過" || low === "二つ玉低気圧通過")) return Math.trunc(base / 2);
  if ([606, 625, 634, 647].includes(item.id) && (
    (low === "台風一過" && state.weather.isTyphoon[1] >= 5) || low === "二つ玉低気圧通過" ||
    (getLocationCumulus(weatherState) === "積乱雲通過" && state.weather.canCumulus[0] === 5)
  )) return Math.trunc(base / 2);
  return base;
}

const VALUE_LEVELS = [0, 500, 2000, 4000, 7000, 10000];
const LEVEL_WEIGHTS = [100, 70, 40, 20, 10, 10];

function materialLevel(price: number): number {
  return VALUE_LEVELS.reduce((level, minimum, index) => price >= minimum ? index : level, 0);
}

export interface GatherResult {
  id: number;
  qty: number;
  name: string;
}

/** QOL_Gathering_Drawing, the target of the upstream unconditional JUMP.
 * Valid materials form a weighted pool; higher power adds advantage rolls,
 * keeping the highest level rolled. Quantity uses the original level rule. */
export function gatherDraw(state: GameState, rng: GatherRng, gatherer = state.master, assistant?: CharaSlot): GatherResult {
  const spot = gatheringSpot(gatherer.location);
  const power = gatheringPower(state, gatherer, assistant) + gatheringLandBenefit(state, gatherer);
  return drawGatheringMaterial(state, rng, spot, power, gatherer === state.master);
}

/** Shared QoL draw for command 445 and material purchases (365). NPC-only
 * autonomous gathering retains its separate inventory availability policy. */
export function drawGatheringMaterial(state: GameState, rng: GatherRng, spot: number, power: number, skipFull = true): GatherResult {
  const pool = gatheringItemsForSpot(spot)
    .filter((item) => gatheringItemInSeason(state, spot, item.id) &&
      (!skipFull || itemCount(state, item.id) < 999) && power >= gatheringDifficulty(state, item))
    .map((item) => ({ item, level: materialLevel(item.price), weight: LEVEL_WEIGHTS[materialLevel(item.price)]! }));
  if (pool.length === 0) return { id: 0, qty: 0, name: "" };

  const totalWeight = pool.reduce((total, entry) => total + entry.weight, 0);
  const totalPower = power * power + 1000;
  const rolls = 1 + Math.trunc(totalPower / 7000);
  let chosen = pool[0]!;
  let bestLevel = -1;
  for (let i = 0; i < rolls; i++) {
    let draw = rng.int(totalWeight);
    for (const entry of pool) {
      draw -= entry.weight;
      if (draw >= 0) continue;
      if (entry.level > bestLevel) {
        chosen = entry;
        bestLevel = entry.level;
      }
      break;
    }
  }
  const maxQty = Math.max(Math.floor(Math.sqrt(power)) - chosen.level +
    Math.trunc(totalPower / (800 * 4 ** chosen.level)), 1);
  return { id: chosen.item.id, qty: 1 + rng.int(maxQty), name: chosen.item.name };
}

/** COM445 repeats a missed draw up to three additional times. */
export function gatherFirstFind(state: GameState, rng: GatherRng, gatherer = state.master, assistant?: CharaSlot): GatherResult {
  let draw = gatherDraw(state, rng, gatherer, assistant);
  for (let attempt = 1; !draw.id && attempt < 4; attempt++) draw = gatherDraw(state, rng, gatherer, assistant);
  return draw;
}
