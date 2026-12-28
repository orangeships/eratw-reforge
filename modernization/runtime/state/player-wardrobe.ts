import type { GameState } from "./game-state.js";
import { CFLAG_ID, EQUIP_SLOT, FLAG_ID, TEQUIP_ID } from "./settlement.js";
import { ITEM_ID, hasItem } from "./items.js";
import { OUTFIT_SETS } from "./outfit-sets.generated.js";
import { recomputeExposure } from "./clothing-write.js";
import { writeTequip } from "./tequip.js";
import { isMasterHomeRoom } from "../world/private-room.js";
import { PLAYER_WARDROBE_ITEMS } from "./player-wardrobe-catalog.js";
export { PLAYER_WARDROBE_ITEMS } from "./player-wardrobe-catalog.js";

export interface PlayerWardrobeState {
  selectedItem: number;
  oldSet: number | null;
  oldEquip: Record<number, number>;
}

const OUTER_SLOTS = new Set<number>([
  EQUIP_SLOT.レオタード, EQUIP_SLOT.ボディースーツ, EQUIP_SLOT.裤子, EQUIP_SLOT.下身衣服,
  EQUIP_SLOT.連衣裙, EQUIP_SLOT.和服, EQUIP_SLOT.裙子, EQUIP_SLOT.上身衣服２,
  EQUIP_SLOT.上身衣服１, EQUIP_SLOT.外搭,
]);
const MANAGED_SLOTS = [EQUIP_SLOT.帽子, EQUIP_SLOT.靴, EQUIP_SLOT.襪子, ...OUTER_SLOTS];

export function canUsePlayerWardrobe(state: Readonly<GameState>): boolean {
  return isMasterHomeRoom(state, state.master.location) && !state.flagStore[FLAG_ID.時間停止] &&
    !state.master.state.CFLAG[CFLAG_ID.睡眠] && !state.master.state.CFLAG[CFLAG_ID.诶嘿嘿];
}

function restorePieces(state: GameState, original: PlayerWardrobeState): void {
  const equip = state.master.state.EQUIP;
  for (const slot of MANAGED_SLOTS) {
    const saved = original.oldEquip[slot];
    if (saved === undefined) delete equip[slot];
    else equip[slot] = saved;
  }
}

function rebuildClothing(state: GameState): void {
  writeTequip(state.master, TEQUIP_ID.上半身裸露状態, 0);
  writeTequip(state.master, TEQUIP_ID.上衣脱衣完毕, 0);
  recomputeExposure(state.master);
}

/** Wear an owned outfit as ordinary outerwear, preserving the player's
 * existing undergarments and unrelated accessories. */
export function wearPlayerOutfit(state: GameState, itemId: number): boolean {
  const item = PLAYER_WARDROBE_ITEMS.find(entry => entry.itemId === itemId);
  if (!item || !hasItem(state, itemId) || !canUsePlayerWardrobe(state) || state.playerWardrobe?.selectedItem === itemId) return false;
  const set = OUTFIT_SETS[item.setId];
  if (!set) return false;
  const master = state.master.state;
  if (!state.playerWardrobe) {
    const oldEquip: Record<number, number> = {};
    for (const slot of MANAGED_SLOTS) {
      if (master.EQUIP[slot] !== undefined) oldEquip[slot] = master.EQUIP[slot]!;
    }
    state.playerWardrobe = { selectedItem: itemId, oldEquip, oldSet: master.CFLAG[CFLAG_ID.基本服装SET] ?? null };
  } else {
    restorePieces(state, state.playerWardrobe);
    state.playerWardrobe.selectedItem = itemId;
  }
  for (const slot of OUTER_SLOTS) master.EQUIP[slot] = 0;
  for (const slot of MANAGED_SLOTS) {
    if (set.pieces[slot] !== undefined) master.EQUIP[slot] = set.pieces[slot]!;
  }
  // The original Santa costume supplies a festive top and coat. Pair it
  // with a standard skirt for a complete ordinary outfit.
  if (itemId === ITEM_ID.聖誕服) master.EQUIP[EQUIP_SLOT.裙子] = 1;
  master.CFLAG[CFLAG_ID.基本服装SET] = item.setId;
  rebuildClothing(state);
  return true;
}

export function restorePlayerOutfit(state: GameState): boolean {
  if (!state.playerWardrobe || !canUsePlayerWardrobe(state)) return false;
  const original = state.playerWardrobe;
  restorePieces(state, original);
  if (original.oldSet === null) delete state.master.state.CFLAG[CFLAG_ID.基本服装SET];
  else state.master.state.CFLAG[CFLAG_ID.基本服装SET] = original.oldSet;
  delete state.playerWardrobe;
  rebuildClothing(state);
  return true;
}
