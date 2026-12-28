/** 4.980 SOURCE.ERB:300–344, SOURCE_CBVA.ERB:617–772 and
 * SOURCE_EXTRA.ERB:6–519. The command owns its CUP scratch space. Apply
 * each multiplier to the current integer, in script order, before the
 * next one. Never re-enter a command or trigger another settlement. */
import type { CharaSlot, GameState } from "../state/game-state.js";
import { isGardenValid, isIncenseValid } from "../state/incense.js";
import { incompatiblePreference } from "../state/original-bond.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, MARK_ID, PALAM_ID as P, SOURCE_ID,
  TALENT_ID as T, TCVAR_ID as V, TEQUIP_ID, sourceRevision1 } from "../state/settlement.js";
import { readTequip } from "../state/tequip.js";
import { TFLAG_ID, getTflag } from "../state/tflag.js";
import { alreadyExhausted } from "./source-downbase.js";
import { relationOf } from "../world/relation.js";

/** @DEFAULT_OPTION (初期設定.ERB:4) uses 1. Zero is an explicit easier setting. */
export function originalDifficulty(state: Readonly<GameState>): number {
  return state.flagStore[FLAG_ID.難易度] ?? 1;
}

const CHANNELS = [
  [P.快Ｃ, T.Ｃ感度, T.Ｃ鈍感無視, ABL_ID.Ｃ感覚, 1, false],
  [P.快Ｖ, T.Ｖ感度, T.Ｖ鈍感無視, ABL_ID.Ｖ感覚, 2, false],
  [P.快Ａ, T.Ａ感度, T.Ａ鈍感無視, ABL_ID.Ａ感覚, 3, true],
  [P.快Ｂ, T.Ｂ感度, T.Ｂ鈍感無視, ABL_ID.Ｂ感覚, 4, false],
  [P.快Ｍ, T.Ｍ感度, T.Ｍ鈍感無視, ABL_ID.Ｍ感覚, 5, true],
] as const;

export function initialSensation(
  slot: CharaSlot, channel: 0 | 1 | 2 | 3 | 4, amount: number, original?: Readonly<GameState>,
): number {
  const [, sensitivity, bypass, skill, weather, first] = CHANNELS[channel];
  const level = slot.state.TALENT[sensitivity] ?? 0;
  const ignore = level === -1 && original?.master.state.TALENT[bypass];
  const enhanced = original?.flagStore[FLAG_ID.異常気象] === weather;
  const boost = (n: number) => Math.trunc(n * (channel === 4 ? 25 : 15) / 10);
  let v = ignore ? amount : Math.trunc(amount * (2 + level) / 2);
  if (enhanced && first) v = boost(v);
  v = Math.trunc(v * sourceRevision1(slot.state.ABL[skill] ?? 0) / 10);
  return enhanced && !first ? boost(v) : v;
}

const EXEMPT_REPEATS = new Set([1, 60, 61, 65, 67, 68, 300, 304, 368, 410, 442, 445, 446, 604, 621]);

/** COMMON.ERB @連続実行. Same command on a different actor or different
 * SCOM is a new action. A menu preview does not count as a command. */
function repeated(state: GameState, id: number): boolean {
  const frame = state.turnContext?.frame;
  if (!frame || frame.target !== id || id <= 0 || frame.previousCommandNo !== frame.commandNo) return false;
  const com = frame.commandNo;
  return (com < 350 || com >= 500) && !EXEMPT_REPEATS.has(com) &&
    getTflag(state, TFLAG_ID.前ターンのTARGET交代) === id &&
    getTflag(state, TFLAG_ID.派生コマンド) === getTflag(state, TFLAG_ID.前回の特殊COM);
}

/** First window, before ORGASM_ADD. The caller applies the existing
 * 指令補正 exactly once, then calls finishOriginalSensation. */
export function applyOriginalSensation(state: GameState, t: CharaSlot, source: Record<number, number>): void {
  if (!allowOriginalEffects(state)) return;
  const { CUP: cup, TALENT: trait, TCVAR: v, CFLAG: f } = t.state;
  if (!CHANNELS.some(([id]) => cup[id])) return;
  const mul = (c: number, v = c, a = c, b = c, m = c) => {
    const factors = [c, v, a, b, m];
    for (const [index, [id]] of CHANNELS.entries()) {
      if (cup[id]) cup[id] = Math.trunc(cup[id]! * factors[index]! / 100);
    }
  };
  const single = (id: number, factor: number) => {
    if (cup[id]) cup[id] = Math.trunc(cup[id]! * factor / 100);
  };
  if (t.charaNum !== 0 && (state.turnContext?.frame?.target ?? t.charaNum) === t.charaNum) {
    if (repeated(state, t.charaNum)) mul(50);
    if (v[V.强行]) mul(75);
    if (readTequip(t, TEQUIP_ID.挑逗モード)) mul(90);
    if (v[V.烂醉]) mul(70);
  }
  const affinity = relationOf(t.charaNum, state.master.charaNum, state);
  if (affinity) mul(affinity);
  if ((trait[T.快感応答] ?? 0) < 0 && !trait[T.淫乱]) {
    const sum = (cup[P.快Ｃ] ?? 0) + (cup[P.快Ｖ] ?? 0) + (cup[P.快Ａ] ?? 0) + (cup[P.快Ｂ] ?? 0);
    if (sum >= 10) source[SOURCE_ID.鬱屈] = (source[SOURCE_ID.鬱屈] ?? 0) + Math.trunc(sum / 10);
  }
  if (v[V.媚薬] || v[V.発情]) mul(130);
  if (v[V.利尿剤]) mul(70);
  if (isIncenseValid(state, t)) mul(130);
  else if (isGardenValid(state, t)) mul(120);
  if (f[CFLAG_ID.睡眠]) mul(50);
  if (trait[T.淫乱]) mul(120, 120, 120, 120, 110);
  if (trait[T.自制心]) mul(70, 90, 100, 70, 110);
  if (trait[T.容易高潮]) mul(200, 200, 200, 200, 180);
  if (trait[T.自慰狂]) single(P.快Ｃ, 120);
  if (trait[T.淫壺]) single(P.快Ｖ, 120);
  if (trait[T.尻穴狂い]) single(P.快Ａ, 120);
  if (trait[T.淫乳]) single(P.快Ｂ, 120);
  if (trait[T.性別] === 2) {
    single(P.快Ａ, 130);
    if (trait[T.接吻魔]) single(P.快Ｍ, 130);
  }
}

export function finishOriginalSensation(state: GameState, t: CharaSlot, source: Record<number, number>): void {
  if (!allowOriginalEffects(state)) return;
  const { CUP: cup, BASE: base, TALENT: trait } = t.state;
  const factor = 16 - 4 * originalDifficulty(state);
  let total = 0;
  for (const [id] of CHANNELS) {
    if (!cup[id]) continue;
    cup[id] = Math.trunc(cup[id]! * factor / 10);
    total += cup[id]!;
  }
  if (total > 100) {
    const wet = Math.trunc(total * (10 + 5 * (trait[T.濡れやすさ] ?? 0)) / 10);
    source[SOURCE_ID.液体] = (source[SOURCE_ID.液体] ?? 0) + Math.trunc(wet / 5);
  }
  const gain = Math.trunc((cup[P.快Ｃ] ?? 0) / 5) + Math.trunc((cup[P.快Ｖ] ?? 0) / 10)
    + Math.trunc((cup[P.快Ａ] ?? 0) / 10) + Math.trunc((cup[P.快Ｂ] ?? 0) / 10);
  if (gain) base[BASE_ID.勃起] = (base[BASE_ID.勃起] ?? 0) + gain;
}

/** After all ordinary and post-orgasm sources, before mark acquisition.
 * Multipliers here operate on CUP, never on prior PALAM or command rewards. */
export function applyOriginalExtra(state: GameState, slot: CharaSlot, prepaid?: Readonly<Record<number, number>>): void {
  if (!allowOriginalEffects(state)) return;
  const { CUP: cup, TALENT: trait, CFLAG: f, TCVAR: v, MARK: marks } = slot.state;
  const n = (id: number) => trait[id] ?? 0;
  const mul = (percent: number, ...ids: number[]) => {
    for (const id of ids) if (cup[id]) cup[id] = Math.trunc(cup[id]! * percent / 100);
  };
  const bond = (positive: number, negative: number, favor: boolean) => {
    mul(positive, P.恭順, P.屈服);
    if (favor && (cup[P.好意] ?? 0) < 999999999) mul(positive, P.好意);
    mul(negative, P.反感, P.不快);
  };
  // SOURCE_EXTRA:12–83. Heat supersedes the drug. Unlike the earlier
  // sensation pass, incense and the garden have a combined branch here.
  if (v[V.発情]) {
    mul(150, P.恭順, P.屈服); mul(200, P.欲情); mul(70, P.不快);
  } else if (v[V.媚薬]) {
    mul(120, P.恭順, P.屈服); mul(150, P.欲情); mul(75, P.不快);
  }
  if (v[V.利尿剤]) {
    mul(80, P.恭順, P.欲情); mul(120, P.恥情, P.不快); mul(150, P.反感);
  }
  if (v[V.烂醉]) {
    mul(30, P.恭順, P.恥情, P.恐怖, P.好意, P.抑鬱);
    mul(75, P.欲情); mul(50, P.屈服, P.反感); mul(150, P.不快);
  }
  const incense = isIncenseValid(state, slot);
  const garden = isGardenValid(state, slot);
  if (incense && garden) {
    mul(130, P.恭順, P.屈服); mul(150, P.欲情); mul(80, P.恥情, P.苦痛);
    mul(110, P.好意); mul(50, P.反感, P.不快); mul(40, P.抑鬱);
  } else if (incense) {
    mul(120, P.恭順); mul(140, P.欲情); mul(110, P.屈服, P.好意);
    mul(60, P.反感); mul(50, P.不快, P.抑鬱);
  } else if (garden) {
    mul(140, P.欲情); mul(120, P.屈服); mul(80, P.恥情, P.苦痛);
    mul(70, P.反感); mul(60, P.不快, P.抑鬱);
  }
  // SOURCE_EXTRA:88–140. The modern command is player-led.
  if (f[CFLAG_ID.睡眠]) {
    mul(10, P.恭順, P.屈服, P.好意, P.習得); mul(30, P.欲情, P.恐怖); mul(0, P.恥情);
    mul(20, P.反感); mul(150, P.不快); mul(60, P.苦痛); mul(50, P.抑鬱);
  }
  if ((state.turnContext?.frame?.commandNo ?? state.turnContext?.selectCom) === 22) mul(200, P.優越);
  const love = n(T.恋慕), passion = n(T.愛欲), lust = n(T.淫乱);
  if (love) { bond(100 + 50 * love, 100 - 80 * love, true); mul(50, P.抑鬱); }
  else if (passion) { bond(100 + 20 * passion, 100 - 70 * passion, false); mul(40, P.抑鬱); }
  if (n(T.思慕)) bond(110, 50, true);
  if (lust) { bond(100 + 20 * lust, 100 - 20 * lust, false); mul(40, P.抑鬱); }

  // SOURCE_EXTRA:145–365. Positive and negative variants are asymmetric.
  if (n(T.胆量) > 0) {
    mul(80, P.恭順, P.欲情, P.屈服, P.恐怖, P.好意); mul(120, P.反感, P.抑鬱);
  } else if (n(T.胆量) < 0) mul(120, P.恐怖, P.反感);
  if (n(T.態度) > 0 && !love) { mul(80, P.恭順, P.屈服, P.好意); mul(120, P.反感); }
  if (n(T.態度) < 0) {
    mul(120, P.恭順); mul(80, P.反感);
    if ((cup[P.好意] ?? 0) < 999999999) mul(150, P.好意);
  }
  if (n(T.応答) > 0) { mul(80, P.恭順, P.屈服); mul(120, P.反感); }
  if (n(T.応答) < 0) mul(80, P.恭順, P.反感);
  if (n(T.自尊心) > 0) { mul(80, P.屈服, P.恐怖); mul(120, P.反感); }
  if (n(T.自尊心) < 0) { mul(120, P.屈服, P.恐怖); mul(80, P.反感); }
  if (n(T.傲嬌)) {
    const warm = love || lust || n(T.服従);
    mul(warm ? 120 : 80, P.恭順, P.屈服); mul(warm ? 80 : 120, P.反感);
  }
  if (n(T.自制心)) { mul(80, P.屈服, P.恐怖); mul(120, P.反感); }
  if (n(T.冷漠)) mul(80, P.恭順, P.欲情, P.屈服, P.好意, P.恐怖, P.反感);
  if (n(T.感情缺乏)) mul(80, P.恭順, P.欲情, P.屈服, P.恥情, P.恐怖, P.好意, P.反感, P.不快, P.抑鬱);
  if (f[CFLAG_ID.勃然大怒]) {
    mul(50, P.恭順, P.屈服, P.好意); mul(80, P.欲情, P.恥情); mul(150, P.反感, P.不快, P.抑鬱);
  }
  if (n(T.性的兴趣)) mul(n(T.性的兴趣) > 0 ? 120 : 80, P.習得);
  if (n(T["开朗／阴郁"])) mul(n(T["开朗／阴郁"]) > 0 ? 80 : 120, P.抑鬱);
  if (n(T.目立ちたがり)) mul(120, P.恭順);
  if (n(T.自己愛) < 0) { mul(80, P.欲情); mul(120, P.反感, P.抑鬱); }
  if (n(T.自己愛) > 0) mul(120, P.欲情, P.屈服);
  if (n(T.抵抗)) { mul(80, P.恭順); mul(120, P.反感, P.抑鬱); }
  mul(100 + 20 * n(T.痛覚), P.苦痛);
  mul(100 + 20 * n(T.習得速度), P.習得);
  if (n(T.献身的)) mul(120, P.屈服);
  if (n(T.快感応答) > 0) mul(120, P.欲情);
  if (n(T.快感応答) < 0 && !lust) mul(80, P.欲情);
  if (n(T.容易高潮)) {
    mul(200, P.恭順, P.欲情, P.屈服, P.習得, P.恥情, P.恐怖); mul(50, P.反感, P.不快, P.抑鬱);
  }
  if (n(T.自慰狂)) mul(120, P.欲情);
  if (n(T.淫壺)) mul(120, P.恭順);
  if (n(T.尻穴狂い)) mul(120, P.屈服);
  if (n(T.淫乳)) mul(120, P.恥情);
  if (n(T.接吻魔)) mul(110, P.好意);
  if (n(T.倒錯的)) mul(120, P.屈服, P.恥情);
  if (n(T.風騷)) {
    mul(120, P.欲情);
    if (f[CFLAG_ID.诶嘿嘿]) mul(25, P.反感);
  }
  if (incompatiblePreference(slot, state.master)) {
    mul(70, P.恭順, P.欲情, P.屈服, P.習得); mul(130, P.反感, P.不快, P.恐怖);
  }
  if (n(T.施虐狂)) { mul(200, P.優越); mul(80, P.屈服, P.恐怖); }
  if (n(T.受虐狂)) { mul(120, P.屈服, P.恐怖); mul(80, P.抑鬱); }
  if (n(T.小悪魔)) mul(150, P.優越);
  if (n(T.迷信)) { mul(120, P.屈服); mul(80, P.反感); }

  // SOURCE_EXTRA:374–480. The stronger mark replaces the weaker one.
  const pain = marks[MARK_ID.苦痛刻印] ?? 0;
  const time = marks[MARK_ID.時姦刻印] ?? 0;
  const pleasure = marks[MARK_ID.快楽刻印] ?? 0;
  const submission = marks[MARK_ID.不埒刻印] ?? 0;
  const refusal = marks[MARK_ID.反発刻印] ?? 0;
  const regular = (level: number) => [100, 115, 125, 135][level] ?? 100;
  const timed = (level: number) => [100, 110, 120, 130][level] ?? 100;
  mul(timed(pain), P.苦痛, P.恐怖);
  mul(pleasure < time ? timed(time) : regular(pleasure), P.欲情, P.習得);
  if (submission < time) {
    mul(timed(time), P.恭順, P.屈服);
    mul([100, 90, 70, 50][time] ?? 100, P.反感);
  } else if (submission) {
    mul(regular(submission), P.恭順, P.屈服);
    mul([100, 75, 60, 40][submission] ?? 100, P.反感);
    mul(timed(submission), P.好意);
  }
  if (refusal) {
    mul([100, 75, 40, 10][refusal] ?? 100, P.恭順);
    mul([100, 150, 200, 300][refusal] ?? 100, P.反感);
    mul([100, 80, 50, 20][refusal] ?? 100, P.好意);
  }
  const affinity = relationOf(slot.charaNum, state.master.charaNum, state);
  if (affinity) {
    mul(affinity, P.欲情, P.屈服, P.恥情);
    for (const id of [P.反感, P.不快, P.抑鬱]) if (cup[id]) cup[id] = Math.trunc(cup[id]! * 100 / affinity);
  }
  if (alreadyExhausted(slot, prepaid)) {
    mul(50, P.欲情, P.恭順, P.屈服, P.習得, P.恥情, P.恐怖, P.苦痛);
  }
  if ((v[V.随便] ?? 0) & 1) {
    mul(10, P.恭順, P.屈服); mul(50, P.恥情); mul(150, P.優越);
  }
}
