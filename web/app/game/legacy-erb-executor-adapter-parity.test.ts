import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BrowserKojoVmLoader } from "./legacy-erb-executor-loader";
import { enableKojoVmCommandOptIn, enableKojoVmCounterOptIn, enableKojoVmEncounterOptIn, enableKojoVmEventOptIn, enableK59KojoVmCommandOptIn, enableKojoVmSpEventOptIn } from "./legacy-erb-executor-opt-in-router";
import { createBrowserKojoRouter } from "./kojo-router";
import { createTauriKojoCacheRouter } from "./tauri-kojo-cache";
import { KojoCache } from "../../../modernization/runtime/kojo/kojo-cache.js";
import { readNodeKojoTextSync } from "../../../modernization/runtime/kojo/node-index.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/index.js";
import type { DialogueRouter, KojoCommandIndex, KojoResolution } from "../../../modernization/runtime/kojo/types.js";
import type { BrowserKojoBundle } from "./kojo-router.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";

const publicDir = resolve(process.cwd(), "../modernization/out/kojo-vm");
const gameDir = resolve(process.cwd(), "app", "game");
const projectRoot = resolve(process.cwd(), "..", "eratw-sub-modding-main");
const kojoRoot = resolve(projectRoot, "ERB", "口上・メッセージ関連");
const emptyIndex: KojoCommandIndex = {
  generatedAt: "test",
  projectRoot: "test",
  charaNums: [],
  variants: {},
  eventMessages: {},
};
const rng = { next: () => 0, int: () => 1, pick: <T>(values: readonly T[]) => values[0]! };

async function publicFetch(input: RequestInfo | URL): Promise<Response> {
  const file = new URL(String(input), "http://localhost").pathname.split("/").at(-1);
  if (!file) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(resolve(publicDir, file), "utf-8"));
  } catch {
    return new Response(null, { status: 404 });
  }
}

let staticRoutersPromise: Promise<readonly DialogueRouter[]> | undefined;

async function loadStaticRouters(): Promise<readonly DialogueRouter[]> {
  staticRoutersPromise ??= (async () => {
    const [bundle, index, charas] = await Promise.all([
      readFile(resolve(gameDir, "kojo.bundle.json"), "utf8").then((text) => JSON.parse(text) as BrowserKojoBundle),
      readFile(resolve(gameDir, "kojo-index.json"), "utf8").then((text) => JSON.parse(text) as KojoCommandIndex),
      readFile(resolve(gameDir, "charas.bundle.json"), "utf8").then((text) => JSON.parse(text) as Record<string, { callName?: string; name?: string }>),
    ]);
    const callNames = Object.fromEntries(Object.entries(charas).map(([id, chara]) => [
      Number(id),
      chara.callName ?? chara.name ?? `chara-${id}`,
    ]));
    const browser = createBrowserKojoRouter(bundle);
    const cache = new KojoCache(index, projectRoot, {
      nameResolver: (charaNum) => callNames[charaNum],
      readText: readNodeKojoTextSync,
    });
    const tauri = await createTauriKojoCacheRouter(
      { kojoRoot, callNames },
      {
        loadIndex: async () => index,
        readText: (filePath) => readNodeKojoTextSync(filePath, projectRoot),
      },
    );
    return [browser, cache, tauri] as const;
  })();
  return staticRoutersPromise;
}

async function loadFullVmOracle(): Promise<DialogueRouter> {
  const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
  let router = createBrowserKojoRouter({ byChara: {} });
  router = await enableKojoVmCommandOptIn(router, [17, 26, 28, 30, 31, 42, 59, 98], loader);
  router = await enableKojoVmEventOptIn(router, new Map([
    [42, [4, 6, 9]],
    [59, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]],
  ]), loader);
  router = await enableKojoVmSpEventOptIn(router, new Map([[30, [1]]]), loader);
  router = await enableKojoVmEncounterOptIn(router, [42, 59], loader);
  router = await enableKojoVmCounterOptIn(router, new Map([
    [30, [3, 12, 13, 15, 16, 20, 21, 23, 24, 25, 27, 41, 43, 44, 50, 85, 87]],
    [42, [1, 2, 3, 4, 11, 12, 13, 16, 20, 24]],
  ]), loader);
  return router;
}

function semanticResolution(result: KojoResolution): unknown {
  return {
    status: result.status,
    hasLines: result.lines.length > 0,
    effects: result.effects,
    hostEvents: (result.hostEvents ?? []).filter((event) => event.kind !== "reset-color"),
    unsupportedPredicates: result.status === "unsupported" ? [] : result.unsupportedPredicates,
    unsupportedEffects: result.status === "unsupported" ? [] : result.unsupportedEffects,
  };
}

function state(kojoEnabled = true): GameState {
  return {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 59: { charaNum: 59, location: "神社", state: emptyCharaSlotState() } },
    flagStore: kojoEnabled ? { 7: 1 } : {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function detailed(router: DialogueRouter, s: GameState, commandId = 300): KojoResolution {
  return router.collectDetailed?.(59, commandId, s, rng) ?? {
    status: "not-authored",
    lines: router.collect(59, commandId, s, rng),
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  };
}

function detailedEvent(router: DialogueRouter, s: GameState, arm: number, args = arm === 3 ? [3] : arm === 5 ? [54] : arm === 9 ? [0, 1] : arm === 12 ? [0, 2] : [1]): KojoResolution {
  return router.resolveEventKojoDetailed?.(59, arm, s, rng, args) ?? {
    status: "not-authored",
    lines: router.resolveEventKojo(59, arm, s, rng, args),
    effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedEncounter(router: DialogueRouter, s: GameState, charaNum = 59): KojoResolution {
  return router.resolveEncounterKojoDetailed?.(charaNum, s, rng) ?? {
    status: "not-authored",
    lines: router.resolveEncounterKojo?.(charaNum, s, rng) ?? [],
    effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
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

function detailedK30(router: DialogueRouter, s: GameState): KojoResolution {
  return router.collectDetailed?.(30, 300, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.collect(30, 300, s, { ...rng, int: () => 0 }), effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedK30SpEvent(router: DialogueRouter, s: GameState): KojoResolution {
  return router.resolveSpEventKojoDetailed?.(30, 1, s, { ...rng, int: () => 0 }, [0]) ?? {
    status: "not-authored",
    lines: router.resolveSpEventKojo(30, 1, s, { ...rng, int: () => 0 }, [0]),
    effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedK30Counter(router: DialogueRouter, s: GameState): KojoResolution {
  return router.resolveCounterKojoDetailed?.(30, 3, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.resolveCounterKojo?.(30, 3, s, { ...rng, int: () => 0 }) ?? [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function k30Counter50State(): GameState {
  const next = k30State();
  next.turnContext = {
    tflags: {}, result: [], locals: [],
    frame: {
      actor: 0, target: 30, participants: [0, 30], commandNo: 0,
      sourceByChara: {}, nowExByChara: { 0: { 11: 1 } },
      args: [], results: [], roleAliases: {},
      doubleMessageBlockedByChara: {},
    },
  };
  return next;
}

function detailedK30Counter50(router: DialogueRouter, s: GameState): KojoResolution {
  return router.resolveCounterKojoDetailed?.(30, 50, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.resolveCounterKojo?.(30, 50, s, { ...rng, int: () => 0 }) ?? [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedK30Counter44(router: DialogueRouter, s: GameState): KojoResolution {
  return router.resolveCounterKojoDetailed?.(30, 44, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.resolveCounterKojo?.(30, 44, s, { ...rng, int: () => 0 }) ?? [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedK30Counter87(router: DialogueRouter, s: GameState): KojoResolution {
  return router.resolveCounterKojoDetailed?.(30, 87, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.resolveCounterKojo?.(30, 87, s, { ...rng, int: () => 0 }) ?? [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function k42State(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "你", location: "神社", state: emptyCharaSlotState() },
    charas: { 42: { charaNum: 42, callName: "果", location: "神社", state: emptyCharaSlotState() } },
    flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function detailedK42(router: DialogueRouter, s: GameState): KojoResolution {
  return router.collectDetailed?.(42, 300, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.collect(42, 300, s, { ...rng, int: () => 0 }), effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedK42Counter(router: DialogueRouter, s: GameState, action = 1): KojoResolution {
  return router.resolveCounterKojoDetailed?.(42, action, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.resolveCounterKojo?.(42, action, s, { ...rng, int: () => 0 }) ?? [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function detailedK42Event(router: DialogueRouter, s: GameState, arm = 6): KojoResolution {
  return router.resolveEventKojoDetailed?.(42, arm, s, { ...rng, int: () => 0 }, [0, 1]) ?? {
    status: "not-authored", lines: router.resolveEventKojo(42, arm, s, { ...rng, int: () => 0 }, [0, 1]), effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function k31State(): GameState {
  const sanae = emptyCharaSlotState();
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

function detailedK31(router: DialogueRouter, s: GameState): KojoResolution {
  return router.collectDetailed?.(31, 300, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.collect(31, 300, s, { ...rng, int: () => 0 }), effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function k17State(): GameState {
  return {
    // Day one avoids K17's special day-zero TRAIN_MESSAGE prelude.
    time: { tickValue: 480, dayIndex: 1, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "主人", location: "神社:鳥居", state: emptyCharaSlotState() },
    charas: {
      17: {
        charaNum: 17,
        callName: "爱丽丝",
        location: "神社:鳥居",
        state: { ...emptyCharaSlotState(), CFLAG: { 325: 5 } },
      },
    },
    flagStore: { 7: 1 }, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function detailedK17(router: DialogueRouter, s: GameState): KojoResolution {
  return router.collectDetailed?.(17, 300, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.collect(17, 300, s, { ...rng, int: () => 0 }), effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

function crossAuthorState(charaNum: 26 | 28 | 98, callName: string): GameState {
  return {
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
}

function detailedCrossAuthor(router: DialogueRouter, charaNum: 26 | 28 | 98, s: GameState): KojoResolution {
  return router.collectDetailed?.(charaNum, 300, s, { ...rng, int: () => 0 }) ?? {
    status: "not-authored", lines: router.collect(charaNum, 300, s, { ...rng, int: () => 0 }), effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

describe("retired K59 executor adapter compatibility", () => {
  it("gives Browser, KojoCache, and Tauri cache the same dispatcher resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableK59KojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), loader),
      enableK59KojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableK59KojoVmCommandOptIn(base, loader)),
    ]);

    const resolved = [browser, cache, tauri].map((router) => detailed(router, state()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「读了叫做『北斗神拳』的书哦」" })]),
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300] })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);

    for (const router of [browser, cache, tauri]) {
      expect(detailed(router, state(false))).toMatchObject({ status: "gated", lines: [] });
    }
  });

  it("gives Browser, KojoCache, and Tauri cache the same K30 CSTR-memory resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), [30], loader),
      enableKojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [30], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCommandOptIn(base, [30], loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK30(router, k30State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMDL", text: "────────────────────────" })]),
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "SETCOLOR", stringArgs: ["0x337D5C"] })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K26/K98 dispatcher resolutions", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), [26, 98], loader),
      enableKojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [26, 98], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCommandOptIn(base, [26, 98], loader)),
    ]);
    for (const [charaNum, callName, text] of [
      [26, "紫", "春天是午睡的季节"],
      [98, "依姫", "你是因为姐姐大人的好意才被允许在月球停留的"],
    ] as const) {
      const resolved = [browser, cache, tauri].map((router) => detailedCrossAuthor(router, charaNum, crossAuthorState(charaNum, callName)));
      expect(resolved[0]).toMatchObject({
        status: "resolved", diagnostics: [],
        lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(text) })]),
      });
      expect(resolved[1]).toEqual(resolved[0]);
      expect(resolved[2]).toEqual(resolved[0]);
    }
  });

  it("gives Browser, KojoCache, and Tauri cache the same K17 relation-helper resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), [17], loader),
      enableKojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [17], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCommandOptIn(base, [17], loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK17(router, k17State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「对不起、我还要稍微收拾一下家务……」" })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("keeps Browser, KojoCache, and Tauri cache aligned on K28's empty authored template", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), [28], loader),
      enableKojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [28], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCommandOptIn(base, [28], loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedCrossAuthor(router, 28, crossAuthorState(28, "米斯蒂娅")));
    expect(resolved[0]).toMatchObject({ status: "resolved", lines: [], effects: [], diagnostics: [] });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K59 EVENT resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const eventArms = new Map([[59, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmEventOptIn(createBrowserKojoRouter({ byChara: {} }), eventArms, loader),
      enableKojoVmEventOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), eventArms, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmEventOptIn(base, eventArms, loader)),
    ]);
    for (const [arm, text] of [[1, "「啊、初次见面、呢"], [4, "「你好。能聊几句吗？」"], [10, "「诶嘿嘿……」"], [21, "（啊啊、原来如此）"]] as const) {
      const resolved = [browser, cache, tauri].map((router) => detailedEvent(router, state(), arm));
      expect(resolved[0]).toMatchObject({
        status: "resolved",
        lines: expect.arrayContaining([expect.objectContaining({ text })]),
      });
      expect(resolved[1]).toEqual(resolved[0]);
      expect(resolved[2]).toEqual(resolved[0]);
    }
    const morning = [browser, cache, tauri].map((router) => detailedEvent(router, state(), 2));
    expect(morning[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORML" })]),
    });
    expect(morning[1]).toEqual(morning[0]);
    expect(morning[2]).toEqual(morning[0]);
    const sleeping = [browser, cache, tauri].map((router) => detailedEvent(router, state(), 3));
    expect(sleeping[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTL" })]),
    });
    expect(sleeping[1]).toEqual(sleeping[0]);
    expect(sleeping[2]).toEqual(sleeping[0]);
    const intervention = [browser, cache, tauri].map((router) => detailedEvent(router, state(), 5));
    expect(intervention[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMW" })]),
    });
    expect(intervention[1]).toEqual(intervention[0]);
    expect(intervention[2]).toEqual(intervention[0]);
    const recoveryState = state();
    recoveryState.master.callName = "Master";
    recoveryState.charas[59]!.callName = "Target";
    const recovery = [browser, cache, tauri].map((router) => detailedEvent(router, recoveryState, 9));
    expect(recovery[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMW" })]),
    });
    expect(recovery[1]).toEqual(recovery[0]);
    expect(recovery[2]).toEqual(recovery[0]);
    const sleepingInvite = [browser, cache, tauri].map((router) => detailedEvent(router, state(), 12));
    expect(sleepingInvite[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORML" })]),
    });
    expect(sleepingInvite[1]).toEqual(sleepingInvite[0]);
    expect(sleepingInvite[2]).toEqual(sleepingInvite[0]);
    const emptyTemplate = [browser, cache, tauri].map((router) => detailedEvent(router, state(), 6, [1, 1]));
    expect(emptyTemplate[0]).toMatchObject({ status: "resolved", lines: [], diagnostics: [] });
    expect(emptyTemplate[1]).toEqual(emptyTemplate[0]);
    expect(emptyTemplate[2]).toEqual(emptyTemplate[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K42 EVENT resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const eventArms = new Map([[42, [4, 6, 9]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmEventOptIn(createBrowserKojoRouter({ byChara: {} }), eventArms, loader),
      enableKojoVmEventOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), eventArms, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmEventOptIn(base, eventArms, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK42Event(router, k42State(), 9));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("把内衣当手帕") })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
    const greeted = [browser, cache, tauri].map((router) => router.resolveEventKojoDetailed!(42, 4, k42State(), rng, [3, 0]));
    expect(greeted[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「真是忙碌的女孩子呢」" })]),
      diagnostics: [],
    });
    expect(greeted[1]).toEqual(greeted[0]);
    expect(greeted[2]).toEqual(greeted[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K59 ENCOUNTER resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmEncounterOptIn(createBrowserKojoRouter({ byChara: {} }), [59], loader),
      enableKojoVmEncounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [59], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmEncounterOptIn(base, [59], loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedEncounter(router, state()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「啊、初次见面、呢" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "add", value: 1 })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("keeps K42 ENCOUNTER CHARA_TEXT continuation behavior identical across adapters", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmEncounterOptIn(createBrowserKojoRouter({ byChara: {} }), [42], loader),
      enableKojoVmEncounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [42], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmEncounterOptIn(base, [42], loader)),
    ]);
    const first = [browser, cache, tauri].map((router) => router.resolveEncounterKojoContinuation!(42, k42State(), rng));
    expect(first[0]).toMatchObject({ pending: { values: ["你"] }, resolution: { diagnostics: [] } });
    expect(first[1]).toEqual(first[0]);
    expect(first[2]).toEqual(first[0]);

    const resumed = first.map((result, index) => {
      const router = [browser, cache, tauri][index]!;
      return router.resumeContinuation!(result.continuationId!, result.pending!.values![0]!);
    });
    expect(resumed[0]).toMatchObject({
      pending: { values: [0, 1] },
      resolution: {
        diagnostics: [],
        lines: expect.arrayContaining([expect.objectContaining({ text: "「你…呐」" })]),
      },
    });
    expect(resumed[1]).toEqual(resumed[0]);
    expect(resumed[2]).toEqual(resumed[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K30 SP_EVENT resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const subids = new Map([[30, [1]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmSpEventOptIn(createBrowserKojoRouter({ byChara: {} }), subids, loader),
      enableKojoVmSpEventOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), subids, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmSpEventOptIn(base, subids, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK30SpEvent(router, k30State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「请收下吧」" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "set-bit", value: 6 })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K30 COUNTER resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const actions = new Map([[30, [3]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCounterOptIn(createBrowserKojoRouter({ byChara: {} }), actions, loader),
      enableKojoVmCounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), actions, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCounterOptIn(base, actions, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK30Counter(router, k30State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("\u5728\u8003\u8651\u8bf4\u6559\u7684\u5185\u5bb9") })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K42 COUNTER resolution without legacy fallback", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const actions = new Map([[42, [1, 2, 3, 4, 11, 12, 13, 16, 20, 24]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCounterOptIn(createBrowserKojoRouter({ byChara: {} }), actions, loader),
      enableKojoVmCounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), actions, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCounterOptIn(base, actions, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK42Counter(router, k42State(), 11));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("\u6709\u4ec0\u4e48") })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K30 NOWEX COUNTER resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const actions = new Map([[30, [50]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCounterOptIn(createBrowserKojoRouter({ byChara: {} }), actions, loader),
      enableKojoVmCounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), actions, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCounterOptIn(base, actions, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK30Counter50(router, k30Counter50State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("将溢出的先走汁") })]),
      diagnostics: [],
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K30 ESTRUS_CYCLE COUNTER resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const actions = new Map([[30, [44]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCounterOptIn(createBrowserKojoRouter({ byChara: {} }), actions, loader),
      enableKojoVmCounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), actions, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCounterOptIn(base, actions, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK30Counter44(router, k30State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「……要尝尝阎魔大人的屁股吗？」" })]),
      diagnostics: [],
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K30 HPH_PRINT COUNTER resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const actions = new Map([[30, [87]]]);
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCounterOptIn(createBrowserKojoRouter({ byChara: {} }), actions, loader),
      enableKojoVmCounterOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), actions, loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCounterOptIn(base, actions, loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK30Counter87(router, k30State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「你要负责，让我满足，好吗……♥」" })]),
      diagnostics: [],
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K42 calendar resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), [42], loader),
      enableKojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [42], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCommandOptIn(base, [42], loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK42(router, k42State()));
    expect(resolved[0]).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({
        text: "\u300c\u53d8\u5f97\u6709\u6625\u5929\u7684\u611f\u89c9\u4e86\u5462\u3002\u5728\u6a31\u82b1\u98d8\u843d\u7684\u65f6\u5019\u3001\u5403\u56e2\u5b50\u4e5f\u5f88\u68d2\u54df\u2014\u300d",
      })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "set", value: 1 })]),
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300] })]),
    });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("gives Browser, KojoCache, and Tauri cache the same K31 chapter-one GOTO resolution", async () => {
    const loader = new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch });
    const [browser, cache, tauri] = await Promise.all([
      enableKojoVmCommandOptIn(createBrowserKojoRouter({ byChara: {} }), [31], loader),
      enableKojoVmCommandOptIn(new KojoCache(emptyIndex, "test", { readText: () => "" }), [31], loader),
      createTauriKojoCacheRouter(
        { kojoRoot: "test", callNames: {} },
        { loadIndex: async () => emptyIndex, readText: () => "" },
      ).then((base) => enableKojoVmCommandOptIn(base, [31], loader)),
    ]);
    const resolved = [browser, cache, tauri].map((router) => detailedK31(router, k31State()));
    expect(resolved[0]).toMatchObject({ status: "resolved", lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORMW" })]) });
    expect(resolved[1]).toEqual(resolved[0]);
    expect(resolved[2]).toEqual(resolved[0]);
  });

  it("keeps every former production opt-in scope closed on the current static routers", async () => {
    const [oracle, staticRouters] = await Promise.all([loadFullVmOracle(), loadStaticRouters()]);
    const k59CommandIds = [
      300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317,
      330, 331, 350, 351, 352, 353, 354, 355, 360, 363, 364, 402, 403, 405, 410, 411, 412, 413,
      414, 415, 416, 417, 421, 431, 440, 441, 442, 603, 604, 605, 610, 613, 614, 615, 617, 618,
      620, 660, 698, 699,
    ] as const;
    const scenarios: Array<{ label: string; requireOutput?: boolean; resolve: (router: DialogueRouter) => KojoResolution }> = [
      { label: "K17 COMMAND 300", requireOutput: true, resolve: (router) => detailedK17(router, k17State()) },
      { label: "K26 COMMAND 300", requireOutput: true, resolve: (router) => detailedCrossAuthor(router, 26, crossAuthorState(26, "Yukari")) },
      { label: "K28 COMMAND 300", resolve: (router) => detailedCrossAuthor(router, 28, crossAuthorState(28, "Ran")) },
      { label: "K30 COMMAND 300", requireOutput: true, resolve: (router) => detailedK30(router, k30State()) },
      { label: "K31 COMMAND 300", resolve: (router) => detailedK31(router, k31State()) },
      { label: "K42 COMMAND 300", requireOutput: true, resolve: (router) => detailedK42(router, k42State()) },
      ...k59CommandIds.map((commandId) => ({
        label: `K59 COMMAND ${commandId}`,
        requireOutput: commandId === 300,
        resolve: (router: DialogueRouter) => detailed(router, state(), commandId),
      })),
      { label: "K98 COMMAND 300", requireOutput: true, resolve: (router) => detailedCrossAuthor(router, 98, crossAuthorState(98, "Yorihime")) },
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].map((arm) => ({
        label: `K59 EVENT ${arm}`,
        requireOutput: [1, 2, 3, 4, 5, 9, 10, 12, 21].includes(arm),
        resolve: (router: DialogueRouter) => {
          const eventState = state();
          if (arm === 9) {
            eventState.master.callName = "Master";
            eventState.charas[59]!.callName = "Target";
          }
          return detailedEvent(router, eventState, arm);
        },
      })),
      ...[4, 6, 9].map((arm) => ({
        label: `K42 EVENT ${arm}`,
        requireOutput: true,
        resolve: (router: DialogueRouter) => arm === 4
          ? router.resolveEventKojoDetailed!(42, arm, k42State(), { ...rng, int: () => 0 }, [3, 0])
          : detailedK42Event(router, k42State(), arm),
      })),
      { label: "K30 SP_EVENT 1", requireOutput: true, resolve: (router) => detailedK30SpEvent(router, k30State()) },
      { label: "K59 ENCOUNTER", requireOutput: true, resolve: (router) => detailedEncounter(router, state()) },
      { label: "K42 ENCOUNTER", resolve: (router) => detailedEncounter(router, k42State(), 42) },
      ...[3, 12, 13, 15, 16, 20, 21, 23, 24, 25, 27, 41, 43, 44, 50, 85, 87].map((action) => ({
        label: `K30 COUNTER ${action}`,
        requireOutput: [41, 43, 44, 85, 87].includes(action),
        resolve: (router: DialogueRouter) => router.resolveCounterKojoDetailed!(
          30,
          action,
          action === 50 ? k30Counter50State() : k30State(),
          rng,
        ),
      })),
      ...[1, 2, 3, 4, 11, 12, 13, 16, 20, 24].map((action) => ({
        label: `K42 COUNTER ${action}`,
        requireOutput: true,
        resolve: (router: DialogueRouter) => detailedK42Counter(router, k42State(), action),
      })),
    ];

    for (const scenario of scenarios) {
      const oracleResult = scenario.resolve(oracle);
      const staticResults = staticRouters.map((router) => scenario.resolve(router));
      for (const [adapter, result] of ["cache", "tauri"].map((name, index) => [name, staticResults[index + 1]!] as const)) {
        expect.soft(semanticResolution(result), `${scenario.label} static ${adapter} parity`).toEqual(
          semanticResolution(staticResults[0]!),
        );
      }
      const browserResult = staticResults[0]!;
      if (oracleResult.status !== "unsupported") {
        expect.soft(
          browserResult.status,
          `${scenario.label} static status ${JSON.stringify(browserResult.diagnostics)}`,
        ).not.toBe("unsupported");
      }
      if (scenario.requireOutput) {
        expect.soft(browserResult.lines.length, `${scenario.label} static authored output`).toBeGreaterThan(0);
      }
      for (const result of staticResults) {
        for (const line of result.lines) {
          expect.soft(line.text, `${scenario.label} unresolved helper`).not.toMatch(/(?:%|\[)[A-Z][A-Z0-9_]*\([^\n)]*\)(?:%|\])?/);
        }
      }
    }
  }, 60_000);
});
