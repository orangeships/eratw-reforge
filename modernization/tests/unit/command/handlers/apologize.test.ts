/**
 * Phase 7 — `apologize` handler (`COMF303 謝る`) — mood/anger C-tier.
 *
 * Pins the faithful CASE-0 core (COMF303 謝る.ERB):
 *   1. execCheck: target present + angry (勃然大怒) + awake + master 気力>0
 *      + not time-stopped.
 *   2. roll: L1 = 話術技能*2 + 親密; roll<L1 → 大成功, <L1+30 → 成功, else 失敗.
 *   3. DOWNBASE master 体力50/気力200; SOURCE:征服 bracket.
 *   4. 成功 → 憤怒/=2 + flags clear; 大成功 → 憤怒=0; 失敗 → no change.
 *   5. TIME += 90/60/45 by 従順.
 *
 * Roll values are injected via `rng.int` so each outcome tier is exercised
 * deterministically. Expected numbers are hand-computed from the ERB.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { apologizeHandlerEntry } from "../../../../runtime/command/handlers/apologize.js";
import { ABL_ID, BASE_ID, CFLAG_ID, MARK_ID } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";

/** Seed an angry target chara 1 with the given ABL/anger state. */
function seedAngryTarget(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: { juujun?: number; shinmitsu?: number; fury?: number } = {},
) {
  state.master.state.BASE[BASE_ID.気力] = 1500;
  state.master.state.ABL[ABL_ID.話術技能] = 5;
  state.charas[1] = {
    charaNum: 1,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        [CFLAG_ID.勃然大怒]: 1,
        [CFLAG_ID.不機嫌]: 1,
        [CFLAG_ID.好感度]: 5000,
      },
      ABL: {
        [ABL_ID.親密]: opts.shinmitsu ?? 5,
        [ABL_ID.従順]: opts.juujun ?? 5,
      },
      BASE: { [BASE_ID.憤怒]: opts.fury ?? 100 },
    },
  };
}

/** A ctx whose RAND:100 returns `roll`. */
function ctxWithRoll(
  state: ReturnType<typeof buildEmptyGameState>,
  roll: number,
): CommandContext {
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 303,
    rng: { next: () => 0, int: () => roll, pick: <T,>(a: readonly T[]) => a[0]! },
    now: () => 0,
  };
}

describe("command/handlers/apologize (COMF303)", () => {
  it("registerDailyHandlers includes the 謝る handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(303)).toBe(true);
  });

  // -- execCheck --

  it("execCheck rejects a non-angry target", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 0;
    const r = apologizeHandlerEntry.execCheck!(ctxWithRoll(state, 0));
    expect(r.ok).toBe(false);
  });

  it("execCheck rejects a sleeping target", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(apologizeHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(false);
  });

  it("execCheck rejects master 気力 ≤ 0", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(apologizeHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(false);
  });

  it("execCheck accepts an angry, awake target with 気力", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    expect(apologizeHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(true);
  });

  it("a 点心盒 makes level-one rebellion eligible for apology and is consumed only on success", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    state.items = { 95: 1 };
    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.勃然大怒] = 0;
    target.state.MARK[MARK_ID.反発刻印] = 1;
    expect(apologizeHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(true);
    const failed = apologizeHandlerEntry.handler(ctxWithRoll(state, 99)).state;
    expect(failed.items?.[95]).toBe(1);
    expect(failed.charas[1]!.state.MARK[MARK_ID.反発刻印]).toBe(1);
    expect(getTflag(failed, TFLAG_ID.SELECTCOM的分岐)).toBe(-2);
    const accepted = apologizeHandlerEntry.handler(ctxWithRoll(state, 0)).state;
    expect(accepted.items?.[95] ?? 0).toBe(0);
    expect(accepted.charas[1]!.state.MARK[MARK_ID.反発刻印]).toBe(0);
    expect(getTflag(accepted, TFLAG_ID.SELECTCOM的分岐)).toBe(2);
  });

  // -- outcome tiers (話術技能=5, 親密=5 → L1 = 5*2 + 5 = 15) --

  it("大成功 (roll < 15): 憤怒 = 0, both flags cleared", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state, { fury: 200 });
    const res = apologizeHandlerEntry.handler(ctxWithRoll(state, 0));
    expect(res.outcome).toBe("ok");
    expect(res.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.不機嫌]).toBe(0);
  });

  it("成功 (15 ≤ roll < 45): 憤怒 /= 2, flags cleared", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state, { fury: 200 });
    const res = apologizeHandlerEntry.handler(ctxWithRoll(state, 30));
    expect(res.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(100); // 200/2
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(0);
  });

  it("失敗 (roll ≥ 45): 憤怒 unchanged, still angry", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state, { fury: 200 });
    const res = apologizeHandlerEntry.handler(ctxWithRoll(state, 99));
    expect(res.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(200);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
  });

  it("writes the outcome before collecting the character apology line", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    const ctx = {
      ...ctxWithRoll(state, 99),
      dialogueRouter: {
        collect: (_target: number, _command: number, dialogueState: typeof state) => [
          {
            text: getTflag(dialogueState, TFLAG_ID.SELECTCOM的分岐) === -1
              ? "没有原谅。"
              : "原谅了。",
            form: "PRINTFORMW" as const,
            line: 1,
          },
        ],
      },
    };
    const res = apologizeHandlerEntry.handler(ctx);
    expect(res.events).toContainEqual(expect.objectContaining({
      kind: "DIALOGUE_LINE",
      text: "没有原谅。",
    }));
  });

  it("DOWNBASE master 体力 -50 / 気力 -200 (ERB 56-57)", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state);
    state.master.state.BASE[BASE_ID.体力] = 1000;
    const res = apologizeHandlerEntry.handler(ctxWithRoll(state, 0));
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(950);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1300); // 1500-200
  });

  it("TIME += 90 when 従順 ≤ 5 (ERB 119-122)", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state, { juujun: 5 });
    state.time.tickValue = 100;
    const res = apologizeHandlerEntry.handler(ctxWithRoll(state, 0));
    expect(res.state.time.tickValue).toBe(190);
  });

  it("TIME += 45 when 従順 > 10 (ERB 125-127)", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state, { juujun: 12 });
    state.time.tickValue = 100;
    const res = apologizeHandlerEntry.handler(ctxWithRoll(state, 0));
    expect(res.state.time.tickValue).toBe(145);
  });

  it("does not mutate the input state", () => {
    const state = buildEmptyGameState();
    seedAngryTarget(state, { fury: 200 });
    apologizeHandlerEntry.handler(ctxWithRoll(state, 0));
    expect(state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(200);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(1);
  });
});
