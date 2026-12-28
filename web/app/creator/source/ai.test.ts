import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "#kojo-source";
import { buildSourceContext, buildSourceMessages, CandidateError, generateSourceEdits, SOURCE_PROMPT_VERSION, validateSourceResponse, type AiMessage } from "./ai.js";
import { buildPack, loadFile } from "./model.js";
import { replayEdits } from "./edits.js";
import { STUDIO_AI_REQUEST_TIMEOUT_MS } from "../ai-request.js";

afterEach(() => vi.useRealTimers());

function fixture(source = "@M_KOJO_MESSAGE_COM_K1_300\nIF TALENT:TARGET:7 != 0\n\tPRINTFORML 早上好。\nELSE\n\tPRINTFORML 晚上好。\nENDIF\nDATAFORM 不可编辑\nRETURN 1\n@OTHER\nPRINTFORML 另一函数的秘密\n") {
  const file = loadFile("001 Reimu [霊夢]/霊夢/a.ERB", source, "utf-8", new TextEncoder().encode(source));
  const entry = buildPack([file]).entries.find(item => item.name === "M_KOJO_MESSAGE_COM_K1_300")!;
  const context = buildSourceContext(file, entry);
  const target = [...context.targets].find(([, value]) => value.kinds.includes("replace-text"))![0];
  return { file, entry, context, target };
}
function response(target: string, extras = {}) { return JSON.stringify({ edits: [{ kind: "replace-text", target, text: "欢迎回来，{玩家}。", confidence: 0.95, ...extras }] }); }
const connection = { baseUrl: "https://model.example/v1", model: "test", apiKey: "memory-secret" };

describe("源码 AI 提示与候选", () => {
  it("gives the validation repair a fresh timeout instead of sharing the first attempt's clock", async () => {
    vi.useFakeTimers();
    const { context, target } = fixture();
    let calls = 0;
    const transport = vi.fn(async () => {
      const raw = ++calls === 1 ? "broken JSON" : response(target);
      return new Promise<string>(resolve => setTimeout(() => resolve(raw), 170000));
    });
    const attempt = vi.fn();
    const pending = generateSourceEdits(context, "改写", "", connection, new AbortController().signal, transport, attempt);
    await vi.advanceTimersByTimeAsync(170000);
    expect(attempt.mock.calls).toEqual([[1], [2]]);
    await vi.advanceTimersByTimeAsync(170000);
    expect(await pending).toHaveLength(1);
    expect(transport).toHaveBeenCalledTimes(2); expect(vi.getTimerCount()).toBe(0);
  });

  it("does not retry a timed-out transport and never modifies the original source", async () => {
    vi.useFakeTimers();
    const { context, file } = fixture(), original = render(file.scanned);
    const transport = vi.fn(() => new Promise<string>(() => {}));
    const pending = generateSourceEdits(context, "改写", "", connection, new AbortController().signal, transport);
    const check = expect(pending).rejects.toThrow("180 秒");
    await vi.advanceTimersByTimeAsync(STUDIO_AI_REQUEST_TIMEOUT_MS); await check;
    expect(transport).toHaveBeenCalledTimes(1); expect(render(file.scanned)).toBe(original);
  });
  it("bounds context to one function and separates six prompt layers", async () => {
    const { context } = fixture();
    const messages = buildSourceMessages(context, "改得含蓄", "参考语气");
    const all = JSON.stringify(messages);
    for (const layer of ["L1", "L2", "L3", "L4", "L5", SOURCE_PROMPT_VERSION]) expect(all).toContain(layer);
    expect(all).toContain("不可编辑块");
    expect(all).not.toContain("另一函数的秘密");
    expect(all).not.toContain("DATAFORM 不可编辑");
    expect(all).not.toContain(connection.apiKey);
    await expect(`# ${SOURCE_PROMPT_VERSION}\n\n${messages[0]!.content}\n`).toMatchFileSnapshot("../../../../modernization/docs/KOJO-SOURCE-AI-PROMPT-v1.md");
  });
  it("returns a reviewable diff without modifying original data", () => {
    const { context, target, file } = fixture();
    const original = render(file.scanned);
    const candidates = validateSourceResponse(context, response(target));
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.diff.join("\n")).toContain("+ \tPRINTFORML 欢迎回来，%CALLNAME:MASTER%。");
    expect(render(file.scanned)).toBe(original);
    const replay = replayEdits(file, candidates.map(item => item.record));
    expect(replay.text).toContain("欢迎回来");
    expect(replay.stale).toEqual([]);
  });
  it.each(["a9999", "../../outside", "a0"])("rejects out-of-scope or noneditable target %s", target => {
    expect(() => validateSourceResponse(fixture().context, response(target))).toThrow(CandidateError);
  });
  it.each(["你好\nFLAG:1 = 3", "%CALLNAME:MASTER%", "<script>", "你好;注入", "{FLAG:1}"])("rejects executable or multiline prose %s", text => {
    const { context, target } = fixture();
    expect(() => validateSourceResponse(context, response(target, { text }))).toThrow(CandidateError);
  });
  it("rejects a complete batch if one edit fails, including unknown fields", () => {
    const { context, target } = fixture();
    const valid = JSON.parse(response(target)).edits[0];
    expect(() => validateSourceResponse(context, JSON.stringify({ edits: [valid, { ...valid, target: "bad" }] }))).toThrow();
    expect(() => validateSourceResponse(context, response(target, { code: "FLAG:1=2" }))).toThrow();
    expect(() => validateSourceResponse(context, JSON.stringify({ edits: [valid, valid] }))).toThrow(/重复/);
    expect(() => validateSourceResponse(context, response(target, { confidence: 2 }))).toThrow(/confidence/);
  });
  it("supports append, whitelist conditions and branch insertion", () => {
    const { context, target } = fixture();
    const conditional = [...context.targets].find(([, item]) => item.kinds.includes("insert-branch"))![0];
    for (const edit of [
      { kind: "insert-after", target, lines: ["请坐。", "喝杯茶吧。"], confidence: 0.9 },
      { kind: "set-condition", target: conditional, when: { fieldId: "trust", value: "100", operator: "gte" }, confidence: 0.9 },
      { kind: "insert-branch", target: conditional, when: { fieldId: "lover" }, lines: ["欢迎。"], confidence: 0.9 },
    ]) expect(validateSourceResponse(context, JSON.stringify({ edits: [edit] }))).toHaveLength(1);
    expect(() => validateSourceResponse(context, JSON.stringify({ edits: [{ kind: "set-condition", target: conditional, when: { fieldId: "trust", value: "1 || 1" }, confidence: 1 }] }))).toThrow();
  });
  it("does not offer appending to the single statement guarded by SIF", () => {
    const { context, target } = fixture("@M_KOJO_MESSAGE_COM_K1_300\nSIF 1\nPRINTFORML 你好\n");
    expect(context.targets.get(target)!.kinds).toEqual(["replace-text"]);
  });
  it("repairs once with structured errors while retaining constraints", async () => {
    const { context, target } = fixture();
    const seen: AiMessage[][] = [];
    const transport = vi.fn(async (_connection, messages: AiMessage[]) => {
      seen.push(structuredClone(messages));
      return seen.length === 1 ? response("forged") : response(target);
    });
    const candidates = await generateSourceEdits(context, "改写", "", connection, new AbortController().signal, transport);
    expect(candidates).toHaveLength(1);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(seen[1]!.at(-1)!.content).toContain("L6");
    expect(seen[1]![0]).toEqual(seen[0]![0]);
    expect(seen[1]!.at(-1)!.content).toContain('"field":"edit"');
  });
  it("rejects after the repair limit, without returning partial candidates", async () => {
    const { context } = fixture();
    const transport = vi.fn(async () => "broken JSON");
    await expect(generateSourceEdits(context, "改写", "", connection, new AbortController().signal, transport)).rejects.toThrow(CandidateError);
    expect(transport).toHaveBeenCalledTimes(2);
  });
  it("cancels late responses without accepting or repairing them", async () => {
    const { context, target } = fixture();
    const controller = new AbortController();
    const transport = vi.fn(async () => { controller.abort(); return response(target); });
    await expect(generateSourceEdits(context, "改写", "", connection, controller.signal, transport)).rejects.toThrow(/取消/);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("does not retry network failures", async () => {
    const { context } = fixture();
    const transport = vi.fn(async () => { throw new Error("连接失败"); });
    await expect(generateSourceEdits(context, "改写", "", connection, new AbortController().signal, transport)).rejects.toThrow("连接失败");
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
