// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import { CharacterCardEditor } from "./CharacterCardEditor.js";
import type { AiProvider } from "./types.js";
import { resetCommandTimingsForTests } from "./command-perf.js";

function stubProvider(raw: string, calls: string[][]): AiProvider {
  return {
    async complete(request, signal) {
      void signal;
      calls.push([request.system, request.user]);
      return raw;
    },
  };
}

describe("CharacterCardEditor", () => {
  beforeEach(() => {
    resetCommandTimingsForTests();
    useAiStore.getState().updateSettings({
      enabled: true, baseUrl: "http://localhost", model: "test-model", apiKey: "k",
      characterCardOverrides: {},
    });
  });
  afterEach(() => {
    cleanup();
    useAiStore.getState().updateSettings({ characterCardOverrides: {}, presetCardDisabledFields: {} });
  });

  it("previews a structured delta and persists it on apply", async () => {
    // This fixture removes a preset entry. The default card hides never_say.
    useAiStore.getState().updateSettings({ presetCardDisabledFields: { "1": [] } });
    const calls: string[][] = [];
    const provider = stubProvider(JSON.stringify({
      append: { core_traits: ["测试特质"] },
      remove: ["never_say-1"],
    }), calls);
    const state = buildInitialState(1);
    render(<CharacterCardEditor state={state} charaNum={1} provider={provider} />);

    fireEvent.change(screen.getByTestId("ai-card-intent"), { target: { value: "加一条测试特质，别提那件事" } });
    fireEvent.click(screen.getByTestId("ai-card-generate"));
    await waitFor(() => expect(screen.getByTestId("ai-card-proposal")).toBeTruthy());

    const proposal = screen.getByTestId("ai-card-proposal").textContent!;
    expect(proposal).toContain("＋ 测试特质");
    expect(proposal).toContain("− 不要说");

    fireEvent.click(screen.getByTestId("ai-card-apply"));
    await waitFor(() => expect(screen.queryByTestId("ai-card-proposal")).toBeNull());
    const override = useAiStore.getState().settings.characterCardOverrides["1"]!;
    expect(override.append!.core_traits).toEqual(["测试特质"]);
    expect(override.remove!.never_say).toHaveLength(1);
    expect(screen.getByTestId("ai-card-reset")).toBeTruthy();
  });

  it("restores the original card", async () => {
    const calls: string[][] = [];
    const provider = stubProvider(JSON.stringify({ append: { never_say: ["不谈薪水"] } }), calls);
    const state = buildInitialState(1);
    render(<CharacterCardEditor state={state} charaNum={1} provider={provider} />);
    fireEvent.change(screen.getByTestId("ai-card-intent"), { target: { value: "别提薪水" } });
    fireEvent.click(screen.getByTestId("ai-card-generate"));
    await waitFor(() => expect(screen.getByTestId("ai-card-proposal")).toBeTruthy());
    fireEvent.click(screen.getByTestId("ai-card-apply"));
    expect(useAiStore.getState().settings.characterCardOverrides["1"]).toBeTruthy();

    fireEvent.click(screen.getByTestId("ai-card-reset"));
    expect(useAiStore.getState().settings.characterCardOverrides["1"]).toBeUndefined();
  });

  it("shows provider and validation failures without persisting", async () => {
    const provider = stubProvider("not json", []);
    const state = buildInitialState(1);
    render(<CharacterCardEditor state={state} charaNum={1} provider={provider} />);
    fireEvent.change(screen.getByTestId("ai-card-intent"), { target: { value: "调整口吻" } });
    fireEvent.click(screen.getByTestId("ai-card-generate"));
    await waitFor(() => expect(screen.getByTestId("ai-card-error")).toBeTruthy());
    expect(screen.getByTestId("ai-card-error").textContent).toContain("JSON");
    expect(useAiStore.getState().settings.characterCardOverrides["1"]).toBeUndefined();
  });
});
