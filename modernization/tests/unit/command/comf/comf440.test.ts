/**
 * Phase 7.5 — COMF440 待つ. Trivial-wait test.
 *
 * Pins the whole command: DOWNBASE 気力 = 50 + TIME += 20, nothing else.
 * ERB: `ERB/コマンド関連/COMF/日常系/COMF440 待つ.ERB`.
 */
import { describe, it, expect } from "vitest";
import { comf440Def, comf440HandlerEntry } from "../../../../runtime/command/comf/defs/comf440.js";
import { BASE_ID, CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";
import type { GameState } from "../../../../runtime/state/index.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

describe("COMF440 待つ — ComfDef params", () => {
  it("master-centric, TIME 20, 気力-50 downbase, no SOURCE", () => {
    expect(comf440Def.commandNo).toBe(440);
    expect(comf440Def.requiresTarget).toBe(false);
    expect(comf440Def.gate).toEqual({ notWhileMasterHMode: true, requiresWaitSpot: true });
    expect(comf440Def.timeCost).toBe(20);
    expect(comf440Def.downbase).toEqual({ [BASE_ID.気力]: 50 });
    expect(comf440Def.buildSources(makeComfCtx({}))).toEqual({});
  });
});

describe("COMF440 待つ — execCheck location gate", () => {
  function check(location: string, mutate?: (state: GameState) => void) {
    const state = buildEmptyGameState();
    state.master.location = location;
    mutate?.(state);
    return comf440HandlerEntry.execCheck?.({
      state,
      actor: 0,
      target: 0,
      commandNo: 440,
      rng: zeroRng,
      now: () => 0,
    });
  }

  it("allows built map entrances", () => {
    expect(check("神社:参道")?.ok).toBe(true);
    expect(check("神社")?.ok).toBe(true);
    expect(check("人間之里:人里的門")?.ok).toBe(true);
    expect(check("人間之里")?.ok).toBe(true);
  });

  it("hides in non-entrance rooms, including study-capable rooms", () => {
    expect(check("神社:居間")?.ok).toBe(false);
    expect(check("神社:厨房")?.ok).toBe(false);
    expect(check("人間之里:寺子屋")?.ok).toBe(false);
    expect(check("人間之里:中央広場")?.ok).toBe(false);
  });

  it("blocks while the master is in 诶嘿嘿 mode", () => {
    expect(check("神社:参道", (state) => {
      state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    })?.ok).toBe(false);
  });
});

describe("COMF440 待つ — handler (waiting alone)", () => {
  it("drains master 気力 by 50 and advances TIME by 20, one NARRATION", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 0;
    state.master.state.BASE = { [BASE_ID.気力]: 100 };
    const ctx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 440, rng: zeroRng, now: () => 0,
    };
    const result = comf440HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(20);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(50); // 100 - 50
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    // Input not mutated.
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(100);
  });

  it("no floor clamp — 気力 goes negative when below 50 (matches ERB DOWNBASE)", () => {
    const state = buildEmptyGameState();
    state.master.state.BASE = { [BASE_ID.気力]: 30 };
    const ctx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 440, rng: zeroRng, now: () => 0,
    };
    const result = comf440HandlerEntry.handler(ctx);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(-20); // 30 - 50, no clamp
  });
});
