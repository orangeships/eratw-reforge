import { RAW_COMPOUNDING_RECIPES } from "./compounding-data.generated.js";
import type { GameState, CharaSlot } from "./game-state.js";
import { itemCount, hasItem, ITEM_ID } from "./items.js";
import { ABL_ID, CFLAG_ID, TALENT_ID, TCVAR_ID } from "./settlement.js";
import { POOL_MOD, poolHasMod } from "./pool.js";
import { getTflag, TFLAG_ID } from "./tflag.js";
import { locationToRoomId } from "../world/room-id-location.js";

export interface CompoundingRecipe {
  id: number;
  outputId: number;
  outputName: string;
  outputCount: number;
  rank: number;
  water: boolean;
  volatile: boolean;
  ingredients: readonly { id: number; count: number; name: string }[];
}

export const COMPOUNDING_RECIPES: readonly CompoundingRecipe[] = RAW_COMPOUNDING_RECIPES;
export const COMPOUNDING_PRODUCTS = [...new Map(COMPOUNDING_RECIPES.map(recipe => [recipe.outputId, recipe])).values()]
  .sort((a, b) => a.rank - b.rank || a.outputId - b.outputId);

/** These two cosmetic recipes are applied immediately after mixing in COM446. */
export function isAnimalEarRecipe(outputId: number): boolean {
  return outputId === 77 || outputId === 78;
}

export function animalEarRecipeRecipients(state: Readonly<GameState>, outputId: number): CharaSlot[] {
  return [state.master, ...Object.values(state.charas)].filter(slot => {
    const ears = slot.state.TALENT[TALENT_ID.動物耳] ?? 0;
    return !slot.state.CFLAG[CFLAG_ID.出禁] && (outputId === 77 ? ears === 0 : ears !== 0);
  });
}

const WORKSHOPS = new Set([49, 132, 405, 513, 524, 644, 704, 871, 1134]);
const INTIMACY_REQUIREMENTS: Readonly<Record<number, number>> = {
  73: 9, 513: 80, 514: 72, 515: 72, 516: 75, 517: 75, 531: 61,
  850: 11, 851: 14, 852: 92, 853: 26, 854: 54, 855: 121, 858: 55,
};

export function atCompoundingHome(state: Readonly<GameState>): boolean {
  const home = state.homeLocation ?? state.master.homeLocation;
  return Boolean(home && home === state.master.location);
}

export function compoundingSpot(state: Readonly<GameState>): number {
  if (atCompoundingHome(state)) return 1;
  const room = locationToRoomId(state.master.location);
  return room !== null && WORKSHOPS.has(room) ? 2 : 0;
}

export function hasCompoundingFaucet(state: Readonly<GameState>): boolean {
  return poolHasMod(state, POOL_MOD.shower);
}

export function compoundingAssistant(state: Readonly<GameState>, target: number): CharaSlot | undefined {
  if (target <= 0) return undefined;
  const slot = state.charas[target];
  if (!slot || slot.location !== state.master.location || (slot.state.ABL[ABL_ID.親密] ?? 0) < 5) return undefined;
  const flags = slot.state.CFLAG;
  if (flags[CFLAG_ID.睡眠] || flags[CFLAG_ID.陪睡中] || flags[CFLAG_ID.衰弱] ||
      flags[CFLAG_ID.行动] === 5 || slot.state.TCVAR[TCVAR_ID.泥酔]) return undefined;
  return slot;
}

function slotPower(slot: CharaSlot): number {
  return (slot.state.TALENT[TALENT_ID.調合Lv] ?? 0) * 15 + (slot.state.ABL[ABL_ID.教養] ?? 0) * 5 +
    (slot.state.TALENT[TALENT_ID.調合知識] ?? 0) * 30;
}

export function compoundingPower(state: Readonly<GameState>, assistant?: CharaSlot) {
  const master = slotPower(state.master) + 5 * getTflag(state, TFLAG_ID.幸運補正) + (hasItem(state, 109) ? 10 : 0);
  const helper = assistant ? slotPower(assistant) : 0;
  return { master, helper, total: Math.max(master, helper) + Math.trunc(Math.min(master, helper) / 2) };
}

export function compoundingLock(state: Readonly<GameState>, recipe: CompoundingRecipe): string | undefined {
  if (recipe.volatile && !isAnimalEarRecipe(recipe.outputId)) return "原版制成后立即选择对象使用，这部分效果尚待接入。";
  if (isAnimalEarRecipe(recipe.outputId) && animalEarRecipeRecipients(state, recipe.outputId).length === 0) return "现在没有符合条件的使用对象。";
  const level = state.master.state.TALENT[TALENT_ID.調合Lv] ?? 0;
  if (level < recipe.rank - 1 && !(recipe.rank <= 3 && hasItem(state, 109))) return `需要调合 Lv${recipe.rank - 1}${recipe.rank <= 3 ? " 或药学教本" : ""}。`;
  const required = INTIMACY_REQUIREMENTS[recipe.outputId];
  if (required !== undefined && (state.charas[required]?.state.ABL[ABL_ID.親密] ?? 0) < 5) return "需要满足原版指定角色的亲密条件。";
  return undefined;
}

export function compoundingMaxBatches(state: Readonly<GameState>, recipe: CompoundingRecipe): number {
  if (compoundingLock(state, recipe)) return 0;
  if (recipe.water && !state.varWater && !hasCompoundingFaucet(state)) return 0;
  return Math.min(recipe.volatile ? 1 : 10, ...recipe.ingredients.map(ingredient => Math.floor(itemCount(state, ingredient.id) / ingredient.count)));
}

export function compoundingCost(state: Readonly<GameState>, rank: number, batches: number) {
  const talent = state.master.state.TALENT;
  const furniture = atCompoundingHome(state) ? itemCount(state, ITEM_ID.榉木桌椅) : 0;
  const discount = furniture >= 1 && furniture <= 3 ? [1, .9, .85, .8][furniture]! : 1;
  const size = Math.floor(Math.sqrt(batches));
  return {
    minutes: Math.trunc(Math.trunc([30, 40, 50, 65, 80][rank - 1]! * discount) * [1, 1.4, 1.7, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.1][batches - 1]!),
    stamina: Math.trunc(30 * size * discount),
    will: Math.trunc(Math.max(50 * rank - 15 * (talent[TALENT_ID.調合知識] ?? 0) - 10 * (talent[TALENT_ID.調合Lv] ?? 0), 30) * size * discount),
  };
}
