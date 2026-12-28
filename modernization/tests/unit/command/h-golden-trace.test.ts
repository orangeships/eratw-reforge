/**
 * A2 golden trace for the bounded, single-target H path.
 *
 * Oracle anchors:
 *   - `ERB/コマンド関連/COMF/日常系/COMF350 押し倒す.ERB`: H entry.
 *   - `ERB/コマンド関連/COMF/COMF60 正常位.ERB`: position settlement.
 *   - `ERB/コマンド関連/COMF/COMF26 抜く.ERB`: withdrawal / ejaculation.
 *   - `ERB/コマンド関連/COMF/COMF999.ERB`: dummy command; the modern
 *     resolver also owns the H exit boundary and EVENT15 dispatch.
 *
 * This deliberately runs the live catalog through `resolveCommand`, rather
 * than invoking helpers or handlers directly. The assertions cover the
 * modeled projection of the upstream trace; ASSI/COUNTER and the remaining
 * time-stop H arms stay fail-closed outside this fixture.
 */

import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
} from "../../../runtime/command/index.js";
import { availableCommands } from "../../../runtime/command/available.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  EXP_ID,
  SAVEDATA_KEY,
  TALENT_ID,
  TCVAR_ID,
  TEQUIP_ID,
} from "../../../runtime/state/settlement.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { setEquipped } from "../../../runtime/state/tequip.js";
import { hasHEjaculationBit } from "../../../runtime/command/h-ejaculation-semantics.js";
import { hasStainBit, STAIN_BIT, STAIN_PART } from "../../../runtime/state/stain.js";
import { readCurrentTouchPose, readTouchPart, TOUCH_PART } from "../../../runtime/state/touch-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(values: readonly T[]) => values[0]!,
};

function seedTraceState() {
  const state = buildEmptyGameState();
  state.master.location = "神社";
  state.master.state.BASE[BASE_ID.体力] = 1500;
  state.master.state.BASE[BASE_ID.気力] = 1500;
  state.master.state.BASE[BASE_ID.勃起] = 1500;
  state.master.state.BASE[BASE_ID.射精] = 10000;
  state.master.state.TALENT[TALENT_ID.性別] = 2;
  state.master.state.ABL[ABL_ID.膣] = 2;
  state.master.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;

  state.charas[1] = {
    charaNum: 1,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        [CFLAG_ID.好感度]: 60000,
        [CFLAG_ID.既成事実]: 1 << 1,
        [CFLAG_ID.睡眠]: 0,
      },
      BASE: {
        [BASE_ID.体力]: 1500,
        [BASE_ID.気力]: 1500,
        [BASE_ID.情緒]: 1000,
      },
      ABL: { [ABL_ID.親密]: 15 },
      TALENT: {
        [TALENT_ID.性別]: 1,
        [TALENT_ID.処女]: 1,
        [TALENT_ID.恋慕]: 1,
      },
    },
  };
  state.charas[2] = {
    charaNum: 2,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        [CFLAG_ID.好感度]: 60000,
        [CFLAG_ID.既成事実]: 1 << 1,
      },
      BASE: {
        [BASE_ID.体力]: 1500,
        [BASE_ID.気力]: 1500,
        [BASE_ID.情緒]: 1000,
      },
      ABL: { [ABL_ID.親密]: 15 },
      TALENT: {
        [TALENT_ID.性別]: 1,
        [TALENT_ID.処女]: 1,
        [TALENT_ID.恋慕]: 1,
      },
    },
  };
  return state;
}

function catalog(): CommandCatalog {
  const result = new CommandCatalog();
  registerDailyHandlers(result);
  return result;
}

function deps(catalogue: CommandCatalog) {
  return { catalog: catalogue, rng, now: () => 0 };
}

describe("A2 H golden trace: enter → position → withdraw → exit", () => {
  it.each([false, true])("keeps the modeled upstream state projection on the live resolver path (AI %s)", ai => {
    const catalogue = catalog();
    const state = seedTraceState();
    if (ai) state.aiPresentationActive = true;

    const entered = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      state,
      deps(catalogue),
    );
    expect(entered.outcome).toBe("ok");
    expect(entered.state.time.tickValue).toBe(state.time.tickValue + 1);
    expect(entered.state.training).toMatchObject({
      target: 1,
      commandCount: 1,
      lastCommandNo: 350,
      mode: "h",
    });
    expect(entered.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(entered.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);

    const positioned = resolveCommand(
      mockIssueCommandIntent(0, 60, undefined, 1),
      entered.state,
      deps(catalogue),
    );
    expect(positioned.outcome).toBe("ok");
    expect(positioned.state.time.tickValue).toBe(entered.state.time.tickValue + 5);
    expect(positioned.state.master.state.BASE[BASE_ID.体力]).toBe(1460);
    expect(positioned.state.master.state.BASE[BASE_ID.気力]).toBe(1460);
    // SOURCE_EXTRA:522 adds a 25-point pain cost to each resource offline.
    expect(positioned.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(ai ? 1450 : 1425);
    expect(positioned.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(ai ? 1440 : 1415);
    expect(positioned.state.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(positioned.state.charas[1]!.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(positioned.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(positioned.state.training).toMatchObject({
      target: 1,
      commandCount: 2,
      lastCommandNo: 60,
      vInserted: true,
      aInserted: false,
      currentPositionCommandNo: 60,
    });
    expect(positioned.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(positioned.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(0);
    expect(positioned.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(0);
    expect(
      availableCommands(catalogue, positioned.state, 1).find((entry) => entry.commandNo === 26),
    ).toMatchObject({ usable: true });

    positioned.state.master.state.BASE[BASE_ID.射精] = 15000;
    positioned.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const withdrawn = resolveCommand(
      mockIssueCommandIntent(0, 26, undefined, 1),
      positioned.state,
      deps(catalogue),
    );
    expect(withdrawn.outcome).toBe("ok");
    // COM26 keeps its explicit +1 and receives the shared SOURCE_CHECK +5.
    expect(withdrawn.state.time.tickValue).toBe(positioned.state.time.tickValue + 6);
    expect(withdrawn.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(1);
    expect(withdrawn.state.master.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(910);
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(500);
    expect(withdrawn.state.charas[1]!.state.CFLAG[CFLAG_ID.膣内射精]).toBe(1);
    expect(withdrawn.state.charas[1]!.state.EX[EX_ID.膣内精液]).toBe(150);
    expect(withdrawn.state.charas[1]!.state.EXP[EXP_ID.射精経験]).toBe(1);
    expect(withdrawn.state.master.state.EXP[EXP_ID.射精経験]).toBe(1);
    expect(withdrawn.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(2);
    expect(hasStainBit(withdrawn.state.charas[1]!, STAIN_PART.膣内, STAIN_BIT.精液)).toBe(true);
    expect(hasStainBit(withdrawn.state.master, STAIN_PART.Ｐ, STAIN_BIT.精液)).toBe(true);
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.破瓜]).toBe(1);
    expect(withdrawn.state.charas[1]!.state.TALENT[TALENT_ID.処女]).toBe(0);
    expect(withdrawn.state.charas[1]!.state.CFLAG[CFLAG_ID.処女喪失記念日]).toBeGreaterThan(0);
    expect(withdrawn.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(withdrawn.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(withdrawn.state.training).toMatchObject({
      target: 1,
      commandCount: 3,
      lastCommandNo: 26,
      vInserted: false,
      aInserted: false,
    });

    const exited = resolveCommand(
      mockIssueCommandIntent(0, 999, undefined, 1),
      withdrawn.state,
      {
        ...deps(catalogue),
        dialogueRouter: {
          collect: () => [],
          resolveEventKojo: (_charaNum, arm) => arm === 15
            ? [{ text: "H exit EVENT15", form: "PRINTFORMW", line: 1 }]
            : [],
        },
      },
    );
    expect(exited.outcome).toBe("ok");
    expect(exited.events).toContainEqual(expect.objectContaining({
      kind: "DIALOGUE_LINE",
      charaNum: 1,
      text: "H exit EVENT15",
    }));
    expect(exited.state.training).toBeNull();
    expect(exited.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(exited.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(exited.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(0);
    expect(exited.state.master.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(0);
    expect(exited.state.lastTrainingSummary).toMatchObject({
      target: 1,
      commandCount: 4,
      lastCommandNo: 999,
      reason: "exit-command",
    });
  });

  it("covers A insertion, no-ejaculation, and the movement/sleep lock", () => {
    const catalogue = catalog();
    const entered = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      seedTraceState(),
      deps(catalogue),
    );
    expect(entered.outcome).toBe("ok");

    const blockedMove = resolveCommand(
      mockIssueCommandIntent(0, 400),
      entered.state,
      deps(catalogue),
    );
    expect(blockedMove.outcome).toBe("blocked");
    expect(blockedMove.failReason).toMatchObject({ message: "调教中不能移动或就寝。" });
    expect(blockedMove.state.time.tickValue).toBe(entered.state.time.tickValue);

    const blockedSleep = resolveCommand(
      mockIssueCommandIntent(0, 402),
      entered.state,
      deps(catalogue),
    );
    expect(blockedSleep.outcome).toBe("blocked");
    expect(blockedSleep.failReason).toMatchObject({ message: "调教中不能移动或就寝。" });

    const positioned = resolveCommand(
      mockIssueCommandIntent(0, 62, undefined, 1),
      entered.state,
      deps(catalogue),
    );
    expect(positioned.outcome).toBe("ok");
    expect(positioned.state.training).toMatchObject({ aInserted: true, vInserted: false, currentPositionCommandNo: 62 });
    expect(positioned.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);

    positioned.state.master.state.BASE[BASE_ID.射精] = 0;
    positioned.state.master.state.TCVAR[TCVAR_ID.要去了] = 0;
    const withdrawn = resolveCommand(
      mockIssueCommandIntent(0, 26, undefined, 1),
      positioned.state,
      deps(catalogue),
    );
    expect(withdrawn.outcome).toBe("ok");
    expect(withdrawn.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(0);
    expect(withdrawn.state.charas[1]!.state.EXP[EXP_ID.射精経験] ?? 0).toBe(0);
    expect(withdrawn.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBeUndefined();
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(-1);
    expect(withdrawn.state.training).toMatchObject({ aInserted: false, vInserted: false });
  });

  it("forces a condom-protected inside choice to the outside branch and consumes it", () => {
    const catalogue = catalog();
    const entered = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      seedTraceState(),
      deps(catalogue),
    );
    const positioned = resolveCommand(
      mockIssueCommandIntent(0, 60, undefined, 1),
      entered.state,
      deps(catalogue),
    );
    setEquipped(positioned.state.master, TEQUIP_ID.避孕套, true);
    positioned.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;

    const withdrawn = resolveCommand(
      mockIssueCommandIntent(0, 26, undefined, 1),
      positioned.state,
      deps(catalogue),
    );
    expect(withdrawn.outcome).toBe("ok");
    expect(withdrawn.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(1);
    const outputMask = withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
    expect(hasHEjaculationBit(outputMask, 0)).toBe(true);
    expect(hasHEjaculationBit(outputMask, 1)).toBe(true);
    expect(withdrawn.state.charas[1]!.state.CFLAG[CFLAG_ID.膣内射精] ?? 0).toBe(0);
    expect(withdrawn.state.master.state.TEQUIP[TEQUIP_ID.避孕套]).toBe(0);
  });

  it("round-trips a saved mid-H session and safely exits a target-change/abnormal state", () => {
    const catalogue = catalog();
    const entered = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      seedTraceState(),
      deps(catalogue),
    );
    const positioned = resolveCommand(
      mockIssueCommandIntent(0, 60, undefined, 1),
      entered.state,
      deps(catalogue),
    );
    const roundTrip = migrateGameState(
      JSON.parse(JSON.stringify(positioned.state)),
      seedTraceState(),
    ).state;
    expect(roundTrip.training).toMatchObject({ target: 1, vInserted: true, currentPositionCommandNo: 60 });
    expect(roundTrip.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);

    const targetChanged = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 2),
      roundTrip,
      deps(catalogue),
    );
    expect(targetChanged.outcome).toBe("ok");
    expect(targetChanged.state.lastTrainingSummary).toMatchObject({ target: 1, reason: "target-changed" });
    expect(targetChanged.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(targetChanged.state.training).toMatchObject({ target: 2 });

    // A malformed in-session target that moved away can still be cleaned by
    // the fixed 999 exit instead of leaving CFLAG/TEQUIP links behind.
    targetChanged.state.charas[2]!.location = "别处";
    const exited = resolveCommand(
      mockIssueCommandIntent(0, 999, undefined, 2),
      targetChanged.state,
      deps(catalogue),
    );
    expect(exited.outcome).toBe("ok");
    expect(exited.state.training).toBeNull();
    expect(exited.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
  });

  it("runs the live reverse exit 850 only for partner-led H and clears it", () => {
    const catalogue = catalog();
    const state = seedTraceState();
    const entered = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      state,
      deps(catalogue),
    );
    entered.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    entered.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    const reverse = resolveCommand(
      mockIssueCommandIntent(0, 850, undefined, 1),
      entered.state,
      deps(catalogue),
    );
    expect(reverse.outcome).toBe("ok");
    expect(reverse.state.training).toBeNull();
    expect(reverse.state.lastTrainingSummary).toMatchObject({ target: 1, lastCommandNo: 850, reason: "exit-command" });
    expect(reverse.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(reverse.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
  });

  it("keeps the dual V/A session coherent through continuation, withdrawal, exit, and save/load", () => {
    const catalogue = catalog();
    const state = seedTraceState();
    state.master.state.TALENT[TALENT_ID.双槍] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 3;
    state.charas[1]!.state.EXP[EXP_ID.Ａ経験] = 20;

    const entered = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      state,
      deps(catalogue),
    );
    const inserted = resolveCommand(
      mockIssueCommandIntent(0, 60, undefined, 1),
      entered.state,
      deps(catalogue),
    );
    expect(inserted.outcome).toBe("ok");

    const switchAttempt = inserted.state;
    switchAttempt.master.state.BASE[BASE_ID.体力] = 39;
    const beforeFailedSwitch = JSON.stringify(switchAttempt);
    const failedSwitch = resolveCommand(
      mockIssueCommandIntent(0, 62, undefined, 1),
      switchAttempt,
      deps(catalogue),
    );
    expect(failedSwitch.outcome).toBe("blocked");
    expect(JSON.stringify(failedSwitch.state)).toBe(beforeFailedSwitch);

    switchAttempt.master.state.BASE[BASE_ID.体力] = 1000;
    const aPositionEntry = catalogue.get(62)!;
    const originalAPositionHandler = aPositionEntry.handler;
    let aInsertionVisibleAtHandlerEntry = false;
    aPositionEntry.handler = (ctx) => {
      const target = ctx.state.charas[ctx.target]!;
      aInsertionVisibleAtHandlerEntry =
        ctx.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] === undefined &&
        ctx.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交] === 1 &&
        target.state.TEQUIP[TEQUIP_ID.Ｖ性交] === undefined &&
        target.state.TEQUIP[TEQUIP_ID.Ａ性交] === 0 &&
        ctx.state.training?.vInserted === false &&
        ctx.state.training?.aInserted === true;
      return originalAPositionHandler(ctx);
    };
    const switched = resolveCommand(
      mockIssueCommandIntent(0, 62, undefined, 1),
      switchAttempt,
      deps(catalogue),
    );
    expect(switched.outcome).toBe("ok");
    expect(aInsertionVisibleAtHandlerEntry).toBe(true);
    expect(switched.state.training).toMatchObject({ vInserted: false, aInserted: true, currentPositionCommandNo: 62 });
    expect(switched.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(switched.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(readTouchPart(switched.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
    expect(readTouchPart(switched.state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.Ｐ);
    expect(
      availableCommands(catalogue, switched.state, 1).find((entry) => entry.commandNo === 71),
    ).toMatchObject({ usable: true });

    const insufficient = switched.state;
    insufficient.master.state.BASE[BASE_ID.体力] = 39;
    const beforeBlocked = JSON.stringify(insufficient);
    const blocked = resolveCommand(
      mockIssueCommandIntent(0, 71, undefined, 1),
      insufficient,
      deps(catalogue),
    );
    expect(blocked.outcome).toBe("blocked");
    expect(JSON.stringify(blocked.state)).toBe(beforeBlocked);

    insufficient.master.state.BASE[BASE_ID.体力] = 1000;
    const doubled = resolveCommand(
      mockIssueCommandIntent(0, 71, undefined, 1),
      insufficient,
      deps(catalogue),
    );
    expect(doubled.outcome).toBe("ok");
    expect(doubled.state.training).toMatchObject({ vInserted: true, aInserted: true, currentPositionCommandNo: 71 });
    expect(doubled.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(doubled.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(doubled.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(0);
    expect(doubled.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(0);
    expect(doubled.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(0);
    expect(doubled.state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(0);
    expect(readTouchPart(doubled.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readTouchPart(doubled.state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(doubled.state.charas[1]!)).toBe(1);

    const continued = resolveCommand(
      mockIssueCommandIntent(0, 72, undefined, 1),
      doubled.state,
      deps(catalogue),
    );
    expect(continued.outcome).toBe("ok");
    expect(continued.state.training).toMatchObject({ vInserted: true, aInserted: true });
    expect(continued.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(continued.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(readTouchPart(continued.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readTouchPart(continued.state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.Ｐ);

    const continuedAgain = resolveCommand(
      mockIssueCommandIntent(0, 73, undefined, 1),
      continued.state,
      deps(catalogue),
    );
    expect(continuedAgain.outcome).toBe("ok");
    expect(continuedAgain.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(continuedAgain.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(readTouchPart(continuedAgain.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readTouchPart(continuedAgain.state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.Ｐ);

    const roundTrip = migrateGameState(
      JSON.parse(JSON.stringify(continuedAgain.state)),
      seedTraceState(),
    ).state;
    expect(roundTrip.training).toMatchObject({ vInserted: true, aInserted: true });
    expect(roundTrip.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(roundTrip.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(readTouchPart(roundTrip.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readTouchPart(roundTrip.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.Ｐ);

    roundTrip.master.state.BASE[BASE_ID.射精] = 15000;
    roundTrip.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const withdrawn = resolveCommand(
      mockIssueCommandIntent(0, 26, undefined, 1),
      roundTrip,
      deps(catalogue),
    );
    expect(withdrawn.outcome).toBe("ok");
    // Upstream COMF26 records both links, then selects its A branch whenever
    // the ANAL marker is present, including COM71's valid dual-link state.
    expect(withdrawn.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(2);
    expect(withdrawn.state.training).toMatchObject({ vInserted: false, aInserted: false });
    expect(withdrawn.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(withdrawn.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBeUndefined();
    expect(readTouchPart(withdrawn.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
    expect(readTouchPart(withdrawn.state.charas[1]!, TOUCH_PART.Ａ)).toBe(0);
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(-1);
    expect(withdrawn.state.charas[1]!.state.TALENT[TALENT_ID.処女]).toBe(0);
    expect(withdrawn.state.charas[1]!.state.TCVAR[TCVAR_ID.Ａ破瓜]).toBe(1);

    const exited = resolveCommand(
      mockIssueCommandIntent(0, 999, undefined, 1),
      withdrawn.state,
      deps(catalogue),
    );
    expect(exited.outcome).toBe("ok");
    expect(exited.state.training).toBeNull();
    expect(readCurrentTouchPose(exited.state.charas[1]!)).toBe(0);
    const savedAfterExit = migrateGameState(
      JSON.parse(JSON.stringify(exited.state)),
      seedTraceState(),
    ).state;
    expect(savedAfterExit.training).toBeNull();
    expect(savedAfterExit.charas[1]!.state.TALENT[TALENT_ID.処女]).toBe(0);
    expect(savedAfterExit.charas[1]!.state.TCVAR[TCVAR_ID.Ａ破瓜]).toBe(1);
  });
});

describe("COMF312 resolver time and kiss timestamp", () => {
  it("uses the corrected endpoint on the live command-frame path", () => {
    const catalogue = catalog();
    const state = seedTraceState();
    state.time.tickValue = 600;
    state.time.dayIndex = 0;
    state.time.hourOfDay = 10;
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };

    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    target.state.CFLAG[CFLAG_ID.睡眠] = 1;
    target.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    target.state.TALENT[TALENT_ID.恋慕] = 0;
    target.state.TALENT[TALENT_ID.思慕] = 1;

    const kissed = resolveCommand(
      mockIssueCommandIntent(0, 312, undefined, 1),
      state,
      deps(catalogue),
    );

    expect(kissed.outcome, JSON.stringify(kissed.failReason)).toBe("ok");
    expect(kissed.state.time.tickValue).toBe(601);
    expect(kissed.state.charas[1]!.state.TCVAR[TCVAR_ID.キス日時]).toBe(601);
  });
});
