import { describe, expect, it, vi } from "vitest";
import {
  createOpenAiCompatibleProvider,
  estimateAiTokenUsage,
  isArkAgentPlanBaseUrl,
  listOpenAiCompatibleModels,
} from "./provider.js";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings } from "./store.js";

describe("OpenAI-compatible provider", () => {
  it.each([true, false])("retries masked JSON whitespace once and diagnoses persistent failure (SSE %s)", async stream => {
    const content = " ".repeat(150) + "\n".repeat(4);
    const data = JSON.stringify({ choices: [{ [stream ? "delta" : "message"]: { content }, finish_reason: "stop" }] });
    const mock = vi.fn(async () => new Response(stream ? "data: " + data + "\n\ndata: [DONE]\n\n" : data,
      { headers: { "Content-Type": stream ? "text/event-stream" : "application/json" } }));
    vi.stubGlobal("fetch", mock);
    try {
      const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, baseUrl: "http://localhost", model: "deepseek-flash" });
      await expect(provider.complete({ system: "json", user: "测试", temperature: 0, maxTokens: 1400, jsonMode: true },
        new AbortController().signal)).rejects.toThrow(/only whitespace.*finish_reason=stop, content_chars=154/);
      expect(mock).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
  });
  it.each([true, false])("recovers blank JSON without publishing whitespace (SSE %s)", async stream => {
    const response = (content: string) => {
      const data = JSON.stringify({ choices: [{ [stream ? "delta" : "message"]: { content }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
      return new Response(stream ? `data: ${data}\n\ndata: [DONE]\n\n` : data,
        { headers: { "Content-Type": stream ? "text/event-stream" : "application/json" } });
    };
    const valid = '{"lines":[{"text":"你好。"}]}';
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(response(" ".repeat(211))).mockResolvedValueOnce(response(valid));
    vi.stubGlobal("fetch", mock);
    try {
      const partial = vi.fn(), usage = vi.fn();
      const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, baseUrl: "http://localhost", model: "deepseek-flash" });
      await expect(provider.complete({ system: "JSON", user: "输出 lines", temperature: 0, maxTokens: 1400, jsonMode: true },
        new AbortController().signal, partial, usage)).resolves.toBe(valid);
      expect(mock).toHaveBeenCalledTimes(2);
      const first = JSON.parse(String(mock.mock.calls[0]![1]?.body));
      const retry = JSON.parse(String(mock.mock.calls[1]![1]?.body));
      expect(first.response_format).toEqual({ type: "json_object" });
      expect(retry.response_format).toBeUndefined();
      expect(retry.messages.at(-1).content).toContain("输出 lines");
      expect(partial.mock.calls).toEqual([[valid]]);
      expect(usage).toHaveBeenCalledWith({ promptTokens: 20, completionTokens: 10, totalTokens: 30, source: "provider" });
    } finally { vi.unstubAllGlobals(); }
  });
  it("sends recent real turns in order, includes late grants, and counts history in estimated usage", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "完成" } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const request = { system: "仍为口上作者", user: "本轮情境", temperature: 0.5, maxTokens: 100,
        contextMessages: [{ role: "user" as const, content: "以前问过的问题" },
          { role: "assistant" as const, content: "以前接受的原始回答" }] };
      const withoutHistory = estimateAiTokenUsage({ ...request, contextMessages: [] }, "完成");
      request.user += "\nrelationship_grant: latest";
      await createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, baseUrl: "http://localhost/v1", model: "fixture" })
        .complete(request, new AbortController().signal);
      const init = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit];
      const sent = JSON.parse(String(init[1].body));
      expect(sent.messages).toEqual([
        { role: "system", content: "仍为口上作者" }, ...request.contextMessages,
        { role: "user", content: "本轮情境\nrelationship_grant: latest" },
      ]);
      expect(estimateAiTokenUsage(request, "完成").promptTokens).toBeGreaterThan(withoutHistory.promptTokens);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it("ships the UU Gemini connection as the game default", () => {
    expect(DEFAULT_AI_SETTINGS.baseUrl).toBe("https://uuapi.io/v1");
    expect(DEFAULT_AI_SETTINGS.model).toBe("gemini-3.8-flash");
    expect(DEFAULT_AI_SETTINGS.reasoningEffort).toBe("medium");
    expect(DEFAULT_AI_SETTINGS.maxTokens).toBe(1024);
    expect(DEFAULT_AI_SETTINGS.timeoutMs).toBe(90000);
  });

  it("upgrades the previous hidden Gemini low/260 defaults but preserves an explicit low selection", () => {
    expect(normalizeAiSettings({
      baseUrl: "https://uuapi.io/v1",
      model: "gemini-3.8-flash",
      reasoningEffort: "low",
      maxTokens: 260,
    })).toMatchObject({ reasoningEffort: "medium", maxTokens: 1024, timeoutMs: 90000 });
    expect(normalizeAiSettings({
      baseUrl: "https://uuapi.io/v1",
      model: "gemini-3.8-flash",
      reasoningEffort: "low",
      maxTokens: 1024,
    })).toMatchObject({ reasoningEffort: "low", maxTokens: 1024 });
    expect(normalizeAiSettings({
      baseUrl: "https://uuapi.io/v1",
      model: "gemini-3.8-flash",
      reasoningEffort: "off",
      maxTokens: 1024,
    })).toMatchObject({ reasoningEffort: "off", maxTokens: 1024 });
  });

  it("migrates the previous shipped MiniMax connection to UU", () => {
    const settings = normalizeAiSettings({
      baseUrl: "https://api.minimaxi.com/v1",
      model: "MiniMax-M3",
      apiKey: "legacy-key",
    });
    expect(settings.baseUrl).toBe("https://uuapi.io/v1");
    expect(settings.model).toBe("gemini-3.8-flash");
    expect(settings.apiKey).not.toBe("legacy-key");
  });

  it("posts chat messages to a local-compatible endpoint", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider({
      ...DEFAULT_AI_SETTINGS,
      baseUrl: "http://127.0.0.1:11434/v1/",
      model: "local-model",
    });
    const usage = vi.fn();
    const result = await provider.complete({
      system: "system",
      user: "user",
      temperature: 0.5,
      maxTokens: 100,
    }, new AbortController().signal, undefined, usage);

    expect(result).toContain("好");
    expect(usage).toHaveBeenCalledWith(expect.objectContaining({ source: "estimated" }));
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:11434/v1/chat/completions");
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({
      model: "local-model",
      stream: true,
    });
    vi.unstubAllGlobals();
  });

  it("consumes OpenAI SSE deltas and exposes accumulated partial text", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"{\\"lines\\":[{\\"text\\":\\"你"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"好。\\"}]}"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[],"usage":{"prompt_tokens":21,"completion_tokens":8,"total_tokens":29}}\n\n'));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    })));
    const provider = createOpenAiCompatibleProvider({
      ...DEFAULT_AI_SETTINGS,
      model: "stream-model",
    });
    const partials: string[] = [];
    const usage = vi.fn();
    const result = await provider.complete({
      system: "system",
      user: "user",
      temperature: 0.5,
      maxTokens: 100,
    }, new AbortController().signal, (partial) => partials.push(partial), usage);

    expect(result).toBe('{"lines":[{"text":"你好。"}]}');
    expect(partials).toEqual([
      '{"lines":[{"text":"你',
      '{"lines":[{"text":"你好。"}]}',
    ]);
    expect(usage).toHaveBeenCalledWith({
      promptTokens: 21,
      completionTokens: 8,
      totalTokens: 29,
      source: "provider",
    });
    vi.unstubAllGlobals();
  });

  it("ignores DeepSeek reasoning deltas and keeps only response content", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"先想一想"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"{\\"lines\\":[{\\"text\\":\\"好的。\\"}]}"}}]}\n\n'));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    })));
    const provider = createOpenAiCompatibleProvider(DEFAULT_AI_SETTINGS);
    await expect(provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 100 }, new AbortController().signal))
      .resolves.toBe('{"lines":[{"text":"好的。"}]}');
    vi.unstubAllGlobals();
  });

  it("identifies a reasoning-only response instead of reporting a generic empty response", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"先分析口上"},"finish_reason":"length"}]}\n\n'));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    })));
    const provider = createOpenAiCompatibleProvider(DEFAULT_AI_SETTINGS);
    await expect(provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 100 }, new AbortController().signal))
      .rejects.toThrow("only reasoning_content");
    vi.unstubAllGlobals();
  });

  it("disables DeepSeek thinking on the explicit off step", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider({
      ...DEFAULT_AI_SETTINGS,
      model: "deepseek-v4-flash",
      reasoningEffort: "off",
    });
    await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 260, jsonMode: true }, new AbortController().signal);
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toMatchObject({
      thinking: { type: "disabled" },
      max_tokens: 512,
      response_format: { type: "json_object" },
    });
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)) as Record<string, unknown>;
    // DeepSeek's reasoning_effort has no "off" value; disabled thinking must
    // not be paired with an effort field.
    expect(body.reasoning_effort).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("sends the selected reasoning effort and expanded budget to Gemini 3", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好的。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider({
      ...DEFAULT_AI_SETTINGS,
      model: "gemini-3.8-flash",
      reasoningEffort: "high",
      maxTokens: 4096,
    });
    await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 4096 }, new AbortController().signal);
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toMatchObject({
      model: "gemini-3.8-flash",
      reasoning_effort: "high",
      max_tokens: 4096,
    });
    vi.unstubAllGlobals();
  });

  it("maps the UI reasoning effort onto DeepSeek's enabled low/high/max scale", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    for (const [effort, expected] of [["low", "low"], ["medium", "high"], ["high", "max"]] as const) {
      const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, model: "deepseek-v4-flash", reasoningEffort: effort });
      await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 260 }, new AbortController().signal);
      const body = JSON.parse(String((fetchMock.mock.calls.at(-1)![1] as RequestInit).body)) as Record<string, unknown>;
      expect(body).toMatchObject({
        thinking: { type: "enabled" },
        reasoning_effort: expected,
        // Thinking shares the completion budget, so enabled steps lift the floor.
        max_tokens: 1024,
      });
    }
    vi.unstubAllGlobals();
  });

  it.each([
    ["builtin-minimax", "low", 32768],
    ["player-key", "high", 512],
  ] as const)("respects the Windows MiniMax connection budget for %s", async (apiKey, effort, budget) => {
    const send = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] })));
    vi.stubGlobal("fetch", send);
    try {
      const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, apiKey,
        baseUrl: "https://api.minimax.cn/v1", model: "MiniMax-M3.1-Flash", reasoningEffort: "high" });
      await provider.complete({ system: "test", user: "ok", temperature: 0, maxTokens: 512 }, new AbortController().signal);
      const [url, init] = send.mock.calls[0]!;
      expect(url).toBe("https://api.minimax.cn/v1/chat/completions");
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({ max_completion_tokens: budget, reasoning_effort: effort });
      expect(body).not.toHaveProperty("max_tokens");
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps packaged Neon at low effort and 32K even for a short scene request", async () => {
    const send = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] })));
    vi.stubGlobal("fetch", send);
    try {
      const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, apiKey: "builtin-neon",
        baseUrl: "https://uuapi.io/v1", model: "gemini-4-neon", reasoningEffort: "off" });
      await provider.complete({ system: "test", user: "ok", temperature: 0, maxTokens: 180 }, new AbortController().signal);
      const [url, init] = send.mock.calls[0]!;
      expect(url).toBe("https://uuapi.io/v1/chat/completions");
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({ model: "gemini-4-neon", max_tokens: 32768, reasoning_effort: "low", temperature: 1 });
      expect(body).not.toHaveProperty("thinking");
      expect(body).not.toHaveProperty("max_completion_tokens");
    } finally { vi.unstubAllGlobals(); }
  });

  it("disables thinking for MiniMax M3 so kojo keeps its token budget", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, model: "MiniMax-M3" });
    await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 260, jsonMode: true }, new AbortController().signal);
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toMatchObject({
      model: "MiniMax-M3",
      thinking: { type: "disabled" },
      max_tokens: 260,
      response_format: { type: "json_object" },
    });
    vi.unstubAllGlobals();
  });

  it("does not send the M3-only thinking flag to the M2.x family", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, model: "MiniMax-M2.7-highspeed" });
    await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 260 }, new AbortController().signal);
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)) as Record<string, unknown>;
    expect(body.thinking).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("gives kimi-k3 a reasoning_effort and a larger budget instead of the invalid thinking flag", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenAiCompatibleProvider({
      ...DEFAULT_AI_SETTINGS,
      model: "kimi-k3",
      reasoningEffort: "low",
    });
    await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 260, jsonMode: true }, new AbortController().signal);
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "kimi-k3",
      reasoning_effort: "low",
      max_tokens: 1024,
      response_format: { type: "json_object" },
    });
    // Moonshot docs: K3 always reasons; the K2.x thinking flag must not be sent.
    expect(body.thinking).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("maps the UI reasoning effort onto kimi-k3's low/high/max scale", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"lines\":[{\"text\":\"好。\"}]}" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    for (const [effort, expected] of [["medium", "high"], ["high", "max"]] as const) {
      const provider = createOpenAiCompatibleProvider({ ...DEFAULT_AI_SETTINGS, model: "kimi-k3", reasoningEffort: effort });
      await provider.complete({ system: "system", user: "user", temperature: 0, maxTokens: 260 }, new AbortController().signal);
      const body = JSON.parse(String((fetchMock.mock.calls.at(-1)![1] as RequestInit).body)) as Record<string, unknown>;
      expect(body.reasoning_effort).toBe(expected);
    }
    vi.unstubAllGlobals();
  });

  it("loads and sorts models from the OpenAI-compatible models endpoint", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      data: [{ id: "zeta" }, { id: "alpha" }, { id: "zeta" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(listOpenAiCompatibleModels({
      baseUrl: "https://example.test/v1/",
      apiKey: "test-key",
    })).resolves.toEqual(["alpha", "zeta"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.test/v1/models",
      expect.objectContaining({ headers: { Authorization: "Bearer test-key" } }),
    );
    vi.unstubAllGlobals();
  });

  it("uses the built-in Agent Plan catalog instead of requesting the missing /models endpoint", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(listOpenAiCompatibleModels({
      baseUrl: "https://ark.cn-beijing.volces.com/api/plan/v3/",
      apiKey: "test-key",
    })).resolves.toEqual([
      "doubao-seed-2.0-lite",
      "doubao-seed-2.0-mini",
      "kimi-k3",
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isArkAgentPlanBaseUrl("https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions")).toBe(true);
    expect(isArkAgentPlanBaseUrl("https://ark.cn-beijing.volces.com/api/v3")).toBe(false);
    vi.unstubAllGlobals();
  });

  it("explains the browser CORS boundary for Agent Plan completion requests", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    const provider = createOpenAiCompatibleProvider({
      ...DEFAULT_AI_SETTINGS,
      baseUrl: "https://ark.cn-beijing.volces.com/api/plan/v3",
      model: "doubao-seed-2.0-pro",
    });

    await expect(provider.complete(
      { system: "system", user: "user", temperature: 0, maxTokens: 64 },
      new AbortController().signal,
    )).rejects.toThrow("Agent Plan 浏览器直连被 CORS 拦截");
    vi.unstubAllGlobals();
  });
});
