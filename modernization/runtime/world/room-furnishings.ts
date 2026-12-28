import type { GameState, CharaSlot } from "../state/game-state.js";
import { TEQUIP_ID } from "../state/settlement-ids.js";
import { ITEM_ID, hasItem } from "../state/items.js";
import { isEquipped, setEquipped } from "../state/tequip.js";
import { isMasterHomeRoom, privateRoomResidents } from "./private-room.js";

export function roomBarrierActive(state: Readonly<GameState>): boolean {
  return isMasterHomeRoom(state, state.master.location) && isEquipped(state.master, TEQUIP_ID.結界発動);
}

/** Original movement predicate: a barrier blocks entry into the master's
 * occupied room. The purchased modern version only protects the home, and
 * leaves co-residents and actors already inside free to move. */
export function roomBarrierBlocksEntry(state: Readonly<GameState>, slot: CharaSlot, destination: string): boolean {
  return slot.charaNum !== state.master.charaNum && slot.location !== destination &&
    destination === state.master.location && roomBarrierActive(state) &&
    !privateRoomResidents(state, destination).includes(slot.charaNum);
}

export function raiseRoomBarrier(state: GameState): boolean {
  if (!isMasterHomeRoom(state, state.master.location) || isEquipped(state.master, TEQUIP_ID.結界発動)) return false;
  setEquipped(state.master, TEQUIP_ID.結界発動, true);
  return true;
}

export function clearRoomBarrier(state: GameState): void {
  if (isEquipped(state.master, TEQUIP_ID.結界発動)) setEquipped(state.master, TEQUIP_ID.結界発動, false);
}

/** Passive furnishings follow the home selected in Runtime rather than
 * modifying a second, UI-only room registry. */
export function hasSoundproofBedroom(state: Readonly<GameState>): boolean {
  return isMasterHomeRoom(state, state.master.location) && hasItem(state, ITEM_ID.防音墙);
}
