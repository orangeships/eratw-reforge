// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "../ai/kojo-runtime.js";
import { useAiStore } from "../ai/store.js";
import { useGameStateStore, buildInitialState } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import GameClient from "./GameClient.js";

const ROUTER = {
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

function Harness() {
  const state = useGameStateStore((entry) => entry.state);
  const applyIntentAction = useGameStateStore((entry) => entry.applyIntentAction);
  return state
    ? <GameClient state={state} onIntent={applyIntentAction} />
    : null;
}

describe("GameClient AI chat test command", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetAiKojoRuntimeForTests();
    configureIntent({ dialogueRouter: ROUTER });
    useSceneStore.setState({
      screen: "mainGame",
      interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 },
    });
    const state = buildInitialState(100);
    state.charas[1]!.location = state.master.location;
    useGameStateStore.setState({
      state,
      dialogueQueue: [],
      pendingArrivalEvents: null,
      pendingKojoChoice: null,
      pendingPrompt: null,
    });
    useAiStore.getState().updateSettings({
      enabled: false,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "test-model",
      timeoutMs: 10_000,
    });
  });

  afterEach(() => {
    cleanup();
    resetAiKojoRuntimeForTests();
  });

  it("cancels an unsent draft by button or Escape", () => {
    const complete = vi.fn();
    configureAiProviderForTests({ complete });
    render(<Harness />);
    act(() => useAiStore.getState().updateSettings({ enabled: true }));
    for (const method of ["button", "escape"]) {
      fireEvent.click(screen.getByTestId("ai-chat-button"));
      const input = screen.getByRole("textbox", { name: /想对当前角色/ });
      expect(input).toHaveValue("");
      fireEvent.change(input, { target: { value: "先不说了" } });
      if (method === "button") fireEvent.click(screen.getByText("[取消]"));
      else fireEvent.keyDown(input, { key: "Escape" });
      expect(screen.queryByTestId("interaction-ai-chat-input")).toBeNull();
    }
    expect(complete).not.toHaveBeenCalled();
  });
  it("appears after 会话 only when AI is enabled and sends the free text into an owner-bound reply", async () => {
    const requests: string[] = [];
    configureAiProviderForTests({
      complete: vi.fn(async (request) => {
        requests.push(request.user);
        return JSON.stringify({ lines: [{ text: "那就从你想聊的事情开始吧。", form: "PRINTFORML" }] });
      }),
    });
    render(<Harness />);
    expect(screen.queryByTestId("ai-chat-button")).toBeNull();

    act(() => useAiStore.getState().updateSettings({ enabled: true }));
    fireEvent.click(screen.getByTestId("ai-chat-button"));
    const box = screen.getByTestId("interaction-box");
    const input = screen.getByRole("textbox", { name: "想对当前角色说什么，或希望聊什么？" });
    expect(box.contains(input)).toBe(true);
    expect(screen.getByTestId("interaction-speaker-name").textContent).toBe(
      useGameStateStore.getState().state!.charas[1]!.callName,
    );
    fireEvent.change(input, { target: { value: "今天在神社过得怎么样？" } });
    const beforeState = useGameStateStore.getState().state;
    fireEvent.click(screen.getByRole("button", { name: /发送/ }));

    await waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript).toEqual(expect.arrayContaining([
        expect.objectContaining({ text: "那就从你想聊的事情开始吧。", origin: "ai" }),
      ]));
      const stream = screen.getByTestId("interaction-stream");
      expect(stream.textContent).toContain("今天在神社过得怎么样？");
      expect(stream.textContent).toContain("那就从你想聊的事情开始吧。");
    }, { timeout: 5_000 });
    expect(screen.queryByTestId("interaction-more-button")).toBeNull();
    expect(requests[0]).toContain('"player_semantic": "今天在神社过得怎么样？"');
    expect(useGameStateStore.getState().state).toBe(beforeState);
    expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("command");
  });

  it("AI chat streams into the current page and stays after completion", async () => {
    let pushPartial!: (value: string) => void;
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: (_request, _signal, onPartial) => new Promise<string>((resolve) => {
        pushPartial = onPartial!;
        finish = resolve;
      }),
    });
    act(() => useAiStore.getState().updateSettings({ enabled: true }));
    useAiStore.getState().updateCharacterProfile(1, { lore: "测试角色。", styleGuide: "简短。" });
    render(<Harness />);

    fireEvent.click(screen.getByTestId("ai-chat-button"));
    const input = screen.getByRole("textbox", { name: "想对当前角色说什么，或希望聊什么？" });
    fireEvent.change(input, { target: { value: "今天在神社过得怎么样？" } });
    fireEvent.click(screen.getByRole("button", { name: /发送/ }));

    // 等待期间先显示状态；provider 一旦产出可解析文字，当前页面立刻更新。
    const stream = () => screen.getByTestId("interaction-stream");
    expect(within(stream()).queryByText(/那就从你想聊的事情开始吧/)).toBeNull();
    expect(screen.getByTestId("interaction-ai-pending")).toBeTruthy();
    act(() => pushPartial('{"lines":[{"text":"正在当前页面回应'));
    await waitFor(() => expect(stream().textContent).toContain("正在当前页面回应"));

    // 最终严格响应替换临时文字并完成会话。
    finish(JSON.stringify({ lines: [{ text: "那就从你想聊的事情开始吧。", form: "PRINTFORML" }] }));
    await waitFor(() => {
      expect(stream().textContent).toContain("那就从你想聊的事情开始吧。");
    }, { timeout: 5_000 });
    expect(within(stream()).getByText(/今天在神社过得怎么样？/)).toBeTruthy();
    expect(screen.queryByTestId("interaction-ai-pending")).toBeNull();

    // 完成后继续保持渲染（不闪没）：会话仍在队列，行仍来自 live transcript。
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1);
    expect(stream().textContent).toContain("那就从你想聊的事情开始吧。");
  });

  it("writes only a successful final free-chat turn into the Agent sidecar", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    configureAiProviderForTests({
      complete: vi.fn(async () => JSON.stringify({
        lines: [{ text: "如果时间合适，我愿意。", form: "PRINTFORML" }],
      })),
    });
    act(() => useAiStore.getState().updateSettings({ enabled: true }));
    render(<Harness />);
    fireEvent.click(screen.getByTestId("ai-chat-button"));
    const input = screen.getByRole("textbox", { name: "想对当前角色说什么，或希望聊什么？" });
    fireEvent.change(input, { target: { value: "下次一起喝茶吗？" } });
    fireEvent.click(screen.getByRole("button", { name: /发送/ }));
    await waitFor(() => expect(useGameStateStore.getState().state!.agentRuntime!.cognitions[1]?.pendingEpisodes).toHaveLength(1), { timeout: 5_000 });
    const current = useGameStateStore.getState().state!;
    expect(current.time.tickValue).toBe(state.time.tickValue);
    expect(current.agentRuntime!.engagements[1]?.signals.at(-1)).toMatchObject({ kind: "dialogue", points: 3 });
    expect(current.agentRuntime!.cognitions[1]!.pendingEpisodes![0]!.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ speaker: "player", text: "下次一起喝茶吗？" }),
      expect.objectContaining({ speaker: "character", text: "如果时间合适，我愿意。" }),
    ]));
  });

  it("finishes explicit input with its own episode and ignores any follow-up menu", async () => {
    const state = useGameStateStore.getState().state!;
    state.sleepSession = null;
    state.agentRuntime!.settings.masterEnabled = true;
    configureAiProviderForTests({
      complete: vi.fn(async () => JSON.stringify({
        lines: [{ text: "你想怎么安排？", form: "PRINTFORML" }],
        choice: {
          question: "现在决定吗？",
          options: [
            { label: "那就约好了", lines: [{ text: "嗯，约好了。", form: "PRINTFORML" }] },
            { label: "再想想", lines: [{ text: "好，之后再说。", form: "PRINTFORML" }] },
            { label: "那我先喝一杯。", lines: [{ text: "你倒是不客气。" }] },
          ],
        },
      })),
    });
    act(() => useAiStore.getState().updateSettings({ enabled: true }));
    render(<Harness />);
    fireEvent.click(screen.getByTestId("ai-chat-button"));
    const input = screen.getByRole("textbox", { name: "想对当前角色说什么，或希望聊什么？" });
    fireEvent.change(input, { target: { value: "要不要喝茶？" } });
    fireEvent.click(screen.getByRole("button", { name: /发送/ }));
    await waitFor(() => expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("你想怎么安排？"), { timeout: 5_000 });
    expect(screen.queryByTestId("interaction-ai-choice")).toBeNull();
    expect(screen.queryByTestId("interaction-ai-chat-input")).toBeNull();
    const finished = useGameStateStore.getState();
    expect(finished.dialogueQueue).toHaveLength(0);
    const episode = finished.state!.agentRuntime!.cognitions[1]?.pendingEpisodes?.[0];
    expect(episode?.choices).toEqual([]);
    expect(JSON.stringify(episode)).not.toContain("那就约好了");
  });

  it("keeps a completed AI command kojo when its settlement publishes the same command", async () => {
    let pushPartial!: (value: string) => void;
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: (_request, _signal, onPartial) => new Promise<string>((resolve) => {
        pushPartial = onPartial!;
        finish = resolve;
      }),
    });
    act(() => useAiStore.getState().updateSettings({ enabled: true, kojoEnabled: true }));
    useAiStore.getState().updateCharacterProfile(1, { lore: "测试角色。", styleGuide: "简短。" });
    render(<Harness />);

    const talk = screen.getAllByTestId("action-button").find(button => button.dataset.commandNo === "300");
    expect(talk).toBeDefined();
    fireEvent.click(talk!);
    expect(screen.getByTestId("interaction-ai-pending")).toBeTruthy();
    act(() => pushPartial('{"lines":[{"text":"补写正在显示'));
    await waitFor(() => {
      expect(screen.getByTestId("interaction-stream").textContent).toContain("补写正在显示");
    });

    finish(JSON.stringify({ lines: [{ text: "这是补全后的口上。", form: "PRINTFORML" }] }));
    await waitFor(() => {
      expect(screen.getByTestId("interaction-stream").textContent).toContain("这是补全后的口上。");
    }, { timeout: 5_000 });
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: "这是补全后的口上。", origin: "ai" }),
      ]),
    );
  });

});
