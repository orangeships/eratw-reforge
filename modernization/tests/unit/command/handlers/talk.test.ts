/**
 * Phase 5D — `talk` handler (`COMF300 会話`) settlement tests.
 *
 * Canonical clean target (chara 1, all ABL/TALENT/CFLAG = 0, master
 * 話術技能 = 0, normal-success roll), routed **through `resolveCommand`
 * with a real `target`** (the 5D schema field — no fabricated ctx).
 *
 * Hand-traced expected diff (see source-check.ts for the converter math):
 *   - time.tickValue        0 → 10
 *   - master.EXP[71] 会話経験  +1
 *   - chara1.TCVAR[301] 会話累計 +65   (300 / LOCAL=4, elapsed 10)
 *   - chara1.PALAM[20] 好意    +34   (歓楽 20 + 受動 14)
 *   - chara1.PALAM[21] 優越    +14
 *   - chara1.PALAM[14] 恥情    +1
 *   - chara1.PALAM[10] 恭順    +3
 *   - master.PALAM[11] 欲情    +2
 *   - chara1.CFLAG[2] 好感度   +4    (FAVOR_CALC LOCAL=48 → /10)
 *   - CUP/CDOWN cleared (settlement-transient)
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type ResolverDeps,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { BASE_ID, MARK_ID } from "../../../../runtime/state/settlement.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

/** Deterministic RNG: roll = 50 → normal-success arm (5 <= 50 < 90). */
const normalRng: Rng = {
  next: () => 0,
  int: () => 50,
  pick: <T>(a: readonly T[]) => a[0]!,
};

function stateWithTarget1() {
  const state = buildEmptyGameState();
  state.time.tickValue = 0;
  state.charas[1] = {
    charaNum: 1,
    location: "0",
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("command/handlers/talk (COMF300)", () => {
  it("canonical clean target via resolveCommand(target=1)", () => {
    const state = stateWithTarget1();
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, rng: normalRng, now: () => 1700000000000 };

    // An alert target pays 気力 before SOURCE. At zero, exhaustion halves positive CUP.
    state.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      state,
      deps,
    );

    expect(result.outcome).toBe("ok");
    const s = result.state;
    // COMF300-level writes
    expect(s.time.tickValue).toBe(10);
    expect(s.master.state.EXP[71]).toBe(1);
    expect(s.charas[1]?.state.TCVAR[301]).toBe(65);
    expect(s.charas[1]?.state.BASE[BASE_ID.気力]).toBe(480);
    // PALAM (via SOURCE_CHECK)
    expect(s.charas[1]?.state.PALAM[20]).toBe(34); // 好意
    expect(s.charas[1]?.state.PALAM[21]).toBe(14); // 優越
    expect(s.charas[1]?.state.PALAM[14]).toBe(1); //  恥情
    expect(s.charas[1]?.state.PALAM[10]).toBe(3); //  恭順
    expect(s.master.state.PALAM[11]).toBe(2); //       欲情 (PLAYER)
    // 好感度 (FAVOR_CALC)
    expect(s.charas[1]?.state.CFLAG[2]).toBe(4);
    // CUP/CDOWN are settlement-transient — zeroed after apply
    expect(s.charas[1]?.state.CUP).toEqual({});
    expect(s.charas[1]?.state.CDOWN).toEqual({});
    expect(s.master.state.CUP).toEqual({});

    // a NARRATION event with stable timestamp
    expect(result.events[0]?.kind).toBe("NARRATION");
    expect(result.events[0]?.timestamp).toBe(1700000000000);
  });

  it("does not mutate the input state", () => {
    const state = stateWithTarget1();
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, {
      catalog: cat,
      rng: normalRng,
      now: () => 0,
    });
    expect(state.time.tickValue).toBe(0);
    expect(state.master.state.EXP[71]).toBeUndefined();
    expect(state.charas[1]?.state.PALAM[20]).toBeUndefined();
    expect(state.charas[1]?.state.CFLAG[2]).toBeUndefined();
  });

  it("blocks when there is no target (resolver defaults target→actor=0)", () => {
    const state = stateWithTarget1();
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    // No target arg → resolver sets target = actor = 0 (the MASTER).
    const result = resolveCommand(mockIssueCommandIntent(0, 300), state, {
      catalog: cat,
      rng: normalRng,
      now: () => 0,
    });
    expect(result.outcome).toBe("blocked");
    expect(result.failReason?.kind).toBe("precondition");
    expect(state.charas[1]?.state.CFLAG[2]).toBeUndefined();
  });

  it("is registered (300)", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(300)).toBe(true);
  });

  it("反発刻印3级时按原版提前结束，不进入普通会话结算", () => {
    const state = stateWithTarget1();
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 3;
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);

    const result = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, {
      catalog: cat,
      rng: normalRng,
      now: () => 0,
    });

    expect(result.outcome).toBe("noop");
    expect(result.state.time.tickValue).toBe(0);
    expect(result.state.master.state.EXP[71]).toBeUndefined();
    expect(result.events[0]?.kind).toBe("NARRATION");
    expect("text" in result.events[0]! && result.events[0].text).toContain("似乎不想理睬");
  });
});
