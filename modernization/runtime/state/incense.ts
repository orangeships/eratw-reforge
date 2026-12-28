/** Non-DLC incense timer and the shared eligibility used by natural drift. */
import type { GameState, CharaSlot } from "./game-state.js";
import { locationToRoomId } from "../world/room-id-location.js";
import { allowOriginalEffects } from "./original-effects.js";
import { BASE_ID, CFLAG_ID, TALENT_ID, TCVAR_ID } from "./settlement-ids.js";
import { getTflag, setTflag, TFLAG_ID } from "./tflag.js";

/** BASE自然変動:635–648. The plant belongs to a room, while the
 * incense burner travels with the master. 0 means no plant today. */
export function isGardenValid(state: Readonly<GameState>, slot: CharaSlot): boolean {
  const room = getTflag(state, TFLAG_ID.GG設置位置);
  return room > 0 && slot.charaNum !== state.master.charaNum && room === locationToRoomId(slot.location)
    && !slot.state.TALENT[TALENT_ID.人形] && !slot.state.TALENT[TALENT_ID.薬毒耐性];
}

export function isHeat(state: Readonly<GameState>, slot: CharaSlot): boolean {
  return !!(slot.state.TCVAR[TCVAR_ID.媚薬] || slot.state.TCVAR[TCVAR_ID.発情] || isGardenValid(state, slot));
}

/** The authored predicate can still describe a previously planted flower
 * in AI mode, but the gameplay effects pause until the original mode. */
export function activeGarden(state: Readonly<GameState>, slot: CharaSlot): boolean {
  return allowOriginalEffects(state) && isGardenValid(state, slot);
}

export function isIncenseValid(state: Readonly<GameState>, slot: CharaSlot): boolean {
  return slot.charaNum !== state.master.charaNum && slot.location === state.master.location &&
    getTflag(state, TFLAG_ID.仙香玉兎) > 0 && !slot.state.TALENT[TALENT_ID.人形] && !slot.state.TALENT[TALENT_ID.薬毒耐性];
}

/** Apply the natural mood/rationality/anger adjustments for the elapsed
 * active minutes, then reduce the shared timer once. Sampling each whole
 * minute gives the same outcome when elapsed time is split into commands. */
export function advanceIncense(state: GameState, minutes: number): void {
  const remaining = Math.max(0, getTflag(state, TFLAG_ID.仙香玉兎));
  const elapsed = Math.min(Math.max(0, Math.trunc(minutes)), remaining);
  if (!elapsed) return;
  const affected = Object.values(state.charas).filter(slot => isIncenseValid(state, slot));
  for (let minute = 0; minute < elapsed; minute++) {
    const power = Math.floor(Math.sqrt(remaining - minute));
    const mood = Math.floor(power / 2);
    for (const slot of affected) {
      const base = slot.state.BASE;
      const caps = slot.state.MAXBASE;
      if ((caps[BASE_ID.情緒] ?? 0) > 0) base[BASE_ID.情緒] = Math.min(caps[BASE_ID.情緒]!, (base[BASE_ID.情緒] ?? 0) + mood);
      if ((caps[BASE_ID.理性] ?? 0) > 0) base[BASE_ID.理性] = Math.max(0, (base[BASE_ID.理性] ?? 0) - mood);
      const rage = slot.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0;
      const anger = Math.max(0, (base[BASE_ID.憤怒] ?? 0) - Math.floor(power / (Math.max(0, rage) + 1)));
      base[BASE_ID.憤怒] = anger;
      if (anger <= 0) slot.state.CFLAG[CFLAG_ID.勃然大怒] = 0;
    }
  }
  setTflag(state, TFLAG_ID.仙香玉兎, remaining - elapsed);
}
