/** COM448 hunting traps and once-per-day progression (AFTERTRA/TRAP_PROGRESS). */
import type { GameState, CharaSlot } from "./game-state.js";
import { RAW_HUNTING_CRITTERS } from "./hunting-data.generated.js";
import { itemCount, removeItem, addItem } from "./items.js";
import { ABL_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "./settlement-ids.js";
import { getTflag, TFLAG_ID } from "./tflag.js";
import { locationToRoomId, roomIdToLocation } from "../world/room-id-location.js";
import { createRng } from "../command/rng.js";
import { seasonOf } from "../world/calendar.js";
import { COMMON_REGION, WEATHER_ID } from "../weather/constants.js";

export interface HuntingCritter {
  id: number;
  name: string;
  meat: number;
  quantity: number;
  effort: number;
  tags: readonly string[];
  hint: string;
  intro: string;
}

export const HUNTING_CRITTERS: readonly HuntingCritter[] = RAW_HUNTING_CRITTERS;
const critters = new Map(HUNTING_CRITTERS.map(critter => [critter.id, critter]));
export const huntingCritter = (id: number) => critters.get(id);

export const HUNTING_TRAP_TYPES = {
  132: { name: "罠猟用品【小型】", durability: 25, description: "小型至中型猎物" },
  133: { name: "罠猟用品【中型】", durability: 40, description: "中型至大型猎物" },
  134: { name: "罠猟用品【大型】", durability: 55, description: "中型至大型猎物，耐久更高" },
} as const;
export type HuntingTrapItem = keyof typeof HUNTING_TRAP_TYPES;
export function isHuntingTrapItem(id: number): id is HuntingTrapItem {
  return Object.prototype.hasOwnProperty.call(HUNTING_TRAP_TYPES, id);
}

export const HUNTING_MEAT_NAMES: Readonly<Record<number, string>> = {
  0: "跳蛋", 604: "可疑菌菇", 701: "野鸡肉", 702: "獣肉", 703: "鳥肉", 705: "來歷不明的肉",
};

const HUNTING_ROOM_IDS = [25, 433, 507, 702, 805, 948];
const REGION_TAGS = ["博", "竹", "魔", "沢", "山", "底"];
const FIELD_SPOTS: Readonly<Record<string, number>> = {
  "鎮守之森": 1, "镇守之森": 1, "妖精的大樹": 1, "妖精的大树": 1,
  "斜角的竹林": 2, "森林的入口": 3, "菌菇群生地": 3,
  "山麓樹海": 4, "山麓树海": 4, "山道・通往沼澤之道": 4,
  "絶景之丘": 5, "绝景之丘": 5, "頂上": 5,
  "幻想風穴": 6, "幻想风穴": 6, "縦穴底部": 6, "竖井底部": 6,
};

export function huntingSpot(location: string): number {
  const room = locationToRoomId(location);
  if (room !== null && HUNTING_ROOM_IDS.includes(room)) return HUNTING_ROOM_IDS.indexOf(room) + 1;
  const name = location.split(":").at(-1) ?? location;
  // Generic room names such as 頂上 are only valid via their numbered room.
  return name === "頂上" ? 0 : FIELD_SPOTS[name] ?? 0;
}

export function huntingAreaName(spot: number): string {
  const room = HUNTING_ROOM_IDS[spot - 1];
  if (room === 948) return "地底:幻想風穴・竖井底部";
  return room ? (roomIdToLocation(room) ?? "") : "";
}

export function huntingSourcesForItem(id: number): string[] {
  return REGION_TAGS.map((tag, index) => HUNTING_CRITTERS.some(critter => critter.meat === id && critter.tags.includes(tag)) ? huntingAreaName(index + 1) : "").filter(Boolean);
}

export interface HuntingTrap {
  location: string;
  type: HuntingTrapItem;
  placedDay: number;
  progressedDay: number;
  durability: number;
  alertness: number;
  density: number;
  caughtId?: number;
  caughtDay?: number;
}

export type HuntingRng = { int(max: number): number };

export function currentHuntingTrap(state: Readonly<GameState>): HuntingTrap | undefined {
  return state.huntingTraps?.find(trap => trap.location === state.master.location);
}

export function huntingCompanion(state: Readonly<GameState>, target: number): CharaSlot | undefined {
  if (state.flagStore[FLAG_ID.時間停止]) return undefined;
  const datePartner = state.flagStore[FLAG_ID.デート相手] ?? 0;
  const slot = state.charas[datePartner || target];
  if (!slot || slot.location !== state.master.location) return undefined;
  if (datePartner) return slot;
  const c = slot.state.CFLAG;
  if ((slot.state.ABL[ABL_ID.親密] ?? 0) < 5 || c[CFLAG_ID.睡眠] || c[CFLAG_ID.陪睡中] || c[CFLAG_ID.衰弱] || c[CFLAG_ID.行动] === 5 || slot.state.TCVAR[TCVAR_ID.泥酔]) return undefined;
  return slot;
}

export function huntingSearchPower(state: Readonly<GameState>, assistant?: CharaSlot): number {
  const ability = (slot: CharaSlot) => 2 * ((slot.state.ABL[ABL_ID.教養] ?? 0) + (slot.state.ABL[ABL_ID.战斗能力] ?? 0));
  const own = Math.max(ability(state.master) + getTflag(state, TFLAG_ID.幸運補正) * 10 + Math.trunc((state.master.state.CFLAG[CFLAG_ID.今日の運勢] ?? 0) / 20), 1);
  return own + (assistant ? Math.max(ability(assistant) + Math.trunc((state.flagStore[FLAG_ID.每日变更事件] ?? 0) / 20), 1) : 0);
}

/** The staged menu and the commit replay the same field search from a seed
 * derived from the game clock. No player-supplied density is accepted. */
export function huntingSearch(state: Readonly<GameState>, target: number, attempts: number): number {
  const rng = createRng((448 * 100003 + state.time.tickValue + target * 31) | 0);
  let power = huntingSearchPower(state, huntingCompanion(state, target));
  let result = 0;
  for (let i = 1; i <= attempts; i++) {
    if (i > 1) power += rng.int(16);
    result = rng.int(power);
  }
  return result;
}

export function huntingFieldSign(search: number): string {
  return search < 20 ? "零星的陈旧足迹，附近的猎物可能很少。" : search < 40 ? "发现断续兽迹，似乎有动物经过。" :
    search < 60 ? "发现较新的足迹与觅食痕迹。" : search < 80 ? "明显的兽道和清晰的活动痕迹。" : "这一带有大量新鲜兽迹，附近动物活动频繁。";
}

export function placeHuntingTrap(state: GameState, type: HuntingTrapItem, density: number): HuntingTrap | undefined {
  if (!isHuntingTrapItem(type) || !huntingSpot(state.master.location) || currentHuntingTrap(state) || (state.huntingTraps?.length ?? 0) >= 3 || itemCount(state, type) <= 0) return undefined;
  const trap = { location: state.master.location, type, placedDay: state.time.dayIndex, progressedDay: state.time.dayIndex,
    durability: HUNTING_TRAP_TYPES[type].durability, alertness: 75, density: Math.max(0, Math.trunc(density)) };
  removeItem(state, type, 1);
  (state.huntingTraps ??= []).push(trap);
  return trap;
}

export function recoverHuntingTrap(state: GameState, trap: HuntingTrap, recover: boolean): void {
  if (recover) addItem(state, trap.type, 1);
  state.huntingTraps = state.huntingTraps?.filter(entry => entry.location !== trap.location) ?? [];
}

/** Equivalent weighted sampling of the source's rejection loop. The bamboo
 * pool's special 1/3 rabbit roll is retained, including for large traps. */
export function drawHuntingCritter(state: Readonly<GameState>, spot: number, type: HuntingTrapItem, rng: HuntingRng): HuntingCritter | undefined {
  const tag = REGION_TAGS[spot - 1];
  if (!tag) return undefined;
  const seasonal = state.gatheringSeason ?? seasonOf(state.time);
  const actual = seasonOf(state.time);
  const weights = new Map<number, number>();
  const add = (id: number, weight: number) => weights.set(id, (weights.get(id) ?? 0) + weight);
  for (const critter of HUNTING_CRITTERS) {
    const tags = critter.tags;
    if (!tags.includes("獣") && !tags.includes("鳥")) continue;
    if (seasonal === 4 && tags.includes("冬眠") && spot !== 6) continue;
    const seasonalBird = (actual === 2 && tags.includes("夏鳥")) || (actual === 4 && tags.includes("冬鳥"));
    if (!seasonalBird && ((actual !== 2 && tags.includes("夏鳥")) || (actual !== 4 && tags.includes("冬鳥")))) continue;
    if (type === 132 && critter.quantity > 3) continue;
    if (type === 133 && (critter.quantity > 6 || critter.quantity === 1)) continue;
    if (type === 134 && critter.quantity < 4) continue;
    const weight = tags.includes("希少") || tags.includes("猛禽") ? 1 : 2;
    if (spot === 2) {
      add(13, weight);
      if (tags.includes(tag)) add(critter.id, weight * 2);
    } else if (tags.includes(tag)) add(critter.id, weight);
  }
  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return undefined;
  let roll = rng.int(total);
  for (const [id, weight] of weights) {
    roll -= weight;
    if (roll < 0) return critters.get(id);
  }
  return undefined;
}

export function huntingRewardQuantity(state: Readonly<GameState>, critter: HuntingCritter): number {
  const season = state.gatheringSeason ?? seasonOf(state.time);
  if (([16, 17, 19, 27].includes(critter.id) && season === 3) || (critter.id === 15 && season === 4)) return critter.quantity + 3;
  const roll = Math.max(createRng(state.time.dayIndex).int(100) + 10 * getTflag(state, TFLAG_ID.幸運補正), 0);
  return critter.quantity + (roll <= 40 ? 0 : roll <= 80 ? 1 : 2);
}

/** Called exactly at day settlement, before the day's luck flag is cleared. */
export function progressHuntingTraps(state: GameState, rng: HuntingRng = createRng((state.time.dayIndex * 524287 + 448) | 0)): void {
  for (const trap of state.huntingTraps ?? []) {
    if (trap.progressedDay >= state.time.dayIndex) continue;
    trap.progressedDay = state.time.dayIndex;
    if (trap.durability === 0) continue;
    if (trap.caughtId === undefined) {
      for (let attempt = 0; attempt < trap.density; attempt++) {
        const expectation = Math.max(100 - trap.alertness + 10 * getTflag(state, TFLAG_ID.幸運補正) +
          Math.trunc((state.master.state.CFLAG[CFLAG_ID.今日の運勢] ?? 0) / 20) + rng.int((1 + state.time.dayIndex - trap.placedDay) * 8), 1);
        if (rng.int(expectation) <= 50) continue;
        const caught = drawHuntingCritter(state, huntingSpot(trap.location), trap.type, rng);
        if (caught) { trap.caughtId = caught.id; trap.caughtDay = state.time.dayIndex; }
        break;
      }
    }
    const weather = state.weather?.gensokyoWeatherSystem[COMMON_REGION] ?? WEATHER_ID.少云;
    trap.alertness = Math.max(0, trap.alertness - ([0, 1, 2, 3].includes(weather) ? 2 : 3));
    const critter = trap.caughtId === undefined ? undefined : critters.get(trap.caughtId);
    trap.durability = Math.max(0, trap.durability - 1 - (weather === WEATHER_ID.大雨 || weather === WEATHER_ID.大雪 ? 1 : 0) - (critter ? (critter.quantity >= 5 ? 2 : 1) : 0));
    trap.density = Math.max(0, trap.density + rng.int(4) - rng.int(3));
  }
}
