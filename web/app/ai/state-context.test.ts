import { afterEach, describe, expect, it, vi } from "vitest";
import { attachStateContext, completeWithStateContext } from "./state-context.js";
import { createAiKojoStreamParser, parseAiKojoResponse } from "./response-validator.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { ABL_ID } from "../../../modernization/runtime/state/settlement.js";
import { resetStateTopics, resolveStateContext } from "../../../modernization/runtime/ai-state/context.js";
import type { AiCompletionRequest } from "./types.js";
const base: AiCompletionRequest = { system: "write lines", user: "task", temperature: 0.5, maxTokens: 200 };
function request(query = true) {
  const state = buildEmptyGameState();
  state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
  state.charas[1].state.ABL[ABL_ID.料理技能] = 4;
  return { state, request: attachStateContext(base, { state, observer: 1, route: "l1", cue: "休息" }, query) };
}
afterEach(resetStateTopics);
describe("bounded state lookup", () => {
  it("preserves real history across a permitted follow-up and exposes it in the exchange diagnostics", async () => {
    const r = request();
    r.request.contextMessages = [{ role: "user", content: "原先问过的事" }, { role: "assistant", content: "原先的回答" }];
    const provider = { complete: vi.fn().mockResolvedValueOnce('{"need_context":["cooking"]}')
      .mockResolvedValueOnce('{"lines":[{"text":"可以。"}]}') };
    const exchanges: string[] = [];
    await completeWithStateContext(provider, r.request, new AbortController().signal,
      { onExchange: exchange => exchanges.push(exchange.prompt) });
    const followUp = provider.complete.mock.calls[1]![0] as AiCompletionRequest;
    expect(followUp.contextMessages).toEqual(r.request.contextMessages);
    expect(followUp.user).toContain("state_query_result");
    for (const prompt of exchanges) {
      expect(prompt).toContain("[assistant]\n原先的回答");
      expect(prompt).toContain("[user]\n原先问过的事");
    }
  });

  it("can suppress only the generic baseline for scene-specific prompts", () => {
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    const common = { state, observer: 1, route: "l1" as const, cue: "" };
    expect(resolveStateContext(common).facts.length).toBeGreaterThan(0);
    expect(resolveStateContext({ ...common, includeBaseline: false }).facts).toEqual([]);
    expect(resolveStateContext({ ...common, cue: "做饭", includeBaseline: false }).facts.length)
      .toBeGreaterThan(0);
  });
  it("normally completes with exactly one call", async () => {
    const provider = { complete: vi.fn(async () => '{"lines":[{"text":"你好。"}]}') };
    const metrics = vi.fn();
    const raw = await completeWithStateContext(provider, request().request, new AbortController().signal, { onMetrics: metrics });
    expect(parseAiKojoResponse(raw)[0]?.text).toBe("你好。");
    expect(provider.complete).toHaveBeenCalledTimes(1);
    expect(metrics.mock.calls[0]?.[0].providerCalls).toBe(1);
  });
  it("supports one batch query using a frozen permitted snapshot", async () => {
    const r = request(); r.state.charas[1]!.state.ABL[ABL_ID.料理技能] = 9;
    const provider = { complete: vi.fn().mockResolvedValueOnce('{"need_context":["cooking"]}').mockResolvedValueOnce('{"lines":[{"text":"可以一起做饭。"}]}') };
    await completeWithStateContext(provider, r.request, new AbortController().signal);
    expect(provider.complete).toHaveBeenCalledTimes(2);
    const second = provider.complete.mock.calls[1]![0] as AiCompletionRequest;
    expect(second.user).toContain('"value":4');
    expect(second.user).not.toContain('"value":9');
  });
  it.each([
    '{"need_context":["resources"]}',
    '{"need_context":["body"],"lines":[{"text":"先说。"}]}',
    '{"need_context":["body","work","gifts","skills"]}',
  ])("rejects forbidden or mixed queries: %s", async raw => {
    const provider = { complete: vi.fn(async () => raw) };
    await expect(completeWithStateContext(provider, request().request, new AbortController().signal)).rejects.toThrow();
    expect(provider.complete).toHaveBeenCalledTimes(1);
  });
  it("cannot activate lookup through prompt text when setting is off", async () => {
    const r = request(false).request; r.system += ' "need_context"';
    const provider = { complete: vi.fn(async () => '{"need_context":["body"]}') };
    await expect(completeWithStateContext(provider, r, new AbortController().signal)).rejects.toThrow();
  });
  it("rejects a second query and aborts before another request", async () => {
    const provider = { complete: vi.fn(async () => '{"need_context":["body"]}') };
    await expect(completeWithStateContext(provider, request().request, new AbortController().signal)).rejects.toThrow();
    expect(provider.complete).toHaveBeenCalledTimes(2);
    const controller = new AbortController();
    const aborting = { complete: vi.fn(async () => { controller.abort(); return '{"need_context":["body"]}'; }) };
    await expect(completeWithStateContext(aborting, request().request, controller.signal)).rejects.toThrow();
    expect(aborting.complete).toHaveBeenCalledTimes(1);
  });
  it("bounds oversized output", async () => {
    await expect(completeWithStateContext({ complete: async () => "x".repeat(64001) }, base, new AbortController().signal)).rejects.toThrow("size budget");
  });
  it("reports one exchange per provider hop, including the follow-up query", async () => {
    const r = request();
    const provider = { complete: vi.fn().mockResolvedValueOnce('{"need_context":["cooking"]}').mockResolvedValueOnce('{"lines":[{"text":"补查后的答案。"}]}') };
    const exchanges: Array<{ prompt: string; response: string }> = [];
    await completeWithStateContext(provider, r.request, new AbortController().signal, {
      onExchange: (e) => exchanges.push(e),
    });
    // Two hops: the query answer, then the final response — both visible.
    expect(exchanges).toHaveLength(2);
    expect(exchanges[0]!.response).toContain("need_context");
    expect(exchanges[1]!.prompt).toContain("state_query_result");
    expect(exchanges[1]!.prompt).toContain("semantic_state");
  });
});
describe("incremental line decoding", () => {
  it("streams the first unfinished paragraph after a separate state lookup", () => {
    const parse = createAiKojoStreamParser();
    expect(parse('{"need_context":["cooking"]}')).toEqual([]);
    expect(parse('{"lines":[{"form":"PRINTFORMDL","text":"茶杯')).toEqual([
      { form: "PRINTFORMDL", text: "茶杯" },
    ]);
  });
  it("ignores a choice that appears before the top-level lines", () => {
    const parse = createAiKojoStreamParser();
    const raw = JSON.stringify({ choice: { lines: [{ text: "不应显示" }] }, lines: [{ text: "正式回复" }] });
    expect(parse(raw).map(line => line.text)).toEqual(["正式回复"]);
  });
  it("publishes an unfinished line without rescanning previous complete rows", () => {
    const parse = createAiKojoStreamParser();
    expect(parse('{"lines":[{"text":"正在回').at(-1)?.text).toBe("正在回");
    expect(parse('{"lines":[{"text":"正在回答。"}]}').at(-1)?.text).toBe("正在回答。");
  });
  it("handles escaped braces and fragmented Unicode without showing choice branches", () => {
    const raw = JSON.stringify({ lines: [{ text: '你好，"灵梦"。{微笑}', form: "PRINTFORMDL" }, { text: "一起坐坐吧。" }], choice: { options: [{ lines: [{ text: "未选择分支" }] }] } });
    const parse = createAiKojoStreamParser();
    let result: ReturnType<typeof parse> = [];
    for (let i = 1; i <= raw.length; i++) result = parse(raw.slice(0, i));
    expect(result).toEqual([{ text: '你好，"灵梦"。{微笑}', form: "PRINTFORMDL" }, { text: "一起坐坐吧。", form: "PRINTFORML" }]);
  });
  it("never accepts writes or invalid meta text during streaming", () => {
    const parse = createAiKojoStreamParser();
    expect(parse('{"lines":[{"text":"作为一个AI"}],"relationship_changes":[{"reason":"测试"}]}')).toEqual([]);
  });
});
