import { describe, expect, it } from "vitest";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { COMF_HANDLER_ENTRIES } from "../../../../runtime/command/comf/defs/index.js";
import {
  comf356HandlerEntry,
  comf360HandlerEntry,
  comf361HandlerEntry,
} from "../../../../runtime/command/handlers/family7.js";
import {
  comf317HandlerEntry,
  comf318HandlerEntry,
} from "../../../../runtime/command/handlers/hip-thrust.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  SAVEDATA_KEY,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState, seedHResources } from "../../_helpers/build-game-state.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { applyOneMinuteHCommandTimeCorrection } from "../../../../runtime/command/source-check.js";
import { prepareHInteraction } from "../../../../runtime/command/h-interaction.js";

interface ComfTimeOptions {
  oneMinuteMan?: boolean;
  targetHMode?: number;
  timeStopped?: boolean;
  startTick?: number;
  roll?: number;
  ai?: boolean;
  comf356Exposure?: number;
}

function runComfState(commandNo: number, options: ComfTimeOptions = {}) {
  const state = buildEmptyGameState();
  state.time.tickValue = options.startTick ?? 0;
  if (options.ai) state.aiPresentationActive = true;
  const targetState = emptyCharaSlotState();
  targetState.CFLAG[CFLAG_ID.好感度] = 60_000;
  targetState.CFLAG[CFLAG_ID.信頼度] = 1_500;
  targetState.BASE[BASE_ID.理性] = 1_000;
  const partnerLedThrust = commandNo === 317 || commandNo === 318;
  targetState.CFLAG[CFLAG_ID.诶嘿嘿] = options.targetHMode ?? (partnerLedThrust ? 2 : 0);
  if (commandNo === 356) targetState.ABL[14] = options.comf356Exposure ?? 5;
  state.charas[1] = { charaNum: 1, location: "", state: targetState };
  // These handlers are invoked directly, but `makeComfHandler` still runs the
  // H resource gate inside the handler body. Without payable BASE every arm
  // would bail before touching the clock.
  seedHResources(state, 1);
  // COMF336:21–35 needs a draw above 120 for the extra 20 minutes.
  if (commandNo === 336) targetState.ABL[ABL_ID.親密] = 16;
  if (partnerLedThrust) {
    state.master.state.BASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.master.state.BASE[BASE_ID.TSP] = 1000;
    prepareHInteraction(state, 0, 1, commandNo === 317 ? 60 : 62);
    if (options.timeStopped) {
      targetState.CFLAG[CFLAG_ID.時間停止行動] = 1;
    }
  }
  if (options.oneMinuteMan) {
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
  }
  if (options.timeStopped) state.flagStore[FLAG_ID.時間停止] = 1;

  const entry = COMF_HANDLER_ENTRIES.find((candidate) => candidate.commandNo === commandNo)
    ?? [comf317HandlerEntry, comf318HandlerEntry].find((candidate) => candidate.commandNo === commandNo)
    ?? [comf356HandlerEntry, comf360HandlerEntry, comf361HandlerEntry].find((candidate) => candidate.commandNo === commandNo);
  if (!entry) throw new Error(`Missing COMF handler ${commandNo}`);
  const ctx: CommandContext = {
    state,
    actor: 0,
    target: 1,
    commandNo,
    rng: {
      next: () => 0,
      int: () => options.roll ?? 0,
      pick: <T>(values: readonly T[]) => values[0]!,
    },
    now: () => 0,
  };
  return entry.handler(ctx).state;
}

function runComfTime(commandNo: number, options: ComfTimeOptions = {}): number {
  return runComfState(commandNo, options).time.tickValue;
}

describe("One_Minute_Man H time correction for audited fixed-cost H commands", () => {
  it.each([
    [312, 1, 1],
    [313, 1, 1],
    [314, 1, 1],
    [315, 1, 1],
    [316, 1, 1],
    [317, 2, 1],
    [318, 2, 1],
    [330, 1, 1],
    [331, 1, 26],
    [335, 1, 26],
    [360, 2, 1],
    [361, 2, 1],
  ])("folds COMF%i at H mode %i into %i minutes", (commandNo, targetHMode, expected) => {
    expect(runComfTime(commandNo, { oneMinuteMan: true, targetHMode })).toBe(expected);
  });

  it.each([320, 322, 323])(
    "applies the source-authored TIME -= 4 correction to zero-cost COMF%i only for One-Minute-Man H targets",
    (commandNo) => {
      expect(runComfTime(commandNo, {
        oneMinuteMan: true,
        targetHMode: 1,
        startTick: 600,
      })).toBe(596);
      expect(runComfTime(commandNo, {
        oneMinuteMan: true,
        targetHMode: 0,
        startTick: 600,
      })).toBe(600);
      expect(runComfTime(commandNo, {
        targetHMode: 1,
        startTick: 600,
      })).toBe(600);
    },
  );

  it("preserves COMF312's -4 correction on its time-stop arm", () => {
    expect(runComfTime(312, {
      oneMinuteMan: true,
      targetHMode: 1,
      timeStopped: true,
      startTick: 600,
    })).toBe(596);
  });

  it("folds COMF356's post-entry correction only on the successful H transition", () => {
    const success = runComfState(356, { oneMinuteMan: true, startTick: 600 });
    expect(success.time.tickValue).toBe(601);
    expect(success.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);

    const midnight = runComfState(356, { oneMinuteMan: true, startTick: 1439 });
    expect(midnight.time.tickValue).toBe(1440);
    expect(midnight.time.dayIndex).toBe(1);

    const refusal = runComfState(356, {
      oneMinuteMan: true,
      startTick: 600,
      comf356Exposure: 0,
    });
    expect(refusal.time.tickValue).toBe(605);
    expect(refusal.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);

    expect(runComfTime(356, { startTick: 600 })).toBe(605);
  });

  it.each([312, 313])("keeps COMF%i's five-minute cost when the target is not in H mode", (commandNo) => {
    expect(runComfTime(commandNo, { oneMinuteMan: true, targetHMode: 0 })).toBe(5);
  });

  it.each([317, 318])("blocks COMF%i outside partner-led H before advancing time", (commandNo) => {
    expect(runComfTime(commandNo, { oneMinuteMan: true, targetHMode: 1 })).toBe(0);
  });

  it.each([312, 313, 317, 318])("keeps COMF%i's full cost when One_Minute_Man is disabled", (commandNo) => {
    const targetHMode = commandNo === 317 || commandNo === 318 ? 2 : 1;
    expect(runComfTime(commandNo, { targetHMode })).toBe(5);
  });

  it("folds COMF312's +10 reject arm into +6 for One-Minute-Man H mode", () => {
    const state = buildEmptyGameState();
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(applyOneMinuteHCommandTimeCorrection(state, 312, 1, 10)).toBe(6);
  });

  it("folds COMF357's +10 contract attempt into +6 for One-Minute-Man H mode", () => {
    const state = buildEmptyGameState();
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(applyOneMinuteHCommandTimeCorrection(state, 357, 1, 10)).toBe(6);
  });

  it("keeps COMF331's audited 30-minute cost when One_Minute_Man is disabled", () => {
    expect(runComfTime(331, { targetHMode: 1 })).toBe(30);
  });

  it.each([[360, 5], [361, 10]])(
    "keeps COMF%i's original cost of %i minutes when One_Minute_Man is disabled",
    (commandNo, expected) => {
      expect(runComfTime(commandNo, { targetHMode: 2 })).toBe(expected);
    },
  );

  it("does not fire a false midnight transition before the -4 correction", () => {
    expect(runComfTime(313, {
      oneMinuteMan: true,
      targetHMode: 1,
      startTick: 1436,
    })).toBe(1437);
  });

  it.each([
    [121, 36, 36],
    [120, 16, 16],
    [0, 16, 16],
    [5, 16, 16],
    [90, 16, 16],
  ])("folds COMF336 roll %i into final time +%i and stamps that endpoint", (roll, expectedTime, expectedMarker) => {
    const state = runComfState(336, {
      oneMinuteMan: true,
      targetHMode: 1,
      roll,
    });
    expect(state.time.tickValue).toBe(expectedTime);
    expect(getTflag(state, TFLAG_ID.膝枕した)).toBe(expectedMarker);
  });

  it("advances COMF336 through midnight once using the corrected total cost", () => {
    const state = runComfState(336, {
      oneMinuteMan: true,
      targetHMode: 1,
      startTick: 1430,
      roll: 121,
    });
    expect(state.time.tickValue).toBe(1466);
    expect(state.time.dayIndex).toBe(1);
    expect(getTflag(state, TFLAG_ID.膝枕した)).toBe(1466);
  });

  it("keeps COMF336's full 40-minute 大成功 cost when the correction is disabled", () => {
    const state = runComfState(336, { targetHMode: 1, roll: 121 });
    const ai = runComfState(336, { targetHMode: 1, roll: 0, ai: true });
    expect(ai.time.tickValue).toBe(40);
    expect(state.time.tickValue).toBe(40);
    expect(getTflag(state, TFLAG_ID.膝枕した)).toBe(40);
  });

  it.each([313, 317, 318])("leaves COMF%i time-stop advancement frozen", (commandNo) => {
    expect(runComfTime(commandNo, {
      oneMinuteMan: true,
      targetHMode: commandNo === 317 || commandNo === 318 ? 2 : 1,
      timeStopped: true,
    })).toBe(0);
  });
});
