import { describe, expect, it } from "vitest";
import { makeComfHandler } from "../../../../runtime/command/comf/make-comf-handler.js";
import type { ComfDef } from "../../../../runtime/command/comf/comf-def.js";
import type { DialogueRouter } from "../../../../runtime/kojo/types.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { getTflag } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

function def(): ComfDef {
  return {
    commandNo: 7779,
    label: "context test",
    timeCost: 0,
    maxRoll: 100,
    greatThreshold: 10,
    failThreshold: 90,
    buildSources: () => ({}),
    narration: () => "done",
  };
}

describe("makeComfHandler KOJO context", () => {
  it.each([
    [0, 1],
    [50, 0],
    [95, -1],
  ] as const)("exposes roll %i as TFLAG:193=%i", (roll, expected) => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    let observed: number | undefined;
    const router: DialogueRouter = {
      collect: () => [],
      collectDetailed: (_charaNum, _commandNo, resolvedState) => {
        observed = getTflag(resolvedState, 193);
        return {
          status: "resolved",
          lines: [],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      },
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
    };

    makeComfHandler(def()).handler({
      state,
      actor: 0,
      target: 1,
      commandNo: 7779,
      rng: {
        next: () => 0,
        int: () => roll,
        pick: <T,>(items: readonly T[]) => items[0]!,
      },
      now: () => 0,
      dialogueRouter: router,
    });

    expect(observed).toBe(expected);
    expect(getTflag(state, 193)).toBe(0);
  });
});
