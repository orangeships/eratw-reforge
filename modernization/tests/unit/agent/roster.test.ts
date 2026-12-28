import { describe, expect, it } from "vitest";
import type { AgentRuntimeState, AgentSettings } from "../../../runtime/agent/types.js";
import {
  replacementLimitForRosterSize,
  selectRoster,
  selectRosterAtNight,
} from "../../../runtime/agent/roster.js";

function stubState(charas: number[]) {
  const record: Record<number, { state: Record<string, unknown> }> = {};
  for (const n of charas) record[n] = { state: {} };
  return { charas: record } as unknown as Parameters<typeof selectRoster>[1];
}

function stubRuntime(overrides: Partial<AgentSettings> = {}): AgentRuntimeState {
  return {
    version: 1,
    cognitions: {},
    engagements: {},
    activeRoster: [],
    rosterSelectedDay: -1,
    settings: {
      masterEnabled: true,
      maxActiveAgents: 10,
      pinnedCharaNums: [],
      excludedCharaNums: [],
      ...overrides,
    },
  };
}

function seedScore(runtime: AgentRuntimeState, charaNum: number, score: number) {
  runtime.engagements[charaNum] = {
    score,
    lastDecayTick: 0,
    signals: [{ tick: 0, dayIndex: 0, kind: "command", points: score, label: "seed", charaNum }],
  };
}

describe("selectRoster - basic selection", () => {
  it("selects all candidates when fewer than max", () => {
    const rt = stubRuntime({ maxActiveAgents: 10 });
    const state = stubState([1, 2, 3]);
    seedScore(rt, 1, 10);
    seedScore(rt, 2, 5);
    seedScore(rt, 3, 1);
    expect(selectRoster(rt, state, 0)).toEqual([1, 2, 3]);
  });

  it("selects the ranked head plus a deterministic tail sample", () => {
    const rt = stubRuntime({ maxActiveAgents: 3 });
    const state = stubState([1, 2, 3, 4, 5]);
    for (let i = 1; i <= 5; i++) seedScore(rt, i, 10 - i);
    const roster = selectRoster(rt, state, 0);
    expect(roster).toHaveLength(3);
    expect(roster.slice(0, 2)).toEqual([1, 2]);
    expect([3, 4, 5]).toContain(roster[2]);
  });

  it("ties break by lower charaNum", () => {
    const rt = stubRuntime({ maxActiveAgents: 2 });
    const state = stubState([10, 5, 1]);
    seedScore(rt, 10, 5);
    seedScore(rt, 5, 5);
    seedScore(rt, 1, 5);
    expect(selectRoster(rt, state, 0)).toEqual([1, 5]);
  });

  it("returns empty roster for empty state", () => {
    const rt = stubRuntime();
    expect(selectRoster(rt, stubState([]), 0)).toEqual([]);
  });

  it("always selects at least one slot", () => {
    const rt = stubRuntime({ maxActiveAgents: 10 });
    const state = stubState([1]);
    seedScore(rt, 1, 1);
    expect(selectRoster(rt, state, 0)).toEqual([1]);
  });
});

describe("selectRoster - pin and exclude", () => {
  it("force-includes pinned characters even with zero score", () => {
    const rt = stubRuntime({ maxActiveAgents: 3, pinnedCharaNums: [99] });
    const state = stubState([1, 2, 3, 99]);
    seedScore(rt, 1, 100);
    seedScore(rt, 2, 90);
    seedScore(rt, 3, 80);
    const roster = selectRoster(rt, state, 0);
    expect(roster).toContain(99);
    expect(roster).toHaveLength(3);
  });

  it("excluded characters never appear", () => {
    const rt = stubRuntime({ maxActiveAgents: 3, excludedCharaNums: [2] });
    const state = stubState([1, 2, 3, 4]);
    seedScore(rt, 1, 100);
    seedScore(rt, 2, 200);
    seedScore(rt, 3, 90);
    seedScore(rt, 4, 80);
    const roster = selectRoster(rt, state, 0);
    expect(roster).not.toContain(2);
    expect(roster).toHaveLength(3);
  });

  it("exclude overrides pin", () => {
    const rt = stubRuntime({ pinnedCharaNums: [5], excludedCharaNums: [5] });
    const state = stubState([1, 2, 5]);
    seedScore(rt, 1, 100);
    seedScore(rt, 2, 90);
    expect(selectRoster(rt, state, 0)).not.toContain(5);
  });

  it("pinned characters count toward max slots", () => {
    const rt = stubRuntime({ maxActiveAgents: 2, pinnedCharaNums: [1, 2] });
    const state = stubState([1, 2, 3]);
    seedScore(rt, 1, 0);
    seedScore(rt, 2, 0);
    seedScore(rt, 3, 100);
    expect(selectRoster(rt, state, 0)).toEqual([1, 2]);
  });
});

describe("selectRoster - incumbency", () => {
  it("incumbents get effective 10% bonus", () => {
    const rt = stubRuntime({ maxActiveAgents: 1 });
    const state = stubState([1, 2]);
    seedScore(rt, 1, 100);
    seedScore(rt, 2, 105);
    rt.activeRoster = [1];
    expect(selectRoster(rt, state, 0)).toEqual([1]);
  });

  it("does not exceed the 30 percent churn cap for a single-slot roster", () => {
    const rt = stubRuntime({ maxActiveAgents: 1 });
    const state = stubState([1, 2]);
    seedScore(rt, 1, 100);
    rt.activeRoster = [1];
    // Incumbent effective: 100 * 1.10 = 110.
    seedScore(rt, 2, 1_000);
    expect(selectRoster(rt, state, 0)).toEqual([1]);
  });

  it("pinned incumbents cannot be replaced", () => {
    const rt = stubRuntime({ maxActiveAgents: 4, pinnedCharaNums: [1] });
    const state = stubState([1, 2, 3, 4, 5]);
    seedScore(rt, 1, 10);
    seedScore(rt, 2, 1);
    seedScore(rt, 3, 500);
    seedScore(rt, 4, 50);
    seedScore(rt, 5, 40);
    rt.activeRoster = [1, 2, 4, 5];
    const roster = selectRoster(rt, state, 0);
    expect(roster).toContain(1);
    expect(roster).toContain(3);
    expect(roster).not.toContain(2);
  });
});

describe("selectRoster - replacement cap", () => {
  it("caps replacements at 30 percent per night", () => {
    const rt = stubRuntime({ maxActiveAgents: 3 });
    const state = stubState([1, 2, 3, 4, 5, 6]);
    seedScore(rt, 1, 10);
    seedScore(rt, 2, 10);
    seedScore(rt, 3, 10);
    seedScore(rt, 4, 100);
    seedScore(rt, 5, 100);
    seedScore(rt, 6, 100);
    rt.activeRoster = [1, 2, 3];
    const roster = selectRoster(rt, state, 0);
    const replaced = [1, 2, 3].filter((n) => !roster.includes(n));
    expect(replaced.length).toBeLessThanOrEqual(replacementLimitForRosterSize(3));
  });
});

describe("selectRosterAtNight - day guard", () => {
  it("returns null when same day", () => {
    const rt = stubRuntime();
    const state = stubState([1]);
    seedScore(rt, 1, 100);
    rt.rosterSelectedDay = 5;
    expect(selectRosterAtNight(rt, state, 0, 5)).toBeNull();
    expect(rt.activeRoster).toEqual([]);
  });

  it("selects roster when day advances", () => {
    const rt = stubRuntime();
    const state = stubState([1]);
    seedScore(rt, 1, 100);
    rt.rosterSelectedDay = 3;
    const roster = selectRosterAtNight(rt, state, 0, 4);
    expect(roster).toEqual([1]);
    expect(rt.activeRoster).toEqual([1]);
    expect(rt.rosterSelectedDay).toBe(4);
  });

  it("selects on first call (rosterSelectedDay = -1)", () => {
    const rt = stubRuntime();
    const state = stubState([1]);
    seedScore(rt, 1, 100);
    expect(selectRosterAtNight(rt, state, 0, 0)).toEqual([1]);
  });
});

describe("selectRoster - maxActiveAgents clamping", () => {
  it("floors at 1", () => {
    const rt = stubRuntime({ maxActiveAgents: 0 });
    const state = stubState([1, 2]);
    seedScore(rt, 1, 10);
    seedScore(rt, 2, 5);
    expect(selectRoster(rt, state, 0)).toHaveLength(1);
  });

  it("hard-caps the dynamic roster at 20", () => {
    const ids = Array.from({ length: 25 }, (_, index) => index + 1);
    const rt = stubRuntime({ maxActiveAgents: 50 });
    const state = stubState(ids);
    ids.forEach((id) => seedScore(rt, id, 100 - id));
    expect(selectRoster(rt, state, 0)).toHaveLength(20);
  });

  it("takes 80 percent from the ranked head and 20 percent from the remaining pool", () => {
    const ids = Array.from({ length: 20 }, (_, index) => index + 1);
    const rt = stubRuntime({ maxActiveAgents: 10 });
    const state = stubState(ids);
    ids.forEach((id) => seedScore(rt, id, 100 - id));
    const roster = selectRoster(rt, state, 1440);
    expect(roster.slice(0, 8)).toEqual(ids.slice(0, 8));
    expect(roster.slice(8)).toHaveLength(2);
    expect(roster.slice(8).every((id) => id > 8)).toBe(true);
    expect(selectRoster(rt, state, 1440)).toEqual(roster);
  });

  it("excludes generated transient and remembered characters", () => {
    const rt = stubRuntime({ maxActiveAgents: 3 });
    const state = stubState([1, 2, 3]);
    state.dynamicCharacters = {
      2: { origin: "generated", lifecycle: "transient", active: true, seed: 1, species: "妖精", encounterRegion: "神社", encounterSummary: "", createdDay: 0 },
      3: { origin: "generated", lifecycle: "remembered", active: false, seed: 2, species: "妖精", encounterRegion: "神社", encounterSummary: "", createdDay: 0 },
    };
    seedScore(rt, 1, 1);
    seedScore(rt, 2, 100);
    seedScore(rt, 3, 100);
    expect(selectRoster(rt, state, 0)).toEqual([1]);
  });
});
