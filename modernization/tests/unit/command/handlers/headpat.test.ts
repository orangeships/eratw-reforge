/**
 * Phase 5E — `headpat` handler (`COMF309 頭を撫でる`) settlement tests.
 *
 * 2nd target-directed SOURCE_CHECK consumer. Canonical clean target
 * (chara 1, all ABL/TALENT/CFLAG = 0), normal-success roll, routed
 * through `resolveCommand` with a real target.
 *
 * Hand-traced (note the pre-scaler's REASON_CHECK boosts 情愛 330→442
 * and 欲情 50→67 even on a clean chara):
 *   - time 0 → 10; chara1.TCVAR[304] 摸頭時刻 = 10
 *   - chara1.PALAM[20] 好意  +220  (歓楽 150 + 受動 70)
 *   - chara1.PALAM[10] 恭順  +59   (情愛 44 + 受動 15)
 *   - chara1.PALAM[11] 欲情  +101  (情愛 88 + 欲情 13)
 *   - chara1.PALAM[30] 反感  +200
 *   - master.PALAM[11] 欲情  +15
 *   - chara1.CFLAG[2] 好感度  +0   (FAVOR LOCAL/10 = 6, minus the −6
 *                                   親密/好感 penalty bias → 0)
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
import { BASE_ID } from "../../../../runtime/state/settlement.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

/** roll = 50 on RAND:110 → normal success (9 < 50 < 90). */
const normalRng: Rng = {
  next: () => 0,
  int: () => 50,
  pick: <T>(a: readonly T[]) => a[0]!,
};

function stateWithTarget1() {
  const state = buildEmptyGameState();
  state.time.tickValue = 0;
  state.charas[1] = { charaNum: 1, location: "0", state: emptyCharaSlotState() };
  // COMF309's @COM_ABLE requires 亲热 >= 1, now DERIVED from the target's 態度
  // (INFO.ERB), not a stored master TCVAR. Seed 合意誤認 (TALENT 299): it floors
  // 態度 → 2 → 亲热 2 in `computeAttitude`, so the gate passes WITHOUT touching
  // any settlement input the trace below depends on (SOURCE build / favorBias
  // read 好感度/親密/欲望/従順, never 合意誤認 — it's only read by 押し倒す).
  state.charas[1]!.state.TALENT[299] = 1;
  return state;
}

describe("command/handlers/headpat (COMF309)", () => {
  it("canonical clean target via resolveCommand(target=1)", () => {
    const state = stateWithTarget1();
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, rng: normalRng, now: () => 1700000000000 };

    // An alert target pays 気力 before SOURCE. At zero, exhaustion halves positive CUP.
    state.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    const result = resolveCommand(
      mockIssueCommandIntent(0, 309, undefined, 1),
      state,
      deps,
    );

    expect(result.outcome).toBe("ok");
    const s = result.state;
    expect(s.time.tickValue).toBe(10);
    expect(s.charas[1]?.state.TCVAR[304]).toBe(10); // 摸頭時刻
    expect(s.charas[1]?.state.PALAM[20]).toBe(220); // 好意
    expect(s.charas[1]?.state.PALAM[10]).toBe(59); //  恭順
    expect(s.charas[1]?.state.PALAM[11]).toBe(101); // 欲情
    expect(s.charas[1]?.state.PALAM[30]).toBe(200); // 反感
    expect(s.master.state.PALAM[11]).toBe(15); //       欲情 (PLAYER)
    expect(s.charas[1]?.state.CFLAG[2]).toBe(0); //      好感度 (gain == penalty)
    expect(s.charas[1]?.state.CUP).toEqual({});
    expect(s.master.state.CUP).toEqual({});
  });

  it("does not mutate input state", () => {
    const state = stateWithTarget1();
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    resolveCommand(mockIssueCommandIntent(0, 309, undefined, 1), state, {
      catalog: cat,
      rng: normalRng,
      now: () => 0,
    });
    expect(state.time.tickValue).toBe(0);
    expect(state.charas[1]?.state.PALAM[20]).toBeUndefined();
    expect(state.charas[1]?.state.TCVAR[304]).toBeUndefined();
  });

  it("blocks with no target", () => {
    const state = stateWithTarget1();
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 309), state, {
      catalog: cat,
      rng: normalRng,
      now: () => 0,
    });
    expect(result.outcome).toBe("blocked");
  });

  it("is registered (309)", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(309)).toBe(true);
  });
});
