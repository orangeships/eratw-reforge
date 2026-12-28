import { describe, expect, it } from "vitest";
import { collectCommandKojo } from "../../../runtime/command/command-kojo.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

describe("command Kojo during time-stop", () => {
  it("does not let a frozen target speak through the generic command fallback", () => {
    const state = buildEmptyGameState();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.charas[1] = {
      charaNum: 1,
      location: state.master.location,
      state: emptyCharaSlotState(),
    };
    const result = collectCommandKojo({
      state,
      actor: 0,
      target: 1,
      commandNo: 304,
      rng: { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! },
      now: () => 0,
      dialogueRouter: {
        collect: () => [{ text: "frozen target should not speak", form: "PRINTFORMW" }],
      },
    });

    expect(result.events).toEqual([]);
    expect(result.effects).toEqual([]);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] ?? 0).toBe(0);
  });
});
