/** COM499 and its daily EGG_PROGRESS. The coop owns three captive animals,
 * a shared feed box, accumulated dung and uncollected eggs. */
import type { GameState } from "./game-state.js";
import { RAW_COOP_FEED, RAW_COOP_SPECIES } from "./coop-data.generated.js";
import { huntingCritter, HUNTING_MEAT_NAMES } from "./hunting.js";
import { addItem, itemCount, removeItem } from "./items.js";
import { EXP_ID } from "./settlement-ids.js";
import { canAfford, pay } from "./money.js";
import { createRng } from "../command/rng.js";

export const COOP_CAPACITY = 3;
export const COOP_CHICKEN_PRICE = 5000;
export const COOP_MANURE_ITEM = 636;
export const COOP_FEED_TYPES = ["汎用", "野菜", "蘑菇", "薬草", "山の幸", "果物", "魚", "肉", "怪诞", "虫"] as const;

export interface CoopSpecies {
  critterId: number;
  name: string;
  preferences: readonly string[];
  daysToEgg: number;
  eggItemId: number;
}

export interface CoopFeed {
  itemId: number;
  name: string;
  type: number;
  rank: number;
}

export const COOP_SPECIES: readonly CoopSpecies[] = RAW_COOP_SPECIES;
export const COOP_FEEDS: readonly CoopFeed[] = RAW_COOP_FEED;
const speciesById = new Map(COOP_SPECIES.map(species => [species.critterId, species]));
const feedsById = new Map(COOP_FEEDS.map(feed => [feed.itemId, feed]));
export const coopSpecies = (id: number) => speciesById.get(id);
export const coopFeed = (id: number) => feedsById.get(id);

export interface CoopAnimal {
  critterId: number;
  daysToEgg: number;
  eggs: number;
  affection: number;
}

export interface ChickenCoop {
  cages: (CoopAnimal | null)[];
  dung: number;
  feedItemId?: number;
  lastProgressDay: number;
}

export function readChickenCoop(state: Readonly<GameState>): Readonly<ChickenCoop> {
  return state.chickenCoop ?? { cages: Array.from({ length: COOP_CAPACITY }, () => null), dung: 0, lastProgressDay: state.time.dayIndex };
}

function ensureCoop(state: GameState): ChickenCoop {
  return (state.chickenCoop ??= { cages: Array.from({ length: COOP_CAPACITY }, () => null), dung: 0, lastProgressDay: state.time.dayIndex });
}

export function emptyCoopCage(state: Readonly<GameState>): number {
  return readChickenCoop(state).cages.findIndex(cage => !cage);
}

function validCage(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < COOP_CAPACITY;
}

function addAnimal(state: GameState, species: CoopSpecies, cage: number): void {
  ensureCoop(state).cages[cage] = { critterId: species.critterId, daysToEgg: species.daysToEgg, eggs: 0, affection: 0 };
}

export interface CoopWorkResult {
  minutes: number;
  text: string;
}

function collectAnimalEggs(state: GameState, animal: CoopAnimal): string {
  const species = coopSpecies(animal.critterId);
  if (!species || animal.eggs <= 0) return "";
  const before = itemCount(state, species.eggItemId);
  addItem(state, species.eggItemId, animal.eggs);
  const gained = itemCount(state, species.eggItemId) - before;
  animal.eggs = 0;
  return `${species.eggItemId === 711 ? "卵" : "奇妙な卵"} ×${gained}`;
}

/** The source replacement path leaves the old stock in place and changes
 * its kind to the new animal. Preserve the old eggs and reset the new
 * occupant's affection instead, matching explicit removal and avoiding
 * a conversion of ordinary eggs into strange eggs (or the reverse). */
export function raiseHuntedAnimal(state: GameState, critterId: number, cage?: number): string | undefined {
  const species = coopSpecies(critterId);
  if (!species) return undefined;
  const free = emptyCoopCage(state);
  const index = free >= 0 ? free : cage;
  if (index === undefined || !validCage(index) || (cage !== undefined && free >= 0)) return undefined;
  const old = readChickenCoop(state).cages[index];
  if (free < 0 && !old) return undefined;
  const oldName = old ? coopSpecies(old.critterId)?.name : undefined;
  const eggs = old ? collectAnimalEggs(state, old) : "";
  addAnimal(state, species, index);
  return `${oldName ? `放生了${oldName}${eggs ? `，收集${eggs}` : ""}。` : ""}开始在饲育小屋 #${index + 1} 饲养${species.name}。`;
}

export function buyCoopChicken(state: GameState, cage: number): CoopWorkResult | undefined {
  if (!validCage(cage) || readChickenCoop(state).cages[cage] || !canAfford(state, COOP_CHICKEN_PRICE)) return undefined;
  addAnimal(state, coopSpecies(50)!, cage);
  pay(state, COOP_CHICKEN_PRICE);
  return { minutes: 60, text: `花费 ¥5,000 购入野鸡，已安置在饲育小屋 #${cage + 1}。` };
}

export function removeCoopAnimal(state: GameState, cage: number, harvest: boolean): CoopWorkResult | undefined {
  if (!validCage(cage)) return undefined;
  const animal = state.chickenCoop?.cages[cage];
  if (!animal) return undefined;
  const species = coopSpecies(animal.critterId);
  const critter = huntingCritter(animal.critterId);
  if (!species || !critter) return undefined;
  let meat = "";
  if (harvest) {
    const before = itemCount(state, critter.meat);
    addItem(state, critter.meat, critter.quantity);
    meat = `，获得${HUNTING_MEAT_NAMES[critter.meat]} ×${itemCount(state, critter.meat) - before}`;
  }
  const eggs = collectAnimalEggs(state, animal);
  state.chickenCoop!.cages[cage] = null;
  return { minutes: harvest ? 60 : 10, text: `${harvest ? "收取了" : "放生了"}${species.name}${meat}${eggs ? `，收集剩余的${eggs}` : ""}。` };
}

export function collectCoopEggs(state: GameState): CoopWorkResult | undefined {
  const cages = state.chickenCoop?.cages;
  if (!cages?.some(cage => cage && cage.eggs > 0)) return undefined;
  const eggs = cages.flatMap(cage => cage ? [collectAnimalEggs(state, cage)].filter(Boolean) : []);
  return { minutes: 20, text: `检查饲育小屋，收集了${eggs.join("、")}。` };
}

export function coopCleanliness(dung: number): string {
  return dung === 0 ? "高" : dung <= 6 ? "较高" : dung <= 10 ? "中" : dung <= 14 ? "较低" : dung <= 18 ? "低" : "垃圾山";
}

export function cleanChickenCoop(state: GameState): CoopWorkResult | undefined {
  const coop = state.chickenCoop;
  if (!coop || coop.dung <= 0) return undefined;
  const rank = coop.dung <= 6 ? 1 : coop.dung <= 10 ? 2 : coop.dung <= 14 ? 3 : coop.dung <= 18 ? 4 : 5;
  for (const animal of coop.cages) if (animal) animal.affection++;
  const before = itemCount(state, COOP_MANURE_ITEM);
  addItem(state, COOP_MANURE_ITEM, rank);
  coop.dung = 0;
  state.master.state.EXP[EXP_ID.清掃経験] = (state.master.state.EXP[EXP_ID.清掃経験] ?? 0) + 1;
  return { minutes: [10, 20, 40, 50, 60][rank - 1]!, text: `清理完了饲育小屋，获得粪 ×${itemCount(state, COOP_MANURE_ITEM) - before}，可以用于调合肥料。` };
}

export function feedChickenCoop(state: GameState, itemId: number): CoopWorkResult | undefined {
  const feed = coopFeed(itemId);
  if (!feed || itemCount(state, itemId) <= 0 || readChickenCoop(state).feedItemId !== undefined) return undefined;
  removeItem(state, itemId, 1);
  ensureCoop(state).feedItemId = itemId;
  return { minutes: 20, text: `向饲料箱补充了${feed.name} ×1。所有饲育动物将在日结时进食。` };
}

export function progressChickenCoop(state: GameState, rng: { int(max: number): number } = createRng((state.time.dayIndex * 524287 + 499) | 0)): void {
  const coop = state.chickenCoop;
  if (!coop || coop.lastProgressDay >= state.time.dayIndex) return;
  coop.lastProgressDay = state.time.dayIndex;
  const spawnRate = coop.dung <= 10 ? 1 : coop.dung <= 14 ? 2 : coop.dung <= 18 ? 5 : 20;
  const feed = coop.feedItemId === undefined ? undefined : coopFeed(coop.feedItemId);
  let populated = 0;
  for (const animal of coop.cages) {
    if (!animal) continue;
    const species = coopSpecies(animal.critterId);
    if (!species) continue;
    populated++;
    if (feed) {
      const preference = COOP_FEED_TYPES[feed.type];
      const favorites = species.preferences.filter(tag => tag === preference).length;
      animal.affection += feed.rank * (favorites + 1);
    }
    animal.daysToEgg--;
    if (rng.int(spawnRate) === 0) animal.daysToEgg--;
    if (feed && rng.int(Math.floor(spawnRate / 5) + 1) === 0) animal.daysToEgg--;
    if (animal.daysToEgg <= 0) {
      animal.eggs = Math.min(5, animal.eggs + 1);
      animal.daysToEgg = species.daysToEgg;
    }
  }
  if (populated) {
    const roll = rng.int(populated ** 3);
    coop.dung += roll === 0 ? 1 : roll <= 7 ? 2 : 3;
  }
  delete coop.feedItemId;
}
