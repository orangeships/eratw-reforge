import { describe, expect, it } from "vitest";
import { compileGate, mergedGateFor } from "../../../../runtime/command/comf/compile-gate.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

describe("semantic COM_ABLE expressions", () => {
  it("preserves command 308 sleep/prank/co-sleep polarity", () => {
    const execCheck = compileGate(mergedGateFor(308), true, "poke");
    expect(execCheck).toBeDefined();
    const state = buildEmptyGameState();
    state.master.state.BASE[1] = 100;
    state.charas[1] = {
      charaNum: 1,
      location: state.master.location,
      state: emptyCharaSlotState(),
    };
    const context = {
      state,
      actor: 0,
      target: 1,
      commandNo: 308,
      now: () => 0,
      rng: {
        next: () => 0,
        int: () => 0,
        pick: <T>(values: readonly T[]) => values[0]!,
      },
    };

    expect(execCheck!(context).ok).toBe(false);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(execCheck!(context).ok).toBe(false);
    state.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    expect(execCheck!(context).ok).toBe(true);

    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(execCheck!(context).ok).toBe(true);

    state.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧] = 2;
    expect(execCheck!(context).ok).toBe(false);
  });
});
