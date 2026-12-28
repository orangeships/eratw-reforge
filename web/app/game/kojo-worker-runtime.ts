import { parseKojoSource } from "../../../modernization/runtime/kojo/source-parser.js";
import { decodeKojoFile, stableSourceFingerprint, type KojoSourceFile } from "../../../modernization/runtime/kojo/source-file.js";
import type { KojoWorkerRequest, KojoWorkerResponse } from "./kojo-worker-protocol.js";

const MAX_SOURCE_CHARS = 16_000_000;

/** Worker-owned source cache: no source strings or line arrays sent to the UI. */
export function createKojoWorkerRuntime(fetchImpl: typeof fetch = fetch, maxSourceChars = MAX_SOURCE_CHARS) {
  const sources = new Map<string, KojoSourceFile>();
  const loading = new Map<string, Promise<KojoSourceFile>>();
  let revision = -1;
  let residentChars = 0;

  async function read(sourceUrl: string, fingerprint: string | undefined, requestedRevision: number) {
    const key = sourceUrl + ":" + (fingerprint ?? "");
    const hit = sources.get(key);
    if (hit) {
      sources.delete(key);
      sources.set(key, hit);
      return hit;
    }
    let pending = loading.get(key);
    if (!pending) {
      pending = (async () => {
        const response = await fetchImpl(sourceUrl, { cache: "no-store" });
        if (!response.ok) throw new Error("kojo source fetch failed (" + response.status + ")");
        const decoded = decodeKojoFile(new Uint8Array(await response.arrayBuffer()));
        const entry = { ...decoded, fingerprint: stableSourceFingerprint(decoded.text), lines: decoded.text.split("\n") };
        if (requestedRevision === revision) {
          sources.set(key, entry);
          residentChars += entry.text.length;
          for (const [oldKey, old] of sources) {
            if (residentChars <= maxSourceChars) break;
            sources.delete(oldKey);
            residentChars -= old.text.length;
          }
        }
        return entry;
      })().finally(() => {
        if (loading.get(key) === pending) loading.delete(key);
      });
      loading.set(key, pending);
    }
    return pending;
  }

  return async (message: KojoWorkerRequest): Promise<KojoWorkerResponse> => {
    const { id, sourceUrl, linkedUrls, request } = message;
    try {
      if (request.revision < revision) throw new Error("obsolete kojo compilation");
      if (request.revision > revision) {
        revision = request.revision;
        sources.clear();
        loading.clear();
        residentChars = 0;
      }
      const readStartedAt = performance.now();
      const source = await read(sourceUrl, request.location.contentFingerprint, request.revision);
      const linkedSources: Record<string, KojoSourceFile> = {};
      for (const [path, fingerprint] of Object.entries(request.location.callLinks ?? {})) {
        if (request.revision !== revision) throw new Error("obsolete kojo compilation");
        const url = linkedUrls?.[path];
        if (url) linkedSources[path] = await read(url, fingerprint, request.revision);
      }
      if (request.revision !== revision) throw new Error("obsolete kojo compilation");
      const readMs = performance.now() - readStartedAt;
      const parseStartedAt = performance.now();
      const node = parseKojoSource(request.location, request.charaNum, source, {
        ...request, linkedSources: request.location.callLinks ? linkedSources : undefined,
      });
      return { id, result: { node, sourceFingerprint: request.location.contentFingerprint },
        readMs, parseMs: performance.now() - parseStartedAt };
    } catch (error) {
      return { id, error: error instanceof Error ? error.message : String(error) };
    }
  };
}
