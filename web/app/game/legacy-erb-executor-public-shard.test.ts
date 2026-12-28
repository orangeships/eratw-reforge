import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BrowserKojoVmLoader } from "./legacy-erb-executor-loader";
import { enableKojoVmCommandOptIn, enableKojoVmCounterOptIn, enableKojoVmEncounterOptIn, enableKojoVmEventOptIn, enableK59KojoVmCommandOptIn, enableKojoVmSpEventOptIn } from "./legacy-erb-executor-opt-in-router";
import { createKojoVmCommandDialogueRouter, resolveKojoVmDispatcherCounter, resolveKojoVmDispatcherEncounter, resolveKojoVmDispatcherEvent, resolveKojoVmDispatcherSpEvent } from "../../../modernization/runtime/kojo-vm/command-router.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";

const publicDir = resolve(process.cwd(), "../modernization/out/kojo-vm");
const K30_COUNTER_ACTIONS = [3, 12, 13, 15, 16, 20, 21, 23, 24, 25, 27, 41, 43, 44, 50, 85, 87];
const K42_COUNTER_ACTIONS = [1, 2, 3, 4, 11, 12, 13, 16, 20, 24];
const K42_EVENT_ARMS = [4, 6, 9];
const K59_EVENT_ARMS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25];

async function publicFetch(input: RequestInfo | URL): Promise<Response> {
  const file = new URL(String(input), "http://localhost").pathname.split("/").at(-1);
  if (!file) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(resolve(publicDir, file), "utf-8"));
  } catch {
    return new Response(null, { status: 404 });
  }
}

function state(): GameState {
  return {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 59: { charaNum: 59, location: "神社", state: emptyCharaSlotState() } },
    // FLAG:口上文本設定 (7) must be enabled just as it is in a live game;
    // otherwise the original dispatcher correctly gates personal text.
    flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function k30State(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 30: { charaNum: 30, location: "神社", state: emptyCharaSlotState() } },
    flagStore: { 7: 1 }, tflagStore: {}, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function eventState(): GameState {
  const next = state();
  next.master.callName = "Master";
  next.charas[59]!.callName = "Target";
  return next;
}

function k30CounterState(action: number): GameState {
  const next = k30State();
  if (action === 50) {
    next.turnContext = {
      tflags: {}, result: [], locals: [],
      frame: {
        actor: 0, target: 30, participants: [0, 30], commandNo: 0,
        sourceByChara: {}, nowExByChara: { 0: { 11: 1 } },
        args: [], results: [], roleAliases: {},
        doubleMessageBlockedByChara: {},
      },
    };
  }
  return next;
}

function k42State(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "你", location: "神社", state: emptyCharaSlotState() },
    charas: { 42: { charaNum: 42, callName: "果", location: "神社", state: emptyCharaSlotState() } },
    flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function k31State(): GameState {
  const sanae = emptyCharaSlotState();
  // CHAPTER_今何章？_K31 counts non--1 scenario slots. This is the ordinary
  // chapter-one route, whose generic dialogue reaches a root-level GOTO label.
  sanae.CFLAG[3101] = 0;
  sanae.CFLAG[3102] = -1;
  sanae.CFLAG[3103] = -1;
  sanae.CFLAG[3104] = -1;
  sanae.CFLAG[3105] = -1;
  sanae.CFLAG[3106] = -1;
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 31: { charaNum: 31, location: "神社", state: sanae } },
    flagStore: { 7: 1 }, tflagStore: { 193: 0 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const rng = { next: () => 0, int: () => 1, pick: <T>(values: readonly T[]) => values[0]! };
const legacy: DialogueRouter = {
  collect: () => [{ text: "legacy output", form: "PRINTFORMW", line: 1 }],
  collectDetailed: () => ({ status: "resolved", lines: [{ text: "legacy output", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
  resolveEncounterKojo: () => [],
  resolveCounterKojo: () => [],
};

describe("published K59 KojoVM shard", () => {
  it("loads the generated public shard and routes K59 COMMAND through the original dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(59);
    expect(loaded.status).toBe("resolved");
    if (loaded.status !== "resolved") return;

    const router = await enableK59KojoVmCommandOptIn(legacy, {
      loadProgram: async () => loaded,
    } as never);
    const result = router.collectDetailed?.(59, 300, state(), rng);
    expect(result?.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「读了叫做『北斗神拳』的书哦」" })]),
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300] })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
  });

  it("loads the generated K30 shard and keeps its CSTR-memory route out of legacy output", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(30);
    expect(loaded.status).toBe("resolved");
    if (loaded.status !== "resolved") return;

    const router = await enableKojoVmCommandOptIn(legacy, [30], {
      loadProgram: async (charaNum: number) => charaNum === 30 ? loaded : { status: "not-authored", reason: "not bundled" },
    } as never);
    const result = router.collectDetailed?.(30, 300, k30State(), { ...rng, int: () => 0 });
    expect(result?.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMDL", text: "────────────────────────" })]),
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "SETCOLOR", stringArgs: ["0x337D5C"] })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
  });

  it("loads the generated K42 shard through the dispatcher without executing legacy image helpers", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    expect(loaded.status).toBe("resolved");
    if (loaded.status !== "resolved") return;

    const router = await enableKojoVmCommandOptIn(legacy, [42], {
      loadProgram: async (charaNum: number) => charaNum === 42 ? loaded : { status: "not-authored", reason: "not bundled" },
    } as never);
    const result = router.collectDetailed?.(42, 300, k42State(), { ...rng, int: () => 0 });
    expect(result?.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({
        form: "PRINTFORML",
        text: "\u300c\u53d8\u5f97\u6709\u6625\u5929\u7684\u611f\u89c9\u4e86\u5462\u3002\u5728\u6a31\u82b1\u98d8\u843d\u7684\u65f6\u5019\u3001\u5403\u56e2\u5b50\u4e5f\u5f88\u68d2\u54df\u2014\u300d",
      })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "set", value: 1 })]),
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300] })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
  });

  it("loads generated K26 and K98 COMMAND shards through the original dispatcher", async () => {
    const routes = [
      [26, "紫", "春天是午睡的季节"],
      [98, "依姫", "你是因为姐姐大人的好意才被允许在月球停留的"],
    ] as const;
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    for (const [charaNum, callName, text] of routes) {
      const loaded = await loader.loadProgram(charaNum);
      expect(loaded).toMatchObject({ status: "resolved", commandNos: [300] });
      if (loaded.status !== "resolved") continue;
      const router = await enableKojoVmCommandOptIn(legacy, [charaNum], {
        loadProgram: async (candidate: number) => candidate === charaNum ? loaded : { status: "not-authored", reason: "not bundled" },
      } as never);
      const s: GameState = {
        time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
        master: { charaNum: 0, callName: "主人", location: "神社:鳥居", state: emptyCharaSlotState() },
        charas: {
          [charaNum]: {
            charaNum, callName, location: "神社:鳥居",
            state: { ...emptyCharaSlotState(), CFLAG: charaNum === 98 ? { 998: 1 } : {} },
          },
        },
        flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
      };
      const result = router.collectDetailed?.(charaNum, 300, s, { ...rng, int: () => 0 });
      expect(result).toMatchObject({
        status: "resolved", diagnostics: [],
        lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(text) })]),
      });
      expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
    }
  });

  it("loads the generated K17 relation-helper route without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(17);
    expect(loaded).toMatchObject({ status: "resolved", commandNos: [300] });
    if (loaded.status !== "resolved") return;
    const router = await enableKojoVmCommandOptIn(legacy, [17], {
      loadProgram: async () => loaded,
    } as never);
    const s: GameState = {
      time: { tickValue: 480, dayIndex: 1, hourOfDay: 8, season: 1, date: 1 },
      master: { charaNum: 0, callName: "主人", location: "神社:鳥居", state: emptyCharaSlotState() },
      charas: { 17: { charaNum: 17, callName: "爱丽丝", location: "神社:鳥居", state: { ...emptyCharaSlotState(), CFLAG: { 325: 5 } } } },
      flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const result = router.collectDetailed?.(17, 300, s, { ...rng, int: () => 0 });
    expect(result).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「对不起、我还要稍微收拾一下家务……」" })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
  });

  it("keeps K28's generated empty authored template out of legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(28);
    expect(loaded).toMatchObject({ status: "resolved", commandNos: [300] });
    if (loaded.status !== "resolved") return;
    const router = await enableKojoVmCommandOptIn(legacy, [28], {
      loadProgram: async () => loaded,
    } as never);
    const s: GameState = {
      time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
      master: { charaNum: 0, callName: "主人", location: "神社:鳥居", state: emptyCharaSlotState() },
      charas: { 28: { charaNum: 28, callName: "米斯蒂娅", location: "神社:鳥居", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const result = router.collectDetailed?.(28, 300, s, { ...rng, int: () => 0 });
    expect(result).toMatchObject({ status: "resolved", lines: [], effects: [], diagnostics: [] });
    expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
  });

  it("runs K31's chapter-one generic dialogue through an authored GOTO label", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(31);
    expect(loaded.status).toBe("resolved");
    if (loaded.status !== "resolved") return;

    const router = await enableKojoVmCommandOptIn(legacy, [31], {
      loadProgram: async (charaNum: number) => charaNum === 31 ? loaded : { status: "not-authored", reason: "not bundled" },
    } as never);
    const result = router.collectDetailed?.(31, 300, k31State(), { ...rng, int: () => 0 });
    expect(result?.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMW" })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy output")).toBe(false);
  });

  it("loads K59's published EVENT arms through the original dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(59);
    expect(loaded).toMatchObject({ status: "resolved", eventArms: K59_EVENT_ARMS });
    if (loaded.status !== "resolved") return;

    const results = [1, 4, 10, 21, 2, 3, 5, 9, 12].map((arm) => resolveKojoVmDispatcherEvent(loaded.program, 59, arm, eventState(), rng, arm === 3 ? [3] : arm === 5 ? [54] : arm === 9 ? [0, 1] : arm === 12 ? [0, 2] : [1]));
    for (const result of results) expect(result).toMatchObject({ status: "resolved", diagnostics: [] });
    expect(results[0]).toMatchObject({
      lines: expect.arrayContaining([expect.objectContaining({ text: "「啊、初次见面、呢" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "add", value: 1 })]),
    });
    expect(results[1]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ text: "「你好。能聊几句吗？」" })]) });
    expect(results[2]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ text: "「诶嘿嘿……」" })]) });
    expect(results[3]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ text: "（啊啊、原来如此）" })]) });
    expect(results[4]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORML" })]) });
    expect(results[5]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTL" })]) });
    expect(results[6]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMW" })]) });
    expect(results[7]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMW" })]) });
    expect(results[8]).toMatchObject({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORML" })]) });
    for (const arm of [6, 7, 8, 11, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25]) {
      expect(resolveKojoVmDispatcherEvent(loaded.program, 59, arm, eventState(), rng, [1, 1]))
        .toMatchObject({ status: "resolved", diagnostics: [] });
    }
  });

  it("loads K42's published EVENT arms through the original dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    expect(loaded).toMatchObject({ status: "resolved", eventArms: K42_EVENT_ARMS });
    if (loaded.status !== "resolved") return;

    const observed = resolveKojoVmDispatcherEvent(loaded.program, 42, 6, k42State(), rng, [0, 1]);
    const confiscation = resolveKojoVmDispatcherEvent(loaded.program, 42, 9, k42State(), rng, [0, 1]);
    expect(observed).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「…………你们到底在干什么啊」" })]),
    });
    expect(confiscation).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("把内衣当手帕") })]),
    });
    const greeting = resolveKojoVmDispatcherEvent(loaded.program, 42, 4, k42State(), rng, [3, 0]);
    expect(greeting).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「真是忙碌的女孩子呢」" })]),
    });
  });

  it("loads K59's published ENCOUNTER through the original dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(59);
    expect(loaded).toMatchObject({ status: "resolved", encounter: true });
    if (loaded.status !== "resolved") return;

    const result = resolveKojoVmDispatcherEncounter(loaded.program, 59, state(), rng);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「啊、初次见面、呢" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "add", value: 1 })]),
    });
  });

  it("resumes K42's published ENCOUNTER through CHARA_TEXT and preserves the confirmation pause", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    expect(loaded.status).toBe("resolved");
    if (loaded.status !== "resolved") return;

    const router = createKojoVmCommandDialogueRouter(loaded.program);
    const result = router.resolveEncounterKojoContinuation?.(42, k42State(), { ...rng, int: () => 0 });
    expect(result).toBeDefined();
    expect(result).toMatchObject({
      resolution: { status: "resolved", diagnostics: [] },
      pending: { values: ["你"] },
    });
    if (!result?.continuationId || result.pending?.values?.[0] === undefined) return;
    const resumed = router.resumeContinuation?.(result.continuationId, result.pending.values[0]);
    expect(resumed).toMatchObject({
      resolution: {
        status: "resolved",
        lines: expect.arrayContaining([expect.objectContaining({ text: "「你…呐」", form: "PRINTFORML" })]),
        diagnostics: [],
      },
      pending: {
        options: [{ label: "[0] 是" }, { label: "[1] 否" }],
        values: [0, 1],
      },
    });
    expect(resumed?.continuationId).toBeDefined();
    const confirmed = router.resumeContinuation?.(resumed!.continuationId!, 0);
    expect(confirmed).toMatchObject({
      resolution: {
        status: "resolved",
        diagnostics: [],
        effects: expect.arrayContaining([expect.objectContaining({ kind: "display-name", value: "你" })]),
      },
      pending: null,
    });
  });

  it("loads K30's published SP_EVENT subid through the original dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(30);
    expect(loaded).toMatchObject({ status: "resolved", spEventSubids: [1] });
    if (loaded.status !== "resolved") return;

    const result = resolveKojoVmDispatcherSpEvent(loaded.program, 30, 1, k30State(), { ...rng, int: () => 0 }, [0]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「请收下吧」" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "set-bit", value: 6 })]),
    });
  });

  it("loads K30's published COUNTER action through the dedicated dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(30);
    expect(loaded).toMatchObject({ status: "resolved", counterActions: K30_COUNTER_ACTIONS });
    if (loaded.status !== "resolved") return;

    const results = K30_COUNTER_ACTIONS.map((action) =>
      resolveKojoVmDispatcherCounter(loaded.program, 30, action, k30CounterState(action), { ...rng, int: () => 0 }),
    );
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({
        status: "resolved",
        lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("\u5728\u8003\u8651\u8bf4\u6559\u7684\u5185\u5bb9") })]),
      }),
    ]));
    for (const result of results) {
      expect(result).toMatchObject({
        status: "resolved",
        diagnostics: [],
        lines: expect.arrayContaining([expect.objectContaining({ text: expect.any(String) })]),
      });
    }
  });

  it("loads K42's published audited COUNTER actions through the dedicated dispatcher", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    expect(loaded).toMatchObject({ status: "resolved", counterActions: K42_COUNTER_ACTIONS });
    if (loaded.status !== "resolved") return;

    const results = K42_COUNTER_ACTIONS.map((action) =>
      resolveKojoVmDispatcherCounter(loaded.program, 42, action, k42State(), { ...rng, int: () => 0 }),
    );
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORML", text: expect.stringContaining("\u771f\u30fc\u6076\u5fc3") })]) }),
    ]));
    for (const result of results) expect(result).toMatchObject({ status: "resolved", diagnostics: [] });
  });

  it("overlays only K59's audited EVENT arms without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(59);
    if (loaded.status !== "resolved") throw new Error("missing K59 public VM shard");
    const eventLegacy: DialogueRouter = {
      ...legacy,
      resolveEventKojo: () => [{ text: "legacy event", form: "PRINTFORMW", line: 1 }],
      resolveEventKojoDetailed: () => ({ status: "resolved", lines: [{ text: "legacy event", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
    };
    const router = await enableKojoVmEventOptIn(eventLegacy, new Map([[59, K59_EVENT_ARMS]]), {
      loadProgram: async () => loaded,
    });
    const result = router.resolveEventKojoDetailed?.(59, 4, state(), rng, [1]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「你好。能聊几句吗？」" })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy event")).toBe(false);
    expect(router.resolveEventKojo(59, 6, state(), rng, [1, 1])).toEqual([]);
  });

  it("overlays only K42's audited EVENT arm without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    if (loaded.status !== "resolved") throw new Error("missing K42 public VM shard");
    const eventLegacy: DialogueRouter = {
      ...legacy,
      resolveEventKojo: () => [{ text: "legacy event", form: "PRINTFORMW", line: 1 }],
      resolveEventKojoDetailed: () => ({ status: "resolved", lines: [{ text: "legacy event", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
    };
    const router = await enableKojoVmEventOptIn(eventLegacy, new Map([[42, K42_EVENT_ARMS]]), {
      loadProgram: async () => loaded,
    });
    const result = router.resolveEventKojoDetailed?.(42, 6, k42State(), rng, [0, 1]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「…………你们到底在干什么啊」" })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy event")).toBe(false);
    expect(router.resolveEventKojo(42, 5, k42State(), rng, [1]).map((line) => line.text)).toEqual(["legacy event"]);
  });

  it("overlays only K30's audited SP_EVENT subid without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(30);
    if (loaded.status !== "resolved") throw new Error("missing K30 public VM shard");
    const spEventLegacy: DialogueRouter = {
      ...legacy,
      resolveSpEventKojo: () => [{ text: "legacy sp event", form: "PRINTFORMW", line: 1 }],
      resolveSpEventKojoDetailed: () => ({ status: "resolved", lines: [{ text: "legacy sp event", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
    };
    const router = await enableKojoVmSpEventOptIn(spEventLegacy, new Map([[30, [1]]]), {
      loadProgram: async () => loaded,
    });
    const result = router.resolveSpEventKojoDetailed?.(30, 1, k30State(), { ...rng, int: () => 0 }, [0]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「请收下吧」" })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy sp event")).toBe(false);
    expect(router.resolveSpEventKojo(30, 2, k30State(), { ...rng, int: () => 0 }, [0]).map((line) => line.text)).toEqual(["legacy sp event"]);
  });

  it("overlays only K59's audited ENCOUNTER without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(59);
    if (loaded.status !== "resolved") throw new Error("missing K59 public VM shard");
    const encounterLegacy: DialogueRouter = {
      ...legacy,
      resolveEncounterKojo: () => [{ text: "legacy encounter", form: "PRINTFORMW", line: 1 }],
      resolveEncounterKojoDetailed: () => ({ status: "resolved", lines: [{ text: "legacy encounter", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
    };
    const router = await enableKojoVmEncounterOptIn(encounterLegacy, [59], {
      loadProgram: async () => loaded,
    });
    const result = router.resolveEncounterKojoDetailed?.(59, state(), rng);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「啊、初次见面、呢" })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy encounter")).toBe(false);
    expect(router.resolveEncounterKojo?.(30, state(), rng).map((line) => line.text)).toEqual(["legacy encounter"]);
  });

  it("overlays only K30's audited COUNTER action without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(30);
    if (loaded.status !== "resolved") throw new Error("missing K30 public VM shard");
    const counterLegacy: DialogueRouter = {
      ...legacy,
      resolveCounterKojo: () => [{ text: "legacy counter", form: "PRINTFORMW", line: 1 }],
      resolveCounterKojoDetailed: () => ({ status: "resolved", lines: [{ text: "legacy counter", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
    };
    const router = await enableKojoVmCounterOptIn(counterLegacy, new Map([[30, K30_COUNTER_ACTIONS]]), {
      loadProgram: async () => loaded,
    });
    const result = router.resolveCounterKojoDetailed?.(30, 3, k30State(), { ...rng, int: () => 0 });
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("\u5728\u8003\u8651\u8bf4\u6559\u7684\u5185\u5bb9") })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy counter")).toBe(false);
    expect(router.resolveCounterKojo?.(30, 4, k30State(), { ...rng, int: () => 0 }).map((line) => line.text)).toEqual(["legacy counter"]);
  });

  it("overlays only K42's audited COUNTER actions without legacy fallback", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    if (loaded.status !== "resolved") throw new Error("missing K42 public VM shard");
    const counterLegacy: DialogueRouter = {
      ...legacy,
      resolveCounterKojo: () => [{ text: "legacy counter", form: "PRINTFORMW", line: 1 }],
      resolveCounterKojoDetailed: () => ({ status: "resolved", lines: [{ text: "legacy counter", form: "PRINTFORMW", line: 1 }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
    };
    const router = await enableKojoVmCounterOptIn(counterLegacy, new Map([[42, K42_COUNTER_ACTIONS]]), {
      loadProgram: async () => loaded,
    });
    const result = router.resolveCounterKojoDetailed?.(42, 11, k42State(), { ...rng, int: () => 0 });
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("有什么") })]),
    });
    expect(result?.lines.some((line) => line.text === "legacy counter")).toBe(false);
    expect(router.resolveCounterKojo?.(42, 10, k42State(), { ...rng, int: () => 0 }).map((line) => line.text)).toEqual(["legacy counter"]);
  });
});
