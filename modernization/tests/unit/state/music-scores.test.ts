import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { FLAG_ID } from "../../../runtime/state/settlement.js";
import {
  collectBattleScore, collectCommissionScore, collectPerformanceScore, collectRelationshipScore,
  MUSIC_SCORES, MUSIC_SERIES, ownsMusicScore, musicScoreSource,
} from "../../../runtime/state/music-scores.js";

const first = { int: () => 0 };
const miss = { int: (max: number) => max - 1 };
const ids = (scores: readonly { id: number }[]) => scores.map(score => score.id);

describe("music scores", () => {
  it("loads all authored score IDs and applies both random conditions without duplicates", () => {
    expect(MUSIC_SCORES).toHaveLength(428);
    expect(MUSIC_SERIES).toHaveLength(33);
    const state = buildEmptyGameState();
    expect(collectPerformanceScore(state, 0, 1, first)).toEqual([]);
    expect(collectPerformanceScore(state, 1, -1, first)).toEqual([]);
    expect(collectPerformanceScore(state, 1, 0, miss)).toEqual([]);
    expect(ids(collectPerformanceScore(state, 1, 0, first))).toEqual([10101, 10100]);
    expect(ids(collectPerformanceScore(state, 1, 0, first))).toEqual([10103]);
    const restored = JSON.parse(JSON.stringify(state));
    expect(ownsMusicScore(restored, 10101)).toBe(true);
    expect(ownsMusicScore(restored, 10102)).toBe(false);
    expect(state.flagStore[FLAG_ID.楽譜開始]).toBe(11);
  });

  it("prefers the selected character on great success and describes its actual condition", () => {
    const state = buildEmptyGameState();
    expect(ids(collectPerformanceScore(state, 1, 1, first))).toEqual([10102, 10100]);
    expect(musicScoreSource(state, MUSIC_SCORES.find(score => score.id === 10109)!)).toContain("演奏大成功");
    expect(ids(collectPerformanceScore(state, 1, 1, first))).not.toContain(10102);
  });

  it("unlocks series milestones and handles fairy battle and relationship fallback once", () => {
    const state = buildEmptyGameState();
    const firstReward = collectCommissionScore(state, 14, true, first);
    expect(ids(firstReward)).toEqual([10951, 10950, 10956]);
    const fairySeries = MUSIC_SERIES.find(series => series.id === 17)!;
    // Pre-own the ordinary battle tracks associated with this character, preserving the fallback route.
    for (const series of MUSIC_SERIES.filter(entry => entry.scores.some(score => score.conditions.includes(14)))) {
      for (const score of series.scores.filter(score => score.conditions.includes(1003) || score.conditions.includes(1004))) {
        state.flagStore[FLAG_ID.楽譜開始 + series.id] = (state.flagStore[FLAG_ID.楽譜開始 + series.id] ?? 0) + 2 ** ((score.id - 10100) % 50);
      }
    }
    expect(ids(collectBattleScore(state, 14, miss))).toEqual([]);
    expect(ids(collectBattleScore(state, 14, first))).toContain(10959);
    expect(ids(collectRelationshipScore(state, 14, first))).toContain(10958);
    expect(collectBattleScore(state, 14, first)).toEqual([]);
    expect(collectRelationshipScore(state, 14, first)).toEqual([]);
    expect(fairySeries.scores.filter(score => ownsMusicScore(state, score.id))).toHaveLength(5);
  });

  it("draws each report condition, including failed reports only on the chance roll", () => {
    const state = buildEmptyGameState();
    expect(collectCommissionScore(state, 1, true, first)).toEqual([]);
    expect(collectCommissionScore(state, 1, false, miss)).toEqual([]);
    for (const [client, condition, success] of [[29, 1101, true], [42, 1102, true], [1, 1103, false]] as const) {
      expect(collectCommissionScore(state, client, success, first)[0]?.conditions).toContain(condition);
    }
  });

  it("grants the last score milestone with the existing series flags intact", () => {
    const state = buildEmptyGameState();
    const series = MUSIC_SERIES.find(entry => entry.scores.some(score => score.id === 10164))!;
    const remaining = series.scores.find(score => score.conditions.includes(1000))!;
    const previous = series.scores.filter(score => score.id !== remaining.id && !score.conditions.includes(1005));
    const highBit = 2 ** 45;
    const flag = FLAG_ID.楽譜開始 + series.id;
    state.flagStore[flag] = highBit + previous.reduce((bits, score) => bits + 2 ** ((score.id - 10100) % 50), 0);
    const acquired = collectPerformanceScore(state, 1, 0, {
      int: (max: number) => max === 100 ? 0 : MUSIC_SCORES.filter(score => (score.conditions.includes(1000) || score.conditions.includes(1010)) && !ownsMusicScore(state, score.id)).findIndex(score => score.id === remaining.id),
    });
    expect(ids(acquired)).toContain(10164);
    expect(series.scores.every(score => ownsMusicScore(state, score.id))).toBe(true);
    expect(state.flagStore[flag]!).toBeGreaterThan(highBit);
  });
});
