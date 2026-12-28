// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { tableCheck, tableRecap, type TableTurn } from "../../../modernization/runtime/story/table-turn.js";
import { buildTableRequest, canHost, hostTableTurn, tableSceneText, type TableSeat } from "./table-host.js";
import { useAiStore } from "./store.js";
import { conversationRows } from "./conversation-turns.js";

describe("action checks inside a character conversation", () => {
  it("keeps only valid acting cues on a cast member, outside the recap and the narrator", async () => {
    const state = buildInitialState(100);
    state.sleepSession = null;
    state.agentRuntime!.settings.masterEnabled = true;
    state.master.location = state.charas[1]!.location;
    const settings = { ...useAiStore.getState().settings, enabled: true, narrativeEnabled: true,
      baseUrl: "http://localhost:1234/v1", model: "offline", apiKey: "" };
    const seat: TableSeat = { state, purpose: "opening", inConversation: true, present: [1], owner: "day",
      visible: [], commit: async () => true };
    const move = { action: "我来挑掉茶梗" };
    const performance = { emotion: "轻快", beats: [["给我", "雀跃"]] };
    const { lines, scene } = await hostTableTurn(seat, { mode: "play", move, previous: [] },
      settings, new AbortController().signal, partial => {
        expect(partial[0]?.performance).toBeUndefined();
        expect(partial[1]?.performance).toEqual(performance);
      }, { complete: async (request, _signal, partial) => {
        expect(request.system).toContain('"performance"');
        const raw = JSON.stringify({ lines: [{ text: "她把杯子一推。", performance },
          { speakerId: 1, performance: { ...performance, style: "invented" }, text: "给我尝尝。" }] });
        partial?.(raw);
        return raw;
      } });
    expect(lines[0]).toEqual({ text: "她把杯子一推。" });
    expect(lines[1]).toEqual({ speakerId: 1, text: "给我尝尝。", performance });
    const turns = [{ ...move, scene, lines }];
    expect(conversationRows(state, { owner: seat.owner, turns }, 0)?.rows.at(-1)).toMatchObject({ charaNum: 1, performance });
    expect(JSON.stringify(tableRecap(turns, seat.owner, state))).not.toMatch(/雀跃|invented/);
  });

  it("lets the same keyless chat connection handle an attempt without authorizing a campaign", async () => {
    const state = buildInitialState(100);
    state.sleepSession = null;
    state.agentRuntime!.settings.masterEnabled = true;
    const settings = { ...useAiStore.getState().settings, enabled: true, narrativeEnabled: true,
      baseUrl: "http://localhost:1234/v1", model: "offline", apiKey: "" };
    const seat: TableSeat = { state, purpose: "opening", inConversation: true, present: [], owner: "day",
      visible: ["杯底留着一道痕。"], commit: async () => true };
    expect(canHost(state, settings)).toBe(false);
    expect(canHost(state, { ...settings, narrativeEnabled: false }, true)).toBe(false);
    const response = await hostTableTurn(seat, { mode: "play", move: { action: "仔细辨认杯底" }, previous: [] },
      settings, new AbortController().signal, () => {}, { complete: async request => {
        expect(request.system).toMatch(/证实或排除|本次没看清/);
        expect(JSON.parse(request.user).check).toContain("感知");
        return JSON.stringify({ lines: [{ text: "是墨印。" }] });
      } });
    expect(response.scene).toBe("是墨印。");
  });

  it("keeps history and recap consistent, and gives the writer only the consequence matching the check", () => {
    const state = buildInitialState(11 * 60);
    const settings = useAiStore.getState().settings;
    const seat: TableSeat = { purpose: "opening", inConversation: true, state, present: [], visible: ["她把信折了起来。"],
      owner: "test", commit: async () => true };
    const action = "偷偷看信上的字迹";
    const turn: TableTurn = { action, scene: "信角露出半个印章。" };
    const seen = new Set<string>();
    for (let i = 0; i < 250 && seen.size < 5; i++) {
      seat.owner = "test" + i;
      const checked = tableCheck(state, seat.owner, 0, turn)!;
      const grade = checked.receipt.grade;
      if (seen.has(grade)) continue;
      seen.add(grade);
      const request = { mode: "play" as const, previous: [], move: { action } };
      const first = buildTableRequest(seat, request, settings);
      expect(first.system).toContain("正在同一段对话里");
      expect(first.system).toContain({ triumph: "大成功。", success: "成功。具体兑现", failure: "失败。让人看清",
        catastrophe: "大失败。", boon: "叙事恩赐。" }[grade]);
      expect(JSON.parse(first.user)).toMatchObject({ check: checked.text, visible: seat.visible });
      const variant = buildTableRequest(seat, { ...request, variation: 1 }, settings);
      expect(JSON.parse(variant.user).check).toBe(checked.text);
      const ask = buildTableRequest(seat, { ...request, mode: "ask" }, settings);
      expect(JSON.parse(ask.user).check).toBeUndefined();
      const next = buildTableRequest(seat, { ...request, previous: [turn], move: { action: "点点头" } }, settings);
      expect(JSON.parse(next.user).history).toEqual([{ ...turn, check: checked.text }]);
      expect(JSON.parse(next.user).check).toBeUndefined();
      expect(tableRecap([turn], seat.owner, state)?.[0]).toContain(checked.text);
    }
    expect(seen.size).toBe(5);
  });

  it("keeps the original speaker name on an accepted line", () => {
    const state = buildInitialState(11 * 60);
    state.charas[1]!.callName = "阿秋";
    expect(tableSceneText(state, [{ text: "纸上有个手印。" }, { speakerId: 1, text: "不是我的。" }]))
      .toBe("纸上有个手印。 阿秋：不是我的。");
  });

  it("recovers a named reply embedded in action prose only for the single present speaker", async () => {
    const state = buildInitialState(100);
    state.sleepSession = null;
    state.agentRuntime!.settings.masterEnabled = true;
    state.charas[1]!.callName = "阿秋";
    state.master.location = state.charas[1]!.location;
    const settings = { ...useAiStore.getState().settings, enabled: true, narrativeEnabled: true,
      baseUrl: "http://localhost:1234/v1", model: "offline", apiKey: "" };
    const seat: TableSeat = { state, purpose: "opening", inConversation: true, present: [1], owner: "day",
      visible: [], commit: async () => true };
    const { lines } = await hostTableTurn(seat, { mode: "play", move: { action: "我来挑掉茶梗" }, previous: [] },
      settings, new AbortController().signal, () => {}, { complete: async request => {
        expect(JSON.parse(request.user).check).toContain("知识");
        return JSON.stringify({ lines: [{ text: "阿秋把漏勺一斜。“这下够得着了。”" }] });
      } });
    expect(lines).toEqual([{ text: "阿秋把漏勺一斜。" }, { text: "这下够得着了。", speakerId: 1 }]);
  });
});
