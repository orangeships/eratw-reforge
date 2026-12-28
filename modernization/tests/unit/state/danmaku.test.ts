import { describe, expect, it } from "vitest";
import {
  firstWinBonusForBattleAbility,
  settleDanmakuBattle,
} from "../../../runtime/state/danmaku.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const highRng = {
  next: () => 0,
  int: (max: number) => Math.max(0, max - 1),
};

function seedBattle(masterBattle = 5, targetBattle = 1) {
  const state = buildSeededGameState();
  state.master.callName = "主人公";
  state.master.location = "神社:境内";
  state.master.state.ABL[ABL_ID.战斗能力] = masterBattle;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.MAXBASE[BASE_ID.体力] = 2000;

  const targetState = emptyCharaSlotState();
  targetState.ABL[ABL_ID.战斗能力] = targetBattle;
  targetState.ABL[ABL_ID.親密] = 2;
  targetState.BASE[BASE_ID.体力] = 2000;
  targetState.BASE[BASE_ID.気力] = 2000;
  targetState.MAXBASE[BASE_ID.体力] = 2000;
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "神社:境内",
    state: targetState,
  };
  return state;
}

describe("state/danmaku", () => {
  it("maps first-win EXP bonus by target battle ability", () => {
    expect(firstWinBonusForBattleAbility(0)).toBe(1);
    expect(firstWinBonusForBattleAbility(1)).toBe(3);
    expect(firstWinBonusForBattleAbility(2)).toBe(5);
    expect(firstWinBonusForBattleAbility(3)).toBe(10);
    expect(firstWinBonusForBattleAbility(4)).toBe(20);
    expect(firstWinBonusForBattleAbility(5)).toBe(30);
    expect(firstWinBonusForBattleAbility(6)).toBe(50);
  });

  it("settles a first victory: tired flag, BASE drain, first-win CFLAG, EXP, and SOURCE quantum", () => {
    const state = seedBattle(5, 1);
    const result = settleDanmakuBattle(state, 1, highRng);

    expect(result.won).toBe(true);
    expect(result.opponentRemaining).toBe(0);
    expect(result.firstWin).toBe(true);
    expect(result.firstWinBonus).toBe(3);
    expect(result.battleExp).toBe(5);
    expect(result.strongEnemyBonus).toBe(false);
    expect(result.sourcePleasure).toBe(3200);
    expect(result.favorBonus).toBe(400);
    expect(result.trustSeed).toBe(3);

    const target = state.charas[1]!;
    expect(target.state.TCVAR[TCVAR_ID.弾幕勝負結果]).toBe(1);
    expect(target.state.TCVAR[TCVAR_ID.弾幕勝負不能]).toBe(1);
    expect(target.state.CFLAG[CFLAG_ID.弾幕勝負勝利]).toBe(1);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(1500);
    expect(target.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(target.state.BASE[BASE_ID.気力]).toBe(1500);
    expect(state.master.state.EXP[EXP_ID.戦闘経験]).toBe(8);
  });

  it("does not grant the first-win bonus twice", () => {
    const state = seedBattle(5, 1);
    settleDanmakuBattle(state, 1, highRng);
    const expAfterFirst = state.master.state.EXP[EXP_ID.戦闘経験] ?? 0;

    const second = settleDanmakuBattle(state, 1, highRng);

    expect(second.won).toBe(true);
    expect(second.firstWin).toBe(false);
    expect(second.firstWinBonus).toBe(0);
    expect((state.master.state.EXP[EXP_ID.戦闘経験] ?? 0) - expAfterFirst).toBe(5);
  });

  it("applies the strong-enemy EXP multiplier when MASTER is not stronger", () => {
    const state = seedBattle(1, 5);
    const result = settleDanmakuBattle(state, 1, highRng);

    expect(result.strongEnemyBonus).toBe(true);
    expect(result.battleExp % 2).toBe(0);
    expect(state.master.state.EXP[EXP_ID.戦闘経験]).toBe(result.battleExp);
  });
});
