import { describe, expect, it } from "vitest";
import {
  listNewGameKojoUpdates,
  resolveNewGameKojoUpdate,
} from "../../../runtime/kojo/new-game-update.js";
import type {
  DialogueRouter,
  InteractiveKojoResolution,
} from "../../../runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:自室", state: emptyCharaSlotState() },
    charas: {
      2: { charaNum: 2, callName: "露米娅", location: "神社:居間", state: emptyCharaSlotState() },
      1: { charaNum: 1, callName: "灵梦", location: "神社:居間", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function resolution(
  patch: Partial<InteractiveKojoResolution>,
): InteractiveKojoResolution {
  return {
    status: "resolved",
    lines: [{ form: "PRINTW", line: 1, text: "角色调整" }],
    pending: null,
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
    ...patch,
  };
}

describe("new-game character UPDATE_K transaction", () => {
  it("preserves the receiver for stateful DialogueRouter adapters", () => {
    const source = state();
    const router = {
      marker: "bound",
      resolveUpdateKojoInteractive(this: { marker: string }) {
        expect(this.marker).toBe("bound");
        return resolution({ status: "resolved" });
      },
    } as unknown as DialogueRouter;

    expect(resolveNewGameKojoUpdate(source, router, 1).status).toBe("no-change");
  });

  it("lists active authored updates in character order", () => {
    const source = state();
    const router = {
      hasUpdateKojo: (charaNum: number) => charaNum === 1,
    } as DialogueRouter;
    expect(listNewGameKojoUpdates(source, router)).toEqual([
      { charaNum: 1, callName: "灵梦" },
    ]);
  });

  it("keeps effects staged while pending, then commits the complete replay", () => {
    const source = state();
    const router = {
      resolveUpdateKojoInteractive: (
        _charaNum: number,
        _state: Readonly<GameState>,
        _rng: unknown,
        choices: readonly number[],
      ) => choices.length === 0
        ? resolution({
            pending: { line: 2, options: [{ label: "采用" }] },
            effects: [{
              kind: "set",
              target: { ns: "FLAG", scope: "GLOBAL", id: 777 },
              value: 1,
              line: 1,
            }],
          })
        : resolution({
            effects: [{
              kind: "set",
              target: { ns: "FLAG", scope: "GLOBAL", id: 777 },
              value: 1,
              line: 1,
            }],
          }),
    } as DialogueRouter;

    const paused = resolveNewGameKojoUpdate(source, router, 1, []);
    expect(paused.status).toBe("pending");
    expect(paused.state).toBe(source);
    expect(source.flagStore[777]).toBeUndefined();

    const committed = resolveNewGameKojoUpdate(source, router, 1, [0]);
    expect(committed.status).toBe("applied");
    expect(committed.state).not.toBe(source);
    expect(committed.state.flagStore[777]).toBe(1);
    expect(source.flagStore[777]).toBeUndefined();
  });

  it("fails closed for partial routes even when they staged effects", () => {
    const source = state();
    const router = {
      resolveUpdateKojoInteractive: () => resolution({
        status: "partial",
        unsupportedEffects: ["CUSTOM_EFFECT"],
        effects: [{
          kind: "set",
          target: { ns: "FLAG", scope: "GLOBAL", id: 777 },
          value: 1,
          line: 1,
        }],
      }),
    } as DialogueRouter;

    const result = resolveNewGameKojoUpdate(source, router, 1);
    expect(result.status).toBe("unsupported");
    expect(result.state).toBe(source);
    expect(source.flagStore[777]).toBeUndefined();
  });
});
