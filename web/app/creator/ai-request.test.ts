import { afterEach, describe, expect, it, vi } from "vitest";
import { studioAiRequest, STUDIO_AI_REQUEST_TIMEOUT_MS } from "./ai-request.js";

afterEach(() => vi.useRealTimers());

describe("studio model request lifetime", () => {
  it("allows a response beyond the retired 90-second timeout", async () => {
    vi.useFakeTimers();
    const response = studioAiRequest(new AbortController().signal, () => new Promise(resolve => setTimeout(() => resolve("draft"), 120000)));
    await vi.advanceTimersByTimeAsync(120000);
    expect(await response).toBe("draft");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports timeout instead of the browser's reasonless abort and rejects late native output", async () => {
    vi.useFakeTimers();
    let finish!: (value: string) => void;
    let child!: AbortSignal;
    const pending = studioAiRequest(new AbortController().signal, signal => {
      child = signal; return new Promise<string>(resolve => { finish = resolve; });
    });
    const check = expect(pending).rejects.toMatchObject({ name: "StudioRequestTimeoutError", message: expect.stringContaining("180 秒") });
    await vi.advanceTimersByTimeAsync(STUDIO_AI_REQUEST_TIMEOUT_MS); await check;
    expect(child.aborted).toBe(true); expect(vi.getTimerCount()).toBe(0);
    finish("late draft"); await Promise.resolve();
  });

  it("gives the same timeout diagnosis even when fetch rejects with AbortError", async () => {
    vi.useFakeTimers();
    const pending = studioAiRequest(new AbortController().signal, signal => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("signal is aborted without reason", "AbortError")));
    }));
    const check = expect(pending).rejects.toThrow("已停止等待");
    await vi.advanceTimersByTimeAsync(STUDIO_AI_REQUEST_TIMEOUT_MS); await check;
  });

  it("cancels an unresponsive transport immediately and never starts a pre-cancelled one", async () => {
    const controller = new AbortController();
    const pending = studioAiRequest(controller.signal, () => new Promise<never>(() => {}));
    const check = expect(pending).rejects.toMatchObject({ name: "AbortError", message: "已取消生成，作品没有改变。" });
    controller.abort(); await check;
    const run = vi.fn();
    await expect(studioAiRequest(controller.signal, run)).rejects.toMatchObject({ name: "AbortError" });
    expect(run).not.toHaveBeenCalled();
  });

  it("does not turn a provider interruption or an HTTP failure into a local timeout", async () => {
    await expect(studioAiRequest(new AbortController().signal, async () => {
      throw new DOMException("signal is aborted without reason", "AbortError");
    })).rejects.toThrow("尚未到工作台超时上限");
    await expect(studioAiRequest(new AbortController().signal, async () => { throw new Error("HTTP 401"); })).rejects.toThrow("HTTP 401");
  });
});
