import { convertFileSrc } from "@tauri-apps/api/core";
import {
  KojoCache,
  type KojoSourceReader,
} from "../../../modernization/runtime/kojo/kojo-cache.js";
import type { KojoAsyncParser } from "../../../modernization/runtime/kojo/async-parser.js";
import { checkedKojoPath, decodeKojoFile, type KojoSourceFile } from "../../../modernization/runtime/kojo/source-file.js";
import { createKojoWorkerClient } from "./kojo-worker-client.js";
import { collectNightKojoFilePaths } from "../../../modernization/runtime/kojo/night-preload.js";
import type { KojoCommandIndex } from "../../../modernization/runtime/kojo/types.js";
import kojoIndexUrl from "./kojo-index.json?url";
import { getStudioKojoIndex } from "../ipc/tauri-studio-bridge.js";
import { checkedStudioKojoIndex } from "./studio-kojo-index.js";

export interface TauriKojoCacheOptions {
  /** Absolute, validated path to `口上・メッセージ関連`. */
  kojoRoot: string;
  /** Tauri Studio project associated with the validated Kojo root. */
  projectRoot?: string;
  /** Ends the lifetime of this project, including its private Worker. */
  signal?: AbortSignal;
  callNames: Record<number, string>;
  masterName?: string;
}

/** Injectable I/O boundaries for adapter verification and alternate hosts. */
export interface TauriKojoCacheDependencies {
  loadIndex?: () => Promise<KojoCommandIndex>;
  readText?: KojoSourceReader;
  readTextAsync?: (filePath: string, projectRoot: string) => Promise<string | KojoSourceFile>;
  parseAsync?: KojoAsyncParser;
}

const workerDisposers = new Set<() => void>();
if (import.meta.hot) import.meta.hot.dispose(() => {
  for (const dispose of workerDisposers) dispose();
  workerDisposers.clear();
});

function pathSeparator(root: string): "\\" | "/" {
  return root.includes("\\") ? "\\" : "/";
}

function joinProjectPath(root: string, parts: readonly string[]): string {
  const sep = pathSeparator(root);
  const trimmed = root.replace(/[\\/]+$/, "");
  return [trimmed, ...parts].join(sep);
}

export function absoluteKojoSourcePath(kojoRoot: string, filePath: string): string {
  return joinProjectPath(kojoRoot, checkedKojoPath(filePath).split(/[\\/]/));
}

/** XHR can honour the file's BOM before overrideMimeType. In that case the
 * response is Unicode already, not the x-user-defined byte mapping. */
export function decodeTauriKojoResponse(raw: string, byteLength: number): KojoSourceFile {
  if (/[^\x00-\x7f\uf780-\uf7ff]/.test(raw) || byteLength > raw.length) {
    const utf8 = new TextEncoder().encode(raw);
    if (byteLength === utf8.length + 3) return decodeKojoFile(new TextEncoder().encode("\ufeff" + raw));
    if (byteLength === utf8.length) return decodeKojoFile(utf8);
    // UTF-16 after BOM sniffing, or an asset host without Content-Length.
    // The index still validates decoded text and the declaration.
    return { text: raw };
  }
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index) & 0xff;
  return decodeKojoFile(bytes);
}

function readTauriKojoTextSync(filePath: string, kojoRoot: string): KojoSourceFile {
  const abs = absoluteKojoSourcePath(kojoRoot, filePath);
  const url = convertFileSrc(abs);
  const xhr = new XMLHttpRequest();
  xhr.open("GET", url, false);
  // Synchronous XHR in a window forbids responseType="arraybuffer".
  // x-user-defined preserves the low byte for a byte-exact decode.
  xhr.overrideMimeType("text/plain; charset=x-user-defined");
  xhr.send();
  if ((xhr.status < 200 || xhr.status >= 300) && xhr.status !== 0) {
    throw new Error(`read kojo source failed (${xhr.status}): ${filePath}`);
  }
  return decodeTauriKojoResponse(xhr.responseText, Number(xhr.getResponseHeader("Content-Length")));
}

/**
 * Non-blocking mirror of `readTauriKojoTextSync` — the same asset-protocol
 * URL and byte decoder, but through `fetch` so the main thread keeps
 * painting. Used to warm `KojoCache.sourceCache` before the night
 * settlement needs the files (see `createTauriKojoCacheRouter`).
 */
async function readTauriKojoText(filePath: string, kojoRoot: string): Promise<KojoSourceFile> {
  const abs = absoluteKojoSourcePath(kojoRoot, filePath);
  const res = await fetch(convertFileSrc(abs), { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`read kojo source failed (${res.status}): ${filePath}`);
  }
  return decodeKojoFile(new Uint8Array(await res.arrayBuffer()));
}

async function loadKojoIndex(projectRoot?: string): Promise<KojoCommandIndex> {
  if (projectRoot) {
    try {
      return checkedStudioKojoIndex(await getStudioKojoIndex(projectRoot), projectRoot);
    } catch {
      // No matching watch snapshot yet. The built-in index is also checked
      // against source fingerprints and exact declarations before execution.
    }
  }
  const res = await fetch(kojoIndexUrl);
  if (!res.ok) {
    throw new Error(`load kojo index failed (${res.status})`);
  }
  return await res.json() as KojoCommandIndex;
}

/** Resolves when the most recent router's night/morning source preload has
 *  settled. Never rejects — settlement falls back to the sync reader when
 *  the gate times out or a file failed to load. */
let nightSourcesGate: Promise<void> = Promise.resolve();

export async function ensureNightSourcesPreloaded(): Promise<void> {
  await nightSourcesGate;
}

export async function createTauriKojoCacheRouter(
  opts: TauriKojoCacheOptions,
  deps: TauriKojoCacheDependencies = {},
): Promise<KojoCache> {
  const index = await (deps.loadIndex ? deps.loadIndex() : loadKojoIndex(opts.projectRoot));
  if (opts.signal?.aborted) throw new Error("口上项目已切换");
  const compiler = !deps.parseAsync && typeof Worker !== "undefined"
    ? createKojoWorkerClient((filePath) => convertFileSrc(absoluteKojoSourcePath(opts.kojoRoot, filePath)))
    : null;
  if (compiler) workerDisposers.add(compiler.dispose);
  const cache = new KojoCache(index, opts.kojoRoot, {
    nameResolver: (charaNum) => opts.callNames[charaNum],
    masterName: opts.masterName,
    readText: deps.readText ?? readTauriKojoTextSync,
    readTextAsync: deps.readTextAsync ?? readTauriKojoText,
    parseAsync: deps.parseAsync ?? compiler?.parse,
  });
  opts.signal?.addEventListener("abort", () => {
    cache.clearCache();
    compiler?.dispose();
    if (compiler) workerDisposers.delete(compiler.dispose);
  }, { once: true });
  warmNightSources(cache);
  return cache;
}

export function warmNightSources(cache: KojoCache): void {
  // Fire-and-forget warmup of every ERB file the night/morning settlement
  // will resolve (~256 files): the first night used to freeze the frame on
  // one blocking sync XHR per cold file.
  nightSourcesGate = (async () => {
    try {
      await cache.preloadSources(collectNightKojoFilePaths(cache.getIndex()));
    } catch {
      // Per-file failures are already swallowed inside preloadSources; a
      // catastrophic failure keeps the sync-reader fallback intact.
    }
  })();
}
