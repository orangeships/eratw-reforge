// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { buildInitialState } from "../state/game-state-store.js";
import {
  cancelSceneAmbientRequest,
  configureSceneAmbientProviderForTests,
  dismissSceneAmbientForParticipant,
  generateSceneAmbient,
  prepareSceneAmbientRequest,
  recordSceneAmbientHistory,
  resetSceneAmbientRuntime,
} from "./ambient-runtime.js";
import { useSceneAmbientStore } from "./ambient-store.js";
import { useAiStore } from "./store.js";

const router = {
  collect: () => [],
  collectDetailed: () => ({
    status: "not-authored" as const,
    lines: [],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  }),
} as unknown as DialogueRouter;

describe("scene ambient runtime", () => {
  beforeEach(() => {
    resetSceneAmbientRuntime();
    useAiStore.getState().resetEphemeral();
    useAiStore.getState().updateSettings({ enabled: true, ambientEnabled: true, timeoutMs: 5_000 });
  });
  afterEach(() => {
    resetSceneAmbientRuntime();
    useAiStore.getState().updateSettings({ enabled: false, ambientEnabled: false });
  });

  function prepared() {
    const state = buildInitialState(1);
    state.charas[1]!.location = state.master.location;
    const request = prepareSceneAmbientRequest({
      sceneEpoch: 1,
      state,
      router,
      seed: 1,
      opportunity: {
        trigger: "location-idle",
        mode: "character-dialogue",
        kind: "address-player",
        location: state.master.location,
        participantIds: [1],
        initiatorId: 1,
        probability: 0.07,
      },
    });
    if (!request) throw new Error("expected a prepared request");
    return { state, request };
  }

  it("includes the shared player-facing writing rules in ambient dialogue", () => {
    const { request } = prepared();
    expect(request.completion.system).toContain("不是A，而是B");
    expect(request.completion.system).toContain("适度文学性的叙述承载情绪");
  });

  it("streams only completed safe lines and leaves GameState/eventLog unchanged", async () => {
    const { state, request } = prepared();
    const before = JSON.stringify(state);
    configureSceneAmbientProviderForTests({
      complete: async (_completion, _signal, onPartial) => {
        onPartial?.('{"lines":[{"participantId":1,"form":"speech","text":"未完成');
        onPartial?.('{"lines":[{"participantId":1,"form":"speech","text":"完整的一句。"}]}');
        return '{"lines":[{"participantId":1,"form":"speech","text":"完整的一句。"}]}';
      },
    });
    const partials: string[][] = [];
    const lines = await generateSceneAmbient(request, (partial) => partials.push(partial.map((line) => line.text)));
    expect(partials).toEqual([["完整的一句。"]]);
    expect(lines.map((line) => line.text)).toEqual(["完整的一句。"]) ;
    expect(JSON.stringify(state)).toBe(before);
    expect(useAiStore.getState().interactionHistory).toEqual([]);
    recordSceneAmbientHistory({ prepared: request, state, lines });
    expect(useAiStore.getState().interactionHistory).toHaveLength(1);
    expect(useAiStore.getState().interactionHistory[0]).toMatchObject({
      mode: "character-dialogue",
      initiativeKind: "address-player",
    });
  });

  it("dismisses a participant's overhead entry when the player addresses them", () => {
    const store = useSceneAmbientStore.getState();
    store.beginLocationSession("神社");
    store.startRequest("overhead", {
      trigger: "location-idle",
      mode: "character-dialogue",
      kind: "address-player",
      location: "神社",
      participantIds: [1],
      initiatorId: 1,
      probability: 1,
    });
    store.completeRequest("overhead", [{ participantId: 1, form: "speech", text: "在吗？" }], 1);
    expect(dismissSceneAmbientForParticipant(2)).toBe(false);
    expect(useSceneAmbientStore.getState().session?.entry).not.toBeNull();
    expect(dismissSceneAmbientForParticipant(1)).toBe(true);
    expect(useSceneAmbientStore.getState().session?.entry).toBeNull();
  });

  it("fails silently at the runtime boundary for invalid final output", async () => {
    const { request } = prepared();
    configureSceneAmbientProviderForTests({ complete: async () => "not-json" });
    await expect(generateSceneAmbient(request)).rejects.toThrow(/valid JSON/);
    expect(useAiStore.getState().debugEntries[0]).toMatchObject({
      feature: "ambient-initiative",
      status: "error",
    });
  });

  it("supports cancellation and records it distinctly", async () => {
    const { request } = prepared();
    configureSceneAmbientProviderForTests({
      complete: (_completion, signal) => new Promise<string>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
    });
    const running = generateSceneAmbient(request);
    cancelSceneAmbientRequest(request.requestId);
    await expect(running).rejects.toThrow();
    expect(useAiStore.getState().debugEntries[0]).toMatchObject({ status: "cancelled" });
  });
});
