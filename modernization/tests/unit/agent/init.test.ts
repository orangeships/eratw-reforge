import { describe, expect, it } from "vitest";
import {
  AGENT_RUNTIME_VERSION,
  COGNITIVE_CAPS,
  DEFAULT_MAX_ACTIVE_AGENTS,
  ensureAgentRuntime,
  ensureCognitiveState,
  ensureEngagement,
  enforceCognitiveCaps,
} from "../../../runtime/agent/init.js";
import type { GameState } from "../../../runtime/state/game-state.js";

function stubState(): GameState {
  return {
    schemaVersion: 15,
    time: { tickValue: 0, hourOfDay: 0, dayIndex: 0 },
    master: { charaNum: 0, callName: "主人公", location: "神社:自室", state: {} } as GameState["master"],
    charas: {},
    flagStore: {},
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    money: 0,
    eventLog: [],
  };
}

describe("ensureAgentRuntime", () => {
  it("creates runtime on empty state", () => {
    const state = stubState();
    expect(state.agentRuntime).toBeUndefined();
    const rt = ensureAgentRuntime(state);
    expect(rt).toBeDefined();
    expect(state.agentRuntime).toBe(rt);
    expect(rt.version).toBe(AGENT_RUNTIME_VERSION);
  });

  it("is idempotent", () => {
    const state = stubState();
    const rt1 = ensureAgentRuntime(state);
    const rt2 = ensureAgentRuntime(state);
    expect(rt2).toBe(rt1);
  });

  it("defaults masterEnabled to false", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    expect(rt.settings.masterEnabled).toBe(false);
  });

  it("defaults maxActiveAgents to 10", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    expect(rt.settings.maxActiveAgents).toBe(DEFAULT_MAX_ACTIVE_AGENTS);
  });

  it("defaults pinned and excluded lists to empty", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    expect(rt.settings.pinnedCharaNums).toEqual([]);
    expect(rt.settings.excludedCharaNums).toEqual([]);
  });

  it("defaults empty cognitions, engagements, and roster", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    expect(rt.cognitions).toEqual({});
    expect(rt.engagements).toEqual({});
    expect(rt.activeRoster).toEqual([]);
    expect(rt.rosterSelectedDay).toBe(-1);
  });
});

describe("ensureCognitiveState", () => {
  it("creates empty cognitive state for new chara", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const cog = ensureCognitiveState(rt, 1);
    expect(cog.observations).toEqual([]);
    expect(cog.memories).toEqual([]);
    expect(cog.reflections).toEqual([]);
    expect(cog.goals).toEqual([]);
    expect(cog.diaries).toEqual([]);
    expect(cog.lastUpdatedTick).toBe(0);
  });

  it("returns existing cognitive state", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const cog1 = ensureCognitiveState(rt, 1);
    cog1.observations.push({ id: "obs-1", tick: 0, dayIndex: 0, kind: "test", text: "hello", participants: [], location: "" });
    const cog2 = ensureCognitiveState(rt, 1);
    expect(cog2.observations).toHaveLength(1);
  });
});

describe("ensureEngagement", () => {
  it("creates empty engagement for new chara", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const eng = ensureEngagement(rt, 1);
    expect(eng.score).toBe(0);
    expect(eng.lastDecayTick).toBe(0);
    expect(eng.signals).toEqual([]);
  });

  it("returns existing engagement", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const eng1 = ensureEngagement(rt, 1);
    eng1.score = 42;
    const eng2 = ensureEngagement(rt, 1);
    expect(eng2.score).toBe(42);
  });
});

describe("enforceCognitiveCaps", () => {
  it("trims oversized observation buffer", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const cog = ensureCognitiveState(rt, 1);
    for (let i = 0; i < COGNITIVE_CAPS.observations + 10; i++) {
      cog.observations.push({ id: `obs-${i}`, tick: i, dayIndex: 0, kind: "test", text: `n${i}`, participants: [], location: "" });
    }
    enforceCognitiveCaps(rt);
    expect(cog.observations).toHaveLength(COGNITIVE_CAPS.observations);
    expect(cog.observations[0].id).toBe("obs-10"); // oldest 10 trimmed
  });

  it("trims oversized memory buffer", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const cog = ensureCognitiveState(rt, 1);
    for (let i = 0; i < COGNITIVE_CAPS.memories + 5; i++) {
      cog.memories.push({ id: `mem-${i}`, createdDay: 0, createdTick: i, sourceObservationIds: [], text: `m${i}`, importance: 1 });
    }
    enforceCognitiveCaps(rt);
    expect(cog.memories).toHaveLength(COGNITIVE_CAPS.memories);
  });

  it("trims oversized signal array in engagements", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const eng = ensureEngagement(rt, 1);
    for (let i = 0; i < 100; i++) {
      eng.signals.push({ tick: i, dayIndex: 0, kind: "command", points: 1, label: `s${i}`, charaNum: 1 });
    }
    enforceCognitiveCaps(rt);
    expect(eng.signals.length).toBeLessThanOrEqual(96);
  });

  it("does nothing on empty runtime", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    expect(() => enforceCognitiveCaps(rt)).not.toThrow();
  });
});
