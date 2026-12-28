// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { compileL1PromptContext } from "./l1-context-compiler.js";
import { buildAiKojoCompletion } from "./context.js";
import { buildInitialState } from "../state/game-state-store.js";
import { buildAiCharacterCard } from "./character-card.js";
import { DEFAULT_DISABLED_PRESET_CARD_FIELDS, PRESET_CARD_FIELDS } from "./preset-card-fields.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import type { AiCommandHistoryEntry } from "./types.js";
import { recordAiCommand } from "./kojo-runtime.js";

function entry(overrides: Partial<AiCommandHistoryEntry> = {}): AiCommandHistoryEntry {
  return { id: "old:1", source: "command", target: 1, targetName: "灵梦", commandNo: 19986,
    commandLabel: "对话（AI）", outcome: "ok", location: "神社:境内", sceneEpoch: 1,
    gameTick: 1, timestamp: 1, participantIds: [1], witnessIds: [], visibleEvents: [],
    aiLines: ["答应过的事，我记着呢。"], visibleLines: ["阿莲：还记得那个约定吗？", "答应过的事，我记着呢。"], ...overrides };
}
const compile = (history: AiCommandHistoryEntry[]) => compileL1PromptContext({
  document: { character_card: { core_traits: [] }, runtime: { scene: { location: "神社:境内" } } },
  relationship: null, history, target: 1, masterName: "阿莲",
});
afterEach(() => {
  useAiStore.setState({ interactionHistory: [] });
  useAiStore.getState().updateSettings({ presetCardDisabledFields: {}, characterProfiles: {}, characterCardOverrides: {} });
});

describe("L1 local context compilation", () => {
  it("carries a real recorded player line into the subsequent native user turn", () => {
    const state = buildInitialState(100);
    state.master.callName = "阿莲";
    const history = recordAiCommand({ state, target: 1, commandNo: 19986, outcome: "ok",
      events: [{ kind: "DIALOGUE_LINE", charaNum: state.master.charaNum, timestamp: 1, text: "上次的约定还算数吗？" }] });
    expect(history.visibleLines).toEqual(["阿莲：上次的约定还算数吗？"]);
    const result = compile([entry({ ...history, aiLines: ["当然。"], visibleLines: [...history.visibleLines, "当然。"] })]);
    expect(result.contextMessages[0]!.content).toContain("\n上次的约定还算数吗？");
    expect(result.contextMessages[0]!.content).not.toContain("【当时可见记录】阿莲");
    expect(result.contextMessages[1]).toEqual({ role: "assistant", content: "当然。" });
  });

  it("replays only visible lines as JSON for DeepSeek daily, keeping plain text for local rhythm", () => {
    const state = buildInitialState(100);
    state.master.callName = "阿莲";
    const h = recordAiCommand({ state, target: 1, commandNo: 300, outcome: "ok", events: [
      { kind: "NARRATION", timestamp: 0, text: "无关", presentation: "ambient" },
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 0, text: "又弄坏了。" },
      { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 1, text: "她伸出手。", form: "PRINTFORMDW" },
      { kind: "DIALOGUE_LINE", timestamp: 3, charaNum: 1, text: "给我瞧瞧。", form: "PRINTFORMW" },
    ] });
    expect(h.visibleForms).toEqual(["PRINTFORML", "PRINTFORMDL", "PRINTFORML"]);
    const build = (model: string, commandNo = 300) => buildAiKojoCompletion({
      beforeState: state, afterState: state, target: 1, commandNo, requestId: "test", historyEntryId: "next",
      events: [], routeStatus: "not-authored", settings: { ...DEFAULT_AI_SETTINGS, model },
    });
    const daily = build("deepseek-flash");
    expect(daily.contextMessages?.[0]?.content).toContain("又弄坏了。");
    expect(JSON.parse(daily.contextMessages!.at(-1)!.content)).toEqual({ lines: [
      { text: "她伸出手。", form: "PRINTFORMDL" }, { text: "给我瞧瞧。", form: "PRINTFORML" },
    ] });
    expect(daily.user).toContain("怎样等");
    expect(build("fixture").contextMessages?.at(-1)?.content).toBe("她伸出手。\n给我瞧瞧。");
    expect(build("deepseek-flash", 301).contextMessages?.at(-1)?.content).toBe(daily.contextMessages?.at(-1)?.content);
  });

  it("keeps repeated text, escaped characters and filtered form indexes aligned", () => {
    const text = '她说"好"。\n再见。';
    const result = compileL1PromptContext({ document: { runtime: {} }, relationship: null, target: 1,
      masterName: "阿莲", jsonHistory: true, history: [entry({ aiLines: [text, text],
        visibleLines: ["旧".repeat(2401), text, text], visibleForms: [undefined, "PRINTFORMDL", "PRINTFORML"] })] });
    expect(JSON.parse(result.contextMessages.at(-1)!.content)).toEqual({ lines: [
      { text, form: "PRINTFORMDL" }, { text, form: "PRINTFORML" },
    ] });
    expect(result.lastReply).toBe(text + "\n" + text);
  });

  it("preserves actual speaker turns and whole original lines without the old 180-character summary", () => {
    const reply = `我记着。${"明天再来谈。".repeat(32)}`;
    const history = [entry({ aiLines: [reply], visibleLines: ["阿莲：还记得那个约定吗？", reply] })];
    const before = structuredClone(history);
    const result = compile(history);
    expect(result.contextMessages.map(message => message.role)).toEqual(["user", "assistant"]);
    expect(result.contextMessages[0]!.content).toContain("还记得那个约定吗？");
    expect(result.contextMessages[1]!.content).toBe(reply);
    expect(result.document).not.toHaveProperty("recent_interactions");
    expect(history).toEqual(before);
  });

  it("keeps third-party speech, failed commands and private history out of the target assistant role", () => {
    const other = entry({ id: "other", target: 2, targetName: "魔理沙", participantIds: [2], witnessIds: [1],
      aiLines: ["魔理沙的回答"], visibleLines: ["魔理沙的回答"] });
    const result = compile([entry({ participantIds: [2] }), other,
      entry({ id: "blocked", outcome: "blocked", visibleLines: ["不能执行。"] })]);
    expect(result.contextMessages).toEqual([]);
    expect(result.document.runtime.witnessed_interactions).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain("还记得那个约定吗");
  });

  it("does not turn narration or command labels into player utterances or claim unknown speakers", () => {
    const result = compile([entry({ commandLabel: "一起喝茶", aiLines: [],
      visibleLines: ["旁白：两人坐在廊下。", "灵梦：茶要凉了。", "魔理沙：我也要。"] })]);
    expect(result.contextMessages.map(message => message.role)).toEqual(["user", "assistant", "user"]);
    expect(result.contextMessages[0]!.content).toContain("指令名称不是玩家台词");
    expect(result.contextMessages[0]!.content).toContain("【当时可见记录】旁白");
    expect(result.contextMessages[1]!.content).toBe("茶要凉了。");
    expect(result.contextMessages[2]!.content).toBe("【当时可见记录】魔理沙：我也要。");
    const sameName = compile([entry({ targetName: "阿莲", aiLines: [], visibleLines: ["阿莲：身份不明的句子"] })]);
    expect(sameName.contextMessages.every(message => message.role === "user")).toBe(true);
  });

  it("bounds history, prioritizes newest records and restores chronological order", () => {
    const result = compile([entry({ id: "old", visibleLines: ["旧".repeat(2400)], aiLines: [] }),
      entry({ id: "new", visibleLines: ["新".repeat(1600)], aiLines: ["新".repeat(1600)] })]);
    expect(result.contextMessages.map(message => message.content).join("\n")).not.toContain("旧");
    const ordered = compile([entry({ visibleLines: ["第一句"], aiLines: ["第一句"] }),
      entry({ id: "second", visibleLines: ["第二句"], aiLines: ["第二句"] })]);
    expect(ordered.contextMessages.filter(message => message.role === "assistant").map(message => message.content))
      .toEqual(["第一句", "第二句"]);
  });

  it("separates subjective and historical material from current facts without rewriting it", () => {
    const input = { runtime: { scene: { location: "神社" }, inner_world: { lines: ["主观理解"] },
      archived_memories: [{ sourceId: "original", text: "答应过不等于已经做过。" }], recent_experiences: ["可见经历"] } };
    const before = structuredClone(input);
    const result = compileL1PromptContext({ document: input, relationship: null, history: [], target: 1, masterName: "阿莲" });
    expect(result.document.runtime).toEqual({ scene: { location: "神社" } });
    expect(result.document.background).toEqual({ inner_world: { lines: ["主观理解"] },
      archived_memories: input.runtime.archived_memories, recent_experiences: ["可见经历"] });
    expect(input).toEqual(before);
  });

  it.each([false, true])("keeps filtered cards and writer identity through the real L1 builder (all disabled=%s)", allDisabled => {
    const state = buildInitialState(1);
    if (allDisabled) useAiStore.getState().updateSettings({ presetCardDisabledFields: { "1": PRESET_CARD_FIELDS.map(field => field.key) } });
    const expected = buildAiCharacterCard({ state, target: 1, visibility: "player" });
    const before = structuredClone(state);
    const completion = buildAiKojoCompletion({ beforeState: state, afterState: state, target: 1, commandNo: 300,
      requestId: "compiled", historyEntryId: "current", events: [], routeStatus: "not-authored", settings: useAiStore.getState().settings });
    const payload = JSON.parse(completion.user.slice(completion.user.indexOf("{")));
    expect(completion.system.startsWith("你在续写 eraTW 正在发生的一幕。")).toBe(true);
    for (const field of DEFAULT_DISABLED_PRESET_CARD_FIELDS) expect(payload.character_card[field]).toEqual([]);
    expect(payload.character_card.voice).toEqual(expected.voice);
    expect(payload.character_card.user_overrides).toEqual(expected.user_overrides);
    expect(payload.runtime.relationship.meaning.length).toBeGreaterThan(0);
    expect(completion.system).not.toContain("# relationship 枚举表");
    expect(state).toEqual(before);
    expect(DEFAULT_AI_SETTINGS.presetCardDisabledFields).toEqual({});
  });

  it("never carries a pending inspection across a newer visible player turn", () => {
    const state = buildInitialState(100);
    state.master.callName = "阿莲";
    const request = (extra: string[]) => {
      useAiStore.setState({ interactionHistory: [entry({ gameTick: state.time.tickValue, location: state.master.location,
        aiLines: ["给我瞧瞧。"], visibleLines: ["给我瞧瞧。", ...extra] })] });
      return buildAiKojoCompletion({ beforeState: state, afterState: state, target: 1, commandNo: 300,
        requestId: "pending", historyEntryId: "current", events: [], routeStatus: "not-authored", settings: DEFAULT_AI_SETTINGS });
    };
    expect(request([]).user).toContain("怎样等");
    expect(request(["阿莲：已经放在桌上了。"]).user).not.toContain("怎样等");
  });

  it("uses scoped recent real history through the L1 builder without exposing other rooms or future turns", () => {
    const state = buildInitialState(100);
    state.master.callName = "阿莲";
    const shared = { gameTick: state.time.tickValue, location: state.master.location };
    useAiStore.setState({ interactionHistory: [entry({ ...shared, id: "future", gameTick: state.time.tickValue + 1,
      visibleLines: ["来自未来"], aiLines: ["来自未来"] }), entry({ ...shared }),
      entry({ ...shared, id: "elsewhere", target: 2, participantIds: [2], witnessIds: [1], location: "远处",
        visibleLines: ["远处的秘密"], aiLines: ["远处的秘密"] })] });
    const completion = buildAiKojoCompletion({ beforeState: state, afterState: state, target: 1, commandNo: 300,
      requestId: "scoped", historyEntryId: "current", events: [], routeStatus: "not-authored", settings: DEFAULT_AI_SETTINGS });
    expect(completion.contextMessages?.some(message => message.content === "答应过的事，我记着呢。")).toBe(true);
    expect(completion.user).toContain("上一回合");
    expect(JSON.stringify(completion)).not.toContain("来自未来");
    expect(JSON.stringify(completion)).not.toContain("远处的秘密");
  });

  it("does not prompt a continuation from narration or an omitted reply", () => {
    const state = buildInitialState(1);
    const omitted = "甲".repeat(2500);
    useAiStore.setState({ interactionHistory: [entry({
      gameTick: state.time.tickValue, location: state.master.location,
      visibleLines: ["旁白：门开了。", omitted], aiLines: [omitted],
    })] });
    const completion = buildAiKojoCompletion({ beforeState: state, afterState: state, target: 1, commandNo: 300,
      requestId: "open", historyEntryId: "now", events: [], routeStatus: "not-authored", settings: DEFAULT_AI_SETTINGS });
    expect(completion.contextMessages?.some(message => message.role === "assistant")).toBe(false);
    expect(completion.user).toContain("平常的碰面");
  });
});
