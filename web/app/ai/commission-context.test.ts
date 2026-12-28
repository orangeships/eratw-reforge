// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import { buildAiKojoCompletion } from "./context.js";
import { commissionContext } from "./commission-context.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { pickOneAnswer } from "../../../modernization/runtime/command/prompt.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { addItem } from "../../../modernization/runtime/state/items.js";
import {
  acceptCommission, describeCommission, setNewCommission, setCommissionProgress,
  COMMISSION_PROGRESS as P, COMMISSION_DEFS,
} from "../../../modernization/runtime/state/commission.js";
import { comf366HandlerEntry, comf367HandlerEntry } from "../../../modernization/runtime/command/handlers/commission.js";

function offered(localId = 8) {
  const state = buildInitialState(1);
  state.charas[1]!.location = state.master.location;
  state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
  state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
  const def = COMMISSION_DEFS.find(e => e.localId === localId && e.kind === "common")!;
  setNewCommission(state, 1, def, P.Offered);
  return state;
}

function active(localId = 8) {
  const state = offered(localId);
  return { state, slot: acceptCommission(state, 1)! };
}

function run(state: ReturnType<typeof buildInitialState>, commandNo = 366) {
  const entry = commandNo === 366 ? comf366HandlerEntry : comf367HandlerEntry;
  const settled = entry.handler({ actor: 0, target: 1, commandNo, state, rng: createRng(111), now: () => 1 });
  expect(settled.outcome).toBe("ok");
  const req = buildAiKojoCompletion({
    historyEntryId: "report", requestId: "report-current", target: 1, commandNo,
    beforeState: state, afterState: settled.state, events: settled.events,
    settings: DEFAULT_AI_SETTINGS, routeStatus: "not-authored",
  });
  return JSON.parse(req.user.slice(req.user.indexOf("{"))).runtime;
}

describe("commission context at the L1 request boundary", () => {
  it.each([
    ["accept", "接受委托"], ["decline", "拒绝委托"], ["confirm", "确认委托"], ["abandon", "放弃委托"],
  ])("distinguishes %s from a report", (answer, phase) => {
    const state = answer === "accept" || answer === "decline" ? offered() : active().state;
    const settled = comf366HandlerEntry.handler({
      state, target: 1, actor: 0, commandNo: 366, rng: createRng(111), now: () => 1,
      promptAnswer: pickOneAnswer(answer),
    });
    expect(settled.outcome).not.toBe("blocked");
    const context = commissionContext(state, settled.state, 366, 1, settled.events);
    expect(context).toMatchObject({ phase, details: describeCommission(answer === "accept" ? settled.state : state, 1) });
    expect(context).not.toHaveProperty("actual_rewards");
  });

  it("does not reveal the client's terms to a separate delivery recipient", () => {
    const state = buildInitialState(1);
    state.time.hourOfDay = 9;
    state.master.location = state.charas[58]!.location;
    const def = COMMISSION_DEFS.find(d => d.clientId === 15 && d.localId === 101)!;
    setNewCommission(state, 15, def, P.Offered);
    acceptCommission(state, 15);
    const delivered = comf367HandlerEntry.handler({
      state, actor: 0, target: 58, commandNo: 367, rng: createRng(111), now: () => 1,
    });
    expect(commissionContext(state, delivered.state, 367, 58, delivered.events))
      .toEqual({ phase: "执行委托", result: "成功" });
  });

  it.each([
    [P.Completed, "成功"], [P.Failed, "失败"], [P.Expired, "委托逾期"], [P.MissedReport, "错过报告期限"],
  ] as const)("projects the original visible details and actual outcome for %i", (status, result) => {
    const { state, slot } = active();
    setCommissionProgress(state, 1, status, slot.iraiId);
    const details = describeCommission(state, 1);
    const runtime = run(state);
    expect(runtime.command.label).toBe("委托报告");
    expect(runtime.commission).toMatchObject({ phase: "委托报告", result, details });
    if (status === P.Completed) expect(runtime.commission.actual_rewards).toHaveLength(4);
    else expect(runtime.commission.actual_rewards).toEqual([]);
  });

  it("recognizes immediate delivery and settlement", () => {
    const { state, slot } = active(14);
    slot.itemId = 610;
    addItem(state, 610, 5);
    const details = describeCommission(state, 1);
    const runtime = run(state, 367);
    expect(runtime.commission).toMatchObject({ phase: "执行并报告", result: "成功", details });
    expect(runtime.commission.actual_rewards.length).toBeGreaterThan(0);
  });

  it("does not leak a request into chat or an unrelated client's report", () => {
    const { state } = active();
    expect(commissionContext(state, state, 300, 1, [])).toBeUndefined();
    expect(commissionContext(state, state, 366, 2, [])).toBeUndefined();
  });
});
