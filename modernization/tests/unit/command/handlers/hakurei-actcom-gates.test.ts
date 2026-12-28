import { describe, expect, it } from "vitest";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { chickenCoop499HandlerEntry } from "../../../../runtime/command/handlers/chicken-coop-499.js";
import { stallHandlerEntry } from "../../../../runtime/command/handlers/stall.js";
import { BASE_ID, CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! };

function ctx(commandNo: number, location: string): CommandContext {
  const state = buildEmptyGameState();
  state.master.location = location;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  return { state, actor: 0, target: 0, commandNo, rng, now: () => 0 };
}

describe("Hakurei ACTCOM daily gates", () => {
  it("shows 447 at the shrine boundary without a Reimu intimacy threshold", () => {
    expect(stallHandlerEntry.execCheck!(ctx(447, "神社:境内")).ok).toBe(true);
  });

  it("shows 499 only at a garden location with willpower", () => {
    expect(chickenCoop499HandlerEntry.execCheck!(ctx(499, "神社:庭")).ok).toBe(true);
    expect(chickenCoop499HandlerEntry.execCheck!(ctx(499, "神社:境内")).ok).toBe(false);

    const exhausted = ctx(499, "神社:庭");
    exhausted.state.master.state.BASE[BASE_ID.気力] = 0;
    expect(chickenCoop499HandlerEntry.execCheck!(exhausted).ok).toBe(false);
  });

  it("leaves the chicken coop unchanged until the player selects an action", () => {
    const command = ctx(499, "神社:庭");
    const result = chickenCoop499HandlerEntry.handler(command);
    expect(result.outcome).toBe("noop");
    expect(result.state).not.toBe(command.state);
    expect(result.state.time.tickValue).toBe(command.state.time.tickValue);
  });

  it("hides 499 only for partner-led H mode", () => {
    const command = ctx(499, "神社:庭");
    command.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(chickenCoop499HandlerEntry.execCheck!(command).ok).toBe(false);
  });
});
