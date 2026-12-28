import type { CharaSlot } from "./game-state.js";
import { CFLAG_ID, TALENT_ID } from "./settlement.js";

const talent = (slot: CharaSlot, id: number) => slot.state.TALENT[id] ?? 0;
const cflag = (slot: CharaSlot, id: number) => slot.state.CFLAG[id] ?? 0;

/**
 * @欲求不満素質補正 (`AFTERTRA.ERB` 1166-1187) — the 素質 multiplier chain.
 * For a clean trial chara every SIF is false → returns the value unchanged.
 * Ported faithfully so a seeded-素質 chara settles correctly.
 */
export function frustrationTraitAdjust(t: CharaSlot, value: number): number {
  let v = value;
  if (talent(t, TALENT_ID.自制心) !== 0) v = Math.trunc(v / 2);
  if (talent(t, TALENT_ID.自己愛) < 0) v = Math.trunc(v / 2);
  if (talent(t, TALENT_ID.自己愛) > 0) v = Math.trunc((v * 5) / 4);
  if (talent(t, TALENT_ID.幼稚) !== 0 && talent(t, TALENT_ID.初潮) === 0) v = Math.trunc(v / 4);
  if (talent(t, TALENT_ID.HYPERFERTILE) === 0) {
    if (talent(t, TALENT_ID.妊娠) !== 0) v = Math.trunc(v / 4);
    if (talent(t, TALENT_ID.育児中) !== 0) v = Math.trunc(v / 2);
  }
  if (cflag(t, CFLAG_ID.オナバレ) !== 0) v = Math.trunc(v / 4);
  return v;
}
