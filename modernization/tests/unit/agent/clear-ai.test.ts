/**
 * 问题3 — clearAiGeneratedState wipes every AI-generated persisted field while
 * keeping user configuration (agent settings + roster) and all deterministic
 * fields (原版日记/kojoMemory) intact.
 */
import { describe, expect, it } from "vitest";
import { clearAiGeneratedState, ensureAgentRuntime } from "../../../runtime/agent/init.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

describe("clearAiGeneratedState (问题3)", () => {
  it("wipes cognition, decisions, ledger, experiences and story content", () => {
    const state = buildSeededGameState();
    const runtime = ensureAgentRuntime(state);
    runtime.settings.masterEnabled = true;
    runtime.cognitions[3] = {
      observations: [{ id: "o1", tick: 1 } as never],
      memories: [{ id: "m1" } as never],
      reflections: [],
      goals: [],
      diaries: [{ id: "d1" } as never],
      lastUpdatedTick: 1,
    };
    runtime.acceptedDecisions = [{ id: "dec1" } as never];
    runtime.decisionSeq = 7;
    runtime.dailyLedger.relationshipStart = { "3:0": 100 } as never;
    state.acceptedExperiences = [{ id: "exp1" } as never];
    state.storyProgram = { id: "p1" } as never;
    state.narrativeEvents = [{ id: "n1" } as never];
    state.storyArcs = [{ id: "a1" } as never];
    state.storyTemplateFavorites = ["t1"];

    const cleared = clearAiGeneratedState(state);

    expect(cleared).not.toBe(state);
    expect(cleared.agentRuntime?.cognitions).toEqual({});
    expect(cleared.agentRuntime?.acceptedDecisions).toEqual([]);
    expect(cleared.agentRuntime?.decisionSeq).toBe(0);
    expect(cleared.agentRuntime?.dailyLedger).toBeDefined();
    expect(cleared.agentRuntime?.settings.masterEnabled).toBe(true);
    expect(cleared.acceptedExperiences).toEqual([]);
    expect(cleared.storyProgram).toBeNull();
    expect(cleared.narrativeEvents).toEqual([]);
    expect(cleared.storyArcs).toEqual([]);
    expect(cleared.storyTemplateFavorites).toEqual([]);
    // Input state untouched (pure function).
    expect(state.acceptedExperiences).toHaveLength(1);
    expect(state.agentRuntime?.cognitions[3]).toBeDefined();
  });

  it("keeps user config (roster) and deterministic fields", () => {
    const state = buildSeededGameState();
    const runtime = ensureAgentRuntime(state);
    runtime.activeRoster = [3, 5];
    runtime.rosterSelectedDay = 2;
    runtime.settings.maxActiveAgents = 4;
    // Deterministic (原版) data must survive:
    state.charaDiaries = { 3: { 0: "角色日记（作者）" } } as never;
    state.kojoMemory = { 3: { FIRSTTIME: 1 } } as never;

    const cleared = clearAiGeneratedState(state);

    expect(cleared.agentRuntime?.activeRoster).toEqual([3, 5]);
    expect(cleared.agentRuntime?.rosterSelectedDay).toBe(2);
    expect(cleared.agentRuntime?.settings.maxActiveAgents).toBe(4);
    expect((cleared.charaDiaries as never as Record<number, Record<number, string>>)[3]?.[0])
      .toBe("角色日记（作者）");
    expect((cleared.kojoMemory as never as Record<number, Record<string, number>>)[3]?.FIRSTTIME)
      .toBe(1);
  });
});
