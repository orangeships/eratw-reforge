/**
 * Phase 7 — `listen-complaints` handler (`COMF333 愚痴を聞く`) — mood C-tier.
 *
 * Pins the faithful CASE-0 core (COMF333 愚痴を聞く.ERB):
 *   1. execCheck: not time-stopped, 親密≥3, 心情<0, 诶嘿嘿=0, awake, 気力>0.
 *   2. L = 50 + 話術技能*5 + 親密*2 (−15 drunk); roll r=RAND:L →
 *      r<20 → 1, 20..50 → 2, else → 3; drunk → +3 (4/5/6 arms).
 *   3. settlement by TFLAG:193 (歓楽/情愛/反感 + 心情++ + clearAnger).
 *   4. TIME += 20.
 *
 * Expected numbers hand-computed from the ERB.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { listenComplaintsHandlerEntry } from "../../../../runtime/command/handlers/listen-complaints.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

/** Seed a bad-mood target (心情<0) with optional drunk state. */
function seedComplainer(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: { shinmitsu?: number; fury?: number; sake?: number; sakeMax?: number } = {},
) {
  state.master.state.BASE[BASE_ID.気力] = 1500;
  state.master.state.ABL[ABL_ID.話術技能] = 4;
  state.charas[1] = {
    charaNum: 1,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: { [CFLAG_ID.不機嫌]: 1, [CFLAG_ID.好感度]: 5000 },
      ABL: { [ABL_ID.親密]: opts.shinmitsu ?? 5 },
      TALENT: { [TALENT_ID.心情]: -1 },
      BASE: { [BASE_ID.憤怒]: opts.fury ?? 100, [BASE_ID.酒気]: opts.sake ?? 0 },
      MAXBASE: { [BASE_ID.酒気]: opts.sakeMax ?? 1000 },
    },
  };
}

function ctxWithRoll(
  state: ReturnType<typeof buildEmptyGameState>,
  roll: number,
): CommandContext {
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 333,
    rng: { next: () => 0, int: () => roll, pick: <T,>(a: readonly T[]) => a[0]! },
    now: () => 0,
  };
}

describe("command/handlers/listen-complaints (COMF333)", () => {
  it("registerDailyHandlers includes the 愚痴 handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(333)).toBe(true);
  });

  // -- execCheck --

  it("rejects 親密 < 3 (ERB 97)", () => {
    const state = buildEmptyGameState();
    seedComplainer(state, { shinmitsu: 2 });
    expect(listenComplaintsHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(false);
  });

  it("rejects 心情 ≥ 0 (ERB 103 — only vents in a bad mood)", () => {
    const state = buildEmptyGameState();
    seedComplainer(state);
    state.charas[1]!.state.TALENT[TALENT_ID.心情] = 0;
    expect(listenComplaintsHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(false);
  });

  it("rejects mid-H-scene (诶嘿嘿) (ERB 101)", () => {
    const state = buildEmptyGameState();
    seedComplainer(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(listenComplaintsHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(false);
  });

  it("accepts a 親密≥3, 心情<0, awake target", () => {
    const state = buildEmptyGameState();
    seedComplainer(state);
    expect(listenComplaintsHandlerEntry.execCheck!(ctxWithRoll(state, 0)).ok).toBe(true);
  });

  // -- outcome arms (sober: 話術=4, 親密=5 → L = 50+20+10 = 80) --

  it("TFLAG:193 = 1 (roll < 20): 反感 100, no mood change", () => {
    const state = buildEmptyGameState();
    seedComplainer(state, { fury: 100 });
    const res = listenComplaintsHandlerEntry.handler(ctxWithRoll(state, 10));
    // 反感 raises PALAM:反感; 憤怒 unchanged (no clearAnger on arm 1).
    expect(res.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(100);
    expect(res.state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(-1); // no ++
  });

  it("TFLAG:193 = 2 (20 ≤ roll ≤ 50): 心情++, 憤怒/=2, 不機嫌 cleared", () => {
    const state = buildEmptyGameState();
    seedComplainer(state, { fury: 100 });
    const res = listenComplaintsHandlerEntry.handler(ctxWithRoll(state, 30));
    expect(res.state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(0); // -1 + 1
    expect(res.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(50);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.不機嫌]).toBe(0);
  });

  it("TFLAG:193 = 3 (roll > 50): 情愛 200 + 歓楽 raises favor MORE than arm 1's 反感", () => {
    // arm 1 (反感 100) vs arm 3 (歓楽 650 + 情愛 200): arm 3 must end with a
    // strictly higher 好感度, proving the 情愛/歓楽 SOURCE actually settled.
    const base = () => {
      const s = buildEmptyGameState();
      seedComplainer(s, { fury: 100 });
      return s;
    };
    const arm1 = listenComplaintsHandlerEntry.handler(ctxWithRoll(base(), 10));
    const arm3 = listenComplaintsHandlerEntry.handler(ctxWithRoll(base(), 60));
    expect(arm3.state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(0);
    expect(arm3.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(50);
    const favor1 = arm1.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    const favor3 = arm3.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    expect(favor3).toBeGreaterThan(favor1);
  });

  it("drunk shifts into arm 6 (TFLAG:193 += 3): 心情 set to 1", () => {
    const state = buildEmptyGameState();
    // drunk: 酒気 600 > MAXBASE 1000 / 2 = 500 → drunk
    seedComplainer(state, { fury: 100, sake: 600, sakeMax: 1000 });
    // sober arm would be 3 (roll>50); +3 → arm 6.
    const res = listenComplaintsHandlerEntry.handler(ctxWithRoll(state, 60));
    expect(res.state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(1); // set to 1
    expect(res.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(50);
  });

  it("TIME += 20 (ERB 80)", () => {
    const state = buildEmptyGameState();
    seedComplainer(state);
    state.time.tickValue = 100;
    const res = listenComplaintsHandlerEntry.handler(ctxWithRoll(state, 30));
    expect(res.state.time.tickValue).toBe(120);
  });

  it("does not mutate input state", () => {
    const state = buildEmptyGameState();
    seedComplainer(state, { fury: 100 });
    listenComplaintsHandlerEntry.handler(ctxWithRoll(state, 30));
    expect(state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(100);
    expect(state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(-1);
  });
});
