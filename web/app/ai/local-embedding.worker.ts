import type { LocalEmbeddingRequest, LocalEmbeddingReply, EmbeddingKind } from "./local-embedding.js";

interface Tensor { data: Float32Array; dims: number[] }
interface Session {
  run(feeds: Record<string, unknown>): Promise<{ last_hidden_state: Tensor }>;
}
interface Ort {
  Tensor: new (type: "int64", data: BigInt64Array, dims: number[]) => unknown;
  env: { wasm: { numThreads: number; wasmBinary: ArrayBuffer } };
  InferenceSession: { create: (bytes: Uint8Array, options: { executionProviders: string[] }) => Promise<Session> };
}
interface Tokenizer {
  encode: (text: string) => { ids: number[] };
}

const host = globalThis as unknown as {
  onmessage: (event: MessageEvent<LocalEmbeddingRequest>) => void;
  postMessage: (reply: LocalEmbeddingReply, transfer?: ArrayBuffer[]) => void;
};

async function load(root: string, expected: string) {
  // No provider, Hub lookup or remote fallback. Dev and production use the same installed files.
  async function read(name: string): Promise<Response> {
    const response = await fetch(new URL(name, root), { mode: "same-origin", redirect: "error" });
    if (!response.ok || response.headers.get("content-type")?.includes("text/html")) throw Error("Missing local assets");
    return response;
  }
  // Reject the SPA/Tauri index.html fallback before loading code or the large assets.
  if ((await (await read("version.txt")).text()).trim() !== expected) {
    throw Error("Local model version mismatch");
  }
  const moduleAt = async (file: string) => {
    const url = new URL(file, root).href;
    return import(/* @vite-ignore */ url);
  };
  const [ort, tokenizers, config, options, model, wasm] = await Promise.all([
    moduleAt("ort.wasm.bundle.min.mjs") as Promise<Ort>,
    moduleAt("tokenizers.min.mjs") as Promise<{ Tokenizer: new (config: object, options: object) => Tokenizer }>,
    read("tokenizer.json").then(r => r.json()),
    read("tokenizer_config.json").then(r => r.json()),
    // Tauri's default MIME fallback for unknown extensions is HTML. Use .bin for both.
    read("model_quantized.onnx.bin").then(r => r.arrayBuffer()),
    read("ort-wasm-simd-threaded.wasm.bin").then(r => r.arrayBuffer()),
  ]);
  const tokenizer = new tokenizers.Tokenizer(config, options);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] });

  return async (texts: string[], kind: EmbeddingKind) => {
    const rows = texts.map(text => {
      const input = kind === "query" ? "为这个句子生成表示以用于检索相关文章：" + text : text;
      const { ids } = tokenizer.encode(input);
      // Bound padding and attention cost even for a long memory. Retain the final SEP.
      return ids.length > 128 ? [...ids.slice(0, 127), ids[ids.length - 1]!] : ids;
    });
    const width = Math.max(...rows.map(ids => ids.length));
    const size = width * rows.length;
    const input = new BigInt64Array(size);
    const mask = new BigInt64Array(size);
    rows.forEach((ids, row) => {
      const offset = row * width;
      input.set(ids.map(id => BigInt(id)), offset);
      mask.fill(1n, offset, offset + ids.length);
    });
    const tensor = (data: BigInt64Array) => new ort.Tensor("int64", data, [rows.length, width]);
    const { last_hidden_state: { data, dims } } = await session.run({
      input_ids: tensor(input), attention_mask: tensor(mask), token_type_ids: tensor(new BigInt64Array(size)),
    });
    if (dims[0] !== rows.length || dims[1] !== width || dims[2] !== 512) throw Error("Unexpected embedding dimensions");
    // BGE uses the first token (CLS), not an average of all tokens.
    return rows.map((_, i) => {
      const offset = i * width * 512;
      const vector = data.slice(offset, offset + 512);
      const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
      if (!norm || !Number.isFinite(norm)) throw Error("Invalid embedding");
      for (let j = 0; j < vector.length; j++) vector[j] /= norm;
      return vector;
    });
  };
}

let encode: Awaited<ReturnType<typeof load>>;
let queue = Promise.resolve();
host.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    if (data.type === "load") {
      encode = await load(data.root, data.model);
      await encode(["预热"], "document");
      host.postMessage({ type: "ready" });
      return;
    }
    const vectors = await encode(data.texts, data.kind);
    host.postMessage({ type: "encoded", id: data.id, vectors }, vectors.map(v => v.buffer));
  }).catch(() => { host.postMessage({ type: "error" }); });
};
