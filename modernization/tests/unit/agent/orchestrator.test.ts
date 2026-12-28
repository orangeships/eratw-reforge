import { describe, expect, it } from "vitest";
import {
  selectNightTargets,
  recordAgentDecision,
  DEFAULT_ORCHESTRATION_CONFIG,
} from "../../../runtime/agent/orchestrator.js";
import type {
  AgentRuntimeState,
  AgentCognitiveState,
} from "../../../runtime/agent/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";

// ── Helpers ──────────────────────────────────────────────────────────

function stubGameState(overrides: Partial<GameState> = {}): GameState {
  return {
    schemaVersion: 15,
    time: { tickValue: 1440, hourOfDay: 0, dayIndex: 5 },
    master: { charaNum: 0, callName: "主人公", location: "神社:自室", state: {} } as GameState["master"],
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:居間", state: {} } as unknown as GameState["charas"][number],
      2: { charaNum: 2, callName: "魔理沙", location: "魔法之森:魔理沙的家", state: {} } as unknown as GameState["charas"][number],
      3: { charaNum: 3, callName: "咲夜", location: "紅魔館:大厅", state: {} } as unknown as GameState["charas"][number],
      4: { charaNum: 4, callName: "妖夢", location: "冥界:白玉楼", state: {} } as unknown as GameState["charas"][number],
    },
    flagStore: {},
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    money: 0,
    eventLog: [],
    ...overrides,
  };
}

function stubRuntime(overrides: Partial<AgentRuntimeState> = {}): AgentRuntimeState {
  return {
    version: 1,
    cognitions: {},
    engagements: {},
    activeRoster: [],
    previousRoster: [],
    rosterSelectedDay: 4,
    settings: {
      masterEnabled: true,
      maxActiveAgents: 10,
      pinnedCharaNums: [],
      excludedCharaNums: [],
    },
    acceptedDecisions: [],
    decisionSeq: 0,
    ...overrides,
  };
}

function stubCognitiveState(overrides: Partial<AgentCognitiveState> = {}): AgentCognitiveState {
  return {
    observations: [],
    memories: [],
    reflections: [],
    goals: [],
    diaries: [],
    lastUpdatedTick: 0,
    ...overrides,
  };
}

// ── selectNightTargets ───────────────────────────────────────────────

describe("selectNightTargets", () => {
  it("returns empty for empty roster", () => {
    const runtime = stubRuntime({ activeRoster: [] });
    const state = stubGameState();
    expect(selectNightTargets(runtime, state)).toEqual([]);
  });

  it("detects new roster member (not in previousRoster)", () => {
    const runtime = stubRuntime({
      activeRoster: [1, 2],
      previousRoster: [2], // only #2 was active before
      cognitions: {
        1: stubCognitiveState({ lastUpdatedTick: 0 }),
        2: stubCognitiveState({ lastUpdatedTick: 100 }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    // #1 is new → should be detected with priority 10
    const t1 = targets.find((t) => t.charaNum === 1);
    expect(t1).toBeDefined();
    expect(t1!.reason).toBe("roster_entry");
    expect(t1!.priority).toBe(10);
  });

  it("detects character with new observations since lastUpdatedTick", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1], // was already active
      cognitions: {
        1: stubCognitiveState({
          lastUpdatedTick: 100,
          observations: [
            { id: "obs-1-5-0", tick: 200, dayIndex: 5, kind: "command", text: "did something", participants: [1], location: "神社" },
            { id: "obs-1-5-1", tick: 300, dayIndex: 5, kind: "dialogue", text: "talked", participants: [1], location: "神社" },
            { id: "obs-1-5-2", tick: 400, dayIndex: 5, kind: "move", text: "moved", participants: [1], location: "神社" },
          ],
        }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    expect(targets.length).toBe(1);
    expect(targets[0].charaNum).toBe(1);
    expect(targets[0].reason).toBe("new_observations");
    expect(targets[0].priority).toBe(3); // 3 new observations
  });

  it("skips character with no new observations", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1],
      cognitions: {
        1: stubCognitiveState({
          lastUpdatedTick: 500,
          observations: [
            { id: "obs-1-5-0", tick: 100, dayIndex: 5, kind: "command", text: "old", participants: [1], location: "神社" },
            { id: "obs-1-5-1", tick: 200, dayIndex: 5, kind: "dialogue", text: "old", participants: [1], location: "神社" },
          ],
        }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    // All observations are at tick ≤ lastUpdatedTick(500) → no new obs
    expect(targets.length).toBe(0);
  });

  it("detects character with expired plan", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1],
      cognitions: {
        1: stubCognitiveState({
          lastUpdatedTick: 500,
          observations: [],
          currentPlan: {
            dayIndex: 3, // expired — today is day 5
            selections: [],
            contextHash: "old-hash",
            acceptedAtTick: 400,
          },
        }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    expect(targets.length).toBe(1);
    expect(targets[0].charaNum).toBe(1);
    expect(targets[0].reason).toBe("plan_expired");
    expect(targets[0].priority).toBe(5);
  });

  it("does not flag current-day plan as expired", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1],
      cognitions: {
        1: stubCognitiveState({
          lastUpdatedTick: 500,
          observations: [],
          currentPlan: {
            dayIndex: 5, // same as today → NOT expired
            selections: [],
            contextHash: "current-hash",
            acceptedAtTick: 400,
          },
        }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    // No new obs, plan is current → not dirty
    expect(targets.length).toBe(0);
  });

  it("future-day plan is not considered expired", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1],
      cognitions: {
        1: stubCognitiveState({
          lastUpdatedTick: 500,
          observations: [],
          currentPlan: {
            dayIndex: 6, // tomorrow — NOT expired
            selections: [],
            contextHash: "future-hash",
            acceptedAtTick: 400,
          },
        }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    // No new obs, plan is for future → not dirty
    expect(targets.length).toBe(0);
  });

  it("sorts by priority descending (new member > many obs > few obs > plan expired)", () => {
    const runtime = stubRuntime({
      activeRoster: [1, 2, 3, 4],
      previousRoster: [1, 2, 3, 4], // all were previously active
      cognitions: {
        // #1: new to roster → priority 10
        1: stubCognitiveState({ lastUpdatedTick: 0 }),
        // #2: 5 new observations → priority 5
        2: stubCognitiveState({
          lastUpdatedTick: 100,
          observations: Array.from({ length: 5 }, (_, i) => ({
            id: `obs-2-5-${i}`, tick: 200 + i, dayIndex: 5, kind: "command", text: `event${i}`, participants: [2], location: "魔法之森",
          })),
        }),
        // #3: plan expired → priority 5
        3: stubCognitiveState({
          lastUpdatedTick: 500,
          observations: [],
          currentPlan: { dayIndex: 2, selections: [], contextHash: "old", acceptedAtTick: 300 },
        }),
        // #4: 1 new observation → priority 1
        4: stubCognitiveState({
          lastUpdatedTick: 300,
          observations: [
            { id: "obs-4-5-0", tick: 400, dayIndex: 5, kind: "command", text: "one", participants: [4], location: "冥界" },
          ],
        }),
      },
    });
    // #1 is the ONLY new roster member → override previousRoster to make it so
    runtime.previousRoster = [2, 3, 4];
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state);
    // Expected order: #1(10) > #2(5) > #3(5 plan_expired vs 5 new_obs — tie broken by reason: new_observations listed first in tiebreak logic... actually let me check)
    // Actually the tiebreak: if priorities tie, roster_entry sorts first. Between #2(5, new_observations) and #3(5, plan_expired), neither is roster_entry so charaNum decides → #2 before #3.
    // Full order: #1, #2, #3, #4
    expect(targets.length).toBe(4);
    expect(targets[0].charaNum).toBe(1); // priority 10
    expect(targets[1].charaNum).toBe(2); // priority 5, new_observations
    expect(targets[2].charaNum).toBe(3); // priority 5, plan_expired
    expect(targets[3].charaNum).toBe(4); // priority 1
  });

  it("respects maxCallsPerNight", () => {
    const runtime = stubRuntime({
      activeRoster: [1, 2, 3, 4],
      previousRoster: [],
      cognitions: {
        1: stubCognitiveState({ lastUpdatedTick: 0 }),
        2: stubCognitiveState({ lastUpdatedTick: 0 }),
        3: stubCognitiveState({ lastUpdatedTick: 0 }),
        4: stubCognitiveState({ lastUpdatedTick: 0 }),
      },
    });
    const state = stubGameState();
    const targets = selectNightTargets(runtime, state, { maxCallsPerNight: 2 });
    expect(targets.length).toBe(2);
  });

  it("respects minObservationsToTrigger", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1],
      cognitions: {
        1: stubCognitiveState({
          lastUpdatedTick: 100,
          observations: [
            { id: "obs-1-5-0", tick: 200, dayIndex: 5, kind: "command", text: "one", participants: [1], location: "神社" },
          ],
        }),
      },
    });
    const state = stubGameState();
    // minObservationsToTrigger = 2, but only 1 new obs → skipped
    const targets = selectNightTargets(runtime, state, { minObservationsToTrigger: 2 });
    expect(targets.length).toBe(0);
  });

  it("new roster members bypass minObservationsToTrigger", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [], // #1 is new
      cognitions: {
        1: stubCognitiveState({ lastUpdatedTick: 0, observations: [] }),
      },
    });
    const state = stubGameState();
    // minObservationsToTrigger = 5, but new roster members always qualify
    const targets = selectNightTargets(runtime, state, { minObservationsToTrigger: 5 });
    expect(targets.length).toBe(1);
    expect(targets[0].reason).toBe("roster_entry");
  });

  it("handles character with no cognitive state gracefully", () => {
    const runtime = stubRuntime({
      activeRoster: [1],
      previousRoster: [1],
      cognitions: {}, // no cog for #1
    });
    const state = stubGameState();
    // No cog → nothing to check → not dirty
    const targets = selectNightTargets(runtime, state);
    expect(targets.length).toBe(0);
  });
});

// ── recordAgentDecision ──────────────────────────────────────────────

describe("recordAgentDecision", () => {
  it("creates decision with auto-incrementing ID", () => {
    const runtime = stubRuntime({ decisionSeq: 0 });
    const d1 = recordAgentDecision(runtime, 1, 5, 1440, "test", { foo: "bar" });
    expect(d1.id).toBe("dec-0");
    expect(d1.charaNum).toBe(1);
    expect(d1.dayIndex).toBe(5);
    expect(d1.acceptedAtTick).toBe(1440);
    expect(d1.kind).toBe("test");
    expect(d1.meta).toEqual({ foo: "bar" });

    const d2 = recordAgentDecision(runtime, 2, 5, 1441, "other", {});
    expect(d2.id).toBe("dec-1");
    expect(runtime.decisionSeq).toBe(2);
  });

  it("appends to acceptedDecisions array", () => {
    const runtime = stubRuntime({ decisionSeq: 0 });
    recordAgentDecision(runtime, 1, 5, 1440, "nightly-cognitive-cycle", {});
    expect(runtime.acceptedDecisions.length).toBe(1);
    expect(runtime.acceptedDecisions[0].charaNum).toBe(1);
  });

  it("trims acceptedDecisions to 30", () => {
    const runtime = stubRuntime({ decisionSeq: 0 });
    // Push 35 decisions
    for (let i = 0; i < 35; i++) {
      recordAgentDecision(runtime, 1, i + 1, i * 1440, "test", { seq: i });
    }
    expect(runtime.acceptedDecisions.length).toBe(30);
    // Oldest trimmed, newest kept
    expect(runtime.acceptedDecisions[0].meta.seq).toBe(5);
    expect(runtime.acceptedDecisions[29].meta.seq).toBe(34);
  });

  it("decision IDs are unique across the runtime lifetime", () => {
    const runtime = stubRuntime({ decisionSeq: 0 });
    const ids = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const d = recordAgentDecision(runtime, i % 5, 1, i, "test", {});
      ids.add(d.id);
    }
    expect(ids.size).toBe(50);
  });
});

// ── Constants ────────────────────────────────────────────────────────

describe("DEFAULT_ORCHESTRATION_CONFIG", () => {
  it("has expected defaults", () => {
    expect(DEFAULT_ORCHESTRATION_CONFIG.maxCallsPerNight).toBe(10);
    expect(DEFAULT_ORCHESTRATION_CONFIG.maxConcurrency).toBe(3);
    expect(DEFAULT_ORCHESTRATION_CONFIG.minObservationsToTrigger).toBe(1);
  });
});
