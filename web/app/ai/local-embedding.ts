/** Optional, same-origin BGE worker. Neither imports nor a cold lookup wait for the model. */
export const LOCAL_EMBEDDING_MODEL = "bge-small-zh-v1.5-q8-75c43b0-cls-v1";
export type LocalEmbeddingStatus = "idle" | "loading" | "ready" | "unavailable";
export type EmbeddingKind = "query" | "document";
export type LocalEmbeddingRequest =
  | { type: "load"; root: string; model: string }
  | { type: "encode"; id: number; texts: string[]; kind: EmbeddingKind };
export type LocalEmbeddingReply =
  | { type: "ready" | "error" }
  | { type: "encoded"; id: number; vectors: Float32Array[] };

let status: LocalEmbeddingStatus = "idle";
let worker: Worker | undefined;
let loading: Promise<boolean> | undefined;
let finishLoading: ((ok: boolean) => void) | undefined;
let loadTimer: ReturnType<typeof setTimeout> | undefined;
let serial = 0;
const pending = new Map<number, {
  resolve: (result: Float32Array[] | null) => void;
  timer: ReturnType<typeof setTimeout>;
  count: number;
}>();

export function localEmbeddingStatus(): LocalEmbeddingStatus { return status; }

function stop(next: "idle" | "unavailable"): void {
  status = next;
  const old = worker;
  worker = undefined;
  old?.terminate();
  clearTimeout(loadTimer);
  finishLoading?.(false);
  loading = undefined;
  finishLoading = undefined;
  for (const item of pending.values()) {
    clearTimeout(item.timer);
    item.resolve(null);
  }
  pending.clear();
}

export function disposeLocalEmbedding(): void { stop("idle"); }

export function warmLocalEmbedding(): Promise<boolean> {
  if (loading) return loading;
  if (status !== "idle") return Promise.resolve(status === "ready");

  status = "loading";
  const result = new Promise<boolean>(resolve => { finishLoading = resolve; });
  loading = result;
  try {
    const host = new Worker(new URL("./local-embedding.worker.ts", import.meta.url), { type: "module" });
    worker = host;
    const fail = () => { if (worker === host) stop("unavailable"); };
    host.onerror = host.onmessageerror = fail;
    host.onmessage = ({ data }: MessageEvent<LocalEmbeddingReply>) => {
      if (worker !== host) return;
      if (data?.type === "ready") {
        clearTimeout(loadTimer);
        status = "ready";
        finishLoading?.(true);
        loading = undefined;
        finishLoading = undefined;
        return;
      }
      if (data?.type !== "encoded") return fail();
      const item = pending.get(data.id);
      if (!item) return;
      if (!Array.isArray(data.vectors) || data.vectors.length !== item.count
        || data.vectors.some(v => !(v instanceof Float32Array) || v.length !== 512)) return fail();
      clearTimeout(item.timer);
      pending.delete(data.id);
      item.resolve(data.vectors);
    };
    loadTimer = setTimeout(fail, 30_000);
    // Use the page, not the emitted assets/ worker URL. Works for subdirectory player builds.
    const root = new URL("./embedding.local/", window.location.href).href;
    host.postMessage({ type: "load", root, model: LOCAL_EMBEDDING_MODEL } satisfies LocalEmbeddingRequest);
  } catch {
    stop("unavailable");
  }
  return result;
}

export async function embedLocalTexts(texts: readonly string[], kind: EmbeddingKind = "document"): Promise<Float32Array[] | null> {
  if (status === "idle") void warmLocalEmbedding();
  const host = worker;
  if (status !== "ready" || !host || !texts.length || texts.length > 8 || pending.size >= 4) return null;
  return new Promise(resolve => {
    const id = ++serial;
    const timer = setTimeout(() => { if (worker === host) stop("unavailable"); }, 10_000);
    pending.set(id, { resolve, timer, count: texts.length });
    try {
      host.postMessage({ type: "encode", id, texts: texts.map(text => text.slice(0, 768)), kind } satisfies LocalEmbeddingRequest);
    } catch {
      stop("unavailable");
    }
  });
}

export const localMemoryEncoder = {
  modelId: LOCAL_EMBEDDING_MODEL,
  async encode(texts: readonly string[], kind: EmbeddingKind = "document"): Promise<Float32Array[]> {
    return await embedLocalTexts(texts, kind) ?? [];
  },
};
