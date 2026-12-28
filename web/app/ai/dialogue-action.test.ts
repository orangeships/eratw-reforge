import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJevDialogueActionRequest, createJevDialogueActionJudge, parseJevDialogueActionResponse } from "./dialogue-action.js";
import type { DialogueActionInput } from "../../../modernization/runtime/ai-state/dialogue-action.js";
vi.mock("../ipc/tauri-bridge.js", () => ({ hasTauriRuntime: () => false }));
afterEach(() => vi.unstubAllGlobals());
const input: DialogueActionInput = { requestId: "fixture", target: 1, day: 0, tick: 0, location: "神社",
  playerText: "一起出去吗？", characterText: "好啊，我陪你一起出去。现在就走吧。" };
function raw(choice: string, probabilities: Record<string, number>) {
  return { answers: { accompany: { type: "choice", choice, probabilities } } };
}
describe("Jev dialogue adapter", () => {
  it("maps a typed choice to application-authored evidence, including shared agreement probability", () => {
    const { candidates } = buildJevDialogueActionRequest(input);
    expect(parseJevDialogueActionResponse(raw("evidence_0", { evidence_0: 0.6, evidence_1: 0.39, none: 0.01 }), candidates))
      .toEqual({ action: "allow-accompany", evidence: candidates[0] });
  });
  it.each([
    null, {}, raw("evidence_99", { evidence_99: 1 }), raw("evidence_0", { evidence_0: 0.6, none: 0.4 }),
    raw("evidence_0", { evidence_0: 2, none: 0 }), raw("evidence_0", { evidence_0: 1, arbitrary_action: 1 }),
  ])("fails closed on uncertain or malformed decisions %j", value => {
    const result = parseJevDialogueActionResponse(value, ["好啊，一起走"]);
    expect(result).not.toMatchObject({ action: "allow-accompany" });
  });
  it("uses Decisions API and only sends this dialogue as state", async () => {
    const { candidates } = buildJevDialogueActionRequest(input);
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(raw("evidence_0", { evidence_0: 1, evidence_1: 0, none: 0 }))));
    vi.stubGlobal("fetch", fetch);
    const result = await createJevDialogueActionJudge({ dialogueActionApiKey: "local-fixture-key" }).judge(input, new AbortController().signal);
    expect(result).toEqual({ action: "allow-accompany", evidence: candidates[0] });
    expect(fetch.mock.calls[0]![0]).toBe("https://openrouter.ai/api/v1/decisions");
    const body = JSON.parse(fetch.mock.calls[0]![1].body);
    expect(body.model).toBe("typesafe/jev-1.13");
    expect(body.state).toEqual({ player_text: input.playerText, character_text: input.characterText });
    expect(JSON.stringify(body)).not.toContain("local-fixture-key");
  });
  it("recognizes OpenRouter's regional routing failure independently of wording", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: {
      message: "Forbidden", metadata: { failed_routing_step: "Gate Endpoints with Geo Restrictions" },
    } }), { status: 403 })));
    await expect(createJevDialogueActionJudge({ dialogueActionApiKey: "fixture" }).judge(input, new AbortController().signal))
      .rejects.toThrow("JEV HTTP 403 · 地区访问受限");
  });
  it("rejects an unavailable connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 503 })));
    await expect(createJevDialogueActionJudge({ dialogueActionApiKey: "local-fixture-key" }).judge(input, new AbortController().signal)).rejects.toThrow("JEV HTTP 503");
  });
  it.each([
    ["Access blocked in your region", "地区访问受限"],
    ["Workspace guardrail", "访问策略限制"],
    ["API key lacks permission", "请检查 JEV 密钥权限"],
    ["Forbidden", "服务拒绝访问，未能确定原因"],
    ["<html>blocked</html>", "网关拒绝访问"],
  ])("classifies a 403 without copying the provider body or retrying: %s", async (message, label) => {
    const html = message.startsWith("<");
    const fetch = vi.fn().mockResolvedValue(new Response(html ? message : JSON.stringify({
      error: { message: message + " private-echo" },
    }), { status: 403, headers: { "Content-Type": html ? "text/html" : "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(createJevDialogueActionJudge({ dialogueActionApiKey: "fixture" }).judge(input, new AbortController().signal))
      .rejects.toMatchObject({ message: "JEV HTTP 403 · " + label });
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("bounds source candidates and never fabricates source text", () => {
    const long = { ...input, characterText: "好".repeat(4000) };
    const { candidates } = buildJevDialogueActionRequest(long);
    expect(candidates).toHaveLength(32);
    expect(candidates.every(text => text.length <= 120 && long.characterText.includes(text))).toBe(true);
  });
  it.each(["invite-accompany", "reject-accompany", "cancel-accompany", "stop-accompany"] as const)("maps the closed %s choice with original evidence", action => {
    const i = { ...input, allowedActions: [action], following: action === "stop-accompany" };
    const { candidates, body } = buildJevDialogueActionRequest(i);
    const key = `${action}_evidence_0`;
    expect(body.questions.accompany.criteria[key]).toBeDefined();
    expect(body.questions.accompany.criteria.evidence_0).toBeUndefined();
    expect(parseJevDialogueActionResponse(raw(key, { [key]: 0.95, none: 0.05 }), candidates, i.allowedActions))
      .toEqual({ action, evidence: candidates[0] });
  });
  it("never aggregates mutually opposed decisions into a high-confidence agreement", () => {
    expect(parseJevDialogueActionResponse(raw("evidence_0", { evidence_0: 0.55, "reject-accompany_evidence_0": 0.45 }),
      ["好啊，算了，不去了"], ["allow-accompany", "reject-accompany"])).toEqual({ action: "none" });
  });
  it("rejects unavailable actions and asks for the final decision rather than isolated positive fragments", () => {
    const { body } = buildJevDialogueActionRequest({ ...input, allowedActions: ["stop-accompany"] });
    expect(body.questions.accompany.instructions).toContain("最后的有效决定");
    expect(parseJevDialogueActionResponse(raw("evidence_0", { evidence_0: 1 }), ["好的"], ["stop-accompany"])).toBeNull();
  });
  it("bounds the total choice payload and keeps a late withdrawal after long dialogue", () => {
    const text = "好啊，一起去。" + "今天的风很舒服。".repeat(100) + "等等，刚才的约定取消了。";
    const { candidates, body } = buildJevDialogueActionRequest({ ...input, characterText: text,
      allowedActions: ["allow-accompany", "invite-accompany", "cancel-accompany"] });
    expect(Object.keys(body.questions.accompany.criteria).length).toBeLessThanOrEqual(33);
    expect(candidates[0]).toBe("好啊，一起去。");
    expect(candidates.at(-1)).toContain("刚才的约定取消了");
  });
});
