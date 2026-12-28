import { describe, expect, it } from "vitest";
import {
  compileHardBlocks,
  deriveFreeWindows,
  generateCandidates,
  hashPlanContext,
} from "../../../runtime/agent/plan-compiler.js";
import { activePlanSelection, applyAgentPlan } from "../../../runtime/agent/plan-executor.js";
import type { AgentRuntimeState } from "../../../runtime/agent/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";

function stubState(overrides: Partial<GameState> = {}): GameState {
  return {
    schemaVersion: 15,
    time: { tickValue: 1440, hourOfDay: 0, dayIndex: 1 },
    master: { charaNum: 0, callName: "主人公", location: "神社:自室", state: {} } as GameState["master"],
    charas: {
      1: {
        charaNum: 1, callName: "灵梦", location: "神社:居間",
        state: { CFLAG: { 354: 1320, 355: 420 } },
        homeLocation: "神社:居間",
      } as unknown as GameState["charas"][number],
    },
    flagStore: {},
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    money: 0,
    eventLog: [],
    ...overrides,
  };
}

describe("compileHardBlocks", () => {
  it("compiles sleep block from CFLAG", () => {
    const state = stubState();
    const blocks = compileHardBlocks(state, 1);
    const sleepBlocks = blocks.filter((b) => b.kind === "sleep");
    // Overnight sleep 22:00→07:00 splits into two blocks:
    // [1320, 1440) and [0, 420)
    expect(sleepBlocks.length).toBe(2);
  });

  it("returns empty for non-existent chara", () => {
    const state = stubState();
    expect(compileHardBlocks(state, 999)).toEqual([]);
  });

  it("sorts blocks by start time", () => {
    const state = stubState();
    const blocks = compileHardBlocks(state, 1);
    for (let i = 1; i < blocks.length; i++) {
      expect(blocks[i].startMin).toBeGreaterThanOrEqual(blocks[i - 1].startMin);
    }
  });
});

describe("deriveFreeWindows", () => {
  it("returns one full-day window when no blocks", () => {
    const windows = deriveFreeWindows([]);
    expect(windows.length).toBe(1);
    expect(windows[0].startMin).toBe(0);
    expect(windows[0].endMin).toBe(1440);
  });

  it("returns gaps between blocks", () => {
    const blocks = [
      { kind: "sleep" as const, startMin: 0, endMin: 420, location: "home" },
      { kind: "work" as const, startMin: 480, endMin: 720, location: "work" },
    ];
    const windows = deriveFreeWindows(blocks);
    // Gap 420-480 = 60min, gap 720-1440 = 720min
    expect(windows.length).toBe(2);
    expect(windows[0].startMin).toBe(420);
    expect(windows[0].endMin).toBe(480);
    expect(windows[1].startMin).toBe(720);
    expect(windows[1].endMin).toBe(1440);
  });

  it("skips windows shorter than 30 minutes", () => {
    const blocks = [
      { kind: "sleep" as const, startMin: 0, endMin: 420, location: "home" },
      { kind: "work" as const, startMin: 435, endMin: 720, location: "work" },
    ];
    const windows = deriveFreeWindows(blocks);
    // Gap 420-435 = 15min < 30, should be skipped
    const smallGap = windows.find((w) => w.startMin === 420);
    expect(smallGap).toBeUndefined();
  });
});

describe("generateCandidates", () => {
  it("generates stay candidate for each window", () => {
    const state = stubState();
    const windows = [{ startMin: 480, endMin: 720 }];
    const candidates = generateCandidates(state, 1, windows);
    const stayCands = candidates.filter((c) => c.kind === "stay");
    expect(stayCands.length).toBe(1);
    expect(stayCands[0].id).toBe("stay");
  });

  it("generates room candidates", () => {
    const state = stubState();
    const windows = [{ startMin: 480, endMin: 720 }];
    const candidates = generateCandidates(state, 1, windows);
    const roomCands = candidates.filter((c) => c.kind === "room");
    // 神社 prefix should have common rooms
    expect(roomCands.length).toBeGreaterThan(0);
  });

  it("generates visit candidates for same-map characters", () => {
    const state = stubState({
      charas: {
        1: { charaNum: 1, callName: "灵梦", location: "神社:居間", homeLocation: "神社:居間", state: { CFLAG: { 354: 1320, 355: 420 } } } as unknown as GameState["charas"][number],
        2: { charaNum: 2, callName: "魔理沙", location: "神社:境内", homeLocation: "魔法之森:魔理沙的家", state: {} } as unknown as GameState["charas"][number],
      },
    });
    const windows = [{ startMin: 480, endMin: 720 }];
    const candidates = generateCandidates(state, 1, windows);
    const visitCands = candidates.filter((c) => c.kind === "visit");
    expect(visitCands.length).toBe(1);
    expect(visitCands[0].id).toBe("visit:2");
  });
});

// ── hashPlanContext ──────────────────────────────────────────────────

describe("hashPlanContext", () => {
  it("produces deterministic output", () => {
    const blocks = [
      { kind: "sleep" as const, startMin: 1320, endMin: 1440, location: "神社:居間" },
      { kind: "work" as const, startMin: 540, endMin: 720, location: "神社:境内" },
    ];
    const h1 = hashPlanContext(blocks);
    const h2 = hashPlanContext(blocks);
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^h[a-z0-9]+$/);
  });

  it("varies when block times change", () => {
    const blocks1 = [
      { kind: "sleep" as const, startMin: 1320, endMin: 1440, location: "神社:居間" },
    ];
    const blocks2 = [
      { kind: "sleep" as const, startMin: 1200, endMin: 1440, location: "神社:居間" },
    ];
    expect(hashPlanContext(blocks1)).not.toBe(hashPlanContext(blocks2));
  });

  it("varies when block locations change", () => {
    const blocks1 = [
      { kind: "sleep" as const, startMin: 1320, endMin: 1440, location: "神社:居間" },
    ];
    const blocks2 = [
      { kind: "sleep" as const, startMin: 1320, endMin: 1440, location: "神社:境内" },
    ];
    expect(hashPlanContext(blocks1)).not.toBe(hashPlanContext(blocks2));
  });

  it("empty blocks produce consistent hash", () => {
    expect(hashPlanContext([])).toBe(hashPlanContext([]));
  });
});

// ── activePlanSelection (plan expiry) ───────────────────────────────

describe("activePlanSelection — plan expiry via contextHash", () => {
  function stubStateWithAgent(overrides: Partial<GameState> = {}): GameState {
    const base = stubState(overrides);
    const runtime: AgentRuntimeState = {
      version: 1,
      cognitions: {},
      engagements: {},
      activeRoster: [],
      previousRoster: [],
      rosterSelectedDay: 1,
      settings: { masterEnabled: true, maxActiveAgents: 10, pinnedCharaNums: [], excludedCharaNums: [] },
      acceptedDecisions: [],
      decisionSeq: 0,
    };
    return { ...base, agentRuntime: runtime };
  }

  it("returns null when currentPlan is undefined", () => {
    const state = stubStateWithAgent();
    expect(activePlanSelection(state, 1, 500)).toBeNull();
  });

  it("returns null when plan is for a different day", () => {
    const state = stubStateWithAgent();
    state.agentRuntime!.cognitions[1] = {
      observations: [], memories: [], reflections: [], goals: [], diaries: [], lastUpdatedTick: 0,
      currentPlan: {
        dayIndex: 99,
        selections: [{ candidateId: "stay", windowStart: 480, windowEnd: 720 }],
        contextHash: "hxxx",
        acceptedAtTick: 100,
      },
    };
    expect(activePlanSelection(state, 1, 500)).toBeNull();
  });

  it("returns selection when plan is valid and hash matches", () => {
    const state = stubStateWithAgent();
    // Compile blocks for today to get the correct hash
    const blocks = compileHardBlocks(state, 1, state.time.dayIndex);
    const validHash = hashPlanContext(blocks);

    state.agentRuntime!.cognitions[1] = {
      observations: [], memories: [], reflections: [], goals: [], diaries: [], lastUpdatedTick: 0,
      currentPlan: {
        dayIndex: state.time.dayIndex,
        selections: [{ candidateId: "stay", windowStart: 480, windowEnd: 720 }],
        contextHash: validHash,
        acceptedAtTick: 100,
      },
    };
    const sel = activePlanSelection(state, 1, 500);
    expect(sel).not.toBeNull();
    expect(sel!.candidateId).toBe("stay");
  });

  it("returns null and clears plan when hash mismatches", () => {
    const state = stubStateWithAgent();
    state.agentRuntime!.cognitions[1] = {
      observations: [], memories: [], reflections: [], goals: [], diaries: [], lastUpdatedTick: 0,
      currentPlan: {
        dayIndex: state.time.dayIndex,
        selections: [{ candidateId: "stay", windowStart: 480, windowEnd: 720 }],
        contextHash: "hdeadbeef", // wrong hash
        acceptedAtTick: 100,
      },
    };
    const cog = state.agentRuntime!.cognitions[1];

    const sel = activePlanSelection(state, 1, 500);
    expect(sel).toBeNull();
    // Plan should be cleared
    expect(cog.currentPlan).toBeUndefined();
  });
});
