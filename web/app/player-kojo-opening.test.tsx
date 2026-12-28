// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App.js";
import { useSceneStore } from "./state/scene-store.js";
import { useGameStateStore } from "./state/game-state-store.js";
import { usePreGameStore } from "./state/pre-game-store.js";

vi.mock("./player-build.js", () => ({ PLAYER_BUILD: true }));
vi.mock("./ai/store.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./ai/store.js")>(),
  BUNDLED_AI: true,
  hydrateAiSettings: vi.fn(),
}));

const originalRestore = useGameStateStore.getState().restore;
afterEach(() => {
  cleanup();
  useGameStateStore.getState().reset();
  useGameStateStore.setState({ restore: originalRestore });
  usePreGameStore.getState().resetDraft();
  useSceneStore.getState().setScreen("title");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mountWizard() {
  const calls: string[] = [];
  let release!: (ok: boolean) => void;
  const byUpdate = { type: "lines", lines: [{ form: "PRINTW", line: 1, text: "开局检查成功" }] };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const name = String(url).split("/").pop()!;
    calls.push(name);
    if (name === "index.json") {
      return { ok: true, json: async () => ({ version: 1, shared: true, charas: { 1: {} } }) };
    }
    if (name !== "shared.json") throw new Error("unexpected player request: " + name);
    const ok = await new Promise<boolean>(resolve => { release = resolve; });
    return { ok, status: ok ? 200 : 503, json: async () => ({
      byChara: { 1: { byCommand: {}, defaultVariantId: "0", variants: {
        0: { byCommand: {} }, 3: { byCommand: {}, byUpdate },
      } } },
    }) };
  }));
  useGameStateStore.setState({ restore: async () => false });
  render(<App />);
  act(() => {
    usePreGameStore.getState().setDraft({ callName: "旅人", selectedKojoVariants: { 1: "3" } });
    useSceneStore.getState().setScreen("newGameOptions");
  });
  return { calls, resolve: (ok: boolean) => act(async () => { release(ok); }) };
}

describe("player opening Kojo preparation", () => {
  it("keeps the draft on failure, then lists the selected variant only after a successful retry", async () => {
    const { calls, resolve } = mountWizard();
    expect(calls).toEqual([]);
    const draft = usePreGameStore.getState().draft;
    fireEvent.click(screen.getByTestId("newgame-options-done"));
    expect(screen.getByTestId("kojo-update-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("kojo-update-start")).toBeNull();
    expect(useGameStateStore.getState().state).toBeNull();
    await waitFor(() => expect(calls).toEqual(["index.json", "shared.json"]));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await resolve(false);
    expect(screen.getByRole("alert")).toHaveTextContent("开局设置已保留");
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("opening kojo"), expect.any(Error));
    expect(usePreGameStore.getState().draft).toBe(draft);
    expect(useGameStateStore.getState().state).toBeNull();
    fireEvent.click(screen.getByTestId("newgame-options-done"));
    await waitFor(() => expect(calls).toEqual(["index.json", "shared.json", "index.json", "shared.json"]));
    await resolve(true);
    expect(screen.getByLabelText("角色初始化进度")).toHaveTextContent("#1");
    expect(useGameStateStore.getState().state?.master.callName).toBe("旅人");
    fireEvent.click(screen.getByTestId("kojo-update-start"));
    expect(screen.getByText("开局检查成功")).toBeInTheDocument();
    expect(calls).toHaveLength(4);
  });

  it("does not commit an obsolete draft after leaving the wizard during loading", async () => {
    const { calls, resolve } = mountWizard();
    fireEvent.click(screen.getByTestId("newgame-options-done"));
    await waitFor(() => expect(calls).toHaveLength(2));
    act(() => { useSceneStore.getState().setScreen("title"); });
    await resolve(true);
    expect(screen.getByTestId("screen-title")).toBeInTheDocument();
    expect(useGameStateStore.getState().state).toBeNull();
  });
});
