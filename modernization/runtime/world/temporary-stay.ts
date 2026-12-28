/** Deterministic port of fromEN/QOL `QOL_CAN_STAY_OVER` / `QOL_STAYOVER`. */

import type { CharaSlot, GameState } from "../state/game-state.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID } from "../state/settlement.js";
import { KAGEROU } from "../state/kagerou.js";
import { getUwakiHistory } from "../state/uwaki.js";
import { MAIN_MAP_ID } from "./location-predicates.js";
import { relationOf } from "./relation.js";
import { roomIdToLocation } from "./room-id-location.js";

function initialRoom(slot: Readonly<CharaSlot>): number {
  return slot.state.CFLAG[CFLAG_ID.初期位置] ?? 0;
}

export function canStayOver(
  state: Readonly<GameState>,
  charaNum: number,
  lewd: boolean,
  asleep: boolean,
): boolean {
  const guest = state.charas[charaNum];
  if (!guest) return false;
  if ((state.flagStore[FLAG_ID.気絶中断] ?? 0) !== 0) return false;
  if ((state.master.state.CFLAG[CFLAG_ID.お招き] ?? 0) !== 0) return false;
  if (asleep && initialRoom(state.master) !== (state.master.state.CFLAG[CFLAG_ID.現在位置] ?? 0)) return false;

  const privileged = (guest.state.TALENT[TALENT_ID.妻] ?? 0) === 2
    || (guest.state.TALENT[TALENT_ID.妾] ?? 0) !== 0;
  const affinityRequired = privileged ? 100 : 150;
  for (const roommate of Object.values(state.charas)) {
    if (roommate.charaNum === charaNum || initialRoom(roommate) !== initialRoom(state.master)) continue;
    if (lewd && getUwakiHistory(state, roommate.charaNum, charaNum) < 2) return false;
    const configured = relationOf(roommate.charaNum, charaNum, state);
    const affinity = configured === 0 ? 100 : configured;
    if (affinity < affinityRequired) return false;
  }
  return true;
}

export function applyTemporaryStayover(
  state: GameState,
  charaNum: number,
  lewd: boolean,
  asleep: boolean,
): boolean {
  if (!canStayOver(state, charaNum, lewd, asleep)) return false;
  const guest = state.charas[charaNum]!;
  const masterHome = initialRoom(state.master);
  if ((guest.state.CFLAG[CFLAG_ID.神社在住] ?? 0) === 0) {
    guest.state.CFLAG[CFLAG_ID.神社在住] = masterHome;
    guest.state.CFLAG[CFLAG_ID.约会中] = MAIN_MAP_ID;
  }
  moveHomeTemporarily(state, guest, masterHome);
  guest.state.CFLAG[CFLAG_ID.翌日来訪] = 1;
  return true;
}

function moveHomeTemporarily(state: GameState, guest: CharaSlot, masterHome: number): void {
  state.flagStore[FLAG_ID.一時滞在] = guest.charaNum;
  guest.state.CFLAG[CFLAG_ID.本来の初期位置] = initialRoom(guest);
  guest.state.CFLAG[CFLAG_ID.初期位置] = masterHome;
  guest.homeLocation = state.homeLocation ?? state.master.homeLocation ?? state.master.location;
}

/** DAILY_EV28:807-816 has already checked privacy and guest availability.
 * Never replace a permanent resident or an outstanding stay's return address. */
export function applyKagerouStayover(state: GameState): boolean {
  const guest = state.charas[KAGEROU];
  const home = initialRoom(state.master);
  if (!guest || !home || !initialRoom(guest) || state.flagStore[FLAG_ID.一時滞在] ||
      guest.state.CFLAG[CFLAG_ID.本来の初期位置]) return false;
  if (Math.trunc(home / 100) !== 4 && initialRoom(guest) !== home &&
      !guest.state.CFLAG[CFLAG_ID.神社在住]) {
    moveHomeTemporarily(state, guest, home);
    guest.state.CFLAG[CFLAG_ID.神社在住] = home;
  }
  guest.state.CFLAG[CFLAG_ID.影狼留宿] = 1;
  return true;
}

/** BEFORETRAIN restore: all guests return to their original home atomically. */
export function restoreTemporaryStayovers(state: GameState): number {
  let restored = 0;
  for (const guest of Object.values(state.charas)) {
    const original = guest.state.CFLAG[CFLAG_ID.本来の初期位置] ?? 0;
    if (original === 0) continue;
    // Undo only the temporary resident marker, preserving a relocation
    // or unrelated resident edit that has already replaced the host address.
    if (guest.charaNum === KAGEROU && state.flagStore[FLAG_ID.一時滞在] === KAGEROU &&
        guest.state.CFLAG[CFLAG_ID.神社在住] === initialRoom(guest) && original !== initialRoom(guest)) {
      guest.state.CFLAG[CFLAG_ID.神社在住] = 0;
    }
    guest.state.CFLAG[CFLAG_ID.初期位置] = original;
    const originalLocation = roomIdToLocation(original);
    if (originalLocation) guest.homeLocation = originalLocation;
    guest.state.CFLAG[CFLAG_ID.本来の初期位置] = 0;
    restored += 1;
  }
  state.flagStore[FLAG_ID.一時滞在] = 0;
  return restored;
}
