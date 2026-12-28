// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import {
  selectAmbientInitiativeOpportunity,
  type AmbientInitiativeKind,
} from "../../../modernization/runtime/world/ambient-initiative.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { ambientEligibleCandidates } from "./ambient-eligibility.js";
import { configureSceneAmbientProviderForTests, resetSceneAmbientRuntime } from "./ambient-runtime.js";
import { useSceneAmbientStore } from "./ambient-store.js";
import { currentAiCharacterProfile, useAiStore } from "./store.js";
import {
  AMBIENT_POST_PAINT_DELAY_MS,
  sceneAmbientAttemptSeed,
  useSceneAmbient,
} from "./use-scene-ambient.js";

const router = {
  collect: () => [],
  collectDetailed: () => ({
    status: "not-authored" as const,
    lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  }),
} as unknown as DialogueRouter;

function responseFor(kind: AmbientInitiativeKind): string {
  const text = kind === "question-player" ? "今天过得还好吗？" : "风声停了一瞬。";
  return JSON.stringify({ lines: [{ participantId: 1, form: "speech", text }] });
}

function triggerableState() {
  const state = buildInitialState(1);
  for (const slot of Object.values(state.charas)) slot.location = "别处";
  state.charas[1]!.location = state.master.location;
  const candidates = ambientEligibleCandidates(state, (id) => currentAiCharacterProfile(id).enabled);
  for (let tick = 0; tick < 20_000; tick += 1) {
    const opportunity = selectAmbientInitiativeOpportunity({
      trigger: "interaction-ended",
      seed: sceneAmbientAttemptSeed(1, tick, "interaction-ended", 1),
      nowMs: 0,
      location: state.master.location,
      candidates,
      relationOf: () => 0,
      scenePublishedCount: 0,
      requestInFlight: false,
    });
    if (opportunity) {
      state.time.tickValue = tick;
      return { state, kind: opportunity.kind, mode: opportunity.mode };
    }
  }
  throw new Error("no triggerable interaction-ended seed found");
}

function Harness({ formal, exclusive }: { formal: boolean; exclusive: boolean }) {
  const state = useGameStateStore((entry) => entry.state)!;
  const ambient = useSceneAmbient({
    state,
    router,
    formalInteractionActive: formal,
    exclusiveSurfaceActive: exclusive,
  });
  return ambient ? (
    <div data-testid="ambient-lines" data-mode={ambient.mode}>
      {ambient.lines.map((line) => line.text).join("|")}
    </div>
  ) : null;
}

describe("useSceneAmbient lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    resetSceneAmbientRuntime();
    useSceneAmbientStore.setState({ epochCounter: 0, session: null });
    useAiStore.getState().resetEphemeral();
    useAiStore.getState().updateSettings({ enabled: true, ambientEnabled: true, timeoutMs: 5_000 });
  });
  afterEach(() => {
    cleanup();
    resetSceneAmbientRuntime();
    useAiStore.getState().updateSettings({ enabled: false, ambientEnabled: false });
    vi.useRealTimers();
  });

  it("does not request under formal UI and restores completed output after an exclusive surface closes", async () => {
    const { state, kind, mode } = triggerableState();
    useGameStateStore.setState({ state });
    const complete = vi.fn(async () => responseFor(kind));
    configureSceneAmbientProviderForTests({ complete });
    const view = render(<Harness formal exclusive={false} />);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(complete).not.toHaveBeenCalled();

    await act(async () => { view.rerender(<Harness formal={false} exclusive={false} />); });
    // Prompt preparation is deliberately deferred so the dismissed dialogue
    // box gets a paint before authored voice samples are collected.
    expect(complete).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(AMBIENT_POST_PAINT_DELAY_MS + 40); });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("ambient-lines").getAttribute("data-mode")).toBe(mode);
    expect(screen.getByTestId("ambient-lines")).toHaveTextContent(kind === "question-player" ? "今天过得还好吗？" : "风声停了一瞬。");

    view.rerender(<Harness formal={false} exclusive />);
    expect(screen.queryByTestId("ambient-lines")).toBeNull();
    view.rerender(<Harness formal={false} exclusive={false} />);
    expect(screen.getByTestId("ambient-lines")).toBeTruthy();
  });

  it("cancels a pending request and removes completed partial lines when formal dialogue opens", async () => {
    const { state, kind, mode } = triggerableState();
    useGameStateStore.setState({ state });
    let started!: () => void;
    const startedPromise = new Promise<void>((resolve) => { started = resolve; });
    configureSceneAmbientProviderForTests({
      complete: (_request, signal, onPartial) => new Promise<string>((_resolve, reject) => {
        onPartial?.(responseFor(kind));
        started();
        signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      }),
    });
    const view = render(<Harness formal exclusive={false} />);
    view.rerender(<Harness formal={false} exclusive={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(AMBIENT_POST_PAINT_DELAY_MS + 40); });
    await act(async () => { await startedPromise; });
    expect(screen.getByTestId("ambient-lines")).toBeTruthy();
    expect(screen.getByTestId("ambient-lines").getAttribute("data-mode")).toBe(mode);
    await act(async () => { view.rerender(<Harness formal exclusive={false} />); });
    expect(screen.queryByTestId("ambient-lines")).toBeNull();
    expect(useSceneAmbientStore.getState().session?.entry).toBeNull();
  });

  it("cancels a deferred attempt when formal dialogue reopens before preparation", async () => {
    const { state } = triggerableState();
    useGameStateStore.setState({ state });
    const complete = vi.fn(async () => '{"lines":[]}');
    configureSceneAmbientProviderForTests({ complete });
    const view = render(<Harness formal exclusive={false} />);

    view.rerender(<Harness formal={false} exclusive={false} />);
    view.rerender(<Harness formal exclusive={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(AMBIENT_POST_PAINT_DELAY_MS + 80); });

    expect(complete).not.toHaveBeenCalled();
  });
});
