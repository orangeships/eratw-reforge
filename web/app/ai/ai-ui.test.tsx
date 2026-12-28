// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InteractionBox, { buildRadioCharacterEntry } from "../game/InteractionBox.js";
import { buildInitialState } from "../state/game-state-store.js";
import { createFreeStoryArcFixture } from "../../../modernization/runtime/story/fixtures-v2.js";
import AiSettingsPopup from "./AiSettingsPopup.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { RADIO_UNREADABLE_SCRIPT } from "./RadioBroadcast.js";
import { RADIO_SYSTEM_PROMPT } from "./radio-runtime.js";
import * as provider from "./provider.js";
import { radioEdition } from "../../../modernization/runtime/world/radio.js";

describe("AI kojo UI", () => {
  it("closes settings only with the close button, including a drag released outside", () => {
    const onClose = vi.fn();
    render(<AiSettingsPopup onClose={onClose} />);
    const scrim = screen.getByTestId("ai-settings-scrim");
    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(dialog);
    fireEvent.mouseUp(scrim);
    fireEvent.click(scrim);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  afterEach(cleanup);
  beforeEach(() => {
    window.localStorage.clear();
    useAiStore.getState().updateSettings({
      enabled: false,
      gmCommandsEnabled: false,
      ambientEnabled: false,
      continuationEnabled: false,
      fullAiKojoEnabled: false,
      storyEnabled: false,
      model: "test-model",
      promptOverrides: {},
    });
    useAiStore.getState().resetEphemeral();
    useAiStore.getState().clearS4Evaluation();
  });

  it("keeps the command GM opt-in separate from the four feature groups", () => {
    useAiStore.getState().updateSettings({ kojoEnabled: false, radioEnabled: false, sceneTracesEnabled: false, gmCommandsEnabled: false });
    render(<AiSettingsPopup onClose={vi.fn()} />);
    const switches = screen.getAllByRole("checkbox");
    expect(switches.map(input => input.getAttribute("aria-label")).sort()).toEqual(
      ["日常对话", "指令跑团叙事", "角色记忆", "剧情与事件", "场景与广播"].sort());
    switches.forEach(input => expect(input).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "开启 AI" }));
    const daily = screen.getByRole("checkbox", { name: "日常对话" });
    const gm = screen.getByRole("checkbox", { name: "指令跑团叙事" });
    expect(gm).toBeDisabled();
    const scene = screen.getByRole("checkbox", { name: "场景与广播" });
    for (const enabled of [true, false]) {
      fireEvent.click(daily);
      fireEvent.click(scene);
      if (enabled) {
        expect(gm).not.toBeChecked();
        fireEvent.click(gm);
      } else expect(gm).toBeDisabled();
      expect(useAiStore.getState().settings.gmCommandsEnabled).toBe(true);
      expect(useAiStore.getState().settings).toMatchObject({
        kojoEnabled: enabled, fullAiKojoEnabled: enabled, continuationEnabled: enabled,
        personalPlansEnabled: enabled, dialogueActionsEnabled: enabled, relationshipChangesEnabled: enabled,
        stateQueryEnabled: enabled, counterEnabled: enabled, radioEnabled: enabled,
        ambientEnabled: enabled, sceneTracesEnabled: enabled,
      });
    }
    expect(screen.getByRole("checkbox", { name: "剧情与事件" })).toBeDisabled();
  });

  it("leaves partial legacy settings intact until the player chooses the whole group", () => {
    useAiStore.getState().updateSettings({ enabled: true, radioEnabled: true, ambientEnabled: false });
    render(<AiSettingsPopup onClose={vi.fn()} />);
    const scene = screen.getByRole("checkbox", { name: "场景与广播" });
    expect(scene).toBePartiallyChecked();
    expect(useAiStore.getState().settings.ambientEnabled).toBe(false);
    fireEvent.click(scene);
    expect(scene).toBeChecked();
    expect(useAiStore.getState().settings.ambientEnabled).toBe(true);
  });

  it("keeps the shared JEV credential and parameters under connection", () => {
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "连接" }));
    const key = screen.getByLabelText("JEV API Key");
    expect(key).toHaveAttribute("type", "password");
    fireEvent.change(key, { target: { value: "fixture" } });
    fireEvent.change(screen.getByLabelText("场景痕迹上限"), { target: { value: "20" } });
    expect(useAiStore.getState().settings).toMatchObject({ dialogueActionApiKey: "fixture", sceneTraceLimit: 20 });
  });

  it("keeps common features in view and focuses the selected tab when jumping to connection", () => {
    render(<AiSettingsPopup onClose={vi.fn()} />);
    expect(screen.queryByText("高级与实验功能")).toBeNull();
    expect(screen.getByText("数据管理").closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("checkbox", { name: "剧情与事件" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "配置模型连接" }));
    const connection = screen.getByRole("tab", { name: "连接" });
    expect(connection).toHaveFocus();
    expect(screen.getByRole("tabpanel", { name: "连接" })).toContainElement(screen.getByTestId("ai-api-key"));
    fireEvent.keyDown(connection, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "功能" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "日常对话" })).toBeDisabled();
  });

  it("filters prompt names and edits without modifying saved text or carrying the filter to another mode", () => {
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "提示词" }));
    const radio = "ai-prompt-l1.radio";
    const search = screen.getByRole("searchbox", { name: "筛选提示词" });
    fireEvent.change(search, { target: { value: "L1.RADIO" } });
    expect(screen.queryByTestId("ai-prompt-l1.kojo.writing")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId(radio), { target: { value: "测试电台" } });
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /只看已修改/ }));
    expect(screen.getByTestId(radio)).toHaveValue("测试电台");
    expect(screen.queryByTestId("ai-prompt-l1.kojo.writing")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "H 场景" }));
    expect(screen.getByTestId("ai-prompt-l1.kojo.scene.h.contract")).toBeInTheDocument();
    expect(useAiStore.getState().settings.promptOverrides["l1.radio"]).toBe("测试电台");
  });

  it("persists per-character lore without exposing internal authored-sample selection", () => {
    const state = buildInitialState(1);
    render(<AiSettingsPopup state={state} currentCharaNum={1} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "角色" }));
    expect((screen.getByTestId("ai-character-lore") as HTMLTextAreaElement).value).toContain("博丽灵梦");
    fireEvent.change(screen.getByTestId("ai-character-lore"), {
      target: { value: "博丽神社的巫女，表面随性但责任感很强。" },
    });
    expect(useAiStore.getState().settings.characterProfiles["1"]?.lore).toContain("责任感");
    expect(window.localStorage.getItem("eratw:ai-settings:v1")).toContain("博丽神社");
    expect(screen.queryByTestId("ai-authored-sample-preview")).not.toBeInTheDocument();
  });

  it("marks generated dialogue without an AI badge and renders the realtime waiting state", () => {
    const state = buildInitialState(1);
    render(
      <InteractionBox
        sessionId="command:ai"
        events={[{
          kind: "DIALOGUE_LINE",
          timestamp: 1,
          charaNum: 1,
          text: "实时回应。",
          origin: "ai",
        }]}
        state={state}
        onExit={vi.fn()}
        aiPending
        aiCharaNum={1}
      />,
    );
    expect(screen.queryByLabelText("AI补写")).not.toBeInTheDocument();
    expect(screen.getByTestId("interaction-stream").querySelector('[data-origin="ai"]')?.className)
      .not.toContain("authored-stream");
    expect(screen.getByTestId("interaction-ai-pending")).toHaveTextContent("灵梦正在回应");
  });

  it("marks deterministic authored dialogue for pseudo streaming", () => {
    const state = buildInitialState(1);
    render(<InteractionBox
      events={[{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "原口上。" }]}
      state={state}
      onExit={vi.fn()}
    />);
    expect(screen.getByTestId("interaction-stream").querySelector('[data-event-kind="DIALOGUE_LINE"]')?.className)
      .toContain("authored-stream");
  });

  it("auto-reveals AI chunks appended behind command narration", () => {
    const state = buildInitialState(1);
    const narration = { kind: "NARRATION" as const, timestamp: 1, text: "进行了交谈。" };
    const view = render(<InteractionBox
      sessionId="stream-session"
      events={[narration]}
      state={state}
      onExit={vi.fn()}
      aiPending
      aiCharaNum={1}
    />);
    view.rerender(<InteractionBox
      sessionId="stream-session"
      events={[narration, {
        kind: "DIALOGUE_LINE",
        timestamp: 2,
        charaNum: 1,
        text: "正在",
        origin: "ai",
      }]}
      state={state}
      onExit={vi.fn()}
      aiPending
      aiCharaNum={1}
    />);
    expect(screen.getByTestId("interaction-stream")).toHaveTextContent("正在");
  });

  it("renders the AI radio view without duplicating the raw narration stream", () => {
    const state = buildInitialState(1);
    render(<InteractionBox
      events={[]}
      state={state}
      onExit={vi.fn()}
      radioBroadcast={[
        "主人公摆弄起收音机的旋钮，断断续续地听到天气播报。",
        "现在通用的天气是多云。",
        "气温5.3。",
        "当前没有发布气象警报。",
        "天候倾向：1。",
      ].join("\n")}
      radioCharacterEntry={buildRadioCharacterEntry([{
        kind: "DIALOGUE_LINE",
        timestamp: 1,
        charaNum: 1,
        form: "PRINTFORM",
        text: "收音机旁也听得见我。",
      }], "radio-side")}
    />);
    expect(screen.getByTestId("radio-broadcast")).toHaveTextContent("气温5.3");
    expect(screen.getByTestId("radio-character-dialogue")).toHaveTextContent("收音机旁也听得见我。");
    expect(screen.queryByTestId("interaction-stream")).not.toBeInTheDocument();
  });

  it("writes each tuned station once, isolates late completions and cancels on session change", async () => {
    const state = buildInitialState(1);
    state.time.tickValue = 1260;
    const night = radioEdition(state);
    state.time.tickValue = 1080;
    const evening = radioEdition(state);
    const pending: Array<(value: string) => void> = [];
    const complete = vi.fn((_request: import("./types.js").AiCompletionRequest, _signal: AbortSignal) =>
      new Promise<string>(done => pending.push(done)));
    const mock = vi.spyOn(provider, "createOpenAiCompatibleProvider").mockReturnValue({ complete });
    try {
      useAiStore.getState().updateSettings({ enabled: true, radioEnabled: true, baseUrl: "https://example.invalid" });
      const box = (id: string) => <StrictMode><InteractionBox events={[]} state={state} onExit={vi.fn()}
        sessionId={id} radioEdition={id === "a" ? night : evening} radioBroadcast="气温5.3。" /></StrictMode>;
      const tune = async (name: RegExp) => {
        await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
      };
      const view = render(box("a"));
      await tune(/天狗快报/);
      expect(screen.getByText("下次开播 · 明天 06:00")).toBeTruthy();
      expect(screen.getByTestId("radio-broadcast")).not.toHaveTextContent("气温5.3");
      expect(complete).toHaveBeenCalledTimes(1);
      await tune(/回声信箱/);
      await act(async () => pending[0]!("天气台连线完毕。"));
      expect(screen.getByTestId("radio-broadcast")).toHaveTextContent("迟到的回声");
      expect(screen.queryByText("天气台连线完毕。")).toBeNull();
      const letter = "喂，听得到吗？纸背还藏着一双木屐的声音。";
      await act(async () => pending[1]!(letter));
      expect(screen.getByText(letter)).toBeTruthy();
      expect(screen.getByText(night.programs[0]!.lead)).toBeTruthy();
      await tune(/短波气象台/);
      expect(screen.getByText("天气台连线完毕。")).toBeTruthy();
      await tune(/回声信箱/);
      expect(screen.getByText(letter)).toBeTruthy();
      expect(complete).toHaveBeenCalledTimes(2);
      expect(complete.mock.calls[0]![0].user).not.toContain("迟到的回声");
      expect(complete.mock.calls[1]![0].system).toContain("灯里");
      view.rerender(box("b"));
      expect(complete.mock.calls[1]![1].aborted).toBe(true);
      expect(screen.getByRole("button", { name: /短波气象台/ })).toHaveAttribute("aria-pressed", "true");
      await tune(/人里告示板/);
      await act(async () => pending[3]!('{"task":"new mission"}'));
      expect(screen.getByText("本地稿")).toBeTruthy();
      expect(screen.getByText("本地稿").closest("section")!.textContent).toContain(evening.programs[1]!.script);
      await tune(/天狗快报/);
      expect(complete).toHaveBeenCalledTimes(5);
      view.unmount();
      expect(complete.mock.calls[4]![1].aborted).toBe(true);
    } finally {
      mock.mockRestore();
    }
  });

  it("keeps low-education radio unreadable without inventing a role side panel", () => {
    const state = buildInitialState(1);
    const events = [
      { kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: "作者口上在右侧。", form: "PRINTFORML" },
      { kind: "DIALOGUE_LINE" as const, timestamp: 2, charaNum: 1, text: "AI补上的右侧口上。", origin: "ai" as const },
    ];
    render(<InteractionBox
      events={events}
      state={state}
      onExit={vi.fn()}
      radioActive
      radioBroadcast={["主人公摆弄起收音机的旋钮。", "气温5.3。"].join("\n")}
      radioUnderstood={false}
      radioEdition={radioEdition(state)}
      radioCharacterEntry={null}
    />);

    expect(screen.getByTestId("radio-broadcast")).toHaveTextContent(RADIO_UNREADABLE_SCRIPT);
    expect(screen.getByTestId("radio-broadcast")).not.toHaveTextContent("气温5.3");
    expect(screen.queryByRole("group", { name: "选择电台" })).toBeNull();
    expect(screen.queryByTestId("radio-character-dialogue")).not.toBeInTheDocument();
    expect(screen.queryByTestId("interaction-stream")).not.toBeInTheDocument();
  });

  it("loads OpenAI-compatible models after Base URL and API Key are entered", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      data: [{ id: "gpt-compatible-a" }, { id: "gpt-compatible-b" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "连接" }));

    fireEvent.change(screen.getByTestId("ai-base-url"), { target: { value: "https://example.test/v1" } });
    fireEvent.change(screen.getByTestId("ai-api-key"), { target: { value: "test-key" } });

    await waitFor(() => {
      expect(screen.getByTestId("ai-model")).toHaveTextContent("gpt-compatible-a");
    }, { timeout: 2_000 });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.test/v1/models",
      expect.objectContaining({ headers: { Authorization: "Bearer test-key" } }),
    );
    vi.unstubAllGlobals();
  });

  it("shows the shipped prompt text and immediately persists an edit", () => {
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "提示词" }));

    expect(screen.getByTestId("ai-prompt-l1.radio")).toHaveValue(RADIO_SYSTEM_PROMPT);
    fireEvent.change(screen.getByTestId("ai-prompt-l1.radio"), { target: { value: "只念有证据的天气。" } });

    expect(useAiStore.getState().settings.promptOverrides["l1.radio"]).toBe("只念有证据的天气。");
    expect(window.localStorage.getItem("eratw:ai-settings:v1")).toContain("只念有证据的天气");
    // 清空等于恢复默认：不能把空块发给 provider。
    fireEvent.change(screen.getByTestId("ai-prompt-l1.radio"), { target: { value: "" } });
    expect(useAiStore.getState().settings.promptOverrides["l1.radio"]).toBeUndefined();
    expect(useAiStore.getState().settings.promptOverrides).toEqual(DEFAULT_AI_SETTINGS.promptOverrides);
  });

  it("switches between independently editable daily and H prompt blocks", () => {
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "提示词" }));

    expect(screen.getByTestId("ai-prompt-l1.kojo.writing")).toBeInTheDocument();
    expect(screen.queryByTestId("ai-prompt-l1.kojo.scene.h.contract")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("ai-prompt-l1.kojo.writing"), { target: { value: "日常写法。" } });

    fireEvent.click(screen.getByRole("button", { name: "H 场景" }));
    expect(screen.queryByTestId("ai-prompt-l1.kojo.writing")).not.toBeInTheDocument();
    const hContract = screen.getByTestId("ai-prompt-l1.kojo.scene.h.contract") as HTMLTextAreaElement;
    expect(hContract.value).not.toContain("# 创作方向");
    fireEvent.change(screen.getByTestId("ai-prompt-l1.kojo.scene.h.base-writing"), { target: { value: "H 写法。" } });
    expect(useAiStore.getState().settings.promptOverrides).toMatchObject({
      "l1.kojo.writing": "日常写法。",
      "l1.kojo.scene.h.base-writing": "H 写法。",
    });
    expect(window.localStorage.getItem("eratw:ai-settings:v1")).toContain("H 写法。");

    fireEvent.click(screen.getByRole("button", { name: "当前模式全部恢复默认" }));
    expect(useAiStore.getState().settings.promptOverrides["l1.kojo.scene.h.base-writing"]).toBeUndefined();
    expect(useAiStore.getState().settings.promptOverrides["l1.kojo.writing"]).toBe("日常写法。");
    fireEvent.click(screen.getByRole("button", { name: "日常与其他" }));
    expect(screen.getByTestId("ai-prompt-l1.kojo.writing")).toHaveValue("日常写法。");
  });

  it("shows localized StoryArc status and lifecycle reason", () => {
    const state = buildInitialState(1);
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    arc.status = "abandoned";
    arc.lifecycleReason = "arc has no live event or continuation";
    state.storyArcs = [arc];
    render(<AiSettingsPopup state={state} onClose={vi.fn()} />);
    expect(screen.getByText(`${arc.title} · 阶段 1 · 已放弃`)).toBeInTheDocument();
    expect(screen.getByText(/没有仍在进行的事件或后续机会/)).toBeInTheDocument();
    expect(screen.queryByText(/abandoned/)).not.toBeInTheDocument();
  });

  it("hides a legacy Arc that never had an NPC in it", () => {
    const state = buildInitialState(1);
    const live = createFreeStoryArcFixture(state, [0, 1])!;
    live.status = "active";
    // The pre-version solo shell reconciliation now closes on sight: no NPC
    // role, so there is no story in it to report.
    const legacyShell = {
      ...createFreeStoryArcFixture(state, [0, 1])!,
      id: "arc:free-story:14",
      status: "abandoned" as const,
      lifecycleReason: "arc has no valid cast evidence",
      participantRoles: [{ characterId: 0, roleId: "protagonist" }],
    };
    state.storyArcs = [legacyShell, live];
    render(<AiSettingsPopup state={state} onClose={vi.fn()} />);
    expect(screen.queryByText(/没有有效的参与角色/)).not.toBeInTheDocument();
    // A real line is still listed, and the row keeps its status text verbatim.
    expect(screen.getByText(`${live.title} · 阶段 1 · 进行中`)).toBeInTheDocument();
  });

  it("exposes reasoning effort and a larger response budget", () => {
    useAiStore.getState().updateSettings({ reasoningEffort: "medium", maxTokens: 1024 });
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "连接" }));

    expect(screen.getByTestId("ai-reasoning-effort")).toHaveValue("medium");
    expect(screen.getByRole("option", { name: "关闭" })).toBeInTheDocument();
    expect(screen.getByTestId("ai-max-tokens")).toHaveValue(1024);
    expect(screen.getByTestId("ai-max-tokens")).toHaveAttribute("max", "16384");
    fireEvent.change(screen.getByTestId("ai-reasoning-effort"), { target: { value: "off" } });
    fireEvent.change(screen.getByTestId("ai-reasoning-effort"), { target: { value: "high" } });
    fireEvent.change(screen.getByTestId("ai-max-tokens"), { target: { value: "16384" } });
    expect(useAiStore.getState().settings).toMatchObject({ reasoningEffort: "high", maxTokens: 16384 });
    fireEvent.change(screen.getByTestId("ai-max-tokens"), { target: { value: "32768" } });
    expect(useAiStore.getState().settings.maxTokens).toBe(16384);
  });

  it("uses the Agent Plan built-in catalog without requesting /models", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<AiSettingsPopup onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "连接" }));

    fireEvent.change(screen.getByTestId("ai-base-url"), {
      target: { value: "https://ark.cn-beijing.volces.com/api/plan/v3" },
    });
    fireEvent.change(screen.getByTestId("ai-api-key"), { target: { value: "test-key" } });

    await waitFor(() => {
      expect(screen.getByTestId("ai-model")).toHaveTextContent("kimi-k3");
    }, { timeout: 2_000 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Agent Plan/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("routes Agent Runtime controls through the game-state action", () => {
    const state = buildInitialState(1);
    const updateAgent = vi.fn();
    render(<AiSettingsPopup state={state} onUpdateAgentSettings={updateAgent} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "开启 AI" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "角色记忆" }));
    expect(updateAgent).toHaveBeenCalledWith({ masterEnabled: true });
    expect(useAiStore.getState().settings).toMatchObject({ daytimeReactionEnabled: true, lazyMaterializationEnabled: true });
    fireEvent.click(screen.getByText("角色名单"));
    fireEvent.change(screen.getByRole("spinbutton", { name: "活跃角色上限" }), { target: { value: "6" } });
    expect(updateAgent).toHaveBeenCalledWith({ maxActiveAgents: 6 });
  });

  it("wipes AI-generated content behind a two-step confirm (问题3)", () => {
    const state = buildInitialState(1);
    const clearContent = vi.fn();
    render(<AiSettingsPopup
      state={state}
      onClearAiGeneratedContent={clearContent}
      onClose={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: "开启 AI" }));
    fireEvent.click(screen.getByText("数据管理"));
    // First click only arms the confirmation — nothing is wiped yet.
    fireEvent.click(screen.getByTestId("ai-clear-generated-start"));
    expect(clearContent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("ai-clear-generated-confirm"));
    expect(clearContent).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/请保存游戏/)).toBeInTheDocument();
  });

  it("groups daytime reactions and encounter preparation with character memory", () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    useAiStore.getState().updateSettings({ daytimeReactionEnabled: true, lazyMaterializationEnabled: true });
    const prepare = vi.fn();
    render(<AiSettingsPopup
      state={state}
      currentCharaNum={1}
      onUpdateAgentSettings={vi.fn()}
      onPrepareCharacterForEncounter={prepare}
      onClose={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: "开启 AI" }));
    const memory = screen.getByRole("checkbox", { name: "角色记忆" });
    fireEvent.click(memory);
    expect(useAiStore.getState().settings).toMatchObject({ daytimeReactionEnabled: false, lazyMaterializationEnabled: false });
    fireEvent.click(screen.getByRole("tab", { name: "诊断" }));
    fireEvent.click(screen.getByText("高级与实验功能"));
    expect(screen.getByRole("button", { name: "为当前角色手动准备经历" })).toBeDisabled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("keeps StoryProgram default-off and launches only the bounded fixture callback", async () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    const startStory = vi.fn().mockResolvedValue(true);
    render(<AiSettingsPopup
      state={state}
      currentCharaNum={1}
      onStartStoryProgram={startStory}
      onClose={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: "开启 AI" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "剧情与事件" }));
    expect(useAiStore.getState().settings).toMatchObject({ narrativeEnabled: true, storyEnabled: true });
    fireEvent.click(screen.getByRole("tab", { name: "诊断" }));
    fireEvent.click(screen.getByText("高级与实验功能"));
    fireEvent.click(screen.getByRole("button", { name: "测试片刻茶歇" }));
    await waitFor(() => expect(startStory).toHaveBeenCalledWith(1, 1));
    expect(await screen.findByText(/已启动作者 fixture：片刻茶歇/)).toHaveAttribute("role", "status");
  });

  it("shows persistent sanitized S4 metrics and exports or resets the evaluation round", () => {
    const state = buildInitialState(1);
    useAiStore.getState().addDebugEntry({
      requestId: "lazy:s4-ui",
      createdAt: 1_000,
      feature: "agent-materialization",
      target: 1,
      gameDayIndex: 0,
      gameTick: state.time.tickValue,
      lazyTrigger: "debug",
      status: "success",
      providerStarted: true,
      acceptedCount: 2,
      durationMs: 700,
      tokenUsage: { promptTokens: 100, completionTokens: 20, totalTokens: 120, source: "provider" },
      experienceBytesDelta: 200,
      saveBytesDelta: 260,
      prompt: "SECRET PROMPT",
      response: "SECRET RESPONSE",
    });
    const createObjectURL = vi.fn(() => "blob:s4-report");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(<AiSettingsPopup state={state} currentCharaNum={1} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "诊断" }));
    expect(screen.getByTestId("s4-evaluation-summary")).toHaveTextContent("模型请求 1");
    expect(screen.getByTestId("s4-evaluation-summary")).toHaveTextContent("Token 120");
    expect(window.localStorage.getItem("eratw:s4-evaluation:v1")).not.toContain("SECRET");

    fireEvent.click(screen.getByRole("button", { name: "导出 S4 评测 JSON" }));
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:s4-report");

    fireEvent.click(screen.getByRole("button", { name: "开始新一轮" }));
    expect(useAiStore.getState().s4EvaluationEntries).toEqual([]);
    expect(window.localStorage.getItem("eratw:s4-evaluation:v1")).toBe("[]");
    expect(screen.getByRole("button", { name: "导出 S4 评测 JSON" })).toBeDisabled();
    click.mockRestore();
  });

  it("lets the player browse older errors instead of hiding them behind a later skipped entry", () => {
    const state = buildInitialState(1);
    useAiStore.getState().addDebugEntry({
      requestId: "lazy:older-error",
      createdAt: 1_000,
      feature: "agent-materialization",
      target: 1,
      status: "error",
      providerStarted: true,
      acceptedCount: 0,
      durationMs: 1_200,
      error: "lazy response has unknown or missing fields",
    });
    useAiStore.getState().addDebugEntry({
      requestId: "lazy:newer-skip",
      createdAt: 2_000,
      feature: "agent-materialization",
      target: 70,
      status: "skipped",
      providerStarted: false,
      acceptedCount: 0,
      durationMs: 0,
      skipReason: "first encounter recorded",
    });
    render(<AiSettingsPopup state={state} currentCharaNum={1} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "诊断" }));

    expect(screen.getByTestId("ai-debug-list")).toHaveTextContent("角色 70");
    expect(screen.getByTestId("ai-debug-list")).toHaveTextContent("角色 1");
    expect(screen.getByText("first encounter recorded")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /error.*惰性角色经历.*角色 1/ }));
    expect(screen.getByText("lazy response has unknown or missing fields")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "只看错误" }));
    expect(screen.getByTestId("ai-debug-list")).toHaveTextContent("角色 1");
    expect(screen.getByTestId("ai-debug-list")).not.toHaveTextContent("角色 70");
  });
});
