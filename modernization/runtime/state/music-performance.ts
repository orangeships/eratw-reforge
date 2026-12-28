import type { CharaSlot, GameState } from "./game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "./settlement.js";

/** COMF416 @ACCOMPANY_ABLE, shared by the command and authored predicates.
 * A first performance has no previous timestamp. Times are absolute minutes. */
export function canAccompanyMusic(state: Readonly<GameState>, listener: CharaSlot): boolean {
  const { BASE, CFLAG, TCVAR } = listener.state;
  const last = TCVAR[TCVAR_ID.演奏日時];
  return (BASE[BASE_ID.気力] ?? 0) >= 200
    && (last === undefined || state.time.tickValue - last >= 90)
    && (state.master.state.ABL[ABL_ID.音楽技能] ?? 0) >= 3
    && (!state.flagStore[FLAG_ID.時間停止] || !!CFLAG[CFLAG_ID.時間停止行動])
    && !CFLAG[CFLAG_ID.睡眠] && !CFLAG[CFLAG_ID.陪睡中] && !CFLAG[CFLAG_ID.衰弱]
    && !TCVAR[TCVAR_ID.泥酔] && CFLAG[CFLAG_ID.行动] !== 5;
}
