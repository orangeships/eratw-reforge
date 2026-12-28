/** Permanent score collection, following SCORE_OBTAIN/SCORE_EXEC and DIM.ERH. */
import type { GameState } from "./game-state.js";
import type { Rng } from "../command/rng.js";
import { FLAG_ID } from "./settlement.js";
import { RAW_MUSIC_SCORES, RAW_MUSIC_SERIES } from "./music-scores.generated.js";

export interface MusicScore {
  id: number;
  name: string;
  conditions: readonly number[];
}

export const MUSIC_SCORES: readonly MusicScore[] = RAW_MUSIC_SCORES;
export const MUSIC_SERIES = RAW_MUSIC_SERIES.map(series => ({
  ...series,
  scores: MUSIC_SCORES.filter(score => Math.floor((score.id - 10100) / 50) === series.id),
}));
const FAIRIES = new Set([5, 6, 7, 13, 14]);
const SCORE_BY_ID = new Map(MUSIC_SCORES.map(score => [score.id, score]));

function scoreSeriesId(score: MusicScore): number {
  return Math.floor((score.id - 10100) / 50);
}

function scoreFlag(score: MusicScore): number {
  return FLAG_ID.楽譜開始 + scoreSeriesId(score);
}

function scoreBit(score: MusicScore): number {
  // ERA stores 50 bits in each series flag. JS bitwise operators truncate to 32.
  return 2 ** ((score.id - 10100) % 50);
}

export function ownsMusicScore(state: Pick<GameState, "flagStore">, scoreId: number): boolean {
  const score = SCORE_BY_ID.get(scoreId);
  if (!score) return false;
  const stored = state.flagStore[scoreFlag(score)] ?? 0;
  return Math.floor(stored / scoreBit(score)) % 2 === 1;
}

function isRandomScore(score: MusicScore): boolean {
  return score.conditions.includes(1000) || score.conditions.includes(1010);
}

function unlockScore(state: GameState, score: MusicScore, acquired: MusicScore[]): void {
  if (ownsMusicScore(state, score.id)) return;
  const flag = scoreFlag(score);
  state.flagStore[flag] = (state.flagStore[flag] ?? 0) + scoreBit(score);
  acquired.push(score);
}

function collectMusicScore(state: GameState, selected: MusicScore | undefined): MusicScore[] {
  if (!selected || ownsMusicScore(state, selected.id)) return [];
  const acquired: MusicScore[] = [];
  const series = MUSIC_SERIES.find(entry => entry.id === scoreSeriesId(selected))!;
  unlockScore(state, selected, acquired);
  const unlockMilestone = (condition: number) => {
    for (const score of series.scores) {
      if (score.conditions.includes(condition)) unlockScore(state, score, acquired);
    }
  };
  unlockMilestone(1001);
  if (series.scores.filter(isRandomScore).every(score => ownsMusicScore(state, score.id))) {
    unlockMilestone(1002);
  }
  if (series.scores.filter(score => !score.conditions.includes(1005)).every(score => ownsMusicScore(state, score.id))) {
    unlockMilestone(1005);
  }
  return acquired;
}

function drawScore(state: GameState, rng: Pick<Rng, "int">, candidates: readonly MusicScore[]): MusicScore[] {
  const unowned = candidates.filter(score => !ownsMusicScore(state, score.id));
  return unowned.length ? collectMusicScore(state, unowned[rng.int(unowned.length)]) : [];
}

export function collectPerformanceScore(state: GameState, target: number, outcome: -1 | 0 | 1, rng: Pick<Rng, "int">): MusicScore[] {
  if (target <= 0 || outcome < 0) return [];
  if (outcome === 1) {
    const special = drawScore(state, rng, MUSIC_SCORES.filter(score => score.conditions.includes(target)));
    if (special.length) return special;
  }
  return rng.int(100) < 30 ? drawScore(state, rng, MUSIC_SCORES.filter(isRandomScore)) : [];
}

function collectCharacterSeriesScore(state: GameState, target: number, condition: 1003 | 1004, rng: Pick<Rng, "int">): MusicScore[] {
  for (const series of MUSIC_SERIES) {
    if (!series.scores.some(score => score.conditions.includes(target))) continue;
    const acquired = drawScore(state, rng, series.scores.filter(score => score.conditions.includes(condition)));
    if (acquired.length) return acquired;
  }
  if (FAIRIES.has(target)) return collectMusicScore(state, SCORE_BY_ID.get(condition === 1003 ? 10959 : 10958));
  return [];
}

export function collectBattleScore(state: GameState, target: number, rng: Pick<Rng, "int">): MusicScore[] {
  return rng.int(100) < 30 ? collectCharacterSeriesScore(state, target, 1003, rng) : [];
}

export function collectRelationshipScore(state: GameState, target: number, rng: Pick<Rng, "int">): MusicScore[] {
  return collectCharacterSeriesScore(state, target, 1004, rng);
}

export function collectCommissionScore(state: GameState, requester: number, success: boolean, rng: Pick<Rng, "int">): MusicScore[] {
  const condition = success ? (FAIRIES.has(requester) ? 1100 : requester === 29 ? 1101 : requester === 42 ? 1102 : 0)
    : rng.int(100) < 30 ? 1103 : 0;
  return condition ? drawScore(state, rng, MUSIC_SCORES.filter(score => score.conditions.includes(condition))) : [];
}

export function musicScoreMessage(score: MusicScore): string {
  return `获得乐谱「${score.name}」`;
}

export function musicScoreSource(state: GameState, score: MusicScore): string {
  const describe = (condition: number): string => {
    if (condition < 1000) return `对${state.charas[condition]?.callName ?? `角色 #${condition}`}演奏大成功`;
    switch (condition) {
      case 1000:
      case 1010: return "成功演奏后随机取得";
      case 1001: return "首次获得本系列的乐谱";
      case 1002: return "集齐本系列的随机乐谱";
      case 1003: return "与本系列相关角色完成弹幕胜负（随机）";
      case 1004: return "与本系列相关角色达成恋慕或爱欲";
      case 1005: return "集齐本系列其余乐谱";
      case 1100: return "成功报告妖精的委托";
      case 1101: return "成功报告射命丸文的委托";
      case 1102: return "成功报告极限委托";
      case 1103: return "报告失败的委托后随机取得";
      default: return "未知条件";
    }
  };
  return score.conditions.map(describe).join(" / ");
}
