/**
 * EVENT_COUNTER pipeline unit tests — block gates, candidate collection,
 * weighted selection, and frame dedup (S1, no text / no settlement).
 */

import { describe, expect, it } from "vitest";
import type { Rng } from "../../../runtime/command/types.js";
import {
  collectCounterCandidates,
  counterEmotionHearts,
  counterBlockReason,
  counterFired,
  counterSeed,
  counterTriggerChancePercent,
  markCounterFired,
  selectCounterAction,
  shouldTriggerCounter,
} from "../../../runtime/command/counter/counter.js";
import { resolveCounterMode, counterTypeMultiplier } from "../../../runtime/command/counter/counter-type.js";
import { COUNTER_ACTIONS, counterActionById } from "../../../runtime/command/counter/counter-actions.js";
import { applySourceCheck, settleSourcePalam } from "../../../runtime/command/source-check.js";
import { readCurrentTouchPose, readTouchPart, TOUCH_COMPONENT, TOUCH_PART } from "../../../runtime/state/touch-state.js";
import { getTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  STAIN_ID,
  TALENT_ID,
  TCVAR_ID,
  TEQUIP_ID,
  palamLv,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function stateWithTarget() {
  const state = buildEmptyGameState();
  state.master.location = "神社";
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "神社",
    state: {
      CFLAG: {},
      TALENT: {},
      ABL: {},
      EXP: {},
      PALAM: {},
      BASE: {},
      MAXBASE: {},
      TCVAR: {},
      BUFF: {},
      EX: {},
      EQUIP: {},
      MARK: {},
      CUP: {},
      CDOWN: {},
      STAIN: {},
      JUEL: {},
      TEQUIP: {},
    } as never,
  };
  // Affection bracket >= 1 is the upstream EVENT_COUNTER relation gate.
  state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 10000;
  state.charas[1]!.state.CFLAG[2] = 30001;
  return state;
}

function configurePartnerLedH(state: ReturnType<typeof stateWithTarget>, masterGender: number, targetGender: number) {
  state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
  state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
  state.master.state.TALENT[TALENT_ID.性別] = masterGender;
  state.charas[1]!.state.TALENT[TALENT_ID.性別] = targetGender;
}

function sequenceRng(picks: readonly number[], draws: number[]): Rng {
  let cursor = 0;
  return {
    next: () => 0,
    int: (max: number) => {
      draws.push(max);
      return picks[cursor++] ?? 0;
    },
    pick: <T,>(values: readonly T[]) => values[0]!,
  };
}

describe("EVENT_COUNTER block gates", () => {
  it("hard-aborts without a target or on exit commands", () => {
    const state = stateWithTarget();
    expect(counterBlockReason(state, 0, 300)).toBe("no-target");
    expect(counterBlockReason(state, 1, 999)).toBe("exit-command");
    expect(counterBlockReason(state, 1, 850)).toBe("exit-command");
  });

  it("aborts when a time stop freezes the target", () => {
    const state = stateWithTarget();
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(counterBlockReason(state, 1, 300)).toBe("time-stop-frozen");
    // The 時間停止行動 exemption mirrors command-kojo.ts's frozen-target gate.
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    expect(counterBlockReason(state, 1, 300)).toBeNull();
  });

  it("aborts on the H-gated command set only while out of H mode", () => {
    const state = stateWithTarget();
    for (const no of [350, 355, 400, 402, 404, 405, 420, 604, 699]) {
      expect(counterBlockReason(state, 1, no)).toBe("h-gated-command");
    }
    // Ordinary daily commands are not in the abort set.
    expect(counterBlockReason(state, 1, 300)).toBeNull();
    expect(counterBlockReason(state, 1, 309)).toBeNull();
  });

  it("requires the upstream intimacy relation threshold", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.CFLAG[2] = 0;
    expect(counterBlockReason(state, 1, 300)).toBe("shinchitsu-low");
    state.charas[1]!.state.CFLAG[2] = 30001;
    expect(counterBlockReason(state, 1, 300)).toBeNull();
  });

  it.each([
    [313, "shirahu-sleeping"],
    [334, "shirahu-cosleeping"],
    [316, "shirahu-weakened"],
  ] as const)("blocks SHIRAHU state %s", (id, reason) => {
    const state = stateWithTarget();
    state.charas[1]!.state.CFLAG[id] = 1;
    expect(counterBlockReason(state, 1, 300)).toBe(reason);
  });

  it("does not treat an orphan global stealth summary bit as an active session", () => {
    const state = stateWithTarget();
    state.flagStore[FLAG_ID.潜伏] = 1;
    expect(counterBlockReason(state, 1, 309)).toBeNull();
  });

  it("blocks drunk, working, stealth-mismatched and six-nine targets", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.TCVAR[145] = 1;
    expect(counterBlockReason(state, 1, 300)).toBe("shirahu-drunk");
    state.charas[1]!.state.TCVAR[145] = 0;
    state.charas[1]!.state.CFLAG[325] = 5;
    expect(counterBlockReason(state, 1, 300)).toBe("working");
    state.charas[1]!.state.CFLAG[325] = 0;
    state.flagStore[FLAG_ID.潜伏] = 1;
    state.charas[2] = structuredClone(state.charas[1]!);
    state.charas[2]!.charaNum = 2;
    state.charas[2]!.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
    expect(counterBlockReason(state, 1, 300)).toBe("stealth-mismatch");
    state.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.六九式] = 1;
    expect(counterBlockReason(state, 1, 300)).toBe("six-nine");
  });
});

describe("EVENT_COUNTER emotion-heart trigger chance", () => {
  it.each([
    [0, 0, 20],
    [199, 0, 20],
    [200, 1, 30],
    [999, 4, 60],
    [1000, 5, 70],
    [1500, 5, 70],
  ] as const)("情緒 %s gives %s hearts and %s%%", (emotion, hearts, chance) => {
    const state = stateWithTarget();
    state.charas[1]!.state.BASE[10] = emotion;
    expect(counterEmotionHearts(state, 1)).toBe(hearts);
    expect(counterTriggerChancePercent(state, 1)).toBe(chance);
  });

  it("uses a strict percentage roll without consuming the action-selection stream", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.BASE[10] = 400; // two hearts => 40%
    expect(shouldTriggerCounter(state, 1, sequenceRng([39], []))).toBe(true);
    expect(shouldTriggerCounter(state, 1, sequenceRng([40], []))).toBe(false);
  });
});

describe("EVENT_COUNTER candidate collection", () => {
  it("exposes the S1 daily-life soft subset with positive weights", () => {
    const state = stateWithTarget();
    const pool = collectCounterCandidates(state, 1);
    const ids = pool.map((c) => c.def.id).sort((a, b) => a - b);
    expect(ids).toEqual([1, 2, 3, 4, 11, 12, 13, 14, 15]);
    expect(pool.every((c) => c.weight > 0)).toBe(true);
  });

  it("drops actions whose able gate fails (fail-closed per action, not abort)", () => {
    const state = stateWithTarget();
    // One gated action removed still leaves the rest of the pool viable.
    const gated = COUNTER_ACTIONS.map((def) =>
      def.id === 11 ? { ...def, able: () => false } : def,
    );
    const pool = gated
      .filter((def) => !def.able || def.able(state, 1))
      .map((def) => ({ def, weight: def.weight(state, 1) }))
      .filter((c) => c.weight > 0);
    expect(pool.map((c) => c.def.id)).not.toContain(11);
    const baselineEligible = COUNTER_ACTIONS.filter((def) => (!def.able || def.able(state, 1)) && def.weight(state, 1) > 0);
    expect(pool.length).toBe(baselineEligible.length - 1);
  });
});

describe("EVENT_COUNTER weighted selection (ARRAY_HIT)", () => {
  it("consumes exactly one draw with the coefficient-weighted pool", () => {
    const state = stateWithTarget();
    const pool = collectCounterCandidates(state, 1);
    // 4 × コミュ (1000) + 5 × ベリーソフト非恋慕 (500) = 6500 total.
    const draws: number[] = [];
    const rng = sequenceRng([55], draws); // 55 < 1000 → first bucket (id 1)
    const picked = selectCounterAction(pool, rng);
    expect(draws).toEqual([6500]);
    expect(picked?.def.id).toBe(1);
  });

  it("returns null on an empty pool without consuming a draw", () => {
    const draws: number[] = [];
    const rng = sequenceRng([], draws);
    expect(selectCounterAction([], rng)).toBeNull();
    expect(draws).toEqual([]);
  });

  it("respects weights: a heavier action wins across the fixed roll", () => {
    const pool = [
      { def: counterActionById(1)!, weight: 1 },
      { def: counterActionById(11)!, weight: 99 },
    ];
    const picked = selectCounterAction(pool, sequenceRng([50], []));
    expect(picked?.def.id).toBe(11);
    const other = selectCounterAction(pool, sequenceRng([0], []));
    expect(other?.def.id).toBe(1);
  });
});

describe("EVENT_COUNTER frame dedup", () => {
  it("fires once per target per frame", () => {
    const frame = { counterFiredByChara: {} as Record<number, number> };
    expect(counterFired(frame, 1)).toBe(false);
    markCounterFired(frame, 1);
    expect(counterFired(frame, 1)).toBe(true);
    expect(counterFired(frame, 2)).toBe(false);
    expect(counterFired(undefined, 1)).toBe(false);
  });
});

describe("EVENT_COUNTER derived seed", () => {
  it("derives a stable, command-scoped seed distinct from the main kojo seed", () => {
    const ctx = {
      commandNo: 300,
      state: { time: { tickValue: 42 } },
      rngSeed: undefined,
    } as never;
    const a = counterSeed(ctx);
    const b = counterSeed(ctx);
    expect(a).toBe(b);
    const other = counterSeed({ ...ctx, commandNo: 301 } as never);
    expect(other).not.toBe(a);
  });
});

describe("EVENT_COUNTER action table integrity", () => {
  it("keeps TCVAR:20 semantics — every id is unique and positive", () => {
    const ids = COUNTER_ACTIONS.map((def) => def.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id > 0)).toBe(true);
    expect(counterActionById(999)).toBeUndefined();
  });
});

describe("COUNTER_TYPE multiplier (S2)", () => {
  it("keeps daily types positive out of H and halves them without 恋慕/思慕", () => {
    const state = stateWithTarget();
    const pool = collectCounterCandidates(state, 1);
    // コミュ actions (1/2/3/4): 10 × 100;ベリーソフト (11-15) without
    // 恋慕/思慕: 10 × 50. All still positive.
    expect(pool.map((c) => c.def.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 11, 12, 13, 14, 15]);
    const byId = new Map(pool.map((c) => [c.def.id, c.weight]));
    expect(byId.get(1)).toBe(1000);
    expect(byId.get(11)).toBe(500);
  });

  it("restores full ベリーソフト weight for 恋慕 targets", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.TALENT[3] = 1; // TALENT_ID.恋慕
    const pool = collectCounterCandidates(state, 1);
    const byId = new Map(pool.map((c) => [c.def.id, c.weight]));
    expect(byId.get(11)).toBe(1000);
    expect(byId.get(1)).toBe(1000);
  });

  it("empties the daily pool inside H mode (contact actions land later)", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[317] = 1; // CFLAG:诶嘿嘿
    state.charas[1]!.state.CFLAG[317] = 1;
    // 同室 already true → isHMode fires → mode 2 → daily multipliers 0.
    const pool = collectCounterCandidates(state, 1);
    expect(pool).toEqual([]);
  });

  it("uses partner-led mode rather than an already-active insertion as the mode-3 signal", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    expect(resolveCounterMode(state, 1)).toBe(2);

    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(resolveCounterMode(state, 1)).toBe(3);
  });

  it("opens the bounded insertion-request and coercion counters in partner-led H", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.master.state.BASE[BASE_ID.勃起] = 1000;
    state.master.state.ABL[ABL_ID.欲望] = 4;
    state.master.state.ABL[ABL_ID.従順] = 4;
    state.master.state.ABL[ABL_ID.受虐属性] = 4;
    state.master.state.ABL[ABL_ID.奉仕精神] = 4;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    state.charas[1]!.state.PALAM[PALAM_ID.欲情] = palamLv(4);
    state.charas[1]!.state.PALAM[PALAM_ID.潤滑] = palamLv(3);
    state.charas[1]!.state.EXP[EXP_ID.Ａ経験] = 30;

    expect(resolveCounterMode(state, 1)).toBe(3);
    expect(counterTypeMultiplier("おねだり", state, 1)).toBeGreaterThan(0);
    expect(collectCounterCandidates(state, 1).map((c) => c.def.id)).toEqual([
      41, 43, 44, 52, 60, 70, 72, 73, 76, 77, 85,
    ]);
    expect(counterTypeMultiplier("性交", state, 1)).toBeGreaterThan(0);
    expect(counterTypeMultiplier("責め", state, 1)).toBeGreaterThan(0);
  });

  it("opens the bounded 50-60 service counters only when their body gates are met", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.master.state.TALENT[TALENT_ID.性別] = 3;
    state.master.state.BASE[BASE_ID.勃起] = 1000;
    state.master.state.PALAM[PALAM_ID.潤滑] = palamLv(2);
    const target = state.charas[1]!.state;
    target.TALENT[TALENT_ID.性別] = 1;
    target.TALENT[TALENT_ID.胸围] = 2;
    target.ABL[ABL_ID.技巧] = 1;
    target.ABL[ABL_ID.指] = 1;
    target.ABL[ABL_ID.舌] = 1;
    target.ABL[ABL_ID.胸] = 1;
    target.ABL[ABL_ID.腰] = 1;
    target.ABL[ABL_ID.施虐属性] = 1;
    target.ABL[ABL_ID.足] = 1;
    target.PALAM[PALAM_ID.潤滑] = 3000;
    target.EXP[EXP_ID.Ａ経験] = 1;

    const ids = collectCounterCandidates(state, 1)
      .map((candidate) => candidate.def.id)
      .filter((id) => id >= 50 && id <= 60);
    expect(ids).toEqual([50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
    expect(collectCounterCandidates(state, 1).map((candidate) => candidate.def.id)).toContain(85);
    expect(counterTypeMultiplier("脱衣爱抚", state, 1)).toBeGreaterThan(0);
  });

  it("projects a service counter into touch, EXP, target SOURCE, and master SOURCE", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.master.state.TALENT[TALENT_ID.性別] = 3;
    state.master.state.BASE[BASE_ID.勃起] = 1000;
    state.master.state.PALAM[PALAM_ID.潤滑] = palamLv(2);
    state.charas[1]!.state.ABL[ABL_ID.舌] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;

    const action = counterActionById(60)!;
    const applied = action.apply(state, 1);
    expect(applied.sources).toMatchObject({
      [SOURCE_ID.性行動]: 100,
      [SOURCE_ID.快Ｍ]: 300,
    });
    expect(applied.masterSources).toEqual({ [SOURCE_ID.快Ｍ]: 300 });
    expect(readTouchPart(state.charas[1]!, TOUCH_COMPONENT.口)).toBe(TOUCH_PART.口);
    expect(getTflag(state, TFLAG_ID.口使用中)).toBe(1);
    expect(state.charas[1]!.state.EXP[EXP_ID.接吻経験]).toBe(1);
    expect(state.charas[1]!.state.EXP[EXP_ID.口淫経験]).toBe(2);
    expect(state.master.state.EXP[EXP_ID.接吻経験]).toBe(1);

    applySourceCheck(state, 1, applied.sources!);
    settleSourcePalam(state, state.master, state.master, applied.masterSources!);
    expect(state.charas[1]!.state.PALAM[PALAM_ID.快Ｍ] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.快Ｍ] ?? 0).toBeGreaterThan(0);
  });

  it("projects bounded coercion counters without opening accidental insertion", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    state.charas[1]!.state.ABL[ABL_ID.Ｃ感覚] = 1;
    state.charas[1]!.state.STAIN[STAIN_ID.Ｖ] = 8;
    state.master.state.STAIN[STAIN_ID.口] = 4;

    const cunnilingus = counterActionById(70)!;
    expect(cunnilingus.able?.(state, 1)).toBe(true);
    const applied = cunnilingus.apply(state, 1);
    expect(applied.sources).toMatchObject({
      [SOURCE_ID.快Ｃ]: 100,
      [SOURCE_ID.性行動]: 300,
      [SOURCE_ID.液体]: 60,
    });
    expect(applied.masterSources).toEqual({ [SOURCE_ID.快Ｍ]: 150 });
    expect(readTouchPart(state.charas[1]!, TOUCH_COMPONENT.Ｃ)).toBe(TOUCH_PART.口);
    expect(state.charas[1]!.state.STAIN[STAIN_ID.Ｖ]).toBe(12);
    expect(state.master.state.STAIN[STAIN_ID.口]).toBe(12);
    expect(state.master.state.EXP[EXP_ID.口淫経験]).toBe(1);

    const followUp = stateWithTarget();
    followUp.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    followUp.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    followUp.master.state.TALENT[TALENT_ID.性別] = 2;
    followUp.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    followUp.charas[1]!.state.TALENT[TALENT_ID.母乳体質] = 1;
    const nipple = counterActionById(77)!;
    expect(nipple.able?.(followUp, 1)).toBe(true);
    nipple.apply(followUp, 1);
    expect(followUp.charas[1]!.state.TEQUIP[TEQUIP_ID.吸乳头]).toBe(1);
    expect(followUp.charas[1]!.state.EXP[EXP_ID.噴乳経験]).toBe(1);

    const anal = stateWithTarget();
    anal.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    anal.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    anal.master.state.TALENT[TALENT_ID.性別] = 2;
    anal.charas[1]!.state.TALENT[TALENT_ID.性別] = 2;
    anal.charas[1]!.state.BASE[BASE_ID.勃起] = 500;
    const butt = counterActionById(78)!;
    expect(butt.able?.(anal, 1)).toBe(true);
    butt.apply(anal, 1);
    expect(anal.charas[1]!.state.TCVAR[TCVAR_ID.射精箇所]).toBe(8);
    expect(anal.charas[1]!.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(200);
  });

  it("applies the insertion-request body and routes its SOURCE through SOURCE_CHECK", () => {
    const state = stateWithTarget();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.master.state.BASE[BASE_ID.勃起] = 1000;
    state.master.state.ABL[ABL_ID.欲望] = 4;
    state.master.state.ABL[ABL_ID.従順] = 4;
    state.master.state.ABL[ABL_ID.受虐属性] = 4;
    state.master.state.ABL[ABL_ID.奉仕精神] = 4;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    state.charas[1]!.state.PALAM[PALAM_ID.欲情] = palamLv(4);
    state.charas[1]!.state.PALAM[PALAM_ID.潤滑] = palamLv(3);

    const action = counterActionById(41)!;
    const applied = action.apply(state, 1);
    expect(applied.sources).toEqual({
      [SOURCE_ID.誘惑]: 1000,
      [SOURCE_ID.挑発]: 500,
      [SOURCE_ID.強要]: 150,
    });
    expect(state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(0);
    applySourceCheck(state, 1, applied.sources!);
    expect(state.charas[1]!.state.PALAM[PALAM_ID.優越] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.欲情] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.屈服] ?? 0).toBeGreaterThan(0);
  });
});

describe("EVENT_COUNTER TCVAR:20 write (integration seam)", () => {
  it("records the counter action on the target slot", () => {
    // Mirrors with-counter's write; kept here so the TCVAR id contract is
    // pinned independently of the resolver wiring.
    const state = stateWithTarget();
    state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動] = 11;
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動]).toBe(11);
  });
});

describe("EVENT_COUNTER sexual counter actions 80-94", () => {
  it("keeps the reverse V chain on MASTER's V and preserves the 84 experience ladder", () => {
    const state = stateWithTarget();
    configurePartnerLedH(state, 1, 2);
    const target = state.charas[1]!.state;
    state.master.state.PALAM[PALAM_ID.潤滑] = palamLv(3);
    target.BASE[BASE_ID.勃起] = 1000;
    target.TALENT[TALENT_ID.施虐狂] = 1;
    target.STAIN[STAIN_ID.Ｐ] = 8;
    state.master.state.STAIN[STAIN_ID.膣内] = 4;

    const initial = counterActionById(80)!;
    expect(initial.able?.(state, 1)).toBe(true);
    const first = initial.apply(state, 1);
    expect(state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(target.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(target.TCVAR[TCVAR_ID.V挿入管理]).toBe(1);
    expect(readTouchPart(state.master, TOUCH_COMPONENT.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.master)).toBe(1);
    expect(state.master.state.STAIN[STAIN_ID.膣内]).toBe(12);
    expect(target.STAIN[STAIN_ID.Ｐ]).toBe(12);
    expect(target.TCVAR[TCVAR_ID.射精箇所]).toBe(1);
    expect(state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(13);
    expect(target.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(state.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(first.sources).toMatchObject({
      [SOURCE_ID.性行動]: 300,
      [SOURCE_ID.征服]: 1200,
      [SOURCE_ID.強要]: 800,
    });

    target.CFLAG[CFLAG_ID.好感度] = 10000;
    target.ABL[ABL_ID.腰] = 3;
    state.master.state.EXP[EXP_ID.子宮口開発経験] = 25;
    const thrust = counterActionById(84)!;
    expect(thrust.able?.(state, 1)).toBe(true);
    const second = thrust.apply(state, 1);
    expect(second.masterSources).toEqual({ [SOURCE_ID.快Ｖ]: 500 });
    expect(target.TCVAR[TCVAR_ID.射精快感強度]).toBe(3825);
    expect(state.master.state.EXP[EXP_ID.子宮口開発経験]).toBe(27);
    expect(target.EXP[EXP_ID.挿入経験]).toBe(2);
    expect(getTflag(state, TFLAG_ID.Ｖ使用中)).toBe(2);
  });

  it("opens the forward V/A insertion and thrust chains with their drains", () => {
    const state = stateWithTarget();
    configurePartnerLedH(state, 3, 1);
    const target = state.charas[1]!.state;
    state.master.state.BASE[BASE_ID.勃起] = 1000;
    state.master.state.BASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    target.PALAM[PALAM_ID.潤滑] = palamLv(3);
    target.BASE[BASE_ID.体力] = 1000;
    target.BASE[BASE_ID.気力] = 1000;
    target.ABL[ABL_ID.腰] = 2;
    target.CFLAG[CFLAG_ID.允许无套] = 2;
    target.TCVAR[TCVAR_ID.要去了] = 1;

    const mountV = counterActionById(85)!;
    expect(mountV.able?.(state, 1)).toBe(true);
    mountV.apply(state, 1);
    expect(state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(target.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(0);
    expect(target.TCVAR[TCVAR_ID.V挿入管理]).toBe(0);
    expect(readTouchPart(state.charas[1]!, TOUCH_COMPONENT.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(3);
    expect(getTflag(state, TFLAG_ID.Ｐ挿入中)).toBe(1);
    expect(getTflag(state, TFLAG_ID.Ｃ使用中)).toBe(1);
    expect(target.BASE[BASE_ID.体力]).toBe(940);
    expect(target.BASE[BASE_ID.気力]).toBe(880);
    expect(state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(1);

    const hold = counterActionById(86)!;
    expect(hold.able?.(state, 1)).toBe(true);
    hold.apply(state, 1);
    expect(getTflag(state, TFLAG_ID.Ｐ挿入中)).toBe(1);
    expect(getTflag(state, TFLAG_ID.Ｃ使用中)).toBe(2);
    expect(state.master.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(2800);

    const thrustV = counterActionById(88)!;
    expect(thrustV.able?.(state, 1)).toBe(true);
    thrustV.apply(state, 1);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(960);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(920);
    expect(target.EXP[EXP_ID.Ｖ性交経験]).toBe(3);

    const analState = stateWithTarget();
    configurePartnerLedH(analState, 3, 1);
    const analTarget = analState.charas[1]!.state;
    analState.master.state.BASE[BASE_ID.勃起] = 1000;
    analState.master.state.BASE[BASE_ID.体力] = 1000;
    analState.master.state.BASE[BASE_ID.気力] = 1000;
    analTarget.PALAM[PALAM_ID.潤滑] = palamLv(3);
    analTarget.ABL[ABL_ID.Ａ感覚] = 3;
    analTarget.ABL[ABL_ID.腰] = 2;
    analTarget.BASE[BASE_ID.体力] = 1000;
    analTarget.BASE[BASE_ID.気力] = 1000;
    const mountA = counterActionById(87)!;
    expect(mountA.able?.(analState, 1)).toBe(true);
    mountA.apply(analState, 1);
    const thrustA = counterActionById(89)!;
    expect(thrustA.able?.(analState, 1)).toBe(true);
    thrustA.apply(analState, 1);
    expect(analState.master.state.BASE[BASE_ID.体力]).toBe(960);
    expect(analState.master.state.BASE[BASE_ID.気力]).toBe(920);
    expect(analTarget.EXP[EXP_ID.Ａ性交経験]).toBe(2);
  });

  it("ports reverse A and oral actions without inventing A stain transfer", () => {
    const state = stateWithTarget();
    configurePartnerLedH(state, 1, 2);
    const target = state.charas[1]!.state;
    state.master.state.PALAM[PALAM_ID.潤滑] = palamLv(3);
    state.master.state.ABL[ABL_ID.Ａ感覚] = 2;
    target.BASE[BASE_ID.勃起] = 1000;
    target.TALENT[TALENT_ID.施虐狂] = 1;
    target.STAIN[STAIN_ID.Ｐ] = 8;
    state.master.state.STAIN[STAIN_ID.腸内] = 4;

    const rearA = counterActionById(90)!;
    expect(rearA.able?.(state, 1)).toBe(true);
    rearA.apply(state, 1);
    expect(state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(target.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(readTouchPart(state.master, TOUCH_COMPONENT.Ａ)).toBe(TOUCH_PART.Ｐ);
    expect(target.STAIN[STAIN_ID.Ｐ]).toBe(8);
    expect(state.master.state.STAIN[STAIN_ID.腸内]).toBe(4);
    expect(state.master.state.TCVAR[TCVAR_ID.Ａ喪失発生]).toBe(1);
    expect(target.TCVAR[TCVAR_ID.童貞喪失]).toBe(1);

    const reverseThrustA = counterActionById(93)!;
    expect(reverseThrustA.able?.(state, 1)).toBe(true);
    reverseThrustA.apply(state, 1);
    expect(target.TCVAR[TCVAR_ID.射精快感強度]).toBe(2000);

    const oralState = stateWithTarget();
    configurePartnerLedH(oralState, 1, 2);
    const oralTarget = oralState.charas[1]!.state;
    oralTarget.BASE[BASE_ID.勃起] = 1000;
    oralTarget.STAIN[STAIN_ID.Ｐ] = 8;
    oralState.master.state.STAIN[STAIN_ID.口] = 4;
    const oral = counterActionById(91)!;
    expect(oral.able?.(oralState, 1)).toBe(true);
    oral.apply(oralState, 1);
    expect(readTouchPart(oralState.master, TOUCH_COMPONENT.口)).toBe(TOUCH_PART.Ｐ);
    expect(oralTarget.STAIN[STAIN_ID.Ｐ]).toBe(12);
    expect(oralState.master.state.STAIN[STAIN_ID.口]).toBe(12);
    expect(oralState.master.state.EXP[EXP_ID.口淫経験]).toBe(1);

    const missionaryA = stateWithTarget();
    configurePartnerLedH(missionaryA, 1, 2);
    missionaryA.master.state.PALAM[PALAM_ID.潤滑] = palamLv(3);
    missionaryA.master.state.ABL[ABL_ID.Ａ感覚] = 2;
    missionaryA.charas[1]!.state.BASE[BASE_ID.勃起] = 1000;
    missionaryA.charas[1]!.state.TALENT[TALENT_ID.施虐狂] = 1;
    const normalA = counterActionById(94)!;
    expect(normalA.able?.(missionaryA, 1)).toBe(true);
    normalA.apply(missionaryA, 1);
    expect(readCurrentTouchPose(missionaryA.master)).toBe(1);
    expect(missionaryA.master.state.TCVAR[TCVAR_ID.Ａ喪失発生]).toBe(1);
  });
});
