import { afterEach, describe, expect, it, vi } from "vitest";
import { completeNarrativeWithDeadline, NARRATIVE_COMPLETION_TIMEOUT_MS } from "./narrative-completion.js";
import type { AiCompletionRequest } from "./types.js";

const request: AiCompletionRequest = { system: "story", user: "premise", temperature: 0.5, maxTokens: 200, jsonMode: true };
afterEach(() => vi.useRealTimers());
describe("L3 phase deadlines", () => {
  it("releases a hung native-style completion and discards a late response", async () => {
    vi.useFakeTimers();
    let finish!: (raw: string) => void;
    const onExchange = vi.fn();
    const provider = { complete: vi.fn((_request: AiCompletionRequest, _signal: AbortSignal) => new Promise<string>(resolve => { finish = resolve; })) };
    const pending = completeNarrativeWithDeadline(provider, request, new AbortController().signal, { onExchange });
    const rejected = expect(pending).rejects.toThrow("超过 180 秒");
    await vi.advanceTimersByTimeAsync(NARRATIVE_COMPLETION_TIMEOUT_MS);
    await rejected;
    expect(provider.complete.mock.calls[0]![1]!.aborted).toBe(true);
    finish("late story");
    await Promise.resolve();
    expect(onExchange).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels immediately even when the provider ignores AbortSignal", async () => {
    vi.useFakeTimers();
    const owner = new AbortController();
    const provider = { complete: vi.fn(() => new Promise<string>(() => {})) };
    const pending = completeNarrativeWithDeadline(provider, request, owner.signal);
    owner.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("clears a successful phase deadline and records its response once", async () => {
    vi.useFakeTimers();
    const onExchange = vi.fn();
    await expect(completeNarrativeWithDeadline({ complete: vi.fn().mockResolvedValue("story") }, request,
      new AbortController().signal, { onExchange })).resolves.toBe("story");
    expect(onExchange).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
