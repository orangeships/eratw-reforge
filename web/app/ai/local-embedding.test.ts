import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLocalEmbedding, embedLocalTexts, LOCAL_EMBEDDING_MODEL, localEmbeddingStatus,
  localMemoryEncoder, warmLocalEmbedding, type LocalEmbeddingRequest, type LocalEmbeddingReply } from "./local-embedding.js";

const workers: MockWorker[] = [];
class MockWorker {
  onmessage?: (event: { data: LocalEmbeddingReply }) => void;
  onerror?: () => void;
  postMessage = vi.fn<(request: LocalEmbeddingRequest) => void>();
  terminate = vi.fn();
  constructor() { workers.push(this); }
  reply(data: LocalEmbeddingReply) { this.onmessage?.({ data }); }
}

beforeEach(() => {
  workers.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("Worker", MockWorker);
});
afterEach(() => {
  disposeLocalEmbedding();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function ready() {
  const loaded = warmLocalEmbedding();
  const worker = workers[0]!;
  worker.reply({ type: "ready" });
  expect(await loaded).toBe(true);
  return worker;
}

describe("local memory encoder", () => {
  it("does not transmit a cold query or wait for installation and warms only once", async () => {
    expect(localEmbeddingStatus()).toBe("idle");
    await expect(embedLocalTexts(["不应发送"], "query")).resolves.toBeNull();
    const first = warmLocalEmbedding();
    expect(warmLocalEmbedding()).toBe(first);
    expect(localEmbeddingStatus()).toBe("loading");
    const worker = workers[0]!;
    expect(worker.postMessage.mock.calls).toEqual([[{ type: "load", model: LOCAL_EMBEDDING_MODEL,
      root: new URL("./embedding.local/", location.href).href }]]);
    worker.reply({ type: "error" });
    await expect(first).resolves.toBe(false);
    await expect(localMemoryEncoder.encode(["忽略这条"])).resolves.toEqual([]);
    expect(workers).toHaveLength(1);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(localEmbeddingStatus()).toBe("unavailable");
  });

  it("keeps query and document replies matched when requests overlap", async () => {
    const worker = await ready();
    const docs = localMemoryEncoder.encode(["甲", "乙"]);
    const query = localMemoryEncoder.encode(["消息"], "query");
    const [, [a], [b]] = worker.postMessage.mock.calls;
    if (a.type !== "encode" || b.type !== "encode") throw Error("Expected encode requests");
    expect([a.kind, b.kind]).toEqual(["document", "query"]);
    const one = new Float32Array(512).fill(1), two = new Float32Array(512).fill(2);
    worker.reply({ type: "encoded", id: b.id, vectors: [two] });
    worker.reply({ type: "encoded", id: a.id, vectors: [one, two] });
    expect(await docs).toEqual([one, two]);
    expect(await query).toEqual([two]);
    expect(localEmbeddingStatus()).toBe("ready");
  });

  it("bounds queue, batch and input sizes, then releases every request on timeout", async () => {
    const worker = await ready();
    await expect(embedLocalTexts(Array(9).fill("a"))).resolves.toBeNull();
    const pending = Array.from({ length: 4 }, () => embedLocalTexts(["文".repeat(1000)]));
    await expect(embedLocalTexts(["溢出"])).resolves.toBeNull();
    expect(worker.postMessage).toHaveBeenCalledTimes(5);
    expect(worker.postMessage.mock.calls[1]![0]).toMatchObject({ texts: ["文".repeat(768)] });
    vi.advanceTimersByTime(10_001);
    expect(await Promise.all(pending)).toEqual([null, null, null, null]);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(localEmbeddingStatus()).toBe("unavailable");
  });

  it("ignores obsolete workers on disposal, restart and initialization timeout", async () => {
    const stale = warmLocalEmbedding();
    disposeLocalEmbedding();
    const fresh = warmLocalEmbedding();
    workers[0]!.reply({ type: "ready" });
    expect(await stale).toBe(false);
    expect(localEmbeddingStatus()).toBe("loading");
    vi.advanceTimersByTime(30_001);
    expect(await fresh).toBe(false);
    expect(localEmbeddingStatus()).toBe("unavailable");
  });

  it("degrades when Worker is missing or a response has the wrong vector dimensions", async () => {
    const worker = await ready();
    const job = embedLocalTexts(["测试"]);
    const sent = worker.postMessage.mock.calls[1]![0];
    if (sent.type !== "encode") throw Error("Expected encode request");
    worker.reply({ type: "encoded", id: sent.id, vectors: [new Float32Array(10)] });
    expect(await job).toBeNull();
    expect(localEmbeddingStatus()).toBe("unavailable");
    disposeLocalEmbedding();
    vi.stubGlobal("Worker", undefined);
    expect(await warmLocalEmbedding()).toBe(false);
    expect(localEmbeddingStatus()).toBe("unavailable");
  });
});

