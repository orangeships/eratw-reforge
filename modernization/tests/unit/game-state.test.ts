import { describe, it, expect } from "vitest";
import {
  cloneGameState,
  diffGameState,
  type GameState,
} from "../../runtime/state/index.js";

/** Build a deterministic GameState for tests. */
function makeTestState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 0 },
    master: {
      charaNum: 0,
      location: "神社",
      state: {
        CFLAG: { 0: 1 },
        TALENT: {},
        EXP: {},
        PALAM: { 0: 100 },
        BASE: { 0: 1000, 1: 500 },
        TCVAR: {},
        EQUIP: {},
      },
    },
    charas: {
      1: {
        charaNum: 1,
        location: "神社",
        state: {
          CFLAG: { 0: 5, 1: 3 },
          TALENT: {},
          EXP: {},
          PALAM: {},
          BASE: {},
          TCVAR: {},
          EQUIP: {},
        },
      },
    },
    flagStore: {},
    eventLog: [],
    readOnlyMetadata: {
      takenAt: 0,
      charas: [],
      flagUniverse: [],
      commandCatalog: [],
      functionIndex: [],
      kojoMap: [],
      genericHandlers: [],
      timeOfDay: null,
      locationMap: null,
    },
  };
}

describe("GameState helpers", () => {
  it("cloneGameState returns a deep clone (reference inequality)", () => {
    const s = makeTestState();
    const c = cloneGameState(s);
    expect(c).not.toBe(s);
    expect(c.master).not.toBe(s.master);
    expect(c.master.state).not.toBe(s.master.state);
    expect(c.charas).not.toBe(s.charas);
    expect(c.charas[1]).not.toBe(s.charas[1]);
    expect(c.charas[1]!.state).not.toBe(s.charas[1]!.state);
  });

  it("cloneGameState is idempotent (clone of clone equals clone)", () => {
    const s = makeTestState();
    const c1 = cloneGameState(s);
    const c2 = cloneGameState(c1);
    expect(c2).toEqual(c1);
  });

  it("diffGameState returns empty array when prev equals next", () => {
    const s = makeTestState();
    expect(diffGameState(s, cloneGameState(s))).toEqual([]);
  });

  it("diffGameState emits one StateDelta for one CharaSlot CFLAG change", () => {
    const prev = makeTestState();
    const next = cloneGameState(prev);
    next.master.state.CFLAG[99] = 42;
    const deltas = diffGameState(prev, next);
    expect(deltas).toHaveLength(1);
    const d = deltas[0];
    expect(d.kind).toBe("STATE_DELTA");
    expect(d.subject).toBe(0);
    expect(d.fields).toHaveLength(1);
    expect(d.fields[0]!.namespace).toBe("CFLAG");
    expect(d.fields[0]!.id).toBe(99);
    expect(d.fields[0]!.delta).toBe(42);
  });

  it("GameState is JSON-safe (round-trip via JSON.parse(JSON.stringify))", () => {
    const s = makeTestState();
    const round = JSON.parse(JSON.stringify(s));
    expect(round).toEqual(s);
  });
});
