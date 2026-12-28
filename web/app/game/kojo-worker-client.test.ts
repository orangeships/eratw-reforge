import { afterEach, describe, expect, it, vi } from "vitest";
import { createKojoWorkerClient, type KojoWorkerPort } from "./kojo-worker-client.js";
import type { KojoWorkerResponse } from "./kojo-worker-protocol.js";

function port(): KojoWorkerPort {
  return { onmessage: null, onerror: null, onmessageerror: null, postMessage: vi.fn(), terminate: vi.fn() };
}
const request = { charaNum: 1, revision: 0, calleeName: "灵梦",
  location: { filePath: "a.ERB", funcName: "A", lineStart: 1, lineEnd: 2, comType: "COM" as const } };
function reply(worker: KojoWorkerPort, data: KojoWorkerResponse) {
  worker.onmessage!({ data } as MessageEvent<KojoWorkerResponse>);
}
afterEach(() => vi.useRealTimers());

describe("kojo worker client", () => {
  it("creates lazily, sends no GameState or source text, and matches out-of-order replies", async () => {
    const worker = port();
    const create = vi.fn(() => worker);
    const client = createKojoWorkerClient((path) => `asset:///${path}`, create);
    expect(create).not.toHaveBeenCalled();
    const first = client.parse(request);
    const second = client.parse(request);
    expect(create).toHaveBeenCalledTimes(1);
    expect(worker.postMessage).toHaveBeenNthCalledWith(1, { id: 1, sourceUrl: "asset:///a.ERB", request });
    reply(worker, { id: 2, result: { node: null }, readMs: 1, parseMs: 2 });
    reply(worker, { id: 1, result: { node: { type: "lines", lines: [] } }, readMs: 0, parseMs: 3 });
    expect(await second).toEqual({ node: null });
    expect(await first).toHaveProperty("node");
    client.dispose();
  });

  it("rejects failed requests and can still compile another function", async () => {
    const worker = port();
    const client = createKojoWorkerClient((path) => path, () => worker);
    const failed = client.parse(request);
    const rejection = expect(failed).rejects.toThrow("read failed");
    reply(worker, { id: 1, error: "read failed" });
    await rejection;
    const next = client.parse(request);
    reply(worker, { id: 2, result: { node: null }, readMs: 0, parseMs: 0 });
    await expect(next).resolves.toEqual({ node: null });
    client.dispose();
  });

  it("rejects all pending requests on worker error, teardown or timeout", async () => {
    for (const mode of ["error", "dispose", "timeout"]) {
      vi.useFakeTimers();
      const worker = port();
      const client = createKojoWorkerClient((path) => path, () => worker, 50);
      const first = expect(client.parse(request)).rejects.toThrow("stopped");
      const second = expect(client.parse(request)).rejects.toThrow("stopped");
      if (mode === "error") worker.onerror!(new ErrorEvent("error"));
      else if (mode === "dispose") client.dispose();
      else await vi.advanceTimersByTimeAsync(50);
      await Promise.all([first, second]);
      expect(worker.terminate).toHaveBeenCalledTimes(1);
      if (mode === "dispose") await expect(client.parse(request)).rejects.toThrow("unavailable");
      else {
        const retry = client.parse(request);
        reply(worker, { id: 3, result: { node: null }, readMs: 0, parseMs: 0 });
        await expect(retry).resolves.toEqual({ node: null });
        client.dispose();
      }
      vi.useRealTimers();
    }
  });
});
