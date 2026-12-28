/** Original SOURCE pre-scaling, TRACHECK.ERB:113–263.
 * Keep the intermediate integer divisions. Skill, preference and the
 * ordinary per-source factors are distinct passes in the ERB. */
import type { CharaSlot, GameState } from "../state/game-state.js";
import { sharedPreferenceSkills } from "../state/original-bond.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { commandExpGain } from "../state/tflag.js";
import { ABL_ID, EXP_ID, getRevision, SOURCE_ID as S, TALENT_ID as T } from "../state/settlement.js";

const channels = [S.快Ｃ, S.快Ｖ, S.快Ａ, S.快Ｂ, S.快Ｍ] as const;
const paired = [S.情愛, S.達成] as const;
const activity = [...paired, S.性行動] as const;
type Scale = (ids: readonly number[], numerator: number, divisor: number) => void;

function preference(slot: CharaSlot, player: CharaSlot, scale: Scale): void {
  const skills = sharedPreferenceSkills(slot, player);
  if (!skills || slot.state.TALENT[T.性別嗜好] === -1) return;
  const [attribute, addiction] = skills;
  const attr = slot.state.ABL[attribute] ?? 0;
  const level = slot.state.ABL[addiction] ?? 0;
  if (attr <= 10) {
    scale([S.達成, S.侮辱, S.屈従, S.情愛], attr + 10, 20);
    scale([S.誘惑, S.挑発], attr + 10, 25);
    if (attr <= 5) scale([S.逸脱], 30 - 2 * attr, 10);
    else scale([S.逸脱], 55 - 3 * attr, 20);
  } else {
    scale([S.達成, S.誘惑, S.挑発], 11, 10);
    scale([S.侮辱, S.屈従], 12, 10);
  }
  if (level <= 3) {
    scale(channels, level + 5, 10);
    scale([S.不潔], 20 - 2 * level, 10);
  } else if (level <= 7) {
    scale(channels, level + 12, 20);
    scale([S.不潔], 30 - level, 20);
  }

  const own = player.state.ABL[attribute] ?? 0;
  if (own <= 5) scale(paired, own + 15, 20);
  else if (own <= 10) scale(paired, own + 35, 40);
  else scale(paired, 12, 10);
  // TRACHECK:194 uses the addiction for the branch but the attribute
  // for the factor, including levels 6–7.
  if ((player.state.ABL[addiction] ?? 0) <= 7) scale(activity, own + 20, 20);
  else scale(activity, 14, 10);
  if (player.state.TALENT[T.自制心]) scale([S.性行動, S.達成], 1, 2);
}

export function applySourceModifiers(
  state: Readonly<GameState>, slot: CharaSlot, player: CharaSlot, source: Record<number, number>,
): void {
  if (!allowOriginalEffects(state)) return;
  const scale: Scale = (ids, factor, divisor) => {
    for (const id of ids) if (source[id]) source[id] = Math.trunc(source[id]! * factor / divisor);
  };
  preference(slot, player, scale);
  const traits = player.state.TALENT;
  if ((traits[T.自己愛] ?? 0) > 0) scale([S.快Ｃ, S.快Ｖ, S.快Ａ, S.快Ｂ, S.情愛], 12, 10);
  if (traits[T.性別嗜好] === -1 && sharedPreferenceSkills(player, slot)) scale(activity, 12, 10);
  if (traits[T.施虐狂]) scale([S.恐怖], 15, 10);
  if (traits[T.小悪魔]) scale([S.露出], 15, 10);
  for (const id of [T.魅惑, T.謎之魅力]) {
    if (!traits[id]) continue;
    scale([S.不潔, S.逸脱], 1, 2);
    scale([...channels, S.性行動], 12, 10);
    if (id === T.謎之魅力) scale([S.達成], 15, 10);
  }
}

/** SOURCE.ERB:232–239. Use this command's gain, never lifetime EXP. */
export function applyExperienceModifier(state: GameState, slot: CharaSlot, source: Record<number, number>): void {
  if (!allowOriginalEffects(state) || !state.turnContext?.frame?.expBeforeByChara?.[slot.charaNum] ||
      !commandExpGain(state, slot, EXP_ID.自慰経験)) return;
  const factor = 100 + getRevision(slot.state.ABL[ABL_ID.自慰中毒] ?? 0, 500, 15);
  for (const id of Object.keys(source).map(Number)) {
    if ((id >= S.快Ｃ && id <= S.液体) || id === S.性行動 || (id >= S.欲情 && id <= S.屈従)) {
      source[id] = Math.trunc(source[id]! * factor / 100);
    }
  }
}
