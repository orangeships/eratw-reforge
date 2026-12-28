import { describe, expect, it } from "vitest";
import {
  canMultipleReverse,
  computeEndureScore,
  computeMultipleReverseScore,
  computeReverseJudgement,
} from "../../../../runtime/command/reverse/endure.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  FLAG_ID,
  PALAM_ID,
  TALENT_ID,
  palamLv,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID } from "../../../../runtime/state/tflag.js";

function addTarget(state: ReturnType<typeof buildEmptyGameState>, id = 1) {
  state.charas[id] = {
    charaNum: id,
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  return state.charas[id]!;
}

function readyState() {
  const state = buildEmptyGameState();
  state.master.location = "room";
  state.master.state.BASE[BASE_ID.体力] = 1500;
  state.master.state.BASE[BASE_ID.気力] = 500;
  const target = addTarget(state);
  target.state.BASE[BASE_ID.体力] = 1500;
  target.state.BASE[BASE_ID.気力] = 500;
  target.state.BASE[BASE_ID.理性] = 600;
  target.state.BASE[BASE_ID.情緒] = 601;
  target.state.CFLAG[CFLAG_ID.溜まってる度] = 500;
  target.state.CFLAG[CFLAG_ID.好感度] = 3000;
  target.state.CFLAG[CFLAG_ID.信頼度] = 500;
  target.state.ABL[ABL_ID.親密] = 1;
  return state;
}

function setConsentScore(target: ReturnType<typeof addTarget>, score: number): void {
  target.state.BASE[BASE_ID.理性] = 600;
  if (score === 500) {
    target.state.CFLAG[CFLAG_ID.好感度] = 30000; // +150
    target.state.CFLAG[CFLAG_ID.信頼度] = 1500; // +100
    target.state.ABL[ABL_ID.親密] = 20; // +200
    target.state.PALAM[PALAM_ID.欲情] = palamLv(1); // +5
    target.state.PALAM[PALAM_ID.好意] = palamLv(1); // +5
    target.state.BASE[BASE_ID.情緒] = 601; // +40, including 理性
    return;
  }
  target.state.CFLAG[CFLAG_ID.好感度] = 50000; // +200
  target.state.CFLAG[CFLAG_ID.信頼度] = 1000; // +50
  target.state.ABL[ABL_ID.親密] = 15; // +150
  target.state.ABL[ABL_ID.欲望] = 1; // +5
  target.state.PALAM[PALAM_ID.欲情] = palamLv(1); // +5
  target.state.BASE[BASE_ID.情緒] = 576; // +39, including 理性
}

describe("reverse ENDURE", () => {
  it("matches the additive @ENDURE terms before the state gates", () => {
    const state = readyState();
    const target = state.charas[1]!;
    target.state.EX[EX_ID.Ｃ寸止め] = 1;
    target.state.EX[EX_ID.Ｖ寸止め] = 1;
    target.state.TALENT[TALENT_ID.性的兴趣] = 1;
    target.state.TALENT[TALENT_ID.恋慕] = 1;

    // Live consent adds 恋慕 +100; ENDURE then adds 40 (EX), 20 (性的兴趣), and 50 (恋慕).
    expect(computeEndureScore(state, 1)).toBe(310);
  });

  it("preserves the SELECTCOM 311 and 甲斐性無 arms, including the final x2", () => {
    const state = readyState();
    state.flagStore[FLAG_ID.甲斐性無] = 1;

    expect(computeEndureScore(state, 1, { selectCom: 311 })).toBe(560);
  });

  it("ignores a stale persisted consent judgment", () => {
    const state = readyState();
    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.合意判定] = 10000;
    expect(computeEndureScore(state, 1)).toBe(100);
  });

  it("applies virgin/chastity/history penalties in upstream order", () => {
    const state = readyState();
    const target = state.charas[1]!;
    target.state.TALENT[TALENT_ID.処女] = 1;
    target.state.TALENT[TALENT_ID.貞操] = 1;

    // 100 - 50 (処女) - 20 (貞操) - 30 (no established-H bit)
    //      - 50 (neither 恋慕 nor 炮友).
    expect(computeEndureScore(state, 1)).toBe(-50);
  });

  it.each([
    [200, 84],
    [201, 21],
    [801, 129],
  ])("uses live consent with the upstream 情緒 boundary at %i", (emotion, expected) => {
    const state = readyState();
    state.charas[1]!.state.BASE[BASE_ID.情緒] = emotion;
    expect(computeEndureScore(state, 1)).toBe(expected);
  });

  it("fails closed on sleep, rage, reverse-ban, kiss ownership, and pearl expiry", () => {
    const state = readyState();
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(computeEndureScore(state, 1)).toBe(0);
    delete state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠];

    state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(computeEndureScore(state, 1)).toBe(0);
    delete state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒];

    state.charas[1]!.state.CFLAG[CFLAG_ID.推倒禁止] = 1;
    expect(computeEndureScore(state, 1)).toBe(0);
    delete state.charas[1]!.state.CFLAG[CFLAG_ID.推倒禁止];

    state.tflagStore = { [TFLAG_ID.接吻マーク]: 2 };
    expect(computeEndureScore(state, 1)).toBe(0);
    state.tflagStore[TFLAG_ID.接吻マーク] = 1;
    expect(computeEndureScore(state, 1)).toBe(100);

    state.tflagStore[TFLAG_ID.接吻マーク] = 0;
    state.tflagStore[TFLAG_ID.パール期限] = 1;
    expect(computeEndureScore(state, 1)).toBe(0);
  });

  it("ports 被逆推判定's combat/body/pent-up/hypnosis terms", () => {
    const state = readyState();
    state.master.state.ABL[ABL_ID.战斗能力] = 2;
    state.master.state.TALENT[TALENT_ID.体型] = 1;
    const target = state.charas[1]!;
    target.state.ABL[ABL_ID.战斗能力] = 5;
    target.state.TALENT[TALENT_ID.体型] = 3;
    target.state.CFLAG[CFLAG_ID.性格傾向] = 1;
    target.state.CFLAG[CFLAG_ID.溜まってる度] = 600;
    state.flagStore[FLAG_ID.催眠強度] = 51;

    // (5-2) + (3-1) + personality(1) + pent-up(1) - hypnosis(1).
    expect(computeReverseJudgement(state, 1)).toBe(6);
  });
});

describe("reverse multiple-target scoring", () => {
  function multiState() {
    const state = readyState();
    const target2 = addTarget(state, 2);
    target2.state.BASE[BASE_ID.体力] = 1500;
    target2.state.BASE[BASE_ID.気力] = 500;
    target2.state.BASE[BASE_ID.理性] = 600;
    target2.state.BASE[BASE_ID.情緒] = 601;
    target2.state.CFLAG[CFLAG_ID.溜まってる度] = 500;
    for (const target of [state.charas[1]!, target2]) {
      setConsentScore(target, 500);
      target.state.CFLAG[CFLAG_ID.同室] = 1;
      target.state.ABL[ABL_ID.百合属性] = 3;
    }
    return state;
  }

  it("averages same-room ENDURE values and treats relation 0 as 100", () => {
    const state = multiState();
    const result = computeMultipleReverseScore(state, [1, 2]);

    expect(result.eligible).toBe(true);
    expect(result.score).toBe(500);
    expect(result.perTarget).toEqual([500, 500]);
    expect(result.randomUpperBound).toBe(800);
  });

  it("uses RAND:(400 + 200 * NUM_TARGET) + 450 <= 判定値", () => {
    const state = multiState();
    expect(canMultipleReverse(state, [1, 2], { randomRoll: 50 }).success).toBe(true);
    expect(canMultipleReverse(state, [1, 2], { randomRoll: 51 }).success).toBe(false);
  });

  it("blocks the multi-target attempt when a same-room member is below ENDURE 450", () => {
    const state = multiState();
    setConsentScore(state.charas[2]!, 449);
    const result = computeMultipleReverseScore(state, [1, 2]);

    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("endure-low");
    expect(result.success).toBe(false);
  });
});
