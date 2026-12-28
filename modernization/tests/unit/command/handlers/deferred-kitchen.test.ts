import { describe, expect, it } from "vitest";
import { comf425HandlerEntry } from "../../../../runtime/command/handlers/deferred-kitchen.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { BASE_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { beginTurnContext, getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(values: readonly T[]) => values[0]! };

function state() {
  const value = buildEmptyGameState();
  value.master.location = "神社:厨房";
  value.master.state.BASE[BASE_ID.気力] = 100;
  value.master.state.BASE[BASE_ID.TSP] = 100;
  value.time.tickValue = 480;
  return value;
}

function ctx(
  value: ReturnType<typeof state>,
  answer?: ReturnType<typeof pickOneAnswer>,
  target = 0,
): CommandContext {
  return { state: value, actor: 0, target, commandNo: 425, rng, now: () => 0, promptAnswer: answer };
}

describe("COM425 下药", () => {
  it("stays hidden without a supported drug item", () => {
    const value = state();
    expect(comf425HandlerEntry.execCheck!(ctx(value)).ok).toBe(false);
    expect(comf425HandlerEntry.prompt!(ctx(value))).toBeNull();
  });

  it("offers all held supported additives", () => {
    const value = state();
    value.items = { 41: 1, 42: 2, 47: 1, 250: 1, 252: 1 };
    const prompt = comf425HandlerEntry.prompt!(ctx(value));
    expect(prompt?.options.map((option) => option.id)).toEqual([41, 42, 47, 250, 252]);
  });

  it("consumes the selected item, stores the cross-command choice, and advances ten minutes", () => {
    const value = state();
    value.items = { 41: 2 };
    const result = comf425HandlerEntry.handler(ctx(value, pickOneAnswer(41)));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[41]).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.下药选择)).toBe(41);
    expect(result.state.time.tickValue).toBe(490);
    expect(getTflag(beginTurnContext(result.state, 331), TFLAG_ID.下药选择)).toBe(41);
  });

  it("costs TSP instead of time during time-stop", () => {
    const value = state();
    value.items = { 252: 1 };
    value.flagStore[FLAG_ID.時間停止] = 1;
    const result = comf425HandlerEntry.handler(ctx(value, pickOneAnswer(252)));
    expect(result.state.time.tickValue).toBe(480);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(70);
    expect(getTflag(result.state, TFLAG_ID.下药选择)).toBe(252);
  });

  it("does not consume anything when the picker is cancelled", () => {
    const value = state();
    value.items = { 41: 1 };
    const result = comf425HandlerEntry.handler(ctx(value));
    expect(result.outcome).toBe("noop");
    expect(result.state.items?.[41]).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.下药选择)).toBe(0);
    expect(result.state.time.tickValue).toBe(480);
  });
});
