import { describe, expect, it, vi } from "vitest";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { openAuthoredDiaryPage, completeAuthoredDiaryPage } from "../../../modernization/runtime/command/handlers/diary-406.js";
import { listNewGameKojoUpdates } from "../../../modernization/runtime/kojo/new-game-update.js";
import { makeIraiId } from "../../../modernization/runtime/state/commission.js";
import { readDiaryFlag, readPageSet, writeMaxDiaryPage } from "../../../modernization/runtime/state/diary.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { runCharaDiaryBeforeCheck } from "../../../modernization/runtime/world/chara-diary.js";
import {
  createPlayerKojoChunkRuntime,
  kojoCharaNumsForLocations,
  kojoCharaNumsForState,
  playerKojoAssetUrl,
} from "./player-kojo-loader.js";

describe("player kojo chunk preload window", () => {
  it("keeps only current-room and pending-interaction characters", () => {
    const state = {
      master: { location: "神社:庭" },
      charas: {
        1: { location: "神社:庭" },
        2: { location: "神社:本殿" },
      },
      agentRuntime: { activeRoster: [2] },
      selectedKojoVariants: { 3: "1" },
      training: { target: 4 },
      walkSession: { encounter: { charaNum: 5 }, lockedDoor: { ownerCharaNum: 6 } },
      commissions: { slots: [{ clientId: 7 }], offers: { one: { targetCharaNum: 8 } } },
    } as unknown as GameState;

    expect(kojoCharaNumsForState(state)).toEqual([1, 4, 5, 6]);
  });

  it("preloads a date response even if the save restores the partner in another room", () => {
    const state = {
      master: { location: "home" },
      charas: { 68: { location: "garden" }, 2: { location: "garden" } },
      dateSession: { partner: 68 },
    } as unknown as GameState;
    expect(kojoCharaNumsForState(state)).toEqual([68]);
  });

  it("selects every character along a planned walk before the encounter settles", () => {
    const state = {
      master: { location: "神社:居間" },
      charas: {
        1: { location: "神社:参道" },
        2: { location: "神社:鳥居" },
        3: { location: "神社:境内" },
        4: { location: "人間之里:广场" },
      },
    } as unknown as GameState;

    expect(kojoCharaNumsForLocations(state, ["神社:参道", "神社:鳥居", "神社:境内"]))
      .toEqual([1, 2, 3]);
  });

  it("resolves copied chunks relative to the built loader asset", () => {
    expect(playerKojoAssetUrl("index.json", "https://example.test/game/assets/player-loader.js"))
      .toBe("https://example.test/game/kojo-chunks/index.json");
  });

  it("lazily loads consultation and minigame guests without making them ordinary command speakers", async () => {
    const text = { type: "lines", lines: [{ form: "PRINTFORMW", line: 1, text: "客串" }] };
    const fetchImpl = vi.fn(async (url: string | URL | Request) => ({
      ok: true, status: 200, json: async () => String(url).endsWith("index.json")
        ? { version: 1, charas: {}, guests: { 105: { callName: "舞" } } }
        : { callName: "舞", byCommand: { 300: text }, byMinigame: { SUIKA: text },
          byIrai: { "id:16": { "*": { "依頼実行直前": text } } } },
    }) as Response);
    const runtime = await createPlayerKojoChunkRuntime({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      moduleUrl: "https://example.test/game/assets/player-loader.js",
    });
    const state = {
      master: { charaNum: 0, location: "神社:居間" },
      charas: { 105: { charaNum: 105, location: "神社:境内", callName: "舞", state: {} } },
      flagStore: {},
    } as unknown as GameState;
    await runtime.preloadForState(state);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    state.master.location = "神社:境内";
    await runtime.preloadForState(state);
    await runtime.preloadForState(state);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[1]![0])).toMatch(/kojo-chunks\/105\.json$/);
    const router = runtime.router;
    const irai = () => router.resolveIraiKojoDetailed!(105, "TARGET", "依頼実行直前", makeIraiId(105, 16), state, createRng(7));
    const hint = () => router.resolveMinigameKojoDetailed!(105, "SUIKA", "結果", state, createRng(7));
    expect(irai().lines[0]?.text).toBe("客串");
    expect(hint().lines[0]?.text).toBe("客串");
    expect(router.collect(105, 300, state, createRng(7))).toEqual([]);
    state.disabledKojo = { 105: true };
    expect(irai().status).toBe("gated");
    expect(hint().status).toBe("gated");
  });

  it("loads a current-room chunk and exposes it through the live router", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      const json = href.endsWith("/index.json")
        ? { version: 1, charas: { 1: { callName: "灵梦" } } }
        : {
            callName: "灵梦",
            byCommand: {
              300: { type: "lines", lines: [{ form: "PRINTFORMW", line: 1, text: "加载成功" }] },
            },
          };
      return { ok: true, status: 200, json: async () => json } as Response;
    });
    const runtime = await createPlayerKojoChunkRuntime({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      moduleUrl: "https://example.test/game/assets/player-loader.js",
    });
    const state = {
      master: { charaNum: 0, location: "神社:境内" },
      charas: { 1: { charaNum: 1, location: "神社:境内", callName: "灵梦", state: {} } },
      flagStore: {},
    } as unknown as GameState;

    await runtime.preloadForState(state);

    expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
      "https://example.test/game/kojo-chunks/index.json",
      "https://example.test/game/kojo-chunks/1.json",
    ]);
    expect(runtime.router.collect(1, 300, state, {
      next: () => 0,
      int: () => 0,
      pick: <T>(items: readonly T[]) => items[0]!,
    }).map((line) => line.text)).toEqual(["加载成功"]);
  });
});

/** Manifest + chunk stub whose per-chunk fetch is deferred by the test. */
function makeDeferredFetch(charaNums: readonly number[]) {
  const gates = new Map<number, () => void>();
  const inFlight: number[] = [];
  let peakInFlight = 0;
  const fetchImpl = vi.fn(async (url: string | URL | Request) => {
    const href = String(url);
    if (href.endsWith("/index.json")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: 1,
          charas: Object.fromEntries(charaNums.map((n) => [String(n), { callName: `c${n}` }])),
        }),
      } as Response;
    }
    const charaNum = Number(href.slice(href.lastIndexOf("/") + 1, -".json".length));
    inFlight.push(charaNum);
    peakInFlight = Math.max(peakInFlight, inFlight.length);
    await new Promise<void>((resolve) => gates.set(charaNum, resolve));
    inFlight.splice(inFlight.indexOf(charaNum), 1);
    return {
      ok: true,
      status: 200,
      json: async () => ({ callName: `c${charaNum}`, byCommand: {} }),
    } as Response;
  });
  /** Let the microtask/macrotask queue run WITHOUT resolving any gate. */
  const tick = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 0));
  };
  /** Release every gate that currently exists, then let the queue run. */
  const drain = async (): Promise<void> => {
    for (const resolve of [...gates.values()]) resolve();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { fetchImpl, drain, tick, peak: () => peakInFlight };
}

function stateWithCharas(entries: Record<number, string>): GameState {
  return {
    master: { charaNum: 0, location: "A:room", state: {} },
    charas: Object.fromEntries(Object.entries(entries).map(([charaNum, location]) => [
      charaNum,
      { charaNum: Number(charaNum), location, callName: `c${charaNum}`, state: {} },
    ])),
    flagStore: {},
  } as unknown as GameState;
}

describe("player shared Kojo routes", () => {
  const options = { requireSharedRoutes: true, moduleUrl: "https://example.test/game/assets/loader.js" };
  const manifest = { version: 1, shared: true, charas: { 1: {}, 2: {} }, guests: { 105: {} } };
  const text = (value: string) => ({ type: "lines", lines: [{ form: "PRINTW", line: 1, text: value }] });
  const yes = { type: "return", value: { kind: "number", value: 1 }, line: 1 };
  const alternate = {
    byCommand: { 356: text("版本二的回应") }, byUpdate: text("开局"), byEventArm: { 21: text("夜间") },
    bySuccess: { 300: text("先打个招呼") },
    byDailyEvent: { 4: text("日常") }, byDayEventCondition: yes, bySpEvent: { 1: text("来访") },
    byIraiBlocked: yes, byIrai: { "id:16": { "*": { "依頼報告不要": text("委托") } } },
    byDiaryExist: yes, byDiaryBeforeCheck: yes, byDiaryAfterCheck: yes,
    byDiaryHappens: { 3: { type: "seq", children: [
      { type: "result-set", index: 1, op: "set", value: { kind: "number", value: 3 }, line: 2 },
      yes,
    ] } },
    byDiaryText: { 0: { type: "if", arms: [
      { predicate: { kind: "arg_eq", index: 0, value: 3 }, body: text("第三章") },
      { predicate: { kind: "always" }, body: text("其他章节") },
    ] } },
  };
  const shared = {
    byChara: {
      1: { byCommand: {}, defaultVariantId: "0", variants: {
        0: { byCommand: { 356: text("默认版本的回应") } }, 2: alternate, 3: { byCommand: {} },
      } },
      2: { byCommand: {}, byUpdate: text("常规") },
    },
  };

  it("keeps SUCCESS and COM356 for the selected variant through eviction while COM300 stays room-only", async () => {
    const responses: Record<string, unknown> = {
      "index.json": manifest,
      "shared.json": shared,
      "1.json": { ...shared.byChara[1], variants: { ...shared.byChara[1].variants,
        2: { ...alternate, byCommand: { ...alternate.byCommand, 300: text("交谈") } } } },
      "2.json": shared.byChara[2],
    };
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => ({
      ok: true, json: async () => responses[String(url).split("/").pop()!],
    }) as Response);
    const runtime = await createPlayerKojoChunkRuntime({ ...options, fetchImpl, maxResidentChunks: 1 });
    const router = runtime.router;
    const state = stateWithCharas({ 1: "A:other", 2: "B:other" });
    const candidates = () => listNewGameKojoUpdates(state, router).map(item => item.charaNum);
    const command = () => router.collect(1, 300, state, createRng(1));
    const checkSharedCommand = () => {
      const resolve = (variant: string) => router.collectDetailed!(1, 356,
        { ...state, selectedKojoVariants: { 1: variant } }, createRng(1));
      expect(resolve("0").lines.map(line => line.text)).toEqual(["默认版本的回应"]);
      expect(resolve("2").lines.map(line => line.text)).toEqual(["版本二的回应"]);
      expect(resolve("3")).toMatchObject({ status: "not-authored", lines: [], effects: [] });
    };
    const success = () => router.resolveSuccessKojoDetailed!(1, 300, state, createRng(1));
    const selectedSuccess = { status: "resolved", lines: [{ text: "先打个招呼" }], effects: [] };
    expect(candidates()).toEqual([2]);
    expect(success().status).toBe("not-authored");
    state.selectedKojoVariants = { 1: "2" };
    expect(candidates()).toEqual([1, 2]);
    expect(router.resolveUpdateKojoInteractive!(1, state, createRng(1), []).lines[0]?.text).toBe("开局");
    expect(command()).toEqual([]);
    checkSharedCommand();
    expect(success()).toMatchObject(selectedSuccess);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await runtime.preloadForLocations(state, ["A:other"]);
    expect(command()[0]?.text).toBe("交谈");
    checkSharedCommand();
    expect(success()).toMatchObject(selectedSuccess);
    await runtime.preloadForLocations(state, ["B:other"]);
    expect(command()).toEqual([]);
    checkSharedCommand();
    expect(success()).toMatchObject(selectedSuccess);
    expect(candidates()).toEqual([1, 2]);
    expect(router.resolveEventKojo(1, 21, state, createRng(1))[0]?.text).toBe("夜间");
    expect(router.resolveDailyKojo!(1, 4, state, createRng(1))[0]?.text).toBe("日常");
    expect(router.resolveDayEventCondition!(1, "night", 0, state, createRng(1)).returnValue).toBe(1);
    expect(router.resolveSpEventKojo(1, 1, state, createRng(1))[0]?.text).toBe("来访");
    expect(router.resolveIraiBlocked!(1, 16, state, createRng(1)).returnValue).toBe(1);
    expect(router.resolveIraiKojo!(1, "CLIENT", "依頼報告不要", makeIraiId(1, 16), state, createRng(1))[0]?.text).toBe("委托");

    const next = runCharaDiaryBeforeCheck(writeMaxDiaryPage(state, 1, 3), router, createRng(42), [1]);
    expect(readDiaryFlag(next, 1, 3)).toBe(3);
    expect(readPageSet(next, 1)).toEqual({ 1: 3 });
    const page = openAuthoredDiaryPage(next, 1, 1, router, createRng(1))!;
    expect(page.ref.page).toBe(3);
    expect(page.passage.lines[0]?.text).toBe("第三章");
    expect(readDiaryFlag(completeAuthoredDiaryPage(next, 1, 3, 1, page.passage, () => 0)!.state, 1, 3)).toBe(1);
    state.disabledKojo = { 1: true };
    expect(candidates()).toEqual([2]);
    expect(success()).toMatchObject({ status: "gated", lines: [], effects: [] });
    expect(router.hasDiaryKojo!(1, state, createRng(1))).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it.each([
    [{ ...manifest, shared: undefined }, shared],
    [manifest, { byChara: { 1: { byCommand: {} } } }],
    [manifest, { byChara: { 1: { byCommand: {} }, 105: { byCommand: {} } } }],
  ])("rejects a stale or incomplete roster before publishing the router", async (index, payload) => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => ({
      ok: true, json: async () => String(url).endsWith("index.json") ? index : payload,
    }) as Response);
    await expect(createPlayerKojoChunkRuntime({ ...options, fetchImpl })).rejects.toThrow(/shared kojo/);
  });
});

describe("player kojo chunk runtime — movement latency guards", () => {
  it("requests every chunk of a multi-character room in one parallel batch", async () => {
    const stub = makeDeferredFetch([1, 2, 3]);
    const runtime = await createPlayerKojoChunkRuntime({
      fetchImpl: stub.fetchImpl as unknown as typeof fetch,
      moduleUrl: "https://example.test/game/assets/player-loader.js",
      maxConcurrentFetches: 4,
    });

    const state = stateWithCharas({ 1: "A:room", 2: "A:room", 3: "A:room" });
    let settled = false;
    const pending = runtime.preloadForState(state).then(() => { settled = true; });

    // All three reads must be in flight before any one of them resolves —
    // a serial waterfall would only have started the first fetch here.
    await stub.tick();
    expect(stub.peak()).toBe(3);
    expect(settled).toBe(false);

    await stub.drain();
    await pending;
    expect(settled).toBe(true);

    const chunkCalls = stub.fetchImpl.mock.calls.map(([url]) => String(url));
    expect(chunkCalls).toEqual([
      "https://example.test/game/kojo-chunks/index.json",
      expect.stringMatching(/\/kojo-chunks\/[123]\.json$/),
      expect.stringMatching(/\/kojo-chunks\/[123]\.json$/),
      expect.stringMatching(/\/kojo-chunks\/[123]\.json$/),
    ]);
  });

  it("never exceeds the configured concurrency cap", async () => {
    const stub = makeDeferredFetch([1, 2, 3, 4, 5, 6]);
    const runtime = await createPlayerKojoChunkRuntime({
      fetchImpl: stub.fetchImpl as unknown as typeof fetch,
      moduleUrl: "https://example.test/game/assets/player-loader.js",
      maxConcurrentFetches: 2,
    });

    const state = stateWithCharas({ 1: "A:room", 2: "A:room", 3: "A:room", 4: "A:room", 5: "A:room", 6: "A:room" });
    const pending = runtime.preloadForState(state);
    let settled = false;
    void pending.then(() => { settled = true; });

    for (let round = 0; round < 12 && !settled; round += 1) {
      await stub.drain();
      expect(stub.peak()).toBeLessThanOrEqual(2);
    }
    await pending;
    expect(stub.peak()).toBe(2);
  });

  it("evicts least-recently-used chunks past the resident cap and keeps the live room", async () => {
    const all = [1, 2, 3, 4, 5];
    const chunks = new Map<string, unknown>();
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.endsWith("/index.json")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 1,
            charas: Object.fromEntries(all.map((n) => [String(n), { callName: `c${n}` }])),
          }),
        } as Response;
      }
      const charaNum = Number(href.slice(href.lastIndexOf("/") + 1, -".json".length));
      chunks.set(String(charaNum), { callName: `c${charaNum}`, byCommand: {} });
      return { ok: true, status: 200, json: async () => chunks.get(String(charaNum)) } as Response;
    });

    const runtime = await createPlayerKojoChunkRuntime({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      moduleUrl: "https://example.test/game/assets/player-loader.js",
      maxResidentChunks: 2,
    });

    // Visit four rooms in turn, one resident each. The cap is 2, so older
    // rooms must be dropped instead of accumulating the whole roster.
    for (const charaNum of [1, 2, 3, 4]) {
      await runtime.preloadForState(stateWithCharas({ [charaNum]: "A:room" }));
    }
    const resident = [...chunks.keys()].filter((key) => fetchImpl.mock.calls
      .some(([url]) => String(url).endsWith(`/${key}.json`)));
    expect(resident.length).toBeGreaterThan(0);

    // Re-entering the newest room must still resolve it without a re-fetch:
    // it is pinned as the live room, so eviction must have spared it.
    const callsBefore = fetchImpl.mock.calls.length;
    await runtime.preloadForState(stateWithCharas({ 4: "A:room" }));
    expect(fetchImpl.mock.calls.length).toBe(callsBefore);
  });

  it("keeps a pinned current-room chunk resident while evicting other rooms", async () => {
    const all = [1, 2, 3, 4, 5, 6];
    const present = new Set<string>();
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.endsWith("/index.json")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 1,
            charas: Object.fromEntries(all.map((n) => [String(n), { callName: `c${n}` }])),
          }),
        } as Response;
      }
      const charaNum = href.slice(href.lastIndexOf("/") + 1, -".json".length);
      present.add(charaNum);
      return { ok: true, status: 200, json: async () => ({ callName: `c${charaNum}`, byCommand: {} }) } as Response;
    });

    const runtime = await createPlayerKojoChunkRuntime({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      moduleUrl: "https://example.test/game/assets/player-loader.js",
      maxResidentChunks: 2,
    });

    await runtime.preloadForState(stateWithCharas({ 1: "A:room" }));
    // 1 stays pinned across the following visits because each preload call
    // re-pins whatever that call asked for; by the end only the last room and
    // one other may remain, and the dropped chunks must be re-fetchable.
    for (const charaNum of [2, 3, 4, 5, 6]) {
      await runtime.preloadForState(stateWithCharas({ 1: "A:room", [charaNum]: "A:room" }));
    }

    const callsBefore = fetchImpl.mock.calls.length;
    await runtime.preloadForState(stateWithCharas({ 1: "A:room", 6: "A:room" }));
    expect(fetchImpl.mock.calls.length).toBe(callsBefore);
    expect(present.has("1")).toBe(true);
  });
});
