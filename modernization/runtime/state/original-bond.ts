import type { CharaSlot, GameState } from "./game-state.js";
import { ABL_ID, BASE_ID, FLAG_ID, TALENT_ID } from "./settlement-ids.js";

/** COMF412:184–190. The display predicate always describes the upstream
 * condition. The command decides whether that changes elapsed time. */
export function isWiseman(state: Readonly<GameState>): boolean {
  const player = state.master.state;
  return state.flagStore[FLAG_ID.祈願内容] === 201 ||
    (((player.TALENT[TALENT_ID.性別] ?? 0) & 2) !== 0 &&
      (player.BASE[BASE_ID.精力] ?? 0) * 10 <= (player.MAXBASE[BASE_ID.精力] ?? 0));
}

/** COMMON.ERB @OTOKOGIRAI. Used by both authored predicates and TRACHECK. */
export function incompatiblePreference(t: CharaSlot, player: CharaSlot): number {
  const talents = t.state.TALENT;
  const preference = talents[TALENT_ID.性別嗜好] ?? 0;
  if (preference === -1 || talents[TALENT_ID.恋慕] || talents[TALENT_ID.愛欲]) return 0;
  const gender = player.state.TALENT[TALENT_ID.性別] ?? 0;
  if ((preference & 1) && !(gender & 1)) return 1;
  if ((preference & 2) && !(gender & 2)) return 2;
  return 0;
}

/** COMMON.ERB @HETEROSEX returns an ABL selector, despite the name.
 * Do not invent genders for an uninitialized pair. */
export function sharedPreferenceSkills(t: CharaSlot, player: CharaSlot): readonly [number, number] | null {
  const first = t.state.TALENT[TALENT_ID.性別];
  const second = player.state.TALENT[TALENT_ID.性別];
  if (first == null || second == null || (first & 1) !== (second & 1)) return null;
  return (first & 1) ? [ABL_ID.百合属性, ABL_ID.百合中毒] : [ABL_ID.断袖属性, ABL_ID.断袖中毒];
}
