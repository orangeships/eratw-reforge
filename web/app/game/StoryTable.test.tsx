// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "../ai/store.js";
import { buildTableRequest, canHost, hostTableTurn, tableHistory, type TableSeat } from "../ai/table-host.js";
import * as api from "../ai/provider.js";
import type { AiProvider } from "../ai/types.js";
import { tableRecap, tableRoll } from "../../../modernization/runtime/story/table-turn.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import InteractionBox from "./InteractionBox.js";
import { prepareMemoryRecords } from "../ai/memory-archive.js";
import GameClient from "./GameClient.js";
import { useSceneStore } from "../state/scene-store.js";

const original = useAiStore.getState().settings;
const settings = { ...original, enabled: true, narrativeEnabled: true, model: "mock", apiKey: "test",
  baseUrl: "https://invalid.example/v1", timeoutMs: 5000 };
const previous = useGameStateStore.getState();
const complete = vi.fn<AiProvider["complete"]>();
const commit = vi.fn<TableSeat["commit"]>();
const text = (value: string) => JSON.stringify({ lines: [{ text: value }] });
let seat: TableSeat;
beforeEach(() => {
  const state = buildInitialState(600);
  state.agentRuntime!.settings.masterEnabled = true;
  expect(canHost(state, settings)).toBe(false);
  state.sleepSession = null;
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  useAiStore.setState({ settings });
  useGameStateStore.setState({ state, dialogueQueue: [], narrativeDirectorStatus: null });
  expect(canHost(state, useAiStore.getState().settings)).toBe(true);
  seat = { state, owner: "turn1", present: [], question: "谁先进去？", visible: ["门后有人。"], purpose: "reply", commit };
  complete.mockReset();
  commit.mockReset().mockResolvedValue(true);
  vi.spyOn(api, "createOpenAiCompatibleProvider").mockReturnValue({ complete });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useAiStore.setState({ settings: original });
  useGameStateStore.setState(previous);
});
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const tool = (name: string) => { click("更多操作"); click(name); };
const write = (value: string, label = "跑团行动") => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const read = (i: number) => JSON.parse(complete.mock.calls[i]![0].user);
function LiveGame() {
  const state = useGameStateStore(s => s.state)!;
  return <GameClient state={state} onIntent={vi.fn()} sceneDialogue />;
}

function reply(withSeat = true) {
  return <InteractionBox events={[]} state={useGameStateStore.getState().state!} onExit={vi.fn()}
    pendingChoice={{ options: [{ label: "原有选项" }] }} onFreeReply={vi.fn()} tableSeat={withSeat ? seat : undefined} />;
}
function openTable() {
  render(reply());
  click("跑团");
}
describe("story table inside an existing reply group", () => {
  it("leaves the journal for reference and never opens a separate table", () => {
    const previousScene = useSceneStore.getState();
    useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
    try {
      render(<LiveGame />);
      fireEvent.click(screen.getByTestId("excom-l3-status"));
      expect(screen.queryByText("[临场跑团]")).toBeNull();
      expect(screen.queryByLabelText("跑团行动")).toBeNull();
      expect(screen.queryByTestId("interaction-box")).toBeNull();
      expect(complete).not.toHaveBeenCalled();
    } finally { cleanup(); useSceneStore.setState(previousScene); }
  });

  it("allows one topical shared exchange in private play only, never in Ask or around bystanders", async () => {
    const state = useGameStateStore.getState().state!;
    for (const c of Object.values(state.charas)) c.location = "神社:庭";
    state.master.location = state.charas[1]!.location = "神社:境内";
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.time.tickValue = 500;
    state.time.dayIndex = 0;
    state.agentRuntime!.memoryArchive = await prepareMemoryRecords(state.agentRuntime!, [{
      kind: "ai-dialogue", charaNum: 1, sourceId: "shared-test", tick: 80, dayIndex: 0,
      lines: [{ speaker: "player", text: "钥匙在哪？" }, { speaker: "character", text: "铜钥匙在窗台。" }], location: state.master.location,
    }]);
    const request = (mode: "ask" | "play") => JSON.parse(buildTableRequest({ ...seat, present: [1] },
      { previous: [], mode, move: { action: "铜钥匙" } }, settings).user);
    expect(request("play").sharedExchange).toEqual({ day: 1, text: expect.stringContaining("窗台") });
    expect(request("ask")).not.toHaveProperty("sharedExchange");
    state.charas[2]!.location = state.master.location;
    expect(request("play")).not.toHaveProperty("sharedExchange");
  });
  it("keeps ordinary replies unchanged, opens the host in place, and restores the draft", () => {
    const { rerender } = render(reply(false));
    expect(screen.queryByText("跑团")).toBeNull();
    rerender(reply());
    expect(screen.getByText("谁先进去？")).toBeTruthy();
    write("敲门", "自己回应");
    click("跑团");
    expect(screen.queryByText("原有选项")).toBeNull();
    expect(screen.getByDisplayValue("敲门")).toBeTruthy();
    click("‹ 选项"); click("放弃");
    expect(screen.getByDisplayValue("敲门")).toBeTruthy();
    expect(complete).not.toHaveBeenCalled();
  });

  it("leaves armed tools alone on Ask, reuses the die across drafts, and commits only the chosen scene", async () => {
    complete.mockResolvedValueOnce(text("你听到了脚步。")).mockResolvedValueOnce(text("门缝里伸出一把钥匙。"))
      .mockResolvedValueOnce(text("有人反过来敲了两下。")).mockResolvedValueOnce(text("门边漏出一线灯光。"));
    openTable();
    expect(screen.queryByText("问主持")).toBeNull();
    write("敲门"); tool("插入事件"); click("怪事"); click("选择检定"); click("优势");
    tool("问主持"); write("听见谁了？", "场外提问"); click("提问");
    await screen.findByText("你听到了脚步。");
    expect(read(0)).not.toHaveProperty("check");
    expect(read(0)).not.toHaveProperty("secret");
    expect(commit).not.toHaveBeenCalled();
    click("回到现场"); click("行动");
    await screen.findByText("门缝里伸出一把钥匙。");
    expect(read(1).check).toBe(tableRoll("turn1", 0, "优势"));
    expect(complete.mock.calls[1]![0].system).toContain("违背常识");
    tool("换稿"); await screen.findByText("有人反过来敲了两下。");
    expect(read(2).check).toBe(read(1).check);
    expect(read(2).history).toEqual([]);
    expect(screen.queryByText("换稿")).toBeNull();
    tool("上一稿"); click("续写");
    await screen.findByText(/门边漏出一线灯光/);
    expect(read(3).scene).toContain("钥匙");
    expect(read(3).check).toBe(read(1).check);
    expect(complete.mock.calls[3]![0].system).not.toContain("违背常识");
    click("接回故事");
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0]![0]).toEqual([{ action: "敲门", scene: "门缝里伸出一把钥匙。 门边漏出一线灯光。", die: "优势", event: "怪事",
      lines: [{ text: "门缝里伸出一把钥匙。" }, { text: "门边漏出一线灯光。" }] }]);
  });

  it("filters out a secret and discarded drafts from the next turn and from out-of-character help", async () => {
    complete.mockResolvedValueOnce('{"secret":"代笔","lines":[{"text":"两份笔迹一样。"}]}')
      .mockResolvedValueOnce(text("笔迹相同。")).mockResolvedValueOnce(text("桌上有两支笔。"));
    openTable();
    tool("插入事件"); click("悬疑"); write("看看字迹"); click("行动");
    await screen.findByText("两份笔迹一样。");
    expect(screen.queryByText(/代笔/)).toBeNull();
    tool("问主持"); write("我能知道什么？", "场外提问"); click("提问");
    await screen.findByText("笔迹相同。");
    expect(JSON.stringify(read(1))).not.toContain("代笔");
    click("回到现场"); write("看桌面"); click("行动");
    await screen.findByText("桌上有两支笔。");
    expect(read(2).secret).toBe("代笔");
    expect(read(2).history).toEqual([{ action: "看看字迹", scene: "两份笔迹一样。" }]);
    expect(complete.mock.calls[2]![0].system).not.toContain("唯一真相");
  });

  it("does not submit on IME confirmation, double click, invalid effects or late cancellation", async () => {
    let finish!: (s: string) => void;
    complete.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce('{"lines":[{"text":"伪造"}],"rewards":[2]}');
    openTable();
    write("等一等"); fireEvent.keyDown(screen.getByLabelText("跑团行动"), { key: "Enter", isComposing: true });
    expect(complete).not.toHaveBeenCalled();
    click("行动"); click("行动");
    expect(complete).toHaveBeenCalledTimes(1);
    click("停止"); finish(text("迟到的答复")); click("行动");
    await screen.findByRole("alert");
    expect(screen.getByDisplayValue("等一等")).toBeTruthy();
    expect(screen.queryByText(/迟到的答复|伪造/)).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });

  it("keeps draft handoff available to an explicitly supplied authoring seat only", async () => {
    render(<InteractionBox events={[]} state={seat.state} onExit={vi.fn()} aiChatMode aiChatInput
      tableSeat={{ ...seat, purpose: "opening" }} directTable />);
    complete.mockResolvedValueOnce(text("轿子里没有人。"));
    write("把帘子挑起来"); click("行动");
    await screen.findByText("轿子里没有人。");
    expect(commit).not.toHaveBeenCalled();
    click("用这幕开篇");
    await waitFor(() => expect(commit).toHaveBeenCalledWith([expect.objectContaining({ scene: "轿子里没有人。" })]));
  });

  it("keeps actions, rolls, narration, named lines and further turns in the original transcript", async () => {
    const state = useGameStateStore.getState().state!;
    state.charas[1]!.location = state.master.location;
    state.charas[1]!.callName = "阿秋";
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    seat.present = [1];
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "门没开。" }, { speakerId: 1, text: "你怎么知道我在？" }] }))
      .mockResolvedValueOnce(text("门开了。"));
    render(<InteractionBox events={[{ kind: "NARRATION", text: "门里有动静。", timestamp: 0 }]}
      state={state} aiChatMode aiChatInput aiCharaNum={1} onExit={vi.fn()} tableSeat={{ ...seat, purpose: "opening" }} />);
    const stream = screen.getByTestId("interaction-stream");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "敲门" } });
    click("跑团");
    click("选择检定"); click("普通"); click("行动");
    await waitFor(() => expect(stream.textContent).toContain("你怎么知道我在？"));
    write("指了指灯"); click("行动");
    await screen.findByText("门开了。");
    expect(screen.getByTestId("interaction-stream")).toBe(stream);
    expect(stream.querySelectorAll("[data-table-check]")).toHaveLength(1);
    expect(stream.querySelector("[data-table-check]")?.textContent).toBe("检定" + tableRoll("turn1", 0, "普通"));
    expect(stream.textContent).toMatch(/旁白门里有动静。你敲门检定D20.*旁白门没开。阿秋「你怎么知道我在？」你指了指灯旁白门开了。/);
    expect(read(1).history[0].scene).toContain("阿秋：你怎么知道我在？");
    expect(screen.queryByText(/前文 ·/)).toBeNull();
    click("‹ 对话"); click("放弃");
    expect(screen.getByDisplayValue("敲门")).toBeTruthy();
    expect(stream.textContent).not.toContain("门开了");
  });

  it("rejects made-up speakers and prevents an out-of-character answer from impersonating an NPC", async () => {
    complete.mockResolvedValue(JSON.stringify({ lines: [{ speakerId: 3, text: "越权话语" }] }));
    openTable();
    write("请进"); click("行动");
    await screen.findByRole("alert");
    tool("问主持"); write("谁在？", "场外提问"); click("提问");
    await screen.findByRole("alert");
    expect(screen.queryByText("越权话语")).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });

  it("uses a single composer at an everyday choice, restores drafts and resumes chat after selecting", async () => {
    const state = useGameStateStore.getState().state!;
    const submit = vi.fn(() => true);
    const chat = (pending = false) => <InteractionBox state={state} aiChatMode aiChatInput aiCharaNum={1} onExit={vi.fn()}
      aiPending={pending}
      onSubmitAiChat={submit} onFreeReply={vi.fn()} tableSeat={{ ...seat, purpose: "opening", inConversation: true }}
      events={[{ kind: "DIALOGUE_LINE", origin: "ai", timestamp: 0, charaNum: 1, text: "你也听见了？",
        aiChoice: { options: [
          { label: "点点头", lines: [{ text: "那就好。", form: "PRINTFORML" }] },
          { label: "摇头", lines: [{ text: "风声？", form: "PRINTFORML" }] },
        ] } }]} />;
    const { rerender } = render(chat());
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.queryByTestId("interaction-ai-chat-input")).toBeNull();
    write("贴着门听", "自己回应");
    rerender(chat(true));
    expect(screen.queryByText("行动")).toBeNull();
    expect(screen.getByLabelText("自己回应")).toBeDisabled();
    expect(screen.getByTestId("interaction-ai-choice-0")).toBeDisabled();
    rerender(chat());
    click("行动");
    expect(screen.getByLabelText("跑团行动")).toHaveValue("贴着门听");
    expect(screen.queryByTestId("interaction-ai-choice")).toBeNull();
    click("‹ 对话"); click("放弃");
    expect(screen.getByLabelText("自己回应")).toHaveValue("贴着门听");
    fireEvent.click(screen.getByTestId("interaction-ai-choice-0"));
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByTestId("interaction-ai-chat-input")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "嘘。" } });
    click("[发送]");
    expect(submit).toHaveBeenCalledWith("嘘。");
    expect(complete).not.toHaveBeenCalled();
  });

  it("waits for the active chat to accept a typed response and keeps a failed draft for retry", async () => {
    let settle!: (ok: boolean) => void;
    const submit = vi.fn().mockImplementationOnce(() => new Promise<boolean>(resolve => { settle = resolve; }))
      .mockResolvedValueOnce(true);
    render(<InteractionBox state={useGameStateStore.getState().state!} aiChatMode aiChatInput aiCharaNum={1}
      onExit={vi.fn()} onSubmitAiChat={submit} tableSeat={{ ...seat, purpose: "opening", inConversation: true }} events={[]} />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "你也听见了？" } });
    click("[发送]");
    fireEvent.submit(screen.getByTestId("interaction-ai-chat-input"));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(screen.getByText("发送中")).toBeDisabled();
    settle(false);
    await screen.findByRole("alert");
    expect(screen.getByRole("textbox")).toHaveValue("你也听见了？");
    click("[发送]");
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue(""));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("keeps the prior dialogue, rolls only the attempted risk, and adopts the selected lines for the conversation", async () => {
    const state = useGameStateStore.getState().state!;
    state.charas[1]!.location = state.master.location;
    state.charas[1]!.callName = "阿秋";
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const selected = [{ text: "两道影子交错。" }, { speakerId: 1, text: "看见了吗？" }];
    complete.mockResolvedValueOnce(text("废稿。")).mockResolvedValueOnce(JSON.stringify({ lines: selected }))
      .mockResolvedValueOnce(text("她压低了声音。"));
    const prompt = { ...seat, present: [1], purpose: "opening" as const, inConversation: true, question: undefined };
    const chat = (checked?: string) => <InteractionBox state={state} aiChatMode aiChatInput aiCharaNum={1} onExit={vi.fn()}
      tableSeat={prompt} events={[{ kind: "NARRATION", timestamp: 0, text: "阿秋拦住你。" },
        ...checked ? [{ kind: "NARRATION" as const, timestamp: 1, text: checked, tableCheck: true as const }] : []]} />;
    const { rerender } = render(chat());
    const stream = screen.getByTestId("interaction-stream");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "悄悄靠近窗户" } });
    click("行动");
    expect(screen.getByLabelText("选择检定")).toHaveTextContent("潜行");
    expect(stream.querySelector("[data-table-check]")).toBeNull();
    click("行动");
    await screen.findByText("废稿。");
    expect(read(0).check).toMatch(/潜行.*D20/);
    expect(stream.textContent).toContain("阿秋拦住你。");
    tool("换稿"); await screen.findByText("两道影子交错。");
    expect(read(1).check).toBe(read(0).check);
    tool("续写"); await screen.findByText("她压低了声音。");
    expect(stream.querySelectorAll("[data-table-check]")).toHaveLength(1);
    expect(stream.querySelector("[data-table-check]")?.textContent).toBe("检定" + read(0).check);
    expect(screen.queryByText("问主持")).toBeNull();
    click("接着聊");
    await screen.findByTestId("interaction-ai-chat-input");
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(commit.mock.calls[0]![0]).toMatchObject([{ action: "悄悄靠近窗户", lines: [...selected, { text: "她压低了声音。" }] }]);
    expect(JSON.stringify(commit.mock.calls[0])).not.toContain("废稿");
    rerender(chat(read(0).check));
    fireEvent.click(screen.getByTestId("interaction-stream"));
    await waitFor(() => expect(screen.getByTestId("interaction-stream").querySelector("[data-table-check]")?.textContent).toBe("检定" + read(0).check));
  });

  it("keeps the history bounded, restores a topical scene and rejects unknown fields", async () => {
    const turns = ["旧帽子", "铁锹", "筷子", "新书", "旧书"].map(action => ({ action, scene: "长".repeat(78) + action }));
    const history = tableHistory(turns, "还有铁锹吗");
    expect(history[0]!.scene).not.toContain("旧帽子");
    expect(history[1]!.scene).toContain("铁锹");
    expect(tableHistory([{ ...turns[1]!, die: "劣势" }], "铁锹", "table")).toMatchObject([
      { check: tableRoll("table", 0, "劣势") },
    ]);
    expect(tableRecap([{ ...turns[0]!, hidden: true } as typeof turns[number]], seat.owner)).toBeNull();
    const request = { previous: [], mode: "play" as const, move: { action: "看看虫笼" } };
    expect(buildTableRequest(seat, request, settings).user).toContain("捕虫");
    await expect(hostTableTurn(seat, request, { ...settings, narrativeEnabled: false },
      new AbortController().signal, () => {}, { complete })).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();
  });
});
