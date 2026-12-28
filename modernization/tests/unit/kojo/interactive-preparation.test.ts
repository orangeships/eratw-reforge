import { describe, expect, it, vi } from "vitest";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import {
  collectInteractiveKojoPreparations,
  MAX_INTERACTIVE_COMMANDS_PER_CHARACTER,
  MAX_INTERACTIVE_PREPARATIONS,
} from "../../../runtime/kojo/interactive-preparation.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { createRng } from "../../../runtime/command/rng.js";
import type { FuncLocation, KojoCommandIndex, VariantIndex } from "../../../runtime/kojo/types.js";
import { parseKojoSource } from "../../../runtime/kojo/source-parser.js";
import type { KojoParseRequest, KojoParseResult } from "../../../runtime/kojo/async-parser.js";

const source = "@M_KOJO_MESSAGE_COM_K1_300\nPRINTFORML 已准备的台词\n";
function loc(filePath = "command.ERB", funcName = "@M_KOJO_MESSAGE_COM_K1_300"): FuncLocation {
  return { filePath, funcName, lineStart: 1, lineEnd: 3, comType: "COM", contentFingerprint: "v1" };
}
function variant(code = "", filePath = "command.ERB"): VariantIndex {
  return {
    variantCode: code, label: "test", description: "", resultsSuffix: "", files: [filePath],
    commands: { "COM:300": loc(filePath) },
  };
}
function index(variants: Record<number, VariantIndex[]> = { 1: [variant()] }): KojoCommandIndex {
  return { generatedAt: "test", projectRoot: "test", charaNums: Object.keys(variants).map(Number), variants, eventMessages: {} };
}
function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "神社:居間", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
}
const target = [{ charaNum: 1, commandNos: [300] }];
const immediate = { yieldControl: async () => {} };

describe("background node preparation", () => {
  it("prepares both files behind an authored COM480 duel, only for that command", async () => {
    const active = variant();
    active.minigames = { DANMAKU: { ...loc("battle.ERB", "@BATTLE"), strictCalls: true, callLinks: { "line.ERB": "v1" } } };
    const data = index({ 1: [active] });
    const duel = [{ charaNum: 1, commandNos: [480] }];
    const reads: string[] = [];
    const cache = new KojoCache(data, "root", {
      readTextAsync: async path => {
        reads.push(path);
        return path === "battle.ERB" ? "@BATTLE\nCALL SPEAK" : "@SPEAK\nPRINTFORML 战后问候";
      },
    });
    expect(collectInteractiveKojoPreparations(data, state(), target).some(t => t.key.includes("DANMAKU"))).toBe(false);
    await cache.prepareInteractiveKojo(state(), duel, { ...immediate, commandOnly: true });
    expect(reads.sort()).toEqual(["battle.ERB", "line.ERB"]);
    expect(cache.resolveDanmakuKojoDetailed(1, "戦闘後", state(), createRng(1), 0).lines.map(l => l.text))
      .toEqual(["战后问候"]);
  });
  it.each([60, 62, 108])("expands verified K%i COM300 helpers on cold and prepared routes", async (charaNum) => {
    const active = variant();
    const name = `@M_KOJO_MESSAGE_COM_K${charaNum}_300`;
    active.commands["COM:300"] = { ...loc("talk.ERB", name), lineEnd: 2 };
    active.commands["COM:301"] = loc("other.ERB");
    const text = `${name}\nCALL LOCAL_TALK\n@LOCAL_TALK\nPRINTFORML 同一段对话\n`;
    const data = index({ [charaNum]: [active] });
    const current = state();
    current.charas[charaNum] = { ...current.charas[1]!, charaNum };
    const targets = [{ charaNum, commandNos: [301, 300] }];
    expect(collectInteractiveKojoPreparations(data, current, targets)
      .map((task) => task.expandSameFileStaticCalls)).toEqual([true, false]);
    const cold = new KojoCache(data, "root", { readText: () => text });
    const prepared = new KojoCache(data, "root", {
      readText: () => { throw new Error("unexpected cold read"); },
      parseAsync: async (req) => ({ node: parseKojoSource(req.location, req.charaNum, { text }, req),
        sourceFingerprint: req.location.contentFingerprint }),
    });
    await prepared.prepareInteractiveKojo(current, [{ charaNum, commandNos: [300] }], { commandOnly: true });
    const expected = cold.collectDetailed(charaNum, 300, current, createRng(7));
    expect(expected.lines.map((line) => line.text)).toEqual(["同一段对话"]);
    expect(prepared.collectDetailed(charaNum, 300, current, createRng(7))).toEqual(expected);
  });

  it("serves a foreground command with zero main-thread source reads", async () => {
    const readText = vi.fn(() => { throw new Error("blocking read must not run"); });
    const readTextAsync = vi.fn(async () => source);
    const parseAsync = vi.fn(async (request: KojoParseRequest) => ({
      node: parseKojoSource(request.location, request.charaNum, { text: source }, request),
      sourceFingerprint: request.location.contentFingerprint,
    }));
    const cache = new KojoCache(index(), "root", { readText, readTextAsync, parseAsync });
    const current = state();
    const before = structuredClone(current);
    await cache.prepareInteractiveKojo(current, target, { commandOnly: true, retainPrepared: true });
    expect(parseAsync).toHaveBeenCalledTimes(1);
    expect(parseAsync.mock.calls[0]![0]).not.toHaveProperty("state");
    expect(cache.collectDetailed(1, 300, current, createRng(7)).lines.map((line) => line.text)).toEqual(["已准备的台词"]);
    expect(readText).not.toHaveBeenCalled();
    expect(readTextAsync).not.toHaveBeenCalled();
    expect(current).toEqual(before);
  });

  it("joins speculation and foreground preparation even when speculation is cancelled", async () => {
    let release!: (result: KojoParseResult) => void;
    const parseAsync = vi.fn(() => new Promise<KojoParseResult>((resolve) => { release = resolve; }));
    const cache = new KojoCache(index(), "root", { parseAsync });
    const controller = new AbortController();
    const speculation = cache.prepareInteractiveKojo(state(), target, { signal: controller.signal });
    controller.abort();
    const foreground = cache.prepareInteractiveKojo(state(), target, { retainPrepared: true, commandOnly: true });
    release({ node: parseKojoSource(loc(), 1, { text: source }) });
    await Promise.all([speculation, foreground]);
    expect(parseAsync).toHaveBeenCalledTimes(1);
    expect(cache.cacheSize()).toBe(1);
  });

  it("does not let an old compiler repopulate a cleared cache", async () => {
    let release!: (result: KojoParseResult) => void;
    const cache = new KojoCache(index(), "root", { parseAsync: () => new Promise((resolve) => { release = resolve; }) });
    const pending = cache.prepareInteractiveKojo(state(), target);
    cache.clearCache();
    release({ node: { type: "lines", lines: [] } });
    await pending;
    expect(cache.cacheSize()).toBe(0);
  });

  it("reports compiler failures without invoking the synchronous reader", async () => {
    const readText = vi.fn(() => source);
    const cache = new KojoCache(index(), "root", { readText, parseAsync: async () => { throw new Error("worker stopped"); } });
    await expect(cache.prepareInteractiveKojo(state(), target)).rejects.toThrow("worker stopped");
    expect(readText).not.toHaveBeenCalled();
    expect(cache.cacheSize()).toBe(0);
  });

  it("rejects a source fingerprint change during compilation", async () => {
    const active = variant();
    let release!: (result: KojoParseResult) => void;
    const cache = new KojoCache(index({ 1: [active] }), "root", { parseAsync: () => new Promise((resolve) => { release = resolve; }) });
    const pending = cache.prepareInteractiveKojo(state(), target);
    const rejection = expect(pending).rejects.toThrow("source index changed");
    active.commands["COM:300"]!.contentFingerprint = "v2";
    release({ node: null, sourceFingerprint: "v1" });
    await rejection;
    expect(cache.cacheSize()).toBe(0);
  });
});

describe("interactive kojo preparation selection", () => {
  it("reserves both command routes for the first foreground target in a crowded room", () => {
    const variants: Record<number, VariantIndex[]> = {};
    const targets = Array.from({ length: 100 }, (_, offset) => {
      const charaNum = offset + 1;
      const active = variant();
      active.commands["SCOM:300"] = loc("derived.ERB");
      active.encounter = loc("encounter.ERB");
      active.catchAll = loc("catchall.ERB");
      variants[charaNum] = [active];
      return { charaNum, commandNos: [300] };
    });
    const tasks = collectInteractiveKojoPreparations(index(variants), state(), targets, { commandOnly: true });
    expect(tasks.slice(0, 3).map((task) => task.key)).toEqual(["1::COM:300", "1::SCOM:300", "1::CATCHALL:0"]);
    expect(tasks).toHaveLength(MAX_INTERACTIVE_PREPARATIONS);
    expect(tasks.some((task) => task.key.startsWith("ENCOUNTER"))).toBe(false);
  });
  it("selects the active variant and the same COM/SCOM/custom precedence as dispatch", () => {
    const active = variant("1", "selected.ERB");
    active.commands["CUSTOM_COM:300"] = loc("unused-custom.ERB");
    active.commands["CUSTOM_SCOM:300"] = loc("derived.ERB");
    active.commands["COM:400"] = loc("unrequested.ERB");
    const current = state();
    current.selectedKojoVariants = { 1: "1" };
    const tasks = collectInteractiveKojoPreparations(index({ 1: [variant(), active] }), current, target);
    expect(tasks.map((task) => [task.key, task.location.filePath]))
      .toEqual([["1:1:COM:300", "selected.ERB"], ["1:1:SCOM:300", "derived.ERB"]]);
  });

  it("includes arrival, private-room and catch-all routes without unrelated characters", () => {
    const active = variant();
    active.encounter = loc("encounter.ERB");
    active.roomDescription = loc("room.ERB");
    active.events = { "EVENT:1": loc("greeting.ERB"), "EVENT:2": loc("morning.ERB") };
    active.catchAll = loc("catchall.ERB");
    const tasks = collectInteractiveKojoPreparations(index({ 1: [active], 2: [variant()] }), state(), target);
    expect(tasks.map((task) => task.key)).toEqual([
      "ENCOUNTER:1:", "ROOM_DESCRIPTION:1:", "EVENT_ARM:1::1", "1::CATCHALL:0", "1::COM:300",
    ]);
    expect(tasks[0]!.expandSameFileStaticCalls).toBe(true);
  });

  it("bounds speculative work and shares the budget between characters", () => {
    const variants: Record<number, VariantIndex[]> = {};
    const commands = Array.from({ length: 80 }, (_, n) => n + 300);
    for (let charaNum = 1; charaNum <= 8; charaNum += 1) {
      const active = variant();
      active.commands = Object.fromEntries(commands.map((command) => [`COM:${command}`, loc()]));
      variants[charaNum] = [active];
    }
    const tasks = collectInteractiveKojoPreparations(index(variants), state(),
      Object.keys(variants).map(Number).map((charaNum) => ({ charaNum, commandNos: commands })));
    expect(tasks).toHaveLength(MAX_INTERACTIVE_PREPARATIONS);
    expect(new Set(tasks.map((task) => task.charaNum)).size).toBe(8);
    expect(tasks.filter((task) => task.charaNum === 1).length).toBeLessThanOrEqual(MAX_INTERACTIVE_COMMANDS_PER_CHARACTER);
  });

  it("omits disabled and unknown characters", () => {
    const current = state();
    current.disabledKojo = { 1: true };
    expect(collectInteractiveKojoPreparations(index(), current, [...target, { charaNum: 999, commandNos: [300] }])).toEqual([]);
  });

  it("does not spend the command budget on routes absent from the selected author", () => {
    const active = variant();
    active.commands = { "COM:450": loc() };
    const tasks = collectInteractiveKojoPreparations(index({ 1: [active] }), state(), [{
      charaNum: 1, commandNos: [...Array.from({ length: 50 }, (_, n) => n + 300), 450],
    }]);
    expect(tasks.map((task) => task.key)).toEqual(["1::COM:450"]);
  });
});

describe("KojoCache prepares routes outside the click", () => {
  it("prepares the parsed node, preserves state, and serves a later click without reading", async () => {
    const readText = vi.fn(() => source);
    const readTextAsync = vi.fn(async () => source);
    const cache = new KojoCache(index(), "root", { readText, readTextAsync });
    const current = state();
    const before = structuredClone(current);
    await cache.prepareInteractiveKojo(current, target, immediate);
    expect(cache.cacheSize()).toBe(1);
    expect(current).toEqual(before);
    const result = cache.collectDetailed(1, 300, current, createRng(7));
    expect(result.lines.map((line) => line.text)).toEqual(["已准备的台词"]);
    expect(readText).not.toHaveBeenCalled();
    expect(readTextAsync).toHaveBeenCalledTimes(1);
    expect(current).toEqual(before);
  });

  it("parses effects without executing or committing them", async () => {
    const authored = "@M_KOJO_MESSAGE_COM_K1_300\nCFLAG:TARGET:11 = 7\nPRINTFORML 选择前\n";
    const active = variant();
    active.commands["COM:300"]!.lineEnd = 4;
    const cache = new KojoCache(index({ 1: [active] }), "root", { readTextAsync: async () => authored });
    const current = state();
    const before = structuredClone(current);
    await cache.prepareInteractiveKojo(current, target, immediate);
    expect(cache.cacheSize()).toBe(1);
    expect(current).toEqual(before);
    const result = cache.collectDetailed(1, 300, current, createRng(7));
    expect(result.effects.length).toBeGreaterThan(0);
    expect(current).toEqual(before);
  });

  it("serves parsed command and counter nodes after their source text was evicted", async () => {
    const active = variant();
    active.counters = { 1: loc() };
    const readText = vi.fn(() => source);
    const cache = new KojoCache(index({ 1: [active] }), "root", {
      readText, readTextAsync: async (file) => file === "eviction.ERB" ? "x".repeat(300) : source,
      maxSourceCacheChars: 100,
    });
    const current = state();
    await cache.prepareInteractiveKojo(current, target, immediate);
    cache.resolveCounterKojoDetailed(1, 1, current, createRng(0));
    await cache.preloadSources(["eviction.ERB"]);
    expect(cache.sourceCacheSize()).toBe(0);
    cache.collectDetailed(1, 300, current, createRng(0));
    cache.resolveCounterKojoDetailed(1, 1, current, createRng(0));
    expect(readText).not.toHaveBeenCalled();
  });

  it("keeps unsupported authored content fail-closed after preparation", async () => {
    const active = variant();
    active.commands["COM:300"]!.lineEnd = 6;
    const cache = new KojoCache(index({ 1: [active] }), "root", {
      readTextAsync: async () => "@M_KOJO_MESSAGE_COM_K1_300\nPRINTFORML 不能泄漏\nIF UNKNOWN_CUSTOM_PREDICATE()\nPRINTFORML 未知分支\nENDIF\n",
    });
    await cache.prepareInteractiveKojo(state(), target, immediate);
    const result = cache.collectDetailed(1, 300, state(), createRng(0));
    expect(result.status).toBe("unsupported");
    expect(result.lines).toEqual([]);
    expect(result.effects).toEqual([]);
  });

  it("never uses synchronous I/O when async preparation fails or exceeds the source budget", async () => {
    for (const options of [
      { readTextAsync: async () => { throw new Error("unavailable"); } },
      { readTextAsync: async () => source, maxSourceCacheChars: 1 },
    ]) {
      const readText = vi.fn(() => source);
      const cache = new KojoCache(index(), "root", { readText, ...options });
      await cache.prepareInteractiveKojo(state(), target, immediate);
      expect(readText).not.toHaveBeenCalled();
      expect(cache.cacheSize()).toBe(0);
    }
  });

  it("joins an in-flight source preload before parsing", async () => {
    let release!: (text: string) => void;
    const readText = vi.fn(() => source);
    const readTextAsync = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
    const cache = new KojoCache(index(), "root", { readText, readTextAsync });
    const sourceWarm = cache.preloadSources(["command.ERB"]);
    const preparation = cache.prepareInteractiveKojo(state(), target, immediate);
    expect(cache.cacheSize()).toBe(0);
    release(source);
    await Promise.all([sourceWarm, preparation]);
    expect(cache.cacheSize()).toBe(1);
    expect(readTextAsync).toHaveBeenCalledTimes(1);
    expect(readText).not.toHaveBeenCalled();
  });

  it("yields before parsing and stops when the room's preparation is cancelled", async () => {
    const controller = new AbortController();
    const cache = new KojoCache(index(), "root", { readTextAsync: async () => source });
    const yieldControl = vi.fn(async () => {
      expect(cache.cacheSize()).toBe(0);
      controller.abort();
    });
    await cache.prepareInteractiveKojo(state(), target, { signal: controller.signal, yieldControl });
    expect(yieldControl).toHaveBeenCalledTimes(1);
    expect(cache.cacheSize()).toBe(0);
  });

  it("does not start later batches after an index replacement", async () => {
    const readTextAsync = vi.fn(async () => source);
    const cache = new KojoCache(index(), "root", { readTextAsync });
    const warming = cache.preloadSources(Array.from({ length: 64 }, (_, i) => "old" + i + ".ERB"));
    const started = readTextAsync.mock.calls.length;
    cache.replaceIndex(index());
    await warming;
    expect(readTextAsync).toHaveBeenCalledTimes(started);
    expect(cache.sourceCacheSize()).toBe(0);
  });

  it("does not let an old in-flight preload repopulate a cleared cache", async () => {
    let release!: (text: string) => void;
    const readTextAsync = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }))
      .mockResolvedValueOnce(source.replace("已准备的台词", "新台词"));
    const cache = new KojoCache(index(), "root", { readTextAsync });
    const preparation = cache.prepareInteractiveKojo(state(), target, immediate);
    cache.clearCache();
    release(source);
    await preparation;
    expect(cache.sourceCacheSize()).toBe(0);
    expect(cache.cacheSize()).toBe(0);
    await cache.prepareInteractiveKojo(state(), target, immediate);
    expect(cache.collectDetailed(1, 300, state(), createRng(0)).lines[0]!.text).toBe("新台词");
    expect(readTextAsync).toHaveBeenCalledTimes(2);
  });

  it("reprepares a route whose indexed fingerprint changed", async () => {
    const active = variant();
    let text = source;
    const readTextAsync = vi.fn(async (file: string) => file === "eviction.ERB" ? "x".repeat(300) : text);
    const cache = new KojoCache(index({ 1: [active] }), "root", { readTextAsync, maxSourceCacheChars: 100 });
    await cache.prepareInteractiveKojo(state(), target, immediate);
    await cache.preloadSources(["eviction.ERB"]);
    active.commands["COM:300"]!.contentFingerprint = "v2";
    text = source.replace("已准备的台词", "更新台词");
    await cache.prepareInteractiveKojo(state(), target, immediate);
    expect(cache.collectDetailed(1, 300, state(), createRng(0)).lines[0]!.text).toBe("更新台词");
    expect(readTextAsync.mock.calls.filter(([file]) => file === "command.ERB")).toHaveLength(2);
  });

  it("drops unused prepared nodes from the old room but retains nodes actually served", async () => {
    const cache = new KojoCache(index({ 1: [variant()], 2: [variant("", "two.ERB")] }), "root", {
      readTextAsync: async () => source,
    });
    await cache.prepareInteractiveKojo(state(), target, immediate);
    expect(cache.cacheSize()).toBe(1);
    await cache.prepareInteractiveKojo(state(), [{ charaNum: 2, commandNos: [300] }], immediate);
    expect(cache.cacheSize()).toBe(1);
    cache.collectDetailed(2, 300, state(), createRng(0));
    await cache.prepareInteractiveKojo(state(), target, immediate);
    expect(cache.cacheSize()).toBe(2);
  });
});
