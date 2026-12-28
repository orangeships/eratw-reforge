import { describe, expect, it } from "vitest";
import { createGameStateKojoHostRegistry } from "../../../runtime/kojo/host-registry.js";
import { resolveKojoNode } from "../../../runtime/kojo/static-router.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { beginKojoExecutionFrame } from "../../../runtime/state/tflag.js";
import type { Rng } from "../../../runtime/command/types.js";

const rng: Rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "神社:居間", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("KojoHostRegistry", () => {
  it("distinguishes a value, legal empty state, missing context, and unsupported CSTR", () => {
    const registry = createGameStateKojoHostRegistry({
      state: state(),
      resolveCstr: (_subject, key) => key === "value" ? "recorded" : key === "blank" ? "" : undefined,
    });

    expect(registry.readCstr({ subject: 1, key: "value" })).toEqual({ status: "supported", value: "recorded" });
    expect(registry.readCstr({ subject: 1, key: "blank" })).toEqual({ status: "empty", value: "" });
    expect(registry.readCstr({ subject: 2, key: "value" })).toEqual(expect.objectContaining({ status: "missing-context" }));
    expect(registry.readCstr({ subject: 1, key: "unknown" })).toEqual(expect.objectContaining({ status: "unsupported" }));
  });

  it("keeps string-valued child arrays explicit until a state owner exists", () => {
    const registry = createGameStateKojoHostRegistry({ state: state() });
    expect(registry.readStringArray?.({ name: "CHILD_ACT", indices: [36, 1] }))
      .toEqual({ status: "unsupported", detail: "CHILD_ACT:36:1" });
  });

  it("keeps a KojoNode route closed when its typed host read is unsupported", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: {
          kind: "compare" as const,
          left: {
            kind: "string_count" as const,
            source: { kind: "cstr" as const, subject: { kind: "number" as const, value: 1 }, key: "history" },
            pattern: { kind: "string" as const, value: "x" },
          },
          op: ">" as const,
          right: { kind: "number" as const, value: 0 },
        },
        body: { type: "lines" as const, lines: [{ text: "must-not-display", form: "PRINTFORML" as const, line: 1 }] },
      }],
    };
    const lines = resolveKojoNode(node, 1, state(), rng, [], {
      hostRegistry: createGameStateKojoHostRegistry({ state: state(), resolveCstr: () => undefined }),
    });
    expect(lines).toEqual([]);
  });

  it("derives Suika's vibrator history only inside the source COM44 frame", () => {
    const current = state();
    current.charas[10] = { charaNum: 10, location: "shrine", state: emptyCharaSlotState() };
    const outside = createGameStateKojoHostRegistry({ state: current, resolveCstr: () => undefined });
    expect(outside.readCstr({ subject: 10, key: "処女喪失履歴" }))
      .toEqual(expect.objectContaining({ status: "unsupported" }));

    beginKojoExecutionFrame(current, 0, 10, 44);
    const inside = createGameStateKojoHostRegistry({ state: current, resolveCstr: () => undefined });
    expect(inside.readCstr({ subject: 10, key: "処女喪失履歴" }))
      .toEqual({ status: "supported", value: "振动棒" });
    expect(inside.readCstr({ subject: 10, key: "尻穴処女喪失履歴" }))
      .toEqual(expect.objectContaining({ status: "unsupported" }));
  });
});
