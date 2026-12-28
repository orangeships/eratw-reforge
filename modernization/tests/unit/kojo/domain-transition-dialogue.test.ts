import { describe, expect, it } from "vitest";
import { resolveDomainTransitionDialogue } from "../../../runtime/kojo/domain-transition-dialogue.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import { TALENT_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const router: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
  resolveMarkKojoDetailed: (_charaNum, level) => ({
    status: "resolved",
    lines: [
      {
        text: `反発刻印LV${level}`,
        form: "PRINTFORMW",
        line: 1,
      },
    ],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  }),
};

describe("domain transition dialogue", () => {
  it("maps rebellion mark acquisition to MARKCNG dialogue", () => {
    const state = buildEmptyGameState();
    const result = resolveDomainTransitionDialogue(
      state,
      { kind: "rebellion-mark-acquired", charaNum: 1, level: 2 },
      {
        router,
        rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
        now: () => 7,
      },
    );

    expect(result.events).toEqual([
      {
        kind: "DIALOGUE_LINE",
        timestamp: 7,
        charaNum: 1,
        text: "反発刻印LV2",
        form: "PRINTFORMW",
      },
    ]);
  });

  it("falls back to the shared MARK description without committing unsupported effects", () => {
    const state = buildEmptyGameState();
    const unsupported: DialogueRouter = {
      ...router,
      resolveMarkKojoDetailed: () => ({
        status: "unsupported",
        lines: [],
        effects: [],
        unsupportedPredicates: ["UNKNOWN()"],
        unsupportedEffects: [],
        diagnostics: [
          {
            code: "unsupported-predicate",
            detail: "UNKNOWN()",
          },
        ],
      }),
    };
    const result = resolveDomainTransitionDialogue(
      state,
      { kind: "rebellion-mark-acquired", charaNum: 1, level: 1 },
      {
        router: unsupported,
        rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
        now: () => 7,
      },
    );
    expect(result.state).toBe(state);
    expect(result.events).toEqual([
      {
        kind: "NARRATION",
        timestamp: 7,
        text: "角色1获得了反感刻印LV1。",
      },
    ]);
  });

  it("emits a deterministic narration when anger is entered", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      callName: "影狼",
      location: "神社:境内",
      state: structuredClone(state.master.state),
    };
    const result = resolveDomainTransitionDialogue(
      state,
      { kind: "anger-entered", charaNum: 1 },
      {
        router,
        rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
        now: () => 9,
      },
    );
    expect(result.events).toEqual([
      {
        kind: "NARRATION",
        timestamp: 9,
        text: "影狼被彻底激怒了。",
      },
    ]);
  });

  it("routes non-rebellion marks and uses their original shared label", () => {
    const state = buildEmptyGameState();
    let observedMarkId: number | undefined;
    const missingPersonal: DialogueRouter = {
      ...router,
      resolveMarkKojoDetailed: (_charaNum, _level, _state, _rng, markId) => {
        observedMarkId = markId;
        return {
          status: "not-authored",
          lines: [],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      },
    };
    const result = resolveDomainTransitionDialogue(
      state,
      { kind: "mark-acquired", charaNum: 1, markId: 1, level: 2 },
      {
        router: missingPersonal,
        rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
        now: () => 11,
      },
    );

    expect(observedMarkId).toBe(1);
    expect(result.events).toEqual([
      {
        kind: "NARRATION",
        timestamp: 11,
        text: "角色1获得了快乐刻印LV2。",
      },
    ]);
  });

  it("narrates a curated relationship TALENT gain", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      callName: "魔理沙",
      location: "神社:境内",
      state: structuredClone(state.master.state),
    };
    const result = resolveDomainTransitionDialogue(
      state,
      { kind: "talent-acquired", charaNum: 1, talentId: TALENT_ID.恋慕 },
      {
        router,
        rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
        now: () => 13,
      },
    );
    expect(result.events).toEqual([
      {
        kind: "NARRATION",
        timestamp: 13,
        text: "魔理沙对主角萌生了恋慕之情……",
      },
    ]);
  });

  it("stays silent for non-listed TALENT gains", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      callName: "魔理沙",
      location: "神社:境内",
      state: structuredClone(state.master.state),
    };
    const result = resolveDomainTransitionDialogue(
      state,
      { kind: "talent-acquired", charaNum: 1, talentId: TALENT_ID.処女 },
      {
        router,
        rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
        now: () => 14,
      },
    );
    expect(result.events).toEqual([]);
  });
});
