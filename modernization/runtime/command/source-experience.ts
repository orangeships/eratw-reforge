/** Experience stages on either side of CUP conversion in 4.980. */
import type { CharaSlot, GameState } from "../state/game-state.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { ABL_ID as A, CFLAG_ID as F, EXP_ID as E, FLAG_ID, PALAM_ID as P, SOURCE_ID as S,
  TALENT_ID as T, TCVAR_ID as V } from "../state/settlement.js";
import { commandExpGain, getTflag, TFLAG_ID } from "../state/tflag.js";

const channels = [
  [S.快Ｃ, E.Ｃ経験], [S.快Ｖ, E.Ｖ経験], [S.快Ａ, E.Ａ経験], [S.快Ｂ, E.Ｂ経験], [S.快Ｍ, E.Ｍ経験],
] as const;

/** SOURCE_1.ERB:8–25. Some modern COMF bodies already own these grants,
 * including amounts greater than one. Fill an uncredited channel once per
 * command. Do not infer an existing grant without a command baseline. */
export function creditSourceExperience(
  state: GameState, slot: CharaSlot, source: Readonly<Record<number, number>>,
): void {
  if (!allowOriginalEffects(state) || !state.turnContext?.frame?.expBeforeByChara?.[slot.charaNum]) return;
  const { CFLAG: flags, TALENT: trait, EXP: exp } = slot.state;
  for (const [sourceId, id] of channels) {
    if (!source[sourceId] || commandExpGain(state, slot, id) !== 0) continue;
    if (id === E.Ｖ経験 && (flags[F.跳蛋挿入] || ((trait[T.処女] ?? 0) > 0 && getTflag(state, TFLAG_ID.破瓜抑制FLAG)))) continue;
    if (id === E.Ａ経験 && (flags[F.跳蛋A挿入] ||
        (slot.charaNum === state.master.charaNum && getTflag(state, TFLAG_ID.パール挿入個数)))) continue;
    exp[id] = (exp[id] ?? 0) + 1;
  }
}

// As in the ERB, 100 misses both "<100" and "101 TO 1000".
function activityFactor(amount: number): number {
  if (amount < 100) return 0;
  if (amount === 100) return 5;
  if (amount <= 1000) return 1;
  if (amount <= 5000) return 2;
  if (amount <= 10000) return 3;
  if (amount <= 30000) return 4;
  return 5;
}

const levels = [
  // service / dominance score, desire, pain, gain, fear %, resentment %
  [100000, 3000, 2000, 16, 65, 30],
  [50000, 2500, 1500, 12, 70, 40],
  [30000, 1500, 1000, 8, 75, 50],
  [10000, 1000, 500, 4, 80, 60],
  [5000, 600, 300, 2, 85, 70],
  [3000, 300, 100, 1, 90, 80],
] as const;

/** TRACHECK.ERB:309–437, after DOWNBASE and before MARK_GOT_CHECK. */
export function settleExperienceChecks(
  state: GameState, slot: CharaSlot, source: Readonly<Record<number, number>>,
): void {
  if (!allowOriginalEffects(state) || state.flagStore[FLAG_ID.時間停止] === 1 || slot.state.CFLAG[F.恶作剧]) return;
  const { TCVAR: vars, CUP: cup, EXP: exp, ABL: skills } = slot.state;
  const c = (id: number) => cup[id] ?? 0;
  const reduce = (id: number, percentage: number) => {
    if (cup[id]) cup[id] = Math.trunc(cup[id]! * percentage / 100);
  };
  const desire = c(P.欲情);
  const serving = !!vars[V.奉仕フラグ];
  const dominance = vars[V.嗜虐フラグ] && !((vars[V.随便] ?? 0) & 2);
  const pleasure = c(P.快Ｃ) + c(P.快Ｖ) + c(P.快Ａ) + c(P.快Ｂ) + c(P.快Ｍ);
  if (serving) {
    let score = (pleasure + Math.trunc(c(P.恭順) / 5)) * activityFactor(desire) + (vars[V.射精槽増加量] ?? 0);
    if (dominance) score = Math.trunc(score / 4);
    const level = levels.find(([limit]) => score >= limit);
    if (level) {
      exp[E.奉仕快楽経験] = (exp[E.奉仕快楽経験] ?? 0) + level[3];
      reduce(P.恐怖, level[4]);
      reduce(P.反感, level[5]);
    }
  }
  const player = state.master.state;
  const sadism = player.ABL[A.施虐属性] ?? 0;
  if (dominance) {
    let score = pleasure * activityFactor(c(P.優越));
    if (!source[S.加虐]) score = Math.trunc(score / 2);
    if (serving) score = Math.trunc(score / 4);
    // The original uses strict > here, unlike the service threshold.
    let gain: number = levels.find(([limit]) => score > limit)?.[3] ?? 0;
    if ((skills[A.施虐属性] ?? 0) < sadism) gain = Math.trunc(gain / 2);
    if (gain) exp[E.嗜虐快楽経験] = (exp[E.嗜虐快楽経験] ?? 0) + gain;
    vars[V.嗜虐フラグ] = 0;
  }
  const level = levels.find(([, minimum, pain]) => desire >= minimum && c(P.苦痛) >= pain);
  if (!level) return;
  reduce(P.恐怖, level[4]);
  if (slot.charaNum === state.master.charaNum) return;
  exp[E.苦痛快楽経験] = (exp[E.苦痛快楽経験] ?? 0) + level[3];
  const playerGain = sadism + (skills[A.受虐属性] ?? 0) - 1;
  if (playerGain > 0) player.EXP[E.嗜虐快楽経験] = (player.EXP[E.嗜虐快楽経験] ?? 0) + playerGain;
}
