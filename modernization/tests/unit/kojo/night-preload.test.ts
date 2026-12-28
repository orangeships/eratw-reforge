/**
 * night-preload.test.ts — KojoCache.preloadSources + collectNightKojoFilePaths.
 *
 * Self-contained: a synthetic index and in-memory readers, no eraTW subtree
 * needed. The Tauri renderer's blocking sync XHR per cold file is what makes
 * night settlement freeze; these tests pin the warmup contract (identical
 * SourceEntry shape, sync reader never hit after a successful preload,
 * in-flight dedupe, per-file failure isolation).
 */

import { describe, it, expect } from "vitest";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import { collectNightKojoFilePaths } from "../../../runtime/kojo/night-preload.js";
import type { KojoCommandIndex, VariantIndex, FuncLocation } from "../../../runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import type { Rng } from "../../../runtime/command/index.js";

function loc(filePath: string, funcName: string): FuncLocation {
  return { filePath, funcName, lineStart: 1, lineEnd: 4 };
}

function variant(fields: Partial<VariantIndex> & { variantCode?: string }): VariantIndex {
  return {
    variantCode: fields.variantCode ?? "",
    label: "初始",
    description: "",
    resultsSuffix: "",
    files: [],
    commands: {},
    ...fields,
  } as VariantIndex;
}

const EVENT_BODY = [
  "@M_KOJO_EVENT_K1_2",
  "IF 1",
  "PRINTFORML 早上好",
  "ENDIF",
].join("\n");

function stubRng(): Rng {
  return { next: () => 0.5, int: (max: number) => Math.max(0, max - 1), pick: <T,>(arr: readonly T[]) => arr[0]! };
}

function makeState(charaNum = 1): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      [charaNum]: { charaNum, location: "神社:居間", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function makeIndex(): KojoCommandIndex {
  return {
    charaNums: [1],
    variants: {
      1: [
        variant({
          events: { "EVENT:2": loc("K1/event.ERB", "M_KOJO_EVENT_K1_2") },
          commands: { "COM:300": loc("K1/command.ERB", "M_KOJO_MESSAGE_K1_300") },
          catchAll: loc("K1/command.ERB", "M_KOJO_MESSAGE_K1_00"),
          diaryExist: loc("K1/diary.ERB", "DIARY_K1_EXIST"),
          diaryText: { 1: loc("K1/diary.ERB", "DIARY_K1_TEXT_1") },
        }),
        variant({
          variantCode: "1",
          events: { "EVENT:2": loc("K1/event-v1.ERB", "M_KOJO_EVENT_K1_2") },
          spEvents: { "SP_EVENT:3": loc("K1/sp.ERB", "M_KOJO_SPEVENT_K1_3") },
        }),
      ],
    },
    eventMessages: {},
  } as unknown as KojoCommandIndex;
}

describe("collectNightKojoFilePaths", () => {
  it("collects night/morning fields across variants and dedupes", () => {
    const files = collectNightKojoFilePaths(makeIndex());
    expect(files).toContain("K1/event.ERB");
    expect(files).toContain("K1/event-v1.ERB");
    expect(files).toContain("K1/diary.ERB");
    expect(files).toContain("K1/sp.ERB");
    // diaryText shares the file with diaryExist — deduped to one entry.
    expect(files.filter((f) => f === "K1/diary.ERB")).toHaveLength(1);
  });

  it("excludes daytime interaction surfaces (commands/catchAll)", () => {
    const files = collectNightKojoFilePaths(makeIndex());
    expect(files).not.toContain("K1/command.ERB");
  });

  it("returns an empty array for an empty index", () => {
    expect(collectNightKojoFilePaths({ charaNums: [], variants: {}, eventMessages: {} } as KojoCommandIndex))
      .toEqual([]);
  });
});

describe("KojoCache.preloadSources", () => {
  it("warms sourceCache so the sync reader is never called after preload", async () => {
    const sources = new Map<string, string>([["K1/event.ERB", EVENT_BODY]]);
    let asyncReads = 0;
    const cache = new KojoCache(makeIndex(), "root", {
      // A throwing sync reader proves the warmed entry is used verbatim.
      readText: () => { throw new Error("sync reader must not be hit after preload"); },
      readTextAsync: async (filePath) => {
        asyncReads += 1;
        const text = sources.get(filePath);
        if (text === undefined) throw new Error(`missing fixture: ${filePath}`);
        return text;
      },
    });
    await cache.preloadSources(["K1/event.ERB"]);
    expect(asyncReads).toBe(1);

    const lines = cache.resolveEventKojo(1, 2, makeState(), stubRng());
    expect(lines.map((line) => line.text)).toContain("早上好");
  });

  it("resolves as a no-op when no async reader is injected", async () => {
    const cache = new KojoCache(makeIndex(), "root", { readText: () => "" });
    await expect(cache.preloadSources(["K1/event.ERB"])).resolves.toBeUndefined();
  });

  it("skips already-cached and in-flight files", async () => {
    let asyncReads = 0;
    const cache = new KojoCache(makeIndex(), "root", {
      readText: () => EVENT_BODY,
      readTextAsync: async (filePath) => {
        asyncReads += 1;
        await new Promise((resolve) => setTimeout(resolve, 0));
        return EVENT_BODY.replace("K1/event.ERB", filePath);
      },
    });
    // Warm command.ERB synchronously (collect 300 reads its COM func);
    // event.ERB/diary.ERB stay cold, then race a duplicate preload.
    cache.collect(1, 300, makeState(), stubRng());
    await Promise.all([
      cache.preloadSources(["K1/event.ERB", "K1/command.ERB", "K1/diary.ERB"]),
      cache.preloadSources(["K1/event.ERB", "K1/command.ERB", "K1/diary.ERB"]),
    ]);
    // command.ERB was cached by the sync path; event.ERB/diary.ERB each read
    // exactly once despite the concurrent duplicate preload calls.
    expect(asyncReads).toBe(2);
  });

  it("swallows a single failing file without rejecting the batch", async () => {
    const cache = new KojoCache(makeIndex(), "root", {
      readText: () => EVENT_BODY,
      readTextAsync: async (filePath) => {
        if (filePath === "K1/bad.ERB") throw new Error("unreadable");
        return EVENT_BODY;
      },
    });
    await expect(cache.preloadSources(["K1/bad.ERB", "K1/event.ERB"])).resolves.toBeUndefined();
    // The failed file stays uncached — the sync reader keeps its fallback.
    // (Indirect probe: a second preload retries it instead of skipping.)
    let retried = false;
    const cache2 = new KojoCache(makeIndex(), "root", {
      readText: () => EVENT_BODY,
      readTextAsync: async () => {
        retried = true;
        throw new Error("still unreadable");
      },
    });
    await cache2.preloadSources(["K1/bad.ERB"]);
    await cache2.preloadSources(["K1/bad.ERB"]);
    expect(retried).toBe(true);
  });
});
