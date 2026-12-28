// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { buildInitialState } from "../state/game-state-store.js";
import type { AgentMemoryRecordV1 } from "../../../modernization/runtime/agent/memory-archive.js";
import { archivedCharacterBlocks, clearMemoryArchiveCache, pendingArchivedDialogues, playerDialogues, prepareMemoryRecords,
  retrieveCharacterMemories, setPlayerDialoguePin } from "./memory-archive.js";
import InteractionBox from "../game/InteractionBox.js";
import PinnedMemories from "./PinnedMemories.js";

function exchange(id: string, tick: number, text: string, actor = 1): AgentMemoryRecordV1 {
  return { charaNum: actor, kind: "ai-dialogue", sourceId: id, sessionId: id, dayIndex: 0, tick, location: null,
    lines: [{ speaker: "player", text: "猜猜看。" }, { speaker: "character", text }],
    details: { private: "后台记录" } };
}

async function journal() {
  const state = buildInitialState(600);
  state.charas[1]!.callName = "甲";
  state.charas[2]!.callName = "乙";
  const runtime = state.agentRuntime!;
  runtime.settings.masterEnabled = true;
  runtime.memoryArchive = await prepareMemoryRecords(runtime, [
    exchange("old", 100, "蓝色纸鹤。"),
    ...Array.from({ length: 7 }, (_, i) => exchange("new" + i, 200 + i, "纸鹤编号" + i)),
    { ...exchange("other", 110, "口袋里有颗松果。", 2), kind: "ai-choice" },
    { ...exchange("inner", 300, "没说出口的猜测。"), kind: "nightly-reflection" },
    { ...exchange("solo", 301, "独白"), lines: [{ speaker: "character", text: "没和玩家说过的话。" }] },
    exchange("later", 999, "未来的事情。"),
  ]);
  return state;
}

beforeEach(() => {
  clearMemoryArchiveCache();
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe("player-pinned conversations", () => {
  it("loads on expansion, searches only the player's exchanges, switches characters and unpins", async () => {
    const state = await journal();
    const before = JSON.stringify(state);
    const view = render(<PinnedMemories state={state} />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(screen.getByText("对话回顾"));
    await screen.findByRole("searchbox");
    expect(screen.queryByText(/蓝色纸鹤/)).toBeNull();
    expect(view.container.textContent).not.toMatch(/猜测|后台记录|没和玩家说过|未来的事情|松果/);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "蓝色纸鹤" } });
    expect(screen.getByText("蓝色纸鹤。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "置顶" }));
    expect(screen.getByRole("button", { name: "取消置顶" })).toBeTruthy();
    expect(localStorage.getItem("eratw:dialogue-pins:v1:1")).toMatch(/^\["[a-f0-9]{32}"\]$/u);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2" } });
    expect(screen.getByText(/松果/)).toBeTruthy();
    expect(screen.queryByText(/纸鹤/)).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "取消置顶" }));
    expect(screen.queryByText(/蓝色纸鹤/)).toBeNull();
    expect(JSON.stringify(state)).toBe(before);
    fireEvent.click(screen.getByText("对话回顾"));
    await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
  });

  it("quotes a shared line into the active character draft for editing without sending it", async () => {
    const state = await journal();
    const send = vi.fn().mockReturnValue(true);
    render(<InteractionBox state={state} events={[]} aiChatMode aiChatInput aiCharaNum={1}
      onSubmitAiChat={send} onExit={vi.fn()} />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "还在吗？" } });
    fireEvent.click(screen.getByText("翻旧话"));
    const stream = screen.getByTestId("interaction-stream");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "蓝色纸鹤" } });
    expect(stream.textContent).toContain("甲蓝色纸鹤。");
    expect(stream.textContent).not.toMatch(/松果|没说出口|后台记录/);
    fireEvent.click(screen.getByText("接着聊"));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("上次你说「蓝色纸鹤。」，还在吗？")).toBe(input);
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(screen.getByText("[发送]"));
    expect(send).toHaveBeenCalledWith("上次你说「蓝色纸鹤。」，还在吗？");
  });
  it("reserves only one topical L1 slot, without changing ordinary ordering, Night, time or branch visibility", async () => {
    const state = await journal();
    const runtime = state.agentRuntime!;
    const unread = pendingArchivedDialogues(runtime, 1, 0);
    const ids = archivedCharacterBlocks(runtime, 1).map(block => block.id);
    expect(setPlayerDialoguePin(state, 1, ids[0]!, true)).toBe(true);
    expect(setPlayerDialoguePin(state, 1, ids[1]!, true)).toBe(true);
    expect(setPlayerDialoguePin(state, 1, ids[2]!, true)).toBe(true);
    expect(setPlayerDialoguePin(state, 1, ids[3]!, true)).toBe(false);
    const scope = { dayIndex: 0, tick: 600, preferPinned: true };
    const hits = () => retrieveCharacterMemories(runtime, 1, "纸鹤", 7, scope).map(m => m.sourceId);
    expect(hits()).toEqual(["new1", "new6", "new5"]);
    expect(retrieveCharacterMemories(runtime, 1, "纸鹤", 1)[0]?.sourceId).toBe("new6");
    expect(retrieveCharacterMemories(runtime, 1, "松果", 3, scope)).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "", 3, scope)).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "纸鹤", 1, { ...scope, tick: 99 })).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "纸鹤", 1, { ...scope, excludeSessionIds: new Set(["new1"]) })[0]?.sourceId).toBe("new0");
    expect(pendingArchivedDialogues(runtime, 1, 0)).toEqual(unread);
    runtime.settings.masterEnabled = false;
    expect(hits()[0]).toBe("new6");
    expect(playerDialogues(state, 1, "").entries).toEqual([]);
    runtime.settings.masterEnabled = true;
    const old = structuredClone(runtime);
    old.memoryArchive!.heads[1] = ids[0]!;
    expect(retrieveCharacterMemories(old, 1, "纸鹤", 3, scope).map(m => m.sourceId)).toEqual(["old"]);
  });

  it("rejects forged, private and future pins and reports write failure", async () => {
    const state = await journal();
    const ids = archivedCharacterBlocks(state.agentRuntime!, 1).map(block => block.id);
    localStorage.setItem("eratw:dialogue-pins:v1:1", JSON.stringify(ids.slice(8)));
    expect(playerDialogues(state, 1, "").pinned).toBe(0);
    expect(setPlayerDialoguePin(state, 1, ids[8]!, true)).toBe(false);
    expect(setPlayerDialoguePin(state, 2, ids[0]!, true)).toBe(false);
    expect(setPlayerDialoguePin(state, 1, ids[10]!, true)).toBe(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("quota"); });
    render(<PinnedMemories state={state} />);
    fireEvent.click(screen.getByText("对话回顾"));
    fireEvent.click((await screen.findAllByRole("button", { name: "置顶" }))[0]!);
    expect(screen.getByRole("status").textContent).toContain("没能保存");
    expect(screen.queryByRole("button", { name: "取消置顶" })).toBeNull();
  });
});
