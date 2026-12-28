/** Eiki's EVENT 9/31 use a personal handover, not the normal transit
 * pocket (the command owner empties that pocket after EVENT 9). */
import type { Rng } from "../command/types.js";
import type { GameState } from "./game-state.js";
import { recomputeExposure } from "./clothing-write.js";
import { MAXPANTS, PANTS_MGMT_OFFSET, recountSpecies } from "./panty-collection.js";
import { ABL_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, TALENT_ID, TCVAR_ID } from "./settlement.js";

/** Physical pieces start at one. Slot 18 is the actor's own outfit,
 * represented by a zero EQUIP and the authored outfit in this Runtime. */
export function eikiOfferedPiece(state: Readonly<GameState>): number | null {
  const slot = state.charas[30]?.state;
  if (!slot || slot.CFLAG[CFLAG_ID.没穿内裤] || slot.TCVAR[TCVAR_ID.K30_保管]) return null;
  const item = slot.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0;
  return !Number.isSafeInteger(item) || item < 0 || item >= MAXPANTS ? null : item || 18;
}

export function holdEikiPiece(state: GameState, piece: number): void {
  const eiki = state.charas[30];
  if (!eiki || eikiOfferedPiece(state) !== piece) return;
  const slot = eiki.state;
  slot.TCVAR[TCVAR_ID.K30_保管] = piece;
  slot.CFLAG[CFLAG_ID.没穿内裤] = 2;
  slot.EQUIP[EQUIP_SLOT.下半身内衣２] = 0;
  recomputeExposure(eiki);
  const memory = (state.kojoMemory ??= {})[30] ??= { firstTime: {}, once: {} };
  memory.once['"ぱんつなし"'] = true;
  memory.once['"ぱんつ預かり"'] = true;
}

/** EVENT 31:6493-6494. This is a direct credit, independent of the gap
 * charge. Revalidate the exact reservation when a cached choice is committed. */
export function canDeliverEikiPiece(state: Readonly<GameState>, piece: number, pending: number): boolean {
  return Number.isSafeInteger(piece) && piece > 0 && piece < MAXPANTS &&
    (pending === piece || (pending === -1 && piece >= 2)) &&
    state.charas[30]?.state.TCVAR[TCVAR_ID.K30_保管] === pending;
}

export function deliverEikiPiece(state: GameState, piece: number, pending: number): void {
  if (!canDeliverEikiPiece(state, piece, pending)) return;
  const slot = state.charas[30]!.state;
  const key = PANTS_MGMT_OFFSET + piece;
  slot.CFLAG[key] = (slot.CFLAG[key] ?? 0) + 1;
  slot.TCVAR[TCVAR_ID.K30_保管] = 0;
  recountSpecies(state);
}

/** EVENT31 (negative TCVAR:377): QOL_今天穿的内裤 runs the inside-out
 * shuffle in COMMON.ERB:2521, then CLOTHES_METH_下半身下着_ずらし可能.
 * Piece 18's wear test is specific to FChara_data_30:40. */
export function eikiReplacement(state: Readonly<GameState>, rng: Rng): number | null {
  const s = state.charas[30]?.state;
  if (!s) return null;
  const t = s.TALENT;
  const love = Number((t[TALENT_ID.恋慕] ?? 0) > 0);
  const season = state.time.season ?? 1, date = state.time.date ?? 1;
  const special = Number(!t[TALENT_ID.無知] && !!(
    (s.CFLAG[CFLAG_ID.翌日来訪] && (((s.CFLAG[CFLAG_ID.既成事實] ?? 0) & 2) || love)) ||
    (love && (season === 1 && date === 14 || season === 4 && [14, 24, 25].includes(date)))
  ));
  const casual = !!t[TALENT_ID.炮友];
  const bold = !!t[TALENT_ID.小悪魔];
  const outgoing = !!t[TALENT_ID.風騷] || bold;
  const innocent = !!(t[TALENT_ID.幼稚] || t[TALENT_ID["幼児／幼児退行"]] || t[TALENT_ID.無知]);
  const small = innocent || (t[TALENT_ID.体型] ?? 0) < 0;
  const exposure = s.ABL[ABL_ID.露出癖] ?? 0;
  const extra = !!state.flagStore[FLAG_ID.セクシー胖次追加];
  const win = (bound: number) => rng.int(bound) === 0;
  const eligible = (id: number): boolean => {
    switch (id) {
      case 0: return (outgoing || casual || exposure >= 8) && win(5);
      case 2: case 5: case 10: case 18: return win(1 + 2 * special);
      case 3: return !bold && !casual && innocent;
      case 4: case 6: return !bold && !casual && small;
      case 7: return !bold && !casual && win(1 + 2 * special);
      case 11: case 12: return win(2 - love);
      case 13: case 14: return (bold || !!love || !small) && win(3 - love - special);
      case 15: return (outgoing || !!love) && win(3 - love - special);
      case 16: return (outgoing || !!love) && win(2 - love);
      case 17: return (outgoing || !!love || casual) && (s.ABL[ABL_ID.施虐属性] ?? 0) > 4 && win(3);
      case 19: return true;
      case 20: return extra && win(2 - love);
      case 21: return extra && win(3 + special);
      case 22: case 23: case 24:
        return extra && exposure >= 4 && (outgoing || !!love || casual || !small) &&
          win(id === 24 ? 4 - love - 2 * special : 3 - love - special);
      case 25: return extra && exposure >= 4 && small && win(3);
      case 26: return extra && (casual && exposure >= 5 || !!t[TALENT_ID.無知]) && win(4);
      default: return false;
    }
  };
  const order = [0];
  for (let i = 1; i < MAXPANTS; i++) {
    const j = rng.int(i + 1);
    order[i] = order[j]!;
    order[j] = i;
  }
  return Math.max(order.find(eligible) ?? 19, 2);
}
