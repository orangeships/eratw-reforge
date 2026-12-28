import { describe, expect, it } from "vitest";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { comf312HandlerEntry } from "../../../../runtime/command/comf/defs/comf312.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { GameState } from "../../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  PALAM_ID,
  SAVEDATA_KEY,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { computeConsentJudgement } from "../../../../runtime/state/attitude.js";
import {
  createTurnContext,
  getTflag,
  setTflag,
  TFLAG_ID,
} from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

interface RejectOptions {
  agreement?: number;
  storedAgreement?: number;
  favor?: number;
  history?: number;
  talents?: Record<number, number>;
  sleeping?: boolean;
  forcedOutcome?: number;
  timeStopped?: boolean;
  timeStopAction?: boolean;
  oneMinuteMan?: boolean;
  targetHMode?: number;
  bodyTarget?: boolean;
  intimacy?: number;
  trust?: number;
  masterGender?: number;
  datePartner?: boolean;
  actionPhase?: number;
  previousOutcome?: number;
  tongue?: number;
  startTick?: number;
  roll?: number;
}

function execute(options: RejectOptions = {}) {
  const state = buildEmptyGameState();
  state.time.tickValue = options.startTick ?? 100;
  state.turnContext = createTurnContext(312);
  state.master.state.ABL[ABL_ID.舌] = options.tongue ?? 0;
  if (options.actionPhase !== undefined) {
    setTflag(state, TFLAG_ID.COMABLE管理, options.actionPhase);
  }
  if (options.previousOutcome !== undefined) {
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, options.previousOutcome);
  }
  const targetState = emptyCharaSlotState();
  targetState.CFLAG[CFLAG_ID.好感度] = options.favor ?? 800;
  targetState.CFLAG[CFLAG_ID.既成事實] = options.history ?? 0;
  targetState.CFLAG[CFLAG_ID.睡眠] = options.sleeping ? 1 : 0;
  targetState.CFLAG[CFLAG_ID.诶嘿嘿] = options.targetHMode ?? 0;
  targetState.CFLAG[CFLAG_ID.信頼度] = options.trust ?? 0;
  targetState.CFLAG[CFLAG_ID.時間停止行動] = options.timeStopAction ? 1 : 0;
  targetState.CFLAG[CFLAG_ID.体目当て] = options.bodyTarget ? 1 : 0;
  targetState.ABL[ABL_ID.親密] = options.intimacy ?? 0;
  targetState.TALENT = { ...targetState.TALENT, ...options.talents };
  state.charas[1] = { charaNum: 1, location: "test-room", state: targetState };
  state.master.state.TALENT[TALENT_ID.性別] = options.masterGender ?? 0;
  const requestedConsent = options.agreement ?? 0;
  if (requestedConsent === 200 || requestedConsent === 201) {
    if (options.intimacy === undefined) targetState.ABL[ABL_ID.親密] = 20;
    if (options.trust === undefined) targetState.CFLAG[CFLAG_ID.信頼度] = 500;
    const consentBeforeAdjustment = computeConsentJudgement(state.charas[1]!, state.master, state);
    const difference = requestedConsent - consentBeforeAdjustment;
    if (difference >= 0) {
      targetState.BASE[BASE_ID.情緒] = difference * 25;
    } else {
      targetState.BASE[BASE_ID.理性] = -difference * 25;
    }
  } else if (requestedConsent >= 500) {
    // 高合意 fixture uses a real ATTITUDE input; this does not write the
    // derived CFLAG score that production code is required to ignore.
    targetState.TALENT[TALENT_ID.風騷] = 1;
  }
  if (options.storedAgreement !== undefined) {
    targetState.CFLAG[CFLAG_ID.合意判定] = options.storedAgreement;
  }
  if (options.datePartner) {
    state.dateSession = {
      partner: 1,
      source: "player-405",
      initialFavor: 800,
      startedAtTick: state.time.tickValue,
      mapId: 1,
      phase: "active",
    };
  }
  if (options.forcedOutcome !== undefined) {
    setTflag(state, TFLAG_ID.口上によるCOM成否判定, options.forcedOutcome);
  }
  if (options.timeStopped) state.flagStore[FLAG_ID.時間停止] = 1;
  if (options.oneMinuteMan) {
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
  }

  let rolls = 0;
  const ctx: CommandContext = {
    state,
    actor: 0,
    target: 1,
    commandNo: 312,
    rng: {
      next: () => 0,
      int: () => {
        rolls += 1;
        return options.roll ?? 50;
      },
      pick: <T>(values: readonly T[]) => values[0]!,
    },
    now: () => 0,
  };
  return { ctx, result: comf312HandlerEntry.handler(ctx), get rolls() { return rolls; } };
}

function checkGate(
  options: RejectOptions = {},
  mutate?: (state: GameState) => void,
) {
  const { ctx } = execute(options);
  ctx.state.master.state.BASE[BASE_ID.気力] = 100;
  mutate?.(ctx.state);
  return comf312HandlerEntry.execCheck!(ctx);
}

describe("COMF312 REJECT_CHECK branch", () => {
  it("rejects at the strict consent threshold, skips RAND and applies the +10 branch", () => {
    const { result, rolls } = execute({ agreement: 200, intimacy: 200 });

    expect(result.outcome).toBe("ok");
    expect(rolls).toBe(0);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(99);
    expect(getTflag(result.state, TFLAG_ID.キス合意取得)).toBe(0);
    expect(getTflag(result.state, TFLAG_ID.理性削り)).toBe(1);
    expect(result.state.time.tickValue).toBe(110);
    expect(result.state.charas[1]!.state.PALAM[PALAM_ID.反感]).toBeGreaterThan(0);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(800);
    expect(result.events.some((event) => event.kind === "NARRATION" && event.text.includes("拒绝"))).toBe(true);
  });

  it("applies each upstream rejection penalty bracket to the settled favor gain", () => {
    const favorDeltas = [500, 800, 1200, 2000].map((favor) => {
      const { result } = execute({ agreement: 200, intimacy: 200, favor });
      expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(99);
      return result.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]! - favor;
    });

    // With high intimacy, the shared ABL base term leaves a positive gain.
    // The refusal offsets are -50/-30/-10, then 0 above 1500. The general
    // SOURCE floor prevents them from becoming an absolute loss for a
    // character without 反発刻印, so compare their effect on the positive gain.
    expect(favorDeltas[0]).toBeGreaterThan(0);
    expect(favorDeltas[1]! - favorDeltas[0]!).toBe(20);
    expect(favorDeltas[2]! - favorDeltas[1]!).toBe(20);
    expect(favorDeltas[3]! - favorDeltas[2]!).toBe(10);
  });

  it("uses live relationship inputs instead of a stale persisted consent score", () => {
    const staleHigh = execute({ agreement: 200, storedAgreement: 1000 });
    const staleLow = execute({ agreement: 201, storedAgreement: 0 });

    expect(getTflag(staleHigh.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(99);
    expect(getTflag(staleLow.result.state, TFLAG_ID.SELECTCOM的分岐)).not.toBe(99);
  });

  it("uses the upstream history-bit and talent adjustments in REJECT_CHECK", () => {
    // Bit 0 lowers the 200 threshold by 20; 思慕 without 恋慕 lowers it by 30,
    // while 一線越えない and キス未経験 add 30 and 20 respectively.
    const talents = {
      [TALENT_ID.一線越えない]: 1,
      [TALENT_ID.キス未経験]: -1,
      [TALENT_ID.思慕]: 1,
      [TALENT_ID.恋慕]: 0,
    };
    expect(getTflag(execute({ agreement: 200, history: 1, talents }).result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(99);
    expect(getTflag(execute({ agreement: 201, history: 1, talents }).result.state, TFLAG_ID.SELECTCOM的分岐)).not.toBe(99);
  });

  it("lets existing consensual-H history bypass rejection", () => {
    const { result, rolls } = execute({ agreement: 0, history: 1 << 2 });
    expect(rolls).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).not.toBe(99);
    expect(result.state.time.tickValue).toBe(105);
  });

  it("derives the ordinary failure cutoff from the modelable GET_SUCCESS_RATE terms", () => {
    const belowCutoff = execute({ agreement: 500, intimacy: 9, roll: 98 });
    const atCutoff = execute({ agreement: 500, intimacy: 9, roll: 99 });
    // ABL:親密 9 contributes 45 and 好感度 800 contributes 4, so
    // 90 + trunc(49 / 5) = 99 (the RELATION:R term is not modeled).
    expect(getTflag(belowCutoff.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(getTflag(atCutoff.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
  });

  it("caps GET_SUCCESS_RATE's failure cutoff at RAND:110's maximum roll", () => {
    const { result } = execute({
      agreement: 500,
      intimacy: 10,
      favor: 10000,
      trust: 1000,
      roll: 109,
    });
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
  });

  it("grants date experience only on great success with the active date partner", () => {
    const great = execute({ agreement: 500, datePartner: true, roll: 1 });
    const normal = execute({ agreement: 500, datePartner: true, roll: 50 });
    const notDating = execute({ agreement: 500, roll: 1 });

    expect(great.result.state.charas[1]!.state.EXP[EXP_ID.約會経験]).toBe(1);
    expect(great.result.state.master.state.EXP[EXP_ID.約會経験]).toBe(1);
    expect(normal.result.state.charas[1]!.state.EXP[EXP_ID.約會経験] ?? 0).toBe(0);
    expect(notDating.result.state.charas[1]!.state.EXP[EXP_ID.約會経験] ?? 0).toBe(0);
  });

  it("grants same-sex experience on ordinary and time-stop kiss arms", () => {
    const ordinary = execute({ agreement: 500, talents: { [TALENT_ID.性別]: 1 }, masterGender: 1 });
    const failed = execute({ agreement: 500, talents: { [TALENT_ID.性別]: 1 }, masterGender: 1, roll: 109 });
    const stopped = execute({ timeStopped: true, talents: { [TALENT_ID.性別]: 1 }, masterGender: 1 });

    for (const result of [ordinary.result, failed.result, stopped.result]) {
      expect(result.state.charas[1]!.state.EXP[EXP_ID.百合経験]).toBe(2);
      expect(result.state.master.state.EXP[EXP_ID.百合経験]).toBe(2);
    }
    expect(getTflag(ordinary.result.state, TFLAG_ID.キス合意取得)).toBe(1);
    expect(getTflag(failed.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(getTflag(failed.result.state, TFLAG_ID.キス合意取得)).toBe(1);
    expect(getTflag(stopped.result.state, TFLAG_ID.キス合意取得)).toBe(0);
  });

  it("applies TFLAG:理性削り's upstream 反感 halving for 体目当て", () => {
    const ordinary = execute({ agreement: 0 });
    const bodyTarget = execute({ agreement: 0, bodyTarget: true });
    const ordinaryAversion = ordinary.result.state.charas[1]!.state.PALAM[PALAM_ID.反感];
    const bodyTargetAversion = bodyTarget.result.state.charas[1]!.state.PALAM[PALAM_ID.反感];

    expect(bodyTargetAversion).toBe(Math.trunc(ordinaryAversion / 2));
  });

  it.each([
    ["sleeping target", { sleeping: true }],
    ["positive forced result", { forcedOutcome: 1 }],
    ["time-stop arm", { timeStopped: true }],
  ] as const)("does not select REJECT_CHECK for the %s", (_label, options) => {
    const { result } = execute(options);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).not.toBe(99);
  });

  it("folds the REJECT_CHECK +10 into +6 for One-Minute-Man H mode", () => {
    const { result } = execute({
      agreement: 0,
      oneMinuteMan: true,
      targetHMode: 1,
      startTick: 1400,
    });
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(99);
    expect(result.state.time.tickValue).toBe(1406);
  });

  it("uses only the time-stop kiss arm when the target cannot act", () => {
    const { result, rolls } = execute({
      timeStopped: true,
      tongue: 5,
      previousOutcome: 7,
      startTick: 620,
    });

    expect(result.outcome).toBe("ok");
    expect(rolls).toBe(0);
    expect(result.state.time.tickValue).toBe(620);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(-10);
    expect(result.state.master.state.EXP[EXP_ID.キス経験]).toBe(1);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.ＦＫ喪失]).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.キス合意取得)).toBe(0);
    expect(result.state.charas[1]!.state.PALAM[PALAM_ID.快Ｍ]).toBeGreaterThan(0);
    expect(result.state.master.state.PALAM[PALAM_ID.快Ｍ] ?? 0).toBe(0);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(7);
  });

  it("uses the forced success/great-success roll and preserves its inclusive cutoff", () => {
    const great = execute({ agreement: 500, forcedOutcome: 1, roll: 9 });
    const success = execute({ agreement: 500, forcedOutcome: 1, roll: 10 });

    expect(great.rolls).toBe(1);
    expect(getTflag(great.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(success.rolls).toBe(1);
    expect(getTflag(success.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
  });

  it("honors forced failure and first-action failure suppression", () => {
    const forcedFail = execute({ agreement: 500, forcedOutcome: -1, actionPhase: 3 });
    const openingAction = execute({ agreement: 500, actionPhase: 3, roll: 100 });

    expect(forcedFail.rolls).toBe(0);
    expect(getTflag(forcedFail.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(openingAction.rolls).toBe(1);
    expect(getTflag(openingAction.result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
  });

  it("applies the -2 instruction-termination arm without committing kiss effects", () => {
    const { result, rolls } = execute({
      agreement: 500,
      forcedOutcome: -2,
      actionPhase: 3,
      startTick: 715,
    });

    expect(result.outcome).toBe("noop");
    expect(rolls).toBe(0);
    expect(result.state.time.tickValue).toBe(715);
    expect(getTflag(result.state, TFLAG_ID.COMABLE管理)).toBe(0);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(result.state.charas[1]!.state.PALAM[PALAM_ID.快Ｍ] ?? 0).toBe(0);
    expect(result.state.master.state.EXP[EXP_ID.キス経験] ?? 0).toBe(0);
    expect(getTflag(result.state, TFLAG_ID.キス合意取得)).toBe(0);
  });
});

describe("COMF312 @COM_ABLE conditional gates", () => {
  it("uses the ordinary intimacy floor of 1 and raises it to 2 only for 甲斐性無", () => {
    const ordinary = checkGate({ favor: 12000, trust: 400 });
    const cowardly = checkGate(
      { favor: 12000, trust: 400, history: 1 },
      (state) => { state.flagStore[FLAG_ID.甲斐性無] = 1; },
    );
    const cowardlyAsleep = checkGate(
      { favor: 800, trust: 400, history: 1, sleeping: true },
      (state) => {
        state.flagStore[FLAG_ID.甲斐性無] = 1;
        state.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧] = 1;
      },
    );

    expect(ordinary.ok).toBe(true);
    expect(cowardly.ok).toBe(false);
    expect(cowardlyAsleep.ok).toBe(true);
  });

  it("applies intimacy, sleep/work, and cooldown only in the upstream outer branch", () => {
    const inTimeStop = checkGate(
      { timeStopped: true, favor: 800, startTick: 100 },
      (state) => {
        state.charas[1]!.state.CFLAG[CFLAG_ID.行動] = 5;
        state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] = 99;
      },
    );
    const actedDuringTimeStop = checkGate(
      { timeStopped: true, timeStopAction: true, favor: 800 },
    );
    const stealthPose = checkGate(
      { favor: 800, startTick: 100 },
      (state) => {
        state.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
        state.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
        state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] = 99;
      },
    );

    expect(inTimeStop.ok).toBe(true);
    expect(actedDuringTimeStop.ok).toBe(false);
    expect(stealthPose.ok).toBe(true);
  });

  it("enforces the exact 60-minute cooldown except for fallen or H-mode-2 targets", () => {
    const withinWindow = checkGate(
      { agreement: 500, favor: 60000, trust: 400, startTick: 100 },
      (state) => { state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] = 41; },
    );
    const atBoundary = checkGate(
      { agreement: 500, favor: 60000, trust: 400, startTick: 100 },
      (state) => { state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] = 40; },
    );
    const fallen = checkGate(
      { agreement: 500, favor: 60000, trust: 400, startTick: 100 },
      (state) => {
        state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] = 99;
        state.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
      },
    );
    const hModeTwo = checkGate(
      { agreement: 500, favor: 60000, trust: 400, targetHMode: 2, startTick: 100 },
      (state) => { state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] = 99; },
    );

    expect(withinWindow.ok).toBe(false);
    expect(atBoundary.ok).toBe(true);
    expect(fallen.ok).toBe(true);
    expect(hModeTwo.ok).toBe(true);
  });

  it("stamps ordinary kisses after their actual time cost only when not in a listed relationship", () => {
    const ordinary = execute({ agreement: 500, startTick: 100 });
    const oneMinuteH = execute({
      agreement: 500,
      oneMinuteMan: true,
      targetHMode: 1,
      startTick: 100,
    });
    const rejected = execute({ agreement: 200, startTick: 100 });
    const stopped = execute({ timeStopped: true, startTick: 100 });

    expect(ordinary.result.state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時]).toBe(105);
    expect(oneMinuteH.result.state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時]).toBe(101);
    expect(rejected.result.state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] ?? 0).toBe(0);
    expect(stopped.result.state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] ?? 0).toBe(0);

    for (const talent of [TALENT_ID.恋慕, TALENT_ID.恋人, TALENT_ID.愛欲, TALENT_ID.炮友]) {
      const related = execute({ agreement: 500, talents: { [talent]: 1 }, startTick: 100 });
      expect(related.result.state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時] ?? 0).toBe(0);
    }
  });
});
