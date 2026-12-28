import { describe, expect, it } from "vitest";
import { applySourceCheck } from "../../../runtime/command/source-check.js";
import { CommandCatalog, resolveCommand } from "../../../runtime/command/index.js";
import { applyTrainingMarkAcquisitionChecks } from "../../../runtime/command/training-marks.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import {
  ABL_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  MARK_ID,
  PALAM_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { cloneGameState, emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { beginTurnContext, getTflag, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function stateWithTarget() {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: "0",
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("training MARK_GOT_CHECK", () => {
  it("grants pain brands at the upstream thresholds and applies the courage obedience change", () => {
    const state = stateWithTarget();
    const target = state.charas[1]!;
    target.state.CUP[PALAM_ID.苦痛] = 4_000;
    target.state.TALENT[TALENT_ID.胆量] = 1;

    applyTrainingMarkAcquisitionChecks(state, target);

    expect(target.state.MARK[MARK_ID.苦痛刻印]).toBe(2);
    expect(getTflag(state, TFLAG_ID.苦痛刻印取得)).toBe(2);
    expect(target.state.ABL[ABL_ID.従順]).toBe(1);
    expect(getTflag(state, TFLAG_ID.刻印従順変化)).toBe(1);
  });

  it("awards anomaly experience for a level-three pain brand using the master talent and command", () => {
    const state = beginTurnContext(stateWithTarget(), 103);
    const target = state.charas[1]!;
    target.state.CUP[PALAM_ID.苦痛] = 8_000;
    state.master.state.TALENT[TALENT_ID.擅長用針] = 1;

    applyTrainingMarkAcquisitionChecks(state, target);

    expect(target.state.MARK[MARK_ID.苦痛刻印]).toBe(3);
    expect(target.state.EXP[EXP_ID.異常経験]).toBe(2);
  });

  it("applies time-stop and pleasure brand results with turn-local TFLAG reports", () => {
    const state = stateWithTarget();
    const target = state.charas[1]!;
    target.state.TCVAR[TCVAR_ID.時姦刻印取得用] = 2;
    target.state.TCVAR[TCVAR_ID.快楽強度] = 3;

    applyTrainingMarkAcquisitionChecks(state, target);

    expect(target.state.MARK[MARK_ID.時姦刻印]).toBe(2);
    expect(getTflag(state, TFLAG_ID.時姦刻印取得)).toBe(2);
    expect(target.state.MARK[MARK_ID.快楽刻印]).toBe(3);
    expect(getTflag(state, TFLAG_ID.快楽刻印取得)).toBe(3);
    expect(target.state.ABL[ABL_ID.従順]).toBe(1);
    expect(getTflag(state, TFLAG_ID.刻印従順変化)).toBe(1);
  });

  it("gates only the active unruly-brand branch during time stop", () => {
    const state = stateWithTarget();
    const target = state.charas[1]!;
    state.flagStore[FLAG_ID.時間停止] = 1;
    target.state.CUP[PALAM_ID.恭順] = 10_000;

    applyTrainingMarkAcquisitionChecks(state, target);
    expect(target.state.MARK[MARK_ID.不埒刻印] ?? 0).toBe(0);

    target.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    applyTrainingMarkAcquisitionChecks(state, target);
    expect(target.state.MARK[MARK_ID.不埒刻印]).toBe(3);
    expect(getTflag(state, TFLAG_ID.屈服刻印取得)).toBe(33);
  });

  it("skips every mark under prank and wires mark checks into SOURCE_CHECK", () => {
    const prank = stateWithTarget();
    const prankTarget = prank.charas[1]!;
    prankTarget.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    prankTarget.state.CUP[PALAM_ID.苦痛] = 2_000;
    prankTarget.state.CUP[PALAM_ID.反感] = 500;
    applySourceCheck(prank, 1, {});
    expect(prankTarget.state.MARK[MARK_ID.苦痛刻印] ?? 0).toBe(0);
    expect(prankTarget.state.MARK[MARK_ID.反発刻印] ?? 0).toBe(0);

    const normal = stateWithTarget();
    const target = normal.charas[1]!;
    target.state.CUP[PALAM_ID.苦痛] = 2_000;
    target.state.CUP[PALAM_ID.反感] = 500;
    const result = applySourceCheck(normal, 1, {});
    expect(target.state.MARK[MARK_ID.苦痛刻印]).toBe(1);
    expect(target.state.MARK[MARK_ID.反発刻印]).toBe(1);
    expect(getTflag(normal, TFLAG_ID.苦痛刻印取得)).toBe(1);
    expect(getTflag(normal, TFLAG_ID.反発刻印取得)).toBe(1);
    expect(result.transitions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "mark-acquired", charaNum: 1, markId: 0, level: 1 }),
      expect.objectContaining({ kind: "rebellion-mark-acquired", charaNum: 1, level: 1 }),
    ]));
  });

  it("suppresses only the rebellion brand when the previous command used ASSIPLAY", () => {
    const state = stateWithTarget();
    const target = state.charas[1]!;
    target.state.CUP[PALAM_ID.苦痛] = 2_000;
    target.state.CUP[PALAM_ID.反感] = 500;
    setTflag(state, TFLAG_ID.前回のASSIPLAYの履歴, 1);

    applySourceCheck(state, 1, {});

    expect(target.state.MARK[MARK_ID.苦痛刻印]).toBe(1);
    expect(target.state.MARK[MARK_ID.反発刻印] ?? 0).toBe(0);
    expect(getTflag(state, TFLAG_ID.前回のASSIPLAYの履歴)).toBe(1);
  });

  it("aggregates repeated SOURCE_CHECK mark inputs and commits one final level", () => {
    const state = stateWithTarget();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 9001,
      handler: (ctx) => {
        const next = cloneGameState(ctx.state as GameState);
        const target = next.charas[1]!;
        target.state.CUP[PALAM_ID.苦痛] = 4_000;
        applySourceCheck(next, 1, {});
        target.state.CUP[PALAM_ID.苦痛] = 4_000;
        applySourceCheck(next, 1, {});
        return { state: next, events: [], outcome: "ok" };
      },
    });

    const result = resolveCommand(
      mockIssueCommandIntent(0, 9001, undefined, 1),
      state,
      {
        catalog,
        now: () => 0,
        dialogueRouter: {
          collect: () => [],
          resolveMarkKojoDetailed: () => ({
            status: "not-authored",
            lines: [],
            effects: [],
            unsupportedPredicates: [],
            unsupportedEffects: [],
            diagnostics: [],
          }),
        } as never,
      },
    );
    const target = result.state.charas[1]!;
    expect(target.state.MARK[MARK_ID.苦痛刻印]).toBe(3);
    expect(getTflag(result.state, TFLAG_ID.苦痛刻印取得)).toBe(3);
    expect(target.state.EXP[EXP_ID.異常経験]).toBe(1);
    expect(result.transitions?.filter((transition) =>
      transition.kind === "mark-acquired" && transition.markId === MARK_ID.苦痛刻印
    )).toEqual([{
      kind: "mark-acquired",
      charaNum: 1,
      markId: MARK_ID.苦痛刻印,
      level: 3,
    }]);
    expect(result.events.filter((event) =>
      event.kind === "NARRATION" && event.text.includes("苦痛刻印")
    )).toHaveLength(1);
    expect(result.events.some((event) =>
      event.kind === "NARRATION" && event.text.includes("苦痛刻印LV3")
    )).toBe(true);

    const loaded = migrateGameState(
      JSON.parse(JSON.stringify(result.state)),
      stateWithTarget(),
    ).state;
    const loadedResult = applySourceCheck(loaded, 1, {});
    expect(loaded.charas[1]!.state.MARK[MARK_ID.苦痛刻印]).toBe(3);
    expect(loaded.charas[1]!.state.EXP[EXP_ID.異常経験]).toBe(1);
    expect(loadedResult.transitions).not.toContainEqual(expect.objectContaining({
      kind: "mark-acquired",
      markId: MARK_ID.苦痛刻印,
    }));
  });

  it.each([
    [true, 1200, 2], [false, 1200, 1], [false, 1500, 2],
  ] as const)("honors emotional-lack suppression and the prior CUP reduction (AI=%s, raw=%i)", (ai, raw, mark) => {
    const state = stateWithTarget();
    const target = state.charas[1]!;
    if (ai) state.aiPresentationActive = true;
    // SOURCE_EXTRA:226–236 applies 80% before MARK_GOT_CHECK, so
    // 1,200 becomes 960 offline. The suppression still applies at level 2.
    target.state.CUP[PALAM_ID.反感] = raw;
    target.state.ABL[ABL_ID.従順] = 3;
    target.state.ABL[ABL_ID.親密] = 4;
    target.state.TALENT[TALENT_ID.感情缺乏] = 1;

    applySourceCheck(state, 1, {});

    expect(target.state.MARK[MARK_ID.反発刻印]).toBe(mark);
    expect(target.state.ABL[ABL_ID.従順]).toBe(3);
    expect(target.state.ABL[ABL_ID.親密]).toBe(4);
    expect(getTflag(state, TFLAG_ID.反発刻印取得)).toBe(mark);
    expect(getTflag(state, TFLAG_ID.刻印従順変化) ?? 0).toBe(0);
  });
});
