/** COM428 and BEFORETRAIN @KODUCHI share the upstream CFLAG:小槌 codes. */
import type { ObservationEvent } from "../../schemas/types.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../state/settlement.js";
import { locationToRoomId, setSlotLocation } from "./room-id-location.js";

export const SHINMYOUMARU = 71;
export const CAGE = "神社:小人的虫籠";
export const LIVING_ROOM = "神社:居間";
export const MALLET = { shape: 4, twin: 5, size: 6, restored: 7, partner: 8 } as const;

function cageHome(slot: CharaSlot): boolean {
  return slot.homeLocation === CAGE || slot.state.CFLAG[CFLAG_ID.初期位置] === 54;
}

function restoreHome(slot: CharaSlot, location: string) {
  slot.homeLocation = location;
  slot.state.CFLAG[CFLAG_ID.初期位置] = locationToRoomId(location) ?? 0;
}

/** Never leave a full-sized character in a room they cannot enter again. */
export function leaveCage(state: GameState) {
  const master = state.master;
  const livesInside = state.homeLocation === CAGE || cageHome(master);
  if (livesInside || master.location === CAGE) setSlotLocation(master, LIVING_ROOM);
  if (!livesInside) return;
  const home = [state.homeLocation, master.homeLocation].find(loc => loc && loc !== CAGE)
    ?? "神社:倉庫"; // ROOMSETTING_0.ERB:257 默认初期位置 = P53
  state.homeLocation = home;
  restoreHome(master, home);
}

/** Called once by runMorning. Effect duration and recharge duration differ. */
export function settleMalletMorning(state: GameState, now: () => number): ObservationEvent[] {
  const { CFLAG, TALENT, BASE, MAXBASE } = state.master.state;
  const effect = CFLAG[CFLAG_ID.小槌] ?? 0;
  if (!effect) return [];
  const days = Math.max(0, (CFLAG[CFLAG_ID.魔力回収] ?? 0) - 1);
  CFLAG[CFLAG_ID.魔力回収] = days;
  let text = "";
  const partner = state.charas[SHINMYOUMARU];
  if (effect === MALLET.partner && partner) {
    partner.state.TALENT[TALENT_ID.体型] = partner.state.CFLAG[CFLAG_ID.変異前的形状] || -5;
    if (cageHome(partner) || partner.location === LIVING_ROOM) {
      setSlotLocation(partner, CAGE);
      restoreHome(partner, CAGE);
    }
    text = "针妙丸的身体变回了原状。";
  } else if (effect === MALLET.size) {
    TALENT[TALENT_ID.体型] = state.flagStore[FLAG_ID.原本体格] ?? 0;
    leaveCage(state);
    if (days === 2) text = "万宝槌的力量消退了，你的身体变回了原状。";
  } else if (effect === MALLET.shape || effect === MALLET.twin) {
    if (effect === MALLET.twin) TALENT[TALENT_ID.双槍] = 0;
    TALENT[TALENT_ID.形状] = days ? 2 : CFLAG[CFLAG_ID.変異前的形状] ?? 0;
    if (days) {
      text = "万宝槌的愿望开始反噬，身体出现了相反的变化。";
      if (effect === MALLET.twin) {
        const cost = Math.trunc((MAXBASE[BASE_ID.精力] ?? 0) / 2);
        BASE[BASE_ID.精力] = (BASE[BASE_ID.精力] ?? 0) - cost;
        text += `精力减少了${cost}。`;
      }
    }
  }
  if (!days) {
    CFLAG[CFLAG_ID.小槌] = 0;
    if (effect !== MALLET.partner) text += "万宝槌的魔力已恢复。";
  }
  return text ? [{ kind: "NARRATION", timestamp: now(), text }] : [];
}
