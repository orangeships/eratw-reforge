import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLazyMaterializationContext } from "../../../modernization/runtime/agent/index.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import {
  cancelLazyMaterialization,
  configureLazyMaterializationProviderForTests,
  prepareCharacterForEncounter,
  type LazyMaterializationHost,
} from "./lazy-materialization.js";

afterEach(() => {
  cancelLazyMaterialization("test cleanup");
  configureLazyMaterializationProviderForTests(null);
  useAiStore.setState({ settings: DEFAULT_AI_SETTINGS, debugEntries: [], interactionHistory: [], s4EvaluationEntries: [] });
  window.localStorage.removeItem("eratw:s4-evaluation:v1");
});

function validSettings() {
  return {
    ...DEFAULT_AI_SETTINGS,
    enabled: true,
    lazyMaterializationEnabled: true,
    baseUrl: "http://example.test/v1",
    model: "test-model",
  };
}

describe("Lazy materialization FIFO", () => {
  it("returns before provider work and keeps peak provider concurrency at one", async () => {
    const state = buildInitialState(1);
    let active = 0;
    let peak = 0;
    const complete = vi.fn(async (request: { user: string }) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      const schema = JSON.parse(request.user).schema;
      return JSON.stringify({ ...schema, experiences: [] });
    });
    configureLazyMaterializationProviderForTests({ complete });
    const committed: number[] = [];
    const host: LazyMaterializationHost = {
      reserve(characterId, trigger, generation) {
        const context = buildLazyMaterializationContext({
          state, characterId, windowStartTick: 100, windowEndTick: 480,
        });
        return { reservation: {
          requestId: `request-${characterId}`,
          generation,
          characterId,
          trigger,
          context,
          stateSnapshot: state,
          settings: validSettings(),
        } };
      },
      commit(reservation) {
        committed.push(reservation.characterId);
        return 0;
      },
    };

    prepareCharacterForEncounter(1, "encounter", host);
    prepareCharacterForEncounter(2, "encounter", host);
    prepareCharacterForEncounter(3, "debug", host);
    expect(complete).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(committed).toEqual([1, 2, 3]));
    expect(complete).toHaveBeenCalledTimes(3);
    expect(peak).toBe(1);
  });

  it("does not open a second provider slot until an aborted provider settles", async () => {
    const state = buildInitialState(1);
    const pending: Array<{ schema: Record<string, unknown>; resolve: (value: string) => void }> = [];
    const complete = vi.fn((request: { user: string }) => new Promise<string>((resolve) => {
      pending.push({ schema: JSON.parse(request.user).schema, resolve });
    }));
    configureLazyMaterializationProviderForTests({ complete });
    const committed: number[] = [];
    const host: LazyMaterializationHost = {
      reserve(characterId, trigger, generation) {
        const context = buildLazyMaterializationContext({
          state, characterId, windowStartTick: 100, windowEndTick: 480,
        });
        return { reservation: {
          requestId: `cancel-slot-${characterId}`, generation, characterId, trigger, context,
          stateSnapshot: state, settings: validSettings(),
        } };
      },
      commit(reservation) {
        committed.push(reservation.characterId);
        return 0;
      },
    };

    prepareCharacterForEncounter(1, "encounter", host);
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    cancelLazyMaterialization("replace generation");
    prepareCharacterForEncounter(2, "encounter", host);
    await Promise.resolve();
    await Promise.resolve();
    expect(complete).toHaveBeenCalledTimes(1);

    pending[0].resolve(JSON.stringify({ ...pending[0].schema, experiences: [] }));
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(2));
    pending[1].resolve(JSON.stringify({ ...pending[1].schema, experiences: [] }));
    await vi.waitFor(() => expect(committed).toEqual([2]));
  });

  it("cancels an in-flight proposal so it cannot commit", async () => {
    const state = buildInitialState(1);
    let resolveProvider!: (value: string) => void;
    configureLazyMaterializationProviderForTests({
      complete: vi.fn(() => new Promise<string>((resolve) => { resolveProvider = resolve; })),
    });
    const commit = vi.fn(() => 0);
    const host: LazyMaterializationHost = {
      reserve(characterId, trigger, generation) {
        const context = buildLazyMaterializationContext({
          state, characterId, windowStartTick: 100, windowEndTick: 480,
        });
        return { reservation: {
          requestId: "cancel-me", generation, characterId, trigger, context,
          stateSnapshot: state, settings: validSettings(),
        } };
      },
      commit,
    };
    prepareCharacterForEncounter(1, "encounter", host);
    await vi.waitFor(() => expect(resolveProvider).toBeTypeOf("function"));
    cancelLazyMaterialization("load");
    resolveProvider(JSON.stringify({}));
    await Promise.resolve();
    await Promise.resolve();
    expect(commit).not.toHaveBeenCalled();
    expect(useAiStore.getState().debugEntries[0]).toMatchObject({ status: "cancelled" });
  });
});

describe("store reservation boundary", () => {
  it("skips 179 minutes and reserves exactly at 180 without blocking", async () => {
    const complete = vi.fn(async (request: { user: string }) => {
      const schema = JSON.parse(request.user).schema;
      return JSON.stringify({ ...schema, experiences: [{ summary: "灵梦独自整理了一会儿思绪。", participantIds: [1] }] });
    });
    configureLazyMaterializationProviderForTests({ complete });
    useAiStore.setState({ settings: validSettings(), debugEntries: [], interactionHistory: [] });

    const short = buildInitialState(1);
    short.agentRuntime!.settings.masterEnabled = true;
    short.agentRuntime!.activeRoster = [1];
    short.agentRuntime!.materialization.lastSeenTicks[1] = short.time.tickValue - 179;
    useGameStateStore.setState({ state: short });
    useGameStateStore.getState().prepareCharacterForEncounterAction(1, "debug");
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    expect(useGameStateStore.getState().state?.agentRuntime?.materialization.requestCount).toBe(0);

    const exact = buildInitialState(1);
    exact.agentRuntime!.settings.masterEnabled = true;
    exact.agentRuntime!.activeRoster = [1];
    exact.agentRuntime!.materialization.lastSeenTicks[1] = exact.time.tickValue - 180;
    const canonicalBefore = {
      tick: exact.time.tickValue,
      money: exact.money,
    };
    useGameStateStore.setState({ state: exact });
    useGameStateStore.getState().prepareCharacterForEncounterAction(1, "debug");
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(
      useGameStateStore.getState().state?.agentRuntime?.materialization.materializedThroughTicks[1],
    ).toBe(exact.time.tickValue));
    expect(useGameStateStore.getState().state?.agentRuntime?.materialization.requestCount).toBe(1);
    const after = useGameStateStore.getState().state!;
    expect(after.acceptedExperiences).toHaveLength(1);
    expect(after.acceptedExperiences?.[0]).toMatchObject({
      factClass: "character-soft", kind: "freeform-interaction", actorIds: [1], participantIds: [1],
    });
    const metric = useAiStore.getState().debugEntries.find((entry) => entry.status === "success");
    expect(metric).toMatchObject({
      feature: "agent-materialization",
      gameDayIndex: exact.time.dayIndex,
      gameTick: exact.time.tickValue,
      lazyTrigger: "debug",
      providerStarted: true,
      acceptedCount: 1,
      tokenUsage: { source: "estimated" },
    });
    expect(metric?.experienceBytesDelta).toBeGreaterThan(0);
    expect(metric?.saveBytesDelta).toBeGreaterThan(0);
    expect(useAiStore.getState().s4EvaluationEntries.at(-1)).toMatchObject({
      requestId: metric?.requestId,
      acceptedCount: 1,
      providerStarted: true,
    });
    expect(window.localStorage.getItem("eratw:s4-evaluation:v1")).not.toContain("schema");
    expect({ tick: after.time.tickValue, money: after.money })
      .toEqual(canonicalBefore);
    // Accepted experience now projects synchronously into the cognition sidecar.
    // The gameplay clock and money remain unchanged by materialization.
    expect(after.agentRuntime!.cognitions[1]?.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "experience:freeform-interaction" }),
    ]));
  });

  it("consumes at most three stable-character reservations per day", async () => {
    const complete = vi.fn((_request: unknown, signal: AbortSignal) => new Promise<string>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    configureLazyMaterializationProviderForTests({ complete });
    useAiStore.setState({ settings: validSettings(), debugEntries: [], interactionHistory: [] });
    const current = buildInitialState(1);
    current.agentRuntime!.settings.masterEnabled = true;
    current.agentRuntime!.activeRoster = [1, 2, 3, 4];
    for (const charaNum of [1, 2, 3, 4]) {
      current.agentRuntime!.materialization.lastSeenTicks[charaNum] = current.time.tickValue - 180;
    }
    useGameStateStore.setState({ state: current });
    for (const charaNum of [1, 2, 3, 4]) {
      useGameStateStore.getState().prepareCharacterForEncounterAction(charaNum, "debug");
    }
    await vi.waitFor(() => expect(
      useGameStateStore.getState().state?.agentRuntime?.materialization.requestCount,
    ).toBe(3));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(useGameStateStore.getState().state?.agentRuntime?.materialization.requestedCharaNums)
      .toEqual([1, 2, 3]);
    expect(useAiStore.getState().debugEntries.some((entry) =>
      entry.target === 4 && entry.status === "skipped" && entry.skipReason?.includes("budget"))).toBe(true);
    cancelLazyMaterialization("test done");
  });

  it("cancels reserved work when Lazy is disabled outside the settings popup", async () => {
    let resolveProvider!: (value: string) => void;
    let responseSchema!: Record<string, unknown>;
    configureLazyMaterializationProviderForTests({
      complete: vi.fn((request: { user: string }) => {
        responseSchema = JSON.parse(request.user).schema;
        return new Promise<string>((resolve) => { resolveProvider = resolve; });
      }),
    });
    useAiStore.setState({ settings: validSettings(), debugEntries: [], interactionHistory: [] });
    const current = buildInitialState(1);
    current.agentRuntime!.settings.masterEnabled = true;
    current.agentRuntime!.activeRoster = [1];
    current.agentRuntime!.materialization.lastSeenTicks[1] = current.time.tickValue - 180;
    useGameStateStore.setState({ state: current });

    useGameStateStore.getState().prepareCharacterForEncounterAction(1, "debug");
    await vi.waitFor(() => expect(resolveProvider).toBeTypeOf("function"));
    useAiStore.setState({
      settings: { ...useAiStore.getState().settings, lazyMaterializationEnabled: false },
    });
    resolveProvider(JSON.stringify({ ...responseSchema, experiences: [{ summary: "灵梦独自读了会儿书。", participantIds: [1] }] }));
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries[0]?.status).toBe("cancelled"));
    expect(useGameStateStore.getState().state?.acceptedExperiences).toEqual([]);
    expect(useGameStateStore.getState().state?.agentRuntime?.materialization.materializedThroughTicks[1])
      .toBeUndefined();
  });

  it("merges a Lazy result over newer Night-owned cognition without replacing it", async () => {
    let resolveProvider!: (value: string) => void;
    let responseSchema!: Record<string, unknown>;
    configureLazyMaterializationProviderForTests({
      complete: vi.fn((request: { user: string }) => {
        responseSchema = JSON.parse(request.user).schema;
        return new Promise<string>((resolve) => { resolveProvider = resolve; });
      }),
    });
    useAiStore.setState({ settings: validSettings(), debugEntries: [], interactionHistory: [] });
    const current = buildInitialState(1);
    current.agentRuntime!.settings.masterEnabled = true;
    current.agentRuntime!.activeRoster = [1];
    current.agentRuntime!.materialization.lastSeenTicks[1] = current.time.tickValue - 180;
    useGameStateStore.setState({ state: current });
    useGameStateStore.getState().prepareCharacterForEncounterAction(1, "debug");
    await vi.waitFor(() => expect(resolveProvider).toBeTypeOf("function"));

    const nightCommitted = structuredClone(useGameStateStore.getState().state!);
    nightCommitted.agentRuntime!.cognitions[1] = {
      observations: [],
      memories: [],
      reflections: [],
      goals: [],
      diaries: [],
      lastUpdatedTick: 777,
    };
    useGameStateStore.setState({ state: nightCommitted });
    resolveProvider(JSON.stringify({ ...responseSchema, experiences: [{ summary: "灵梦回想了今天的事情。", participantIds: [1] }] }));

    await vi.waitFor(() => expect(useGameStateStore.getState().state?.acceptedExperiences).toHaveLength(1));
    expect(useGameStateStore.getState().state?.agentRuntime?.cognitions[1]?.lastUpdatedTick).toBe(777);
  });
});
