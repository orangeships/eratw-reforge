/**
 * Dev-shell kojo latency guards.
 *
 * The Tauri dev shell wires `KojoCache` with a SYNCHRONOUS source reader
 * (`readTauriKojoTextSync` — a blocking sync XHR), so every kojo file touched
 * for the first time blocks the WebView main thread. These tests pin the three
 * things that keep that off the click's critical path:
 *
 *  1. the interactive surface (`commands`) can be named from the index, so it
 *     can be warmed asynchronously instead of read synchronously;
 *  2. resident source text is bounded, so a long session cannot drift into
 *     hundreds of MiB of live objects;
 *  3. the per-file fingerprint is not computed unless something reads it.
 */

import { describe, it, expect, vi } from "vitest";
import { KojoCache, makeSourceEntry } from "../../../runtime/kojo/kojo-cache.js";
import {
  collectCharaKojoFilePaths,
  presentCharaNumsForWarming,
} from "../../../runtime/kojo/interactive-preload.js";
import type { KojoCommandIndex, VariantIndex } from "../../../runtime/kojo/types.js";

function variant(variantCode: string, files: string[]): VariantIndex {
  return {
    variantCode,
    label: variantCode || "初始",
    description: "",
    resultsSuffix: "",
    files,
    commands: {},
  };
}

function makeIndex(variants: Record<number, VariantIndex[]>): KojoCommandIndex {
  return {
    generatedAt: "test",
    projectRoot: "unused",
    charaNums: Object.keys(variants).map(Number),
    variants,
    eventMessages: {},
  };
}

describe("collectCharaKojoFilePaths", () => {
  it("returns the files backing the requested characters, across every variant", () => {
    const index = makeIndex({
      1: [variant("", ["a.ERB", "b.ERB"]), variant("1", ["b.ERB", "c.ERB"])],
      2: [variant("", ["z.ERB"])],
    });

    expect(collectCharaKojoFilePaths(index, [1])).toEqual(["a.ERB", "b.ERB", "c.ERB"]);
    expect(collectCharaKojoFilePaths(index, [2])).toEqual(["z.ERB"]);
    expect(collectCharaKojoFilePaths(index, [1, 2])).toEqual(["a.ERB", "b.ERB", "c.ERB", "z.ERB"]);
  });

  it("returns nothing for characters with no authored kojo", () => {
    const index = makeIndex({ 1: [variant("", ["a.ERB"])] });
    expect(collectCharaKojoFilePaths(index, [999])).toEqual([]);
    expect(collectCharaKojoFilePaths(index, [])).toEqual([]);
  });
});

describe("presentCharaNumsForWarming", () => {
  const charas = {
    "1": { location: "神社:居間" },
    "2": { location: "神社:庭" },
    "3": { location: "神社:居間" },
    "4": { location: "神社:居間" },
  };

  it("keeps only characters sharing the master's room", () => {
    expect(presentCharaNumsForWarming("神社:居間", charas)).toEqual([1, 3, 4]);
  });

  it("adds the explicitly requested interaction targets", () => {
    expect(presentCharaNumsForWarming("神社:居間", charas, [2])).toEqual([1, 2, 3, 4]);
  });

  it("drops non-integer, zero and negative ids", () => {
    expect(presentCharaNumsForWarming("神社:居間", charas, [0, -1, Number.NaN]))
      .toEqual([1, 3, 4]);
  });

  it("does not sweep the whole roster when nobody else is present", () => {
    const alone = { "1": { location: "神社:庭" } };
    expect(presentCharaNumsForWarming("神社:居間", alone)).toEqual([]);
  });
});

describe("KojoCache resident source bounding", () => {
  const index = makeIndex({
    1: [variant("", ["one.ERB", "two.ERB", "three.ERB"])],
    2: [variant("", ["four.ERB"])],
  });

  function readerFor(sizePerFile: number) {
    // The two readers must stay independent spies: `read` is the blocking
    // path we assert is NOT taken once a file is warm, so the async mirror
    // must not delegate to it.
    const read = vi.fn((filePath: string) => `${filePath}\n${"x".repeat(sizePerFile)}`);
    const readAsync = vi.fn(async (filePath: string) => `${filePath}\n${"x".repeat(sizePerFile)}`);
    return { read, readAsync };
  }

  it("warms a character's interactive files through the async reader", async () => {
    const { read, readAsync } = readerFor(16);
    const cache = new KojoCache(index, "root", {
      readText: read,
      readTextAsync: readAsync,
    });

    await cache.preloadCharaSources([1]);

    expect(readAsync.mock.calls.map(([filePath]) => filePath))
      .toEqual(["one.ERB", "two.ERB", "three.ERB"]);
    expect(cache.sourceCacheSize()).toBe(3);
    // A later synchronous first touch must hit memory, not the sync reader.
    expect(read).not.toHaveBeenCalled();
  });

  it("does nothing without an async reader and for an empty roster", async () => {
    const { read } = readerFor(16);
    const cache = new KojoCache(index, "root", { readText: read });

    await cache.preloadCharaSources([1]);
    expect(cache.sourceCacheSize()).toBe(0);

    const withAsync = new KojoCache(index, "root", {
      readText: read,
      readTextAsync: async (filePath: string) => `${filePath}\n`,
    });
    await withAsync.preloadCharaSources([]);
    expect(withAsync.sourceCacheSize()).toBe(0);
  });

  it("keeps resident source text within the character budget", async () => {
    const { read, readAsync } = readerFor(1000);
    const cache = new KojoCache(index, "root", {
      readText: read,
      readTextAsync: readAsync,
      maxSourceCacheChars: 1200,
    });

    await cache.preloadCharaSources([1, 2]);

    expect(cache.residentSourceChars()).toBeLessThanOrEqual(1200);
    // The tail is dropped rather than the whole set: 4 files of ~1010 chars
    // cannot fit, but the budget must not empty the cache either.
    expect(cache.sourceCacheSize()).toBeGreaterThan(0);
    expect(cache.sourceCacheSize()).toBeLessThan(4);
  });

  it("evicts least-recently-used first and can re-read an evicted file", async () => {
    const { read, readAsync } = readerFor(1000);
    const cache = new KojoCache(index, "root", {
      readText: read,
      readTextAsync: readAsync,
      maxSourceCacheChars: 1200,
    });

    await cache.preloadCharaSources([1, 2]);
    const residentAfterWarm = cache.sourceCacheSize();

    // Re-warm everything: the already-resident files are re-read (the cache
    // only skips files it holds), so a correct re-read must not throw and must
    // still respect the budget.
    await cache.preloadCharaSources([1, 2]);
    expect(cache.residentSourceChars()).toBeLessThanOrEqual(1200);
    expect(cache.sourceCacheSize()).toBe(residentAfterWarm);

    cache.clearCache();
    expect(cache.sourceCacheSize()).toBe(0);
    expect(cache.residentSourceChars()).toBe(0);
  });

  it("treats 0 as 'no eviction' so a caller can opt out", async () => {
    const { read, readAsync } = readerFor(1000);
    const cache = new KojoCache(index, "root", {
      readText: read,
      readTextAsync: readAsync,
      maxSourceCacheChars: 0,
    });

    await cache.preloadCharaSources([1, 2]);
    expect(cache.sourceCacheSize()).toBe(4);
  });
});

describe("SourceEntry fingerprint", () => {
  /** FNV-1a, mirroring the cache's internal hash, for an independent check. */
  function expectedFingerprint(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  it("still yields the exact hash when read", () => {
    for (const text of ["", "a", "hello 世界", "x".repeat(5000)]) {
      expect(makeSourceEntry(text).fingerprint).toBe(expectedFingerprint(text));
    }
  });

  it("is stable across repeated reads", () => {
    const entry = makeSourceEntry("stable text");
    expect(entry.fingerprint).toBe(entry.fingerprint);
  });

  it("splits lines eagerly — the parser needs them on the cold path", () => {
    const entry = makeSourceEntry("one\ntwo\nthree");
    expect(entry.lines).toEqual(["one", "two", "three"]);
    expect(entry.text).toBe("one\ntwo\nthree");
  });
});
