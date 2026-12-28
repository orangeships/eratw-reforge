// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { configureIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { buildInitialState, useGameStateStore } from "./game-state-store.js";
import {
  configureAiProviderForTests,
  resetAiKojoRuntimeForTests,
} from "../ai/kojo-runtime.js";
import {
  cancelLazyMaterialization,
  configureLazyMaterializationProviderForTests,
} from "../ai/lazy-materialization.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "../ai/store.js";

const NOT_AUTHORED_ROUTER = {
  collect: () => [],
  resolveEventKojo: () => [],
  collectDetailed: () => ({
    status: "not-authored" as const,
    lines: [],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  }),
} as unknown as DialogueRouter;

function streamingSettings() {
  return {
    ...DEFAULT_AI_SETTINGS,
    enabled: true,
    lazyMaterializationEnabled: true,
    baseUrl: "http://example.test/v1",
    model: "test-model",
    timeoutMs: 10_000,
  };
}

afterEach(() => {
  cancelLazyMaterialization("test cleanup");
  configureLazyMaterializationProviderForTests(null);
  useAiStore.setState({
    settings: DEFAULT_AI_SETTINGS,
    debugEntries: [],
    interactionHistory: [],
    s4EvaluationEntries: [],
  });
});

describe("async commit guard while realtime AI kojo streams", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useGameStateStore.getState().reset();
    resetAiKojoRuntimeForTests();
    configureIntent({ dialogueRouter: NOT_AUTHORED_ROUTER });
  });

  it.each(["global", "agent", "reset"] as const)("does not lose or repeat a pending COM300 on %s", async mode => {
    let finish!: (text: string) => void;
    const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    configureAiProviderForTests({ complete });
    useAiStore.setState({ settings: streamingSettings(), debugEntries: [], interactionHistory: [] });
    const get = useGameStateStore.getState;
    get().newGame();
    const state = get().state!;
    state.charas[1]!.location = state.master.location;
    const start = state.time.tickValue;
    expect(state.aiPresentationActive).toBe(true);
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(get().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    expect(get().state!.time.tickValue).toBe(start);

    if (mode === "global") useAiStore.getState().updateSettings({ enabled: false });
    if (mode === "agent") get().updateAgentSettingsAction({ masterEnabled: true });
    if (mode === "reset") get().newGame();
    const tick = mode === "reset" ? start : start + 10;
    expect(get().state!.time.tickValue).toBe(tick);
    expect(get().dialogueQueue.some(s => s.aiRequestId !== undefined)).toBe(false);
    if (mode === "agent") expect(get().state!.agentRuntime!.settings.masterEnabled).toBe(true);
    if (mode === "global") expect(get().state!.aiPresentationActive).toBeUndefined();
    finish(JSON.stringify({ lines: [{ text: "过期回复" }] }));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(get().state!.time.tickValue).toBe(tick);
    expect(JSON.stringify(get().dialogueQueue)).not.toContain("过期回复");
    if (mode === "global") {
      get().clearCompletedDialogueBeforeNavigationAction();
      get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      expect(get().state!.time.tickValue).toBe(tick + 10);
      expect(complete).toHaveBeenCalledTimes(1);
    }
  });

  it("settles COM300 when a subscriber disables AI as the pending reader opens", () => {
    const complete = vi.fn(async () => JSON.stringify({ lines: [{ text: "不应启动。" }] }));
    configureAiProviderForTests({ complete });
    useAiStore.setState({ settings: streamingSettings() });
    const get = useGameStateStore.getState;
    get().newGame();
    const state = get().state!;
    state.charas[1]!.location = state.master.location;
    const start = state.time.tickValue;
    const unsubscribe = useGameStateStore.subscribe(ui => {
      if (!ui.dialogueQueue.some(session => session.aiRequestId && session.aiSettlesCommand)) return;
      unsubscribe();
      useAiStore.getState().updateSettings({ enabled: false });
    });
    try {
      get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      expect(get().state!.aiPresentationActive).toBeUndefined();
      expect(get().state!.time.tickValue).toBe(start + 10);
      expect(get().dialogueQueue.some(session => session.aiRequestId)).toBe(false);
      expect(complete).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it.each(["success", "failure"] as const)("publishes final COM300 dialogue and its cost together before a subscriber changes AI mode (%s)", async outcome => {
    let finish!: (response: string) => void;
    const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    configureAiProviderForTests({ complete });
    useAiStore.setState({ settings: streamingSettings() });
    const get = useGameStateStore.getState;
    get().newGame();
    const state = get().state!;
    state.charas[1]!.location = state.master.location;
    const start = state.time.tickValue;
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const requestId = get().dialogueQueue[0]?.aiRequestId;
    expect(requestId).toBeTruthy();
    const ticksAtCompletion: number[] = [];
    const unsubscribe = useGameStateStore.subscribe((ui, previous) => {
      if (previous.dialogueQueue[0]?.aiRequestId !== requestId || ui.dialogueQueue[0]?.aiRequestId) return;
      ticksAtCompletion.push(ui.state!.time.tickValue);
      useAiStore.getState().updateSettings({ enabled: false });
    });
    try {
      finish(outcome === "success" ? JSON.stringify({ lines: [{ text: "我听到了。" }] }) : "invalid final response");
      await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      expect(ticksAtCompletion).toEqual([start + 10]);
      expect(get().state!.time.tickValue).toBe(start + 10);
      expect(get().state!.aiPresentationActive).toBeUndefined();
      if (outcome === "success") {
        expect(get().pendingArrivalEvents).toContainEqual(expect.objectContaining({ text: "我听到了。", origin: "ai" }));
      } else {
        expect((get().pendingArrivalEvents ?? []).some(event => event.kind === "DIALOGUE_LINE" && event.origin === "ai")).toBe(false);
      }
    } finally {
      unsubscribe();
    }
  });

  it.each([false, true])("retires a background hook without replacing the active reader (world changed %s)", async changed => {
    let finish!: (response: string) => void;
    const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    configureAiProviderForTests({ complete });
    useAiStore.setState({ settings: streamingSettings() });
    const get = useGameStateStore.getState;
    get().newGame();
    const state = get().state!;
    state.charas[1]!.location = state.master.location;
    state.narrativeHooks = [{ version: 1, id: "book", storyId: "books", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending" }];
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const waiting = get().dialogueQueue[0]!;
    expect(waiting.id).toContain("story-hook");
    const foreground = { ...waiting, id: "event:foreground", owner: "event" as const, aiRequestId: undefined,
      aiSettlesCommand: false, transcript: [{ kind: "NARRATION" as const, timestamp: 1, text: "仍在阅读。" }] };
    const live = changed ? { ...state, time: { ...state.time, tickValue: state.time.tickValue + 90 } } : state;
    useGameStateStore.setState({ state: live, dialogueQueue: [foreground, waiting], pendingArrivalEvents: foreground.transcript });
    const ticks: number[] = [];
    const unsubscribe = useGameStateStore.subscribe((ui, previous) => {
      if (previous.dialogueQueue[1]?.aiRequestId !== waiting.aiRequestId || ui.dialogueQueue[1]?.aiRequestId) return;
      ticks.push(ui.state!.time.tickValue);
    });
    try {
      finish(JSON.stringify({ lines: [{ text: "请帮我找书。" }],
        hookResult: { hookId: "book", revision: 1, disposition: "raise", lineIds: ["reply:0"] } }));
      await vi.waitFor(() => expect(get().dialogueQueue.some(session => session.aiRequestId)).toBe(false));
      expect(get().dialogueQueue[0]).toBe(foreground);
      expect(get().pendingArrivalEvents).toEqual(foreground.transcript);
      expect(get().state!.narrativeHooks![0]!.lastReceipt).toBeUndefined();
      expect(ticks).toEqual([changed ? live.time.tickValue : state.time.tickValue + 10]);
      if (changed) {
        expect(get().state).toBe(live);
        expect(get().dialogueQueue).toEqual([foreground]);
      }
    } finally {
      unsubscribe();
    }
  });

  it("allows time to advance during free chat and keeps the newer turn when the reply arrives", async () => {
    let finish!: (response: string) => void;
    const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    configureAiProviderForTests({ complete });
    useAiStore.setState({ settings: streamingSettings() });
    const get = useGameStateStore.getState;
    get().newGame();
    const state = get().state!;
    state.charas[1]!.location = state.master.location;
    const start = state.time.tickValue;
    expect(get().startAiChatAction(1, "你在看什么？")).toBe(true);
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const chat = get().dialogueQueue[0]!;
    expect(chat.aiRequestId).toBeTruthy();
    expect(chat.aiSettlesCommand).not.toBe(true);
    get().applyIntentAction({ kind: "NOOP", reason: "wait during chat" });
    const advanced = get().state!.time.tickValue;
    expect(advanced).toBeGreaterThan(start);
    expect(get().dialogueQueue[0]?.aiRequestId).toBe(chat.aiRequestId);
    finish(JSON.stringify({ lines: [{ text: "我在看云。" }] }));
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(get().dialogueQueue[0]?.id).toBe(chat.id);
    expect(get().pendingArrivalEvents).toContainEqual(expect.objectContaining({ text: "我在看云。", origin: "ai" }));
    expect(get().state!.time.tickValue).toBe(advanced);
  });

  it("defers lazy reserve while a command kojo streams and allows it once settled", async () => {
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: () => new Promise<string>((resolve) => { finish = resolve; }),
    });
    configureLazyMaterializationProviderForTests({
      complete: vi.fn(async (request: { user: string }) => {
        const schema = JSON.parse(request.user).schema;
        return JSON.stringify({ ...schema, experiences: [] });
      }),
    });
    useAiStore.setState({ settings: streamingSettings(), debugEntries: [], interactionHistory: [] });

    const state = buildInitialState(100);
    state.charas[1]!.location = state.master.location;
    state.agentRuntime!.settings.masterEnabled = true;
    state.agentRuntime!.activeRoster = [1];
    state.agentRuntime!.materialization.lastSeenTicks[1] = state.time.tickValue - 180;
    useGameStateStore.setState({ state });

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    await vi.waitFor(() =>
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy(),
    );
    const streamingState = useGameStateStore.getState().state;

    // Reserve is skipped without touching the state object: the streaming
    // command AI owns state identity until its settlement publishes.
    useGameStateStore.getState().prepareCharacterForEncounterAction(1, "debug");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(useGameStateStore.getState().state).toBe(streamingState);
    expect(useAiStore.getState().debugEntries.find(
      (entry) => entry.feature === "agent-materialization",
    )).toMatchObject({ status: "skipped", skipReason: "realtime AI kojo streaming" });

    finish(JSON.stringify({ lines: [{ text: "AI 口上完成。" }] }));
    await vi.waitFor(() =>
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(),
    );
    const settledState = useGameStateStore.getState().state;

    // The guard only defers: the same reservation succeeds after the stream.
    useGameStateStore.getState().prepareCharacterForEncounterAction(1, "debug");
    await vi.waitFor(() => expect(
      useGameStateStore.getState().state?.agentRuntime?.materialization.requestCount,
    ).toBe(1));
    expect(useGameStateStore.getState().state).not.toBe(settledState);
    cancelLazyMaterialization("test done");
  });
});
