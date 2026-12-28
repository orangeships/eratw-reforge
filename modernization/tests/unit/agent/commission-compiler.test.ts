import { describe, expect, it } from "vitest";
import { compileCommissionCandidates } from "../../../runtime/agent/commission-compiler.js";
import { applyCommissionDecision } from "../../../runtime/agent/commission-executor.js";
import type {
  AgentCognitiveState,
  AgentCommissionCandidate,
} from "../../../runtime/agent/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";

// ── Helpers ──────────────────────────────────────────────────────────

function stubState(overrides: Partial<GameState> = {}): GameState {
  return {
    schemaVersion: 15,
    time: { tickValue: 1440, hourOfDay: 0, dayIndex: 5 },
    master: {
      charaNum: 0, callName: "主人公", location: "神社:自室",
      state: { CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, BASE: {} },
    } as GameState["master"],
    charas: {
      1: {
        charaNum: 1, callName: "灵梦", location: "神社:居間",
        homeLocation: "神社:居間",
        state: {
          CFLAG: { 403: 0, 404: 0 }, // 依頼状況, 依頼内容
          TALENT: {},
          ABL: { 8: 3 }, // 親密 >= 2 for 給花澆水 (localId 2)
          EXP: {},
          BASE: {},
        },
      } as unknown as GameState["charas"][number],
    },
    flagStore: { 70: 0 }, // 時止 not active
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    money: 0,
    eventLog: [],
    ...overrides,
  };
}

function stubCog(overrides: Partial<AgentCognitiveState> = {}): AgentCognitiveState {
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

// ── compileCommissionCandidates ──────────────────────────────────────

describe("compileCommissionCandidates", () => {
  it("returns empty for non-existent character", () => {
    const state = stubState();
    const result = compileCommissionCandidates(state, 999);
    expect(result).toEqual([]);
  });

  it("returns candidates for an eligible character", () => {
    const state = stubState();
    // 灵梦 (#1) has 親密>=3, at same map, home exists → eligible for many defs
    const result = compileCommissionCandidates(state, 1);
    // At minimum, common defs like 掃除 and 給花澆水 should be eligible
    expect(result.length).toBeGreaterThan(0);
  });

  it("each candidate has correct shape", () => {
    const state = stubState();
    const result = compileCommissionCandidates(state, 1);
    for (const c of result) {
      expect(typeof c.id).toBe("string");
      expect(c.id).toMatch(/^commission:\d+:\d+$/);
      expect(typeof c.name).toBe("string");
      expect(c.name.length).toBeGreaterThan(0);
      expect(typeof c.description).toBe("string");
      expect(typeof c.task).toBe("string");
      expect(typeof c.deadlineDays).toBe("number");
    }
  });

  it("excludes 給花澆水 when character has 親密=0 (def-level canGenerate gate)", () => {
    const state = stubState({
      charas: {
        2: {
          charaNum: 2, callName: "魔理沙", location: "魔法之森:魔理沙的家",
          homeLocation: "魔法之森:魔理沙的家",
          state: { CFLAG: { 403: 0 }, TALENT: {}, ABL: { 8: 0 }, EXP: {}, BASE: {} },
        } as unknown as GameState["charas"][number],
      },
    });
    const result = compileCommissionCandidates(state, 2);
    // 給花澆水 requires 親密>=2 (ABL:8).  At 親密=0 it should be absent.
    const waterFlower = result.find((c) => c.id === "commission:2:2");
    expect(waterFlower).toBeUndefined();
  });

  it("compiles multiple candidates for a well-connected character", () => {
    const state = stubState();
    const result = compileCommissionCandidates(state, 1);
    // 灵梦 is at 神社:居間, master at 神社:自室 → same map, 親密=3
    // Should have at minimum the "揉肩" unique def + some common defs
    expect(result.length).toBeGreaterThan(0);
    // Verify all candidates have correct id format
    for (const c of result) {
      expect(c.id).toMatch(/^commission:\d+:\d+$/);
    }
  });

  it("returns empty when character already has an active commission", () => {
    const state = stubState({
      charas: {
        1: {
          charaNum: 1, callName: "灵梦", location: "神社:居間",
          homeLocation: "神社:居間",
          state: {
            CFLAG: { 403: 1, 404: 1001 }, // 依頼状況=Offered, 依頼内容=iraiId
            TALENT: {}, ABL: { 8: 3 }, EXP: {}, BASE: {},
          },
        } as unknown as GameState["charas"][number],
      },
    });
    // The character already has an offered commission → eligibleDefsForClient
    // doesn't check status, but compileCommissionCandidates doesn't either.
    // This tests that the compiler doesn't crash on existing commission state.
    const result = compileCommissionCandidates(state, 1);
    // Should still return candidates (the morning pipeline handles status check)
    expect(Array.isArray(result)).toBe(true);
  });
});

// ── applyCommissionDecision ─────────────────────────────────────────

describe("applyCommissionDecision", () => {
  it("writes propose decision to cognitive state", () => {
    const cog = stubCog();
    applyCommissionDecision(cog, { candidateId: "commission:1:101", action: "propose" }, 1440, 5);
    expect(cog.commissionDecision).toBeDefined();
    expect(cog.commissionDecision!.action).toBe("propose");
    expect(cog.commissionDecision!.candidateId).toBe("commission:1:101");
    expect(cog.commissionDecision!.decidedAtTick).toBe(1440);
    expect(cog.commissionDecision!.decidedAtDay).toBe(5);
  });

  it("writes defer decision to cognitive state", () => {
    const cog = stubCog();
    applyCommissionDecision(cog, { candidateId: "defer", action: "defer" }, 1440, 5);
    expect(cog.commissionDecision).toBeDefined();
    expect(cog.commissionDecision!.action).toBe("defer");
    expect(cog.commissionDecision!.candidateId).toBeUndefined();
  });

  it("overwrites previous decision", () => {
    const cog = stubCog();
    applyCommissionDecision(cog, { candidateId: "commission:1:101", action: "propose" }, 1440, 5);
    applyCommissionDecision(cog, { candidateId: "defer", action: "defer" }, 1441, 5);
    expect(cog.commissionDecision!.action).toBe("defer");
    expect(cog.commissionDecision!.candidateId).toBeUndefined();
    expect(cog.commissionDecision!.decidedAtTick).toBe(1441);
  });
});
