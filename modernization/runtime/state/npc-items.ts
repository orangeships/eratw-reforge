import type { GameState } from "./game-state.js";
import { RAW_GATHERING_ITEMS } from "./gathering-data.generated.js";
import { addItem, itemCount, ITEM_ID, removeItem } from "./items.js";

// Only ordinary, single-recipient consumables. Harvested materials can also
// be kept and offered, but do not acquire a made-up use effect.
export const NPC_CONSUMABLE_IDS = [120, 212, 352, 364, 501, 503, 550, 576, 626, 628, 651, 665, 669] as const;
const harvest = new Map<number, string>(RAW_GATHERING_ITEMS.map(item => [item.id, item.name]));
export const npcMaterialName = (id: number) => harvest.get(id);
export const isNpcConsumable = (id: number) => NPC_CONSUMABLE_IDS.some(value => value === id);
const allowed = (id: number) => isNpcConsumable(id) || harvest.has(id) || id === ITEM_ID.鬼殺し;
const validOwner = (state: Readonly<GameState>, actor: number) =>
  Number.isSafeInteger(actor) && actor > 0 && actor !== state.master.charaNum && state.charas[actor]?.charaNum === actor;

export function npcItemCount(state: Readonly<GameState>, actor: number, id: number) {
  const count = state.npcItems?.[actor]?.[id] ?? 0;
  return validOwner(state, actor) && allowed(id) && Number.isSafeInteger(count) && count > 0 && count <= 999 ? count : 0;
}

export function storeNpcItem(state: GameState, actor: number, id: number, qty: number): number {
  if (!validOwner(state, actor) || !allowed(id) || !Number.isSafeInteger(qty) || qty <= 0) return 0;
  const old = npcItemCount(state, actor, id);
  const added = Math.min(qty, 999 - old);
  ((state.npcItems ??= {})[actor] ??= {})[id] = old + added;
  return added;
}

export function spendNpcItem(state: GameState, actor: number, id: number): boolean {
  const count = npcItemCount(state, actor, id);
  if (!count) return false;
  const bag = state.npcItems![actor]!;
  if (count === 1) delete bag[id];
  else bag[id] = count - 1;
  if (!Object.keys(bag).length) delete state.npcItems![actor];
  return true;
}

export function transferNpcItem(state: GameState, actor: number, id: number, toNpc: boolean): boolean {
  if (state.charas[actor]?.location !== state.master.location) return false;
  const held = itemCount(state, id);
  if (!Number.isSafeInteger(held) || held < 0) return false;
  if (toNpc) {
    if (!isNpcConsumable(id) || held < 1 || !storeNpcItem(state, actor, id, 1)) return false;
    removeItem(state, id, 1);
  } else {
    if (held >= 999 || !spendNpcItem(state, actor, id)) return false;
    addItem(state, id, 1);
  }
  return true;
}

export function restoreNpcItems(state: GameState, raw: unknown) {
  state.npcItems = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  for (const [owner, bag] of Object.entries(raw)) {
    if (String(Number(owner)) !== owner || !bag || typeof bag !== "object" || Array.isArray(bag)) continue;
    for (const [key, count] of Object.entries(bag)) {
      if (String(Number(key)) === key && typeof count === "number") storeNpcItem(state, Number(owner), Number(key), count);
    }
  }
}
