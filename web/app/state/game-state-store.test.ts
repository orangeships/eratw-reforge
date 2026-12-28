// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  useGameStateStore,
  buildInitialState,
  splitArrivalKojo,
} from "./game-state-store.js";
import { useAiStore, DEFAULT_AI_SETTINGS } from "../ai/store.js";
import { configureAgentNightProviderForTests } from "../ai/agent-night.js";
import * as aiTransport from "../ai/provider.js";
import * as aiKojo from "../ai/kojo-runtime.js";
import type { AiGeneratedLine } from "../ai/types.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { TFLAG_ID, getNamedStat, getTflag } from "../../../modernization/runtime";
import * as runtime from "../../../modernization/runtime";
import { CommandCatalog } from "../../../modernization/runtime/command/catalog.js";
import { collectCommandKojo } from "../../../modernization/runtime/command/command-kojo.js";
import { itemCount, ITEM_ID } from "../../../modernization/runtime/state/items.js";
import { startDate } from "../../../modernization/runtime/world/date-session.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  MARK_ID,
} from "../../../modernization/runtime/state/settlement.js";
import { activeWorkEntry } from "../../../modernization/runtime/world/work/work-manifest.js";
import * as bridge from "../ipc/tauri-bridge";
import { pickOne, pickOneAnswer, yesNoAnswer } from "../../../modernization/runtime/command/prompt.js";
import { getWeatherState } from "../../../modernization/runtime/state/weather-state.js";
import { locationToRoomId } from "../../../modernization/runtime/world/room-id-location.js";
import { createFreeStoryArcFixture } from "../../../modernization/runtime/story/fixtures-v2.js";
import { applyPersonalDecision } from "../../../modernization/runtime/world/personal-plans.js";
import { archivedCharacterBlocks } from "../ai/memory-archive.js";
import * as memoryStorage from "../ipc/memory-archive-storage.js";
import { stageWorldMemory } from "../../../modernization/runtime/agent/world-memory.js";
import { createBrowserKojoRouter } from "../game/kojo-router.js";
import type { KojoNode } from "../../../modernization/runtime/kojo/types.js";

const DAYEVENT_PALAM_OBEDIENCE = 10;
const CFLAG_SLEEP = 313;
const EXP_SLEEP_SEX = 59;
const CFLAG_FAVOR = 2;
const CFLAG_TRUST = 4;
const CFLAG_PENT_UP = 340;
const ABL_INTIMACY = 9;

/**
 * Phase 4D — store tests.
 *
 * Mocks the Tauri IPC bridge so the store can be exercised in
 * plain jsdom. Pins the contract:
 *   - `load(projectRoot)` on null returns a fresh state.
 *   - `load(projectRoot)` on object returns that object.
 *   - `load(projectRoot)` on IPC throw falls back to fresh + sets error.
 *   - `save(projectRoot)` is a no-op when state is null.
 *   - `save(projectRoot)` pushes the current state to IPC and stamps lastSavedAt.
 *   - `applyIntentAction` no-ops on null state.
 *   - `applyIntentAction` mutates eventLog when state is non-null.
 *   - `reset()` clears state, lastSavedAt, error.
 */

const PROJECT = "F:\\test-project";
const EMPTY_SLOTS: bridge.SlotInfo[] = [
  { slot: 1, exists: false, savedAt: null, summary: null },
  { slot: 2, exists: false, savedAt: null, summary: null },
  { slot: 3, exists: false, savedAt: null, summary: null },
];
const SLOT1_SAVED: bridge.SlotInfo[] = [
  { slot: 1, exists: true, savedAt: 12345, summary: null },
  { slot: 2, exists: false, savedAt: null, summary: null },
  { slot: 3, exists: false, savedAt: null, summary: null },
];

beforeEach(() => {
  useGameStateStore.getState().reset();
  vi.restoreAllMocks();
});

describe("AI presentation mode on the gameplay snapshot", () => {
  it.each(["global", "agent"] as const)("restores the answered author choice when switching %s before the final reply", async mode => {
    const previous = runtime.currentIntentDeps();
    const previousAi = useAiStore.getState();
    const get = useGameStateStore.getState;
    const commandNo = 900021;
    const line = (text: string): KojoNode => ({ type: "lines", lines: [{ text, form: "PRINTFORML", line: 1 }] });
    const router = createBrowserKojoRouter({ byChara: { 72: { byCommand: {
      [commandNo]: { type: "seq", children: [line("想聊什么？"), { type: "choice", line: 2, options: [
        { label: "天气", value: "0", body: line("今天晴朗。") },
        { label: "近况", value: "1", body: line("最近在读书。") },
      ] }] },
    } } } });
    const catalog = new CommandCatalog();
    catalog.register({ commandNo, handler: ctx => {
      const state = runtime.cloneGameState(ctx.state);
      state.money -= 7;
      const kojo = collectCommandKojo(ctx);
      return { state, outcome: "ok", events: kojo.events, kojoHandled: true,
        commandKojoResolution: kojo.resolution, pendingKojoChoice: kojo.pendingKojoChoice };
    } });
    // Simulate a transport that ignores cancellation and returns no partial lines.
    let finish!: (lines: AiGeneratedLine[]) => void;
    const reply = new Promise<AiGeneratedLine[]>(resolve => { finish = resolve; });
    const generate = vi.spyOn(aiKojo, "generateRealtimeAiKojo").mockReturnValue(reply);
    try {
      runtime.configureIntent({ catalog, dialogueRouter: router, counterEnabled: false });
      const state = buildInitialState(100);
      state.charas[72]!.location = state.master.location;
      state.money = 100;
      useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: false } });
      useGameStateStore.setState({ state });
      const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, fullAiKojoEnabled: true,
        baseUrl: "https://example.invalid/v1", model: "test-model", apiKey: "" };
      useAiStore.setState({ settings });
      get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 72, commandNo });
      const sessionId = get().dialogueQueue[0]?.id;
      expect(get().pendingKojoChoice).toMatchObject({ kind: "command", commandNo });
      expect(generate).not.toHaveBeenCalled();
      get().resolveKojoChoiceAction(1);
      expect(generate).toHaveBeenCalledTimes(1);
      expect(generate.mock.calls[0]?.[0].presentationMode).toBe("replace-authored");
      expect(get().dialogueQueue[0]?.aiRequestId).toBeTruthy();
      expect(get().state?.money).toBe(93);
      const keys = [...get().replacedAuthorLineKeys];
      const expectRestored = () => {
        const session = get().dialogueQueue[0];
        expect(session?.id).toBe(sessionId);
        expect(session?.aiRequestId).toBeUndefined();
        expect(get().pendingKojoChoice).toBeNull();
        expect(session?.transcript.flatMap(e => e.kind === "DIALOGUE_LINE" ? [e.text] : []))
          .toEqual(["想聊什么？", "最近在读书。"]);
        expect(get().replacedAuthorLineKeys).toEqual(keys);
        expect(get().state?.money).toBe(93);
      };
      if (mode === "global") useAiStore.setState({ settings: { ...settings, enabled: false } });
      else get().updateAgentSettingsAction({ masterEnabled: true });
      expectRestored();
      finish([{ text: "迟到的答复。", form: "PRINTFORML" }]);
      await reply;
      await Promise.resolve();
      expectRestored();
    } finally {
      finish([]);
      await reply;
      generate.mockRestore();
      runtime.configureIntent({ catalog: previous.catalog, dialogueRouter: previous.router, counterEnabled: previous.counterEnabled });
      useAiStore.setState(previousAi);
    }
  });

  it("uses live settings on switch and restore without persisting the mode", async () => {
    const previous = useAiStore.getState().settings;
    const save = vi.spyOn(bridge, "saveState").mockResolvedValue(undefined);
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...SLOT1_SAVED]);
    try {
      useAiStore.setState({ settings: { ...previous, enabled: false } });
      useGameStateStore.setState({ state: buildInitialState() });
      useAiStore.setState({ settings: { ...previous, enabled: true } });
      expect(useGameStateStore.getState().state?.aiPresentationActive).toBe(true);
      expect(await useGameStateStore.getState().save(PROJECT, 1)).toBe(true);
      const persisted = save.mock.calls[0]![2];
      expect(persisted).toBe(useGameStateStore.getState().state);
      expect(useGameStateStore.getState().state?.aiPresentationActive).toBe(true);
      useAiStore.setState({ settings: { ...previous, enabled: false } });
      expect(useGameStateStore.getState().state?.aiPresentationActive).toBeUndefined();
      vi.spyOn(bridge, "loadState").mockResolvedValue(buildInitialState());
      useAiStore.setState({ settings: { ...previous, enabled: true } });
      expect(await useGameStateStore.getState().restore(PROJECT, 1)).toBe(true);
      expect(useGameStateStore.getState().state?.aiPresentationActive).toBe(true);
    } finally {
      useAiStore.setState({ settings: previous });
    }
  });
});

describe("personal meeting responses", () => {
  it("publishes a real player line and settles the current invitation exactly once", () => {
    const state = buildInitialState();
    state.sleepSession = null;
    state.master.location = state.charas[1]!.location = "神社:境内";
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const start = state.time.tickValue + 120;
    const offered = applyPersonalDecision(state, 1, "appointment-test", { kind: "meet", destination: state.master.location,
      start, depart: start, end: start + 60, work: "keep", disclosed: true })!;
    expect(offered).toBeDefined();
    useGameStateStore.setState({ state: offered });
    expect(useGameStateStore.getState().respondPersonalMeetingAction(1, "stale", "accept")).toBe(false);
    expect(useGameStateStore.getState().respondPersonalMeetingAction(1, "appointment-test", "accept")).toBe(true);
    const live = useGameStateStore.getState();
    expect(live.state?.personalPlans?.pending[1]?.acceptedAt).toBe(state.time.tickValue);
    expect(live.state?.eventLog.at(-1)).toMatchObject({ kind: "DIALOGUE_LINE", charaNum: state.master.charaNum, text: "好，我会过去。" });
    expect(live.dialogueQueue.at(-1)?.transcript.at(-1)).toMatchObject({ text: "好，我会过去。" });
    expect(live.respondPersonalMeetingAction(1, "appointment-test", "accept")).toBe(false);
    expect(useGameStateStore.getState().state).toBe(live.state);
  });
});

describe("idle narrative maintenance", () => {
  it("does not clone or publish a story-free state during readiness and evolution", async () => {
    const state = buildInitialState();
    state.narrativeEvents = [];
    state.storyArcs = [];
    state.storyProgram = undefined;
    useGameStateStore.setState({ state });
    const clone = vi.spyOn(globalThis, "structuredClone");
    const publish = vi.fn();
    const unsubscribe = useGameStateStore.subscribe(publish);
    try {
      expect(useGameStateStore.getState().refreshNarrativeEventsAction("command-settled")).toBe(false);
      await expect(useGameStateStore.getState().evolveNarrativeArcAction()).resolves.toBe(false);
      expect(useGameStateStore.getState().state).toBe(state);
      expect(clone).not.toHaveBeenCalled();
      expect(publish).not.toHaveBeenCalled();
    } finally { unsubscribe(); clone.mockRestore(); }
  });
});

describe("buildInitialState", () => {
  it("stocks only the configured map-zero residents, even when the morning schedule moves them", () => {
    const s = buildInitialState(1234);
    const residents = Object.values(s.charas).filter(slot => {
      const room = slot.state.CFLAG[CFLAG_ID.初期位置];
      return room && room > 0 && room < 100;
    }).map(slot => slot.charaNum);
    expect(residents).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 57, 71, 120, 158, 159]);
    expect(Object.keys(s.npcItems!).map(Number)).toEqual(residents);
    expect(s.npcItems![1]).toEqual({ 651: 2, 212: 1 });
    expect(s.npcItems![9]).toEqual({ 352: 3, 501: 1 });
    expect(s.npcItems![10]).toEqual({ 53: 1, 550: 2 });
  });

  it("returns a JSON-safe GameState with a single 'ready' STATUS_MESSAGE", () => {
    const s = buildInitialState(1234);
    // 7.1b calendar module added `date` (day-of-month) + `season` to the
    // time object, seeded at day 1 / season 1 (spring).
    // #13 6b — tickValue starts at 480 (08:00); the modern wake target is
    // masterWakeMinute 420 (07:00), and the initial sleep session is present.
    expect(s.time).toEqual({ tickValue: 480, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 });
    expect(s.master.charaNum).toBe(0);
    expect(s.agentRuntime).toMatchObject({
      version: 2,
      activeRoster: [],
      settings: { masterEnabled: false, maxActiveAgents: 10 },
    });
    expect(s.homeLocation).toBe("神社:倉庫");
    expect(s.masterWakeMinute).toBe(420);
    expect(s.master.location).toBe("神社:倉庫");
    expect(s.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(53);
    expect(s.sleepSession).not.toBeNull();
    // Work-driven `seedScheduledLocations` (tick 480 = 08:00): NPCs with an
    // active JOB_工作内容 windows are seeded to their work room; everyone else
    // starts at their configured HOME. 据点来访/roaming remains deferred.
    for (const id of [1, 2, 10, 11, 14, 16, 26, 29, 31, 32, 33, 52, 55, 56, 61, 67, 68, 72, 80, 93, 120, 145, 158, 159, 160]) {
      expect(s.charas[id]?.location, `chara ${id} location`).toBeTruthy();
    }
    // Parity QA Wave 7: buildInitialState seeds TFLAG:你起床(216)=480.
    // (the new-game wake time) so NEMUKE() sleepiness starts at 0.
    expect(getTflag(s, TFLAG_ID.あなた起床)).toBe(480);
    expect(itemCount(s, 81)).toBe(10);
    const weather = getWeatherState(s);
    expect(weather.nowTerm).toBe(1);
    expect(weather.yearWeatherControl).toBeGreaterThan(0);
    expect(weather.powerColdAir).toBeGreaterThan(0);
    expect(weather.powerWarmAir).toBeGreaterThan(0);
    expect(s.eventLog).toHaveLength(1);
    const e = s.eventLog[0]!;
    expect(e.kind).toBe("STATUS_MESSAGE");
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.source).toBe("system");
    expect(e.text).toBe("ready");
    expect(e.timestamp).toBe(1234);
    expect(s.eventLog.some((event) => event.kind === "NARRATION" && event.text === "正在匹配经验与能力等级……")).toBe(false);
    expect(s.eventLog.some((event) => event.kind === "NARRATION" && event.text.includes("LVUP"))).toBe(false);
    expect(s.eventLog.some((event) => event.kind === "NARRATION" && event.text.includes("调合知识"))).toBe(false);
  });

  it("resolves a configured home for every bundled NPC, and a start location", () => {
    const s = buildInitialState(0);
    expect(Object.keys(s.charas)).toHaveLength(146);
    expect(Object.values(s.charas).find((slot) => slot.callName === "霖之助")).toMatchObject({
      location: "魔法之森:香霖堂",
      homeLocation: "魔法之森:香霖堂",
    });
    for (const slot of Object.values(s.charas)) {
      // Every NPC resolves a configured home (the CSV 鍒濇湡浣嶇疆 adapter).
      expect(slot.homeLocation, `chara ${slot.charaNum} home`).toBeTruthy();
      expect(slot.location, `chara ${slot.charaNum} location`).toBeTruthy();
      const work = activeWorkEntry(s, slot.charaNum, s.time.tickValue);
      expect(slot.location, `chara ${slot.charaNum} start location`).toBe(
        work?.location ?? slot.homeLocation,
      );
    }
  });

  it("master.state has all CharaSlotState namespaces and seeds real named-stat values (4.5I)", () => {
    const s = buildInitialState(0);
    // 17 namespaces: 5D added ABL + CUP/CDOWN; Phase 7 added MAXBASE + EX;
    // Parity QA P-15 added MARK (反应刻印 etc.);
    // STAIN slice 1 added STAIN (body-soil bitmask array);
    // 澶滅粨绠?slice B added JUEL (瀹濈彔 bank for the night ABLUP flow);
    // CLOTHES Phase 0 added TEQUIP (clothing/exposure state);
    // P1-5 sleep added BUFF (sleep BUFF_RESET/BUFF_BASE state).
    expect(Object.keys(s.master.state)).toHaveLength(17);
    // The status bar reads these via getNamedStat — real state, not UI
    // hardcoded numbers.
    // Parity QA P-3: master seeds the REAL upstream new-game values
    // (NEWGAME_MAKE.ERB:22-28): 浣撳姏/姘楀姏 2000/2000, not the old mock 72/88
    // against a flat max 100 (which made the player look starved next to
    // NPCs whose real 浣撳姏 is 2000).
    expect(getNamedStat(s.master.state, "体力")).toEqual({ value: 2000, max: 2000 });
    expect(getNamedStat(s.master.state, "気力").value).toBe(2000);
    // 5.5: NPCs now carry REAL CSV stats (闇婂あ 浣撳姏=2000), and getNamedStat
    // now reads the real MAXBASE cap (2000), not a hardcoded 100.
    expect(getNamedStat(s.charas[1]!.state, "体力")).toEqual({ value: 2000, max: 2000 });
  });

  it("round-trips through JSON safely", () => {
    const s = buildInitialState(0);
    const round = JSON.parse(JSON.stringify(s));
    expect(round).toEqual(s);
  });
});

describe("Agent Runtime settings", () => {
  it("updates the new-save runtime through a cloned store transaction", () => {
    const initial = buildInitialState(1);
    useGameStateStore.setState({ state: initial });
    useGameStateStore.getState().updateAgentSettingsAction({
      masterEnabled: true,
      maxActiveAgents: 99,
      pinnedCharaNums: [1, 2, 99999],
      excludedCharaNums: [2],
    });
    const updated = useGameStateStore.getState().state!;
    expect(updated).not.toBe(initial);
    expect(initial.agentRuntime?.settings.masterEnabled).toBe(false);
    expect(updated.agentRuntime?.settings).toMatchObject({
      masterEnabled: true,
      maxActiveAgents: 20,
      pinnedCharaNums: [1],
      excludedCharaNums: [2],
    });
  });
});

describe("useGameStateStore — load", () => {
  it("calls ipcLoadState, falls back to fresh on null", async () => {
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...EMPTY_SLOTS]);
    vi.spyOn(bridge, "mostRecentSlot").mockResolvedValue(1);
    const spy = vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    await useGameStateStore.getState().load(PROJECT);
    expect(spy).toHaveBeenCalledWith(PROJECT, 1);
    const s = useGameStateStore.getState().state;
    expect(s).not.toBeNull();
    // #13 6b — the master sleeps at home (神社:自室), not in the living room.
    expect(s?.master.location).toBe("神社:倉庫");
    expect(s?.eventLog.some((event) => event.kind === "NARRATION" && event.text === "正在匹配经验与能力等级……")).toBe(false);
    expect(useGameStateStore.getState().error).toBeNull();
  });

  it("calls ipcLoadState, returns the loaded object as state", async () => {
    const loaded = buildInitialState(99);
    loaded.master.location = "神社:本堂";
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...SLOT1_SAVED]);
    vi.spyOn(bridge, "mostRecentSlot").mockResolvedValue(1);
    const spy = vi.spyOn(bridge, "loadState").mockResolvedValue(loaded);
    await useGameStateStore.getState().load(PROJECT);
    expect(spy).toHaveBeenCalledWith(PROJECT, 1);
    const s = useGameStateStore.getState().state;
    expect(s?.master.location).toBe("神社:本堂");
    expect(s?.eventLog[0]).toMatchObject({ kind: "STATUS_MESSAGE", timestamp: 99 });
  });

  it("backfills configured home locations on an older save", async () => {
    const loaded = buildInitialState(99);
    loaded.homeLocation = "神社:自室";
    loaded.master.location = "神社:自室";
    loaded.master.state.CFLAG[CFLAG_ID.現在位置] = 0;
    delete loaded.charas[2]!.homeLocation;
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...EMPTY_SLOTS]);
    vi.spyOn(bridge, "mostRecentSlot").mockResolvedValue(1);
    vi.spyOn(bridge, "loadState").mockResolvedValue(loaded);
    await useGameStateStore.getState().load(PROJECT);
    expect(useGameStateStore.getState().state?.charas[2]?.homeLocation).toBe(
      "神社:小的倉庫",
    );
    expect(useGameStateStore.getState().state?.homeLocation).toBe("神社:倉庫");
    expect(useGameStateStore.getState().state?.master.location).toBe("神社:倉庫");
    expect(useGameStateStore.getState().state?.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(53);
  });

  it("backfills wake minute on an older save", async () => {
    const loaded = buildInitialState(99);
    delete loaded.masterWakeMinute;
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...EMPTY_SLOTS]);
    vi.spyOn(bridge, "mostRecentSlot").mockResolvedValue(1);
    vi.spyOn(bridge, "loadState").mockResolvedValue(loaded);
    await useGameStateStore.getState().load(PROJECT);
    // #13 6b — backfill the modern 07:00 wake target (420) instead of the
    // legacy 08:00 value (480).
    expect(useGameStateStore.getState().state?.masterWakeMinute).toBe(420);
  });

  it("falls back to fresh state and surfaces an error when IPC throws", async () => {
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...EMPTY_SLOTS]);
    vi.spyOn(bridge, "mostRecentSlot").mockResolvedValue(1);
    vi.spyOn(bridge, "loadState").mockRejectedValue(new Error("io failure"));
    await useGameStateStore.getState().load(PROJECT);
    const s = useGameStateStore.getState();
    expect(s.state).not.toBeNull();
    // #13 6b — the master sleeps at home.
    expect(s.state?.master.location).toBe("神社:倉庫");
    expect(s.error).toMatch(/load failed.*io failure/);
  });

  it("does not turn a save with unreadable long-term memory into a fresh playable world", async () => {
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([...EMPTY_SLOTS]);
    vi.spyOn(bridge, "mostRecentSlot").mockResolvedValue(1);
    vi.spyOn(bridge, "loadState").mockRejectedValue(new bridge.MemoryArchiveLoadError(new Error("missing archive")));
    await useGameStateStore.getState().load(PROJECT);
    expect(useGameStateStore.getState().state).toBeNull();
    expect(useGameStateStore.getState().error).toContain("长期记忆无法完整读取");
    expect(await useGameStateStore.getState().save(PROJECT)).toBe(false);
  });
});

describe("useGameStateStore — restore", () => {
  it("restores an existing manual save", async () => {
    const loaded = buildInitialState(99);
    loaded.master.location = "test-location";
    const spy = vi.spyOn(bridge, "loadState").mockResolvedValue(loaded);
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue([
      { slot: 1, exists: true, savedAt: 12345, summary: null },
      { slot: 2, exists: false, savedAt: null, summary: null },
      { slot: 3, exists: false, savedAt: null, summary: null },
    ]);
    const ok = await useGameStateStore.getState().restore(PROJECT);
    expect(ok).toBe(true);
    expect(spy).toHaveBeenCalledWith(PROJECT, 1);
    expect(useGameStateStore.getState().state?.master.location).toBe("test-location");
    expect(useGameStateStore.getState().lastSavedAt).toBe(12345);
  });

  it("keeps the current run when no manual save exists", async () => {
    const current = buildInitialState(1);
    current.master.location = "绁炵ぞ:鏈爞";
    useGameStateStore.setState({ state: current });
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    const ok = await useGameStateStore.getState().restore(PROJECT);
    expect(ok).toBe(false);
    expect(useGameStateStore.getState().state?.master.location).toBe("绁炵ぞ:鏈爞");
    expect(useGameStateStore.getState().error).toContain("没有可读取的存档");
  });
});

describe("useGameStateStore — save", () => {
  it("publishes the actual meeting evidence before saving and retains the outbox for a retry after storage failure", async () => {
    const state = buildInitialState(1);
    state.agentRuntime!.settings.masterEnabled = true;
    state.sleepSession = null;
    state.master.location = state.charas[1]!.location = "神社:境内";
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const start = state.time.tickValue + 120;
    const offered = applyPersonalDecision(state, 1, "archive-meeting-test", { kind: "meet", destination: state.master.location,
      start, depart: start, end: start + 60, work: "keep", disclosed: true })!;
    useGameStateStore.setState({ state: offered });
    expect(useGameStateStore.getState().respondPersonalMeetingAction(1, "archive-meeting-test", "accept")).toBe(true);
    expect(useGameStateStore.getState().state!.agentRuntime!.pendingWorldEvidence).toHaveLength(2);
    const saveSpy = vi.spyOn(bridge, "saveState").mockResolvedValue(undefined);
    const persist = vi.spyOn(memoryStorage, "persistMemoryBlock").mockRejectedValueOnce(new Error("unavailable storage"));
    const publishedQueue = useGameStateStore.getState().dialogueQueue;
    useGameStateStore.setState({ dialogueQueue: publishedQueue.map(session => ({ ...session, aiRequestId: "in-flight" })) });
    expect(await useGameStateStore.getState().save(PROJECT)).toBe(true);
    expect(persist).not.toHaveBeenCalled();
    expect(useGameStateStore.getState().state!.agentRuntime!.pendingWorldEvidence).toHaveLength(2);
    useGameStateStore.setState({ dialogueQueue: publishedQueue });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await useGameStateStore.getState().save(PROJECT)).toBe(true);
    expect(useGameStateStore.getState().state!.agentRuntime!.pendingWorldEvidence).toHaveLength(2);
    expect(useGameStateStore.getState().state!.agentRuntime!.memoryArchive?.heads[1]).toBeUndefined();
    expect(await useGameStateStore.getState().save(PROJECT)).toBe(true);
    const live = useGameStateStore.getState().state!;
    expect(live.agentRuntime!.pendingWorldEvidence).toEqual([]);
    expect(archivedCharacterBlocks(live.agentRuntime, 1).map(b => b.record.kind)).toEqual(["world-evidence", "world-evidence"]);
    expect(saveSpy.mock.calls.at(-1)?.[2]).toBe(live);
  });

  it("is a no-op when state is null", async () => {
    const spy = vi.spyOn(bridge, "saveState").mockResolvedValue(undefined);
    const ok = await useGameStateStore.getState().save(PROJECT);
    expect(ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it("pushes current state to IPC and stamps lastSavedAt", async () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    await useGameStateStore.getState().load(PROJECT);
    const saveSpy = vi.spyOn(bridge, "saveState").mockResolvedValue(undefined);
    const before = Date.now();
    const ok = await useGameStateStore.getState().save(PROJECT);
    const after = Date.now();
    expect(ok).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const [rootArg, slotArg, stateArg, summaryArg] = saveSpy.mock.calls[0]!;
    expect(rootArg).toBe(PROJECT);
    expect(slotArg).toBe(1);
    expect(stateArg).toBe(useGameStateStore.getState().state);
    expect(summaryArg).toMatchObject({ day: 1 });
    const lastSaved = useGameStateStore.getState().lastSavedAt!;
    expect(lastSaved).toBeGreaterThanOrEqual(before);
    expect(lastSaved).toBeLessThanOrEqual(after);
  });

  it("surfaces an error string when save throws", async () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    await useGameStateStore.getState().load(PROJECT);
    vi.spyOn(bridge, "saveState").mockRejectedValue(new Error("disk full"));
    const ok = await useGameStateStore.getState().save(PROJECT);
    expect(ok).toBe(false);
    expect(useGameStateStore.getState().error).toMatch(/save failed.*disk full/);
  });
});

describe("useGameStateStore — applyIntentAction", () => {
  it("is a no-op when state is null", () => {
    useGameStateStore.getState().applyIntentAction({ kind: "NOOP", reason: "x" });
    expect(useGameStateStore.getState().state).toBeNull();
  });

  it("NOOP now drives the WorldScheduler (Phase 8.4) — emits TIME_TICK", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    return useGameStateStore
      .getState()
      .load(PROJECT)
      .then(() => {
        const before = useGameStateStore.getState().state!.eventLog.length;
        useGameStateStore.getState().applyIntentAction({ kind: "NOOP", reason: "x" });
        const s = useGameStateStore.getState().state!;
        // Phase 8.4: NOOP delegates to the WorldScheduler with the
        // default real-time delta; we get one TIME_TICK.
        expect(s.eventLog).toHaveLength(before + 1);
        const last = s.eventLog[s.eventLog.length - 1]!;
        expect(last.kind).toBe("TIME_TICK");
      });
  });

  it("appends COMMAND_ISSUED + STATUS_MESSAGE on ISSUE_COMMAND", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    return useGameStateStore.getState().load(PROJECT).then(() => {
      const before = useGameStateStore.getState().state!.eventLog.length;
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        commandNo: 300,
      });
      const s = useGameStateStore.getState().state!;
      expect(s.eventLog).toHaveLength(before + 2);
      expect(s.eventLog[before]!.kind).toBe("COMMAND_ISSUED");
      expect(s.eventLog[before + 1]!.kind).toBe("STATUS_MESSAGE");
    });
  });

  it("queues a narration-only command transcript instead of leaving it only in history", () => {
    const previous = runtime.currentIntentDeps();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 900012,
      handler: (ctx) => ({
        state: ctx.state as import("../../../modernization/runtime").GameState,
        outcome: "ok" as const,
        events: [{
          kind: "NARRATION" as const,
          timestamp: ctx.now(),
          text: "本次行动完成了公开说明",
          presentation: "inline" as const,
        }],
      }),
    });

    try {
      runtime.configureIntent({ catalog });
      useGameStateStore.setState({ state: buildInitialState(0) });
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        commandNo: 900012,
      });
      const current = useGameStateStore.getState();
      expect(current.state?.eventLog.some(
        (event) => event.kind === "NARRATION" && event.text === "本次行动完成了公开说明",
      )).toBe(true);
      expect(current.dialogueQueue[0]?.owner).toBe("command");
      expect(current.pendingArrivalEvents?.some(
        (event) => event.kind === "NARRATION" && event.text === "本次行动完成了公开说明",
      )).toBe(true);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        counterSharedAssets: previous.counterSharedAssets,
        callNames: previous.callNames,
      });
    }
  });

  // B9 prompt intercept (issue #4, picker command 413): a command that
  // declares `prompt` but is issued WITHOUT a promptAnswer must surface a
  // pendingPrompt (the UI's PromptMenu) instead of settling immediately.
  // 436's bookPrompt() is state-independent — a robust probe.
  it("ISSUE_COMMAND on picker command 436 queues pendingPrompt instead of settling", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    return useGameStateStore.getState().load(PROJECT).then(() => {
      const before = useGameStateStore.getState().state!.eventLog.length;
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        commandNo: 436,
      });
      const st = useGameStateStore.getState();
      expect(st.pendingPrompt).not.toBeNull();
      expect(st.pendingPrompt!.commandNo).toBe(436);
      expect(st.pendingPrompt!.spec.kind).toBe("pick_one");
      // Did NOT settle yet — no COMMAND_ISSUED was appended.
      expect(st.state!.eventLog).toHaveLength(before);
    });
  });

  it("resolvePromptAnswer clears pendingPrompt and re-issues the intent with the answer", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    return useGameStateStore.getState().load(PROJECT).then(() => {
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        commandNo: 436,
      });
      expect(useGameStateStore.getState().pendingPrompt).not.toBeNull();
      const before = useGameStateStore.getState().state!.eventLog.length;
      // Pick the neutral option (id 3) — it settles harmlessly; the re-issue carries the answer
      // so the intercept doesn't fire a second time.
      useGameStateStore.getState().resolvePromptAnswer(pickOneAnswer(3));
      const st = useGameStateStore.getState();
      expect(st.pendingPrompt).toBeNull();
      // Settled this time — the eventLog advanced past the intercept.
      expect(st.state!.eventLog.length).toBeGreaterThan(before);
    });
  });

  it("settles the real chicken coop purchase only after the final staged selection", () => {
    const previousSettings = useAiStore.getState().settings;
    useAiStore.setState({ settings: { ...previousSettings, enabled: false } });
    try {
      const state = buildInitialState(0);
      state.master.location = "神社:庭";
      state.sleepSession = null;
      state.money = 6000;
      useGameStateStore.setState({ state });
      const before = state.time.tickValue;
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 499 });
      const first = useGameStateStore.getState();
      expect(first.pendingPrompt?.spec.question).toContain("鸡舍");
      expect(first.state?.money).toBe(6000);
      first.resolvePromptAnswer(pickOneAnswer("cage:0"));
      const second = useGameStateStore.getState();
      expect(second.pendingPrompt?.spec.question).toContain("小屋 #1");
      expect(second.state?.chickenCoop).toBeUndefined();
      second.resolvePromptAnswer(pickOneAnswer("buy"));
      const settled = useGameStateStore.getState();
      expect(settled.pendingPrompt).toBeNull();
      expect(settled.state?.money).toBe(1000);
      expect(settled.state?.chickenCoop?.cages[0]?.critterId).toBe(50);
      expect(settled.state?.time.tickValue).toBe(before + 60);
    } finally {
      useAiStore.setState({ settings: previousSettings });
    }
  });

  it("consumes the fortune book only after the real staged item-use choice completes", () => {
    const previousSettings = useAiStore.getState().settings;
    useAiStore.setState({ settings: { ...previousSettings, enabled: false } });
    try {
      const state = buildInitialState(0);
      state.master.location = "神社:庭";
      state.charas = {};
      state.sleepSession = null;
      state.items = { 521: 1 };
      useGameStateStore.setState({ state });
      const before = state.time.tickValue;
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 490 });
      const first = useGameStateStore.getState();
      expect(first.pendingPrompt?.spec.options.some(option => option.id === "use:521")).toBe(true);
      first.resolvePromptAnswer(pickOneAnswer("use:521"));
      const second = useGameStateStore.getState();
      expect(second.pendingPrompt?.spec.options.some(option => option.id === "luck")).toBe(true);
      expect(second.state?.items?.[521]).toBe(1);
      second.resolvePromptAnswer(pickOneAnswer("luck"));
      const settled = useGameStateStore.getState();
      expect(settled.pendingPrompt).toBeNull();
      expect(settled.state?.items?.[521] ?? 0).toBe(0);
      expect(settled.state?.time.tickValue).toBe(before + 5);
    } finally {
      useAiStore.setState({ settings: previousSettings });
    }
  });

  it("preserves prototype command and Counter router methods when interactive wrappers are active", () => {
    const previous = runtime.currentIntentDeps();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 900010,
      handler: (ctx) => {
        const next = runtime.cloneGameState(ctx.state as runtime.GameState);
        const commandLines = ctx.dialogueRouter?.collect(1, ctx.commandNo, next, ctx.rng) ?? [];
        const counterLines = ctx.dialogueRouter
          ?.resolveCounterKojoDetailed?.(1, 4, next, ctx.rng).lines ?? [];
        return {
          state: next,
          events: [
            ...commandLines.map((line) => ({
              kind: "DIALOGUE_LINE" as const,
              timestamp: ctx.now(),
              charaNum: 1,
              text: line.text,
              form: line.form,
            })),
            ...counterLines.map((line) => ({
              kind: "DIALOGUE_LINE" as const,
              timestamp: ctx.now(),
              charaNum: 1,
              text: line.text,
              form: line.form,
              origin: "counter" as const,
            })),
          ],
          outcome: "ok" as const,
        };
      },
    });
    class PrototypeRouter {
      collect() {
        return [{ text: "prototype collect survived", form: "PRINTFORMW" as const }];
      }
      resolveEventKojo() {
        return [];
      }
      resolveSpEventKojo() {
        return [];
      }
      resolveEventKojoInteractive() {
        return { lines: [], pending: null };
      }
      resolveSpEventKojoInteractive() {
        return { lines: [], pending: null };
      }
      resolveCounterKojoDetailed() {
        return {
          status: "resolved" as const,
          lines: [{ text: "prototype Counter survived", form: "PRINTFORMW" as const }],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      }
    }

    try {
      runtime.configureIntent({ catalog, dialogueRouter: new PrototypeRouter() as never });
      useGameStateStore.setState({ state: buildInitialState(0) });
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 900010,
      });
      const current = useGameStateStore.getState();
      const events = current.state!.eventLog;
      expect(events.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "prototype collect survived")).toBe(true);
      expect(events.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "prototype Counter survived")).toBe(true);
      expect(current.dialogueQueue.map((session) => session.owner)).toEqual(["command", "event"]);
      expect(current.pendingArrivalEvents?.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "prototype collect survived",
      )).toBe(true);
      expect(current.pendingArrivalEvents?.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "prototype Counter survived",
      )).toBe(false);
      useGameStateStore.getState().clearArrivalPopup();
      expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("event");
      expect(useGameStateStore.getState().pendingArrivalEvents?.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "prototype Counter survived",
      )).toBe(true);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it("keeps the fishing session free of kojo at command start (kojo fires at settlement instead)", () => {
    const previous = runtime.currentIntentDeps();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 621,
      handler: (ctx) => {
        const next = runtime.cloneGameState(ctx.state as runtime.GameState);
        next.fishingGame = {
          id: "fishing-kojo", seed: 1, spotId: 1, spotName: "霧之湖", partner: 1, startedAtTick: 0,
          rodId: "bamboo", lineId: "cotton", rodControl: 1, lineTension: 1, lineDurability: 100,
          catch: { itemId: 707, name: "鲫鱼", isLegendary: false, rank: 30, sizeCm: 22 },
          biteDelayMs: 1200, hookWindowMs: 900, difficulty: 30, fishDensity: 20,
        };
        return {
          state: next,
          events: [{ kind: "DIALOGUE_LINE" as const, timestamp: ctx.now(), charaNum: 1, text: "「今天一定能钓到大的。」", form: "PRINTFORMW" }],
          outcome: "ok" as const,
        };
      },
    });
    try {
      runtime.configureIntent({ catalog });
      const state = buildInitialState(0);
      useGameStateStore.setState({ state });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 621 });
      const current = useGameStateStore.getState();
      // The kojo branch is NOT captured on the session at command start — it
      // is resolved at settlement (finishFishingSession) and rendered on the
      // terminal phase card, then committed on dismiss.
      expect(current.state?.fishingGame?.kojoLines).toBeUndefined();
      expect(current.dialogueQueue.some((session) => session.owner === "command")).toBe(false);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  describe("full-screen activity post-command boundary", () => {
    it("opens the real equipment menu, consumes an assist once at realtime battle entry, and finishes without reopening it", () => {
      const previous = useAiStore.getState().settings;
      useAiStore.setState({ settings: { ...previous, enabled: false } });
      try {
        const state = buildInitialState(0);
        state.master.location = "神社:境内";
        state.charas[10] = { charaNum: 10, callName: "萃香", location: state.master.location, state: runtime.emptyCharaSlotState() };
        state.charas[10].state.ABL[ABL_ID.战斗能力] = 5;
        for (const slot of [state.master, state.charas[10]]) {
          slot.state.BASE[BASE_ID.体力] = 2000;
          slot.state.BASE[BASE_ID.気力] = 2000;
        }
        state.items = { 28: 1, 856: 2 };
        useGameStateStore.setState({ state });
        const actions = useGameStateStore.getState();
        expect(actions.startDanmakuBattleAction(480, 10)).toBe(true);
        expect(useGameStateStore.getState().pendingPrompt?.spec.options.map(option => option.id)).toContain("gips:3");
        expect(useGameStateStore.getState().state?.danmakuBattle).toBeFalsy();
        actions.resolvePromptAnswer(pickOneAnswer("gips:3"));
        expect(useGameStateStore.getState().pendingPrompt?.spec.options.map(option => option.id)).toContain("assist:856");
        expect(useGameStateStore.getState().state?.items?.[856]).toBe(2);
        actions.resolvePromptAnswer(pickOneAnswer("assist:856"));
        const during = useGameStateStore.getState().state!;
        expect(during.danmakuBattle?.config.loadout).toEqual({ gipsLevel: 3, assistItem: 856 });
        expect(during.items?.[856]).toBe(1);
        expect(useGameStateStore.getState().pendingPrompt).toBeNull();
        expect(runtime.createDanmakuBattleState(during.danmakuBattle!.config).playerLives).toBe(4);
        actions.finishDanmakuBattleAction("defeat", 0);
        actions.finishDanmakuBattleAction("defeat", 0);
        const after = useGameStateStore.getState();
        expect(after.state?.items?.[856]).toBe(1);
        expect(after.state?.items?.[28]).toBe(1);
        expect(after.state?.danmakuBattle).toBeNull();
        expect(after.pendingPrompt).toBeNull();
        expect(after.state?.time.tickValue).toBe(state.time.tickValue + 60);
      } finally {
        useAiStore.setState({ settings: previous });
      }
    });
    function markErectionForEventComEnd(state: runtime.GameState): void {
      state.master.state.BASE[BASE_ID.勃起] = 1234;
      state.master.state.MAXBASE[BASE_ID.勃起] = 2000;
      state.master.state.CFLAG[CFLAG_ID.勃起度２] = 0;
    }

    it("settles the replay once, runs EVENTCOMEND2 and trains only the best phase of this opponent", () => {
      const state = buildInitialState(0);
      markErectionForEventComEnd(state);
      state.master.location = "神社:境内";
      state.master.state.ABL[ABL_ID.战斗能力] = 4;
      state.charas[10] = { charaNum: 10, callName: "萃香", location: state.master.location, state: runtime.emptyCharaSlotState() };
      state.charas[10].state.ABL[ABL_ID.战斗能力] = 5;
      for (const slot of [state.master, state.charas[10]]) {
        slot.state.BASE[BASE_ID.体力] = 2000;
        slot.state.BASE[BASE_ID.気力] = 2000;
      }
      useGameStateStore.setState({ state });
      const actions = useGameStateStore.getState();
      expect(actions.startDanmakuBattleAction(480, 10)).toBe(true);
      expect(actions.startDanmakuBattleAction(411, 10)).toBe(false);
      actions.appendDanmakuInputsAction(Array(650).fill(runtime.EMPTY_BATTLE_INPUT));
      actions.finishDanmakuBattleAction("aborted", 0);
      actions.finishDanmakuBattleAction("victory", 2);
      const after = useGameStateStore.getState().state!;
      expect(after.master.state.CFLAG[CFLAG_ID.勃起度２]).toBe(1234);
      expect(after.time.tickValue).toBe(state.time.tickValue + 60);
      expect(after.danmakuBestPhase).toEqual({ 10: 2 });
      expect(after.danmakuBattle).toBeNull();
      const again = runtime.cloneGameState(state);
      again.danmakuBestPhase = after.danmakuBestPhase;
      useGameStateStore.setState({ state: again });
      expect(actions.startDanmakuBattleAction(411, 10)).toBe(true);
      expect(useGameStateStore.getState().state?.danmakuBattle?.config).toMatchObject({
        attackPower: 10, trainingPhase: 2, pattern: "suika",
      });
      actions.finishDanmakuBattleAction("aborted", 0);
      expect(useGameStateStore.getState().state?.time.tickValue).toBe(again.time.tickValue);
      expect(actions.startDanmakuBattleAction(480, 10)).toBe(true);
      actions.finishDanmakuBattleAction("defeat", 0);
      expect(useGameStateStore.getState().state?.danmakuBestPhase).toEqual({ 10: 2 });
    });

    it("runs EVENTCOMEND2 after fishing settlement", () => {
      const state = buildInitialState(0);
      markErectionForEventComEnd(state);
      state.fishingGame = {
        id: "fish-post", seed: 2, spotId: 1, spotName: "霧之湖", partner: 0,
        startedAtTick: state.time.tickValue, rodId: "bamboo", lineId: "cotton",
        rodControl: 1, lineTension: 1, lineDurability: 100,
        catch: { itemId: 707, name: "鲫鱼", isLegendary: false, rank: 30, sizeCm: 22 },
        biteDelayMs: 1200, hookWindowMs: 900, difficulty: 30, fishDensity: 20,
      };
      useGameStateStore.setState({ state });
      useGameStateStore.getState().finishFishingAction("escaped", 80);
      expect(useGameStateStore.getState().state?.master.state.CFLAG[CFLAG_ID.勃起度２]).toBe(1234);
    });

    it("runs EVENTCOMEND2 after stone-contest settlement", () => {
      let state = runtime.openStoneContestLobby(buildInitialState(0), 0, 1);
      markErectionForEventComEnd(state);
      state.stoneContestSession!.phase = "settlement";
      state.stoneContestSession!.pendingSettlement = {
        id: "stone-post", outcome: "defeat", fee: 0, payer: "player", prize: 0, timeMinutes: 50,
      };
      useGameStateStore.setState({ state });
      useGameStateStore.getState().commitStoneContestSettlementAction();
      expect(useGameStateStore.getState().state?.master.state.CFLAG[CFLAG_ID.勃起度２]).toBe(1234);
    });
  });

  it("queues authored MARK dialogue after the completed command session", () => {
    const previous = runtime.currentIntentDeps();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 900011,
      handler: (ctx) => {
        const next = runtime.cloneGameState(ctx.state as runtime.GameState);
        next.charas[1]!.state.MARK[MARK_ID.反発刻印] = 1;
        next.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
        return {
          state: next,
          events: [
            {
              kind: "NARRATION" as const,
              timestamp: ctx.now(),
              text: "command settled",
            },
          ],
          outcome: "ok" as const,
        };
      },
    });
    const router = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveMarkKojoDetailed: (_charaNum: number, level: number) => ({
        status: "resolved" as const,
        lines: [
          {
            text: `MARK level ${level}`,
            form: "PRINTFORMW" as const,
            line: 1,
          },
        ],
        effects: [],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    };

    try {
      runtime.configureIntent({ catalog, dialogueRouter: router });
      const state = buildInitialState(0);
      state.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
      useGameStateStore.setState({ state });

      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 900011,
      });

      const queued = useGameStateStore.getState();
      expect(queued.dialogueQueue.map((session) => session.owner)).toEqual([
        "command",
        "mark",
        "state",
      ]);
      expect(queued.pendingArrivalEvents?.some(
        (event) => event.kind === "NARRATION" && event.text === "command settled",
      )).toBe(true);
      expect(queued.state?.eventLog.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "MARK level 1",
      )).toBe(true);
      expect(queued.state?.eventLog.filter(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "MARK level 1",
      )).toHaveLength(1);

      useGameStateStore.getState().clearArrivalPopup();
      expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("mark");
      expect(useGameStateStore.getState().pendingArrivalEvents?.map(
        (event) => "text" in event ? event.text : "",
      )).toEqual(["MARK level 1"]);

      useGameStateStore.getState().clearArrivalPopup();
      expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("state");
      expect(useGameStateStore.getState().pendingArrivalEvents?.some(
        (event) => "text" in event && event.text.endsWith("被彻底激怒了。"),
      )).toBe(true);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it("queues an arrival encounter after the command dialogue that advanced time", () => {
    const previous = runtime.currentIntentDeps();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 900014,
      handler: (ctx) => {
        const next = runtime.cloneGameState(ctx.state as runtime.GameState);
        next.charas[2]!.location = next.master.location;
        return {
          state: next,
          events: [{
            kind: "DIALOGUE_LINE" as const,
            timestamp: ctx.now(),
            charaNum: 1,
            text: "command dialogue",
            form: "PRINTFORMW" as const,
          }],
          outcome: "ok" as const,
        };
      },
    });
    const router = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [{ text: "arrival dialogue", form: "PRINTFORMW" as const }],
    };

    try {
      runtime.configureIntent({ catalog, dialogueRouter: router as never });
      const state = buildInitialState(0);
      state.master.state.CFLAG[CFLAG_SLEEP] = 0;
      state.sleepSession = null;
      state.charas[2]!.location = "other-room";
      state.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
      useGameStateStore.setState({ state });

      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 900014,
      });

      const queued = useGameStateStore.getState();
      expect(queued.dialogueQueue.map((session) => session.owner)).toEqual(["command", "encounter"]);
      expect(queued.pendingArrivalEvents?.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "command dialogue",
      )).toBe(true);

      useGameStateStore.getState().clearArrivalPopup();
      expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("encounter");
      expect(useGameStateStore.getState().pendingArrivalEvents?.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "arrival dialogue",
      )).toBe(true);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

});

// Every arrival keeps the location greeting in the scene band and the
// character dialogue in the encounter session.
describe("splitArrivalKojo — unified arrival-dialogue routing", () => {
  const narration = (text: string): ObservationEvent => ({
    kind: "NARRATION",
    timestamp: 0,
    text,
  });
  const dialogue = (text: string): ObservationEvent => ({
    kind: "DIALOGUE_LINE",
    timestamp: 0,
    charaNum: 2,
    text,
  });

  it("routes the location greeting inline and character dialogue to the popup", () => {
    const { inline, popup } = splitArrivalKojo([
      narration("greeting narration"),
      dialogue("first line"),
      dialogue("second line"),
    ]);
    expect(inline.map((e) => e.kind)).toEqual(["NARRATION"]);
    expect(popup).not.toBeNull();
    expect(popup!.map((e) => e.kind)).toEqual(["DIALOGUE_LINE", "DIALOGUE_LINE"]);
  });

  it("with no DIALOGUE_LINE, everything stays inline (popup null)", () => {
    const { inline, popup } = splitArrivalKojo([narration("empty room")]);
    expect(inline).toHaveLength(1);
    expect(popup).toBeNull();
  });

  it("keeps work chatter in the scene even when an actual arrival dialogue is queued", () => {
    const working: ObservationEvent = { kind: "DIALOGUE_LINE", charaNum: 63, timestamp: 0,
      text: "正在卖药。", presentation: "ambient" };
    expect(splitArrivalKojo([working])).toEqual({ inline: [working], popup: null });
    const greeting = dialogue("琪露诺的回应");
    expect(splitArrivalKojo([greeting, working])).toEqual({ inline: [working], popup: [greeting] });
  });
});

describe("useGameStateStore — reset", () => {
  it("clears state, error, lastSavedAt", async () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    vi.spyOn(bridge, "saveState").mockResolvedValue(undefined);
    await useGameStateStore.getState().load(PROJECT);
    await useGameStateStore.getState().save(PROJECT);
    expect(useGameStateStore.getState().state).not.toBeNull();
    expect(useGameStateStore.getState().lastSavedAt).not.toBeNull();

    useGameStateStore.getState().reset();
    const s = useGameStateStore.getState();
    expect(s.state).toBeNull();
    expect(s.error).toBeNull();
    expect(s.lastSavedAt).toBeNull();
  });
});

describe("useGameStateStore — newGame", () => {
  it("builds a fresh state without IPC (fast path)", () => {
    useGameStateStore.getState().reset();
    expect(useGameStateStore.getState().state).toBeNull();
    useGameStateStore.getState().newGame();
    const s = useGameStateStore.getState();
    expect(s.state).not.toBeNull();
    expect(s.state!.master.location).toBeTruthy();
    expect(s.error).toBeNull();
  });
});

describe("useGameStateStore — outing choice lifecycle", () => {
  it("keeps EV2 inside the result frame until close, then commits it once", () => {
    const state = buildInitialState(0);
    state.outingEventSession = {
      kind: "outing-choice",
      eventId: 2,
      channel: "outing-return",
      startedAtTick: state.time.tickValue,
      rngSeed: 42,
      prompt: {
        kind: "ask_yn",
        question: "狸猫们发出了参加宴会的邀请。要加入吗？",
        opening: [{ kind: "dialogue", speaker: "妖怪狸", text: "「客人要不要一起喝几杯？」" }],
        options: [
          { id: "accept", label: "参加宴会" },
          { id: "decline", label: "无视并离开" },
        ],
      },
    };
    useGameStateStore.setState({ state });

    useGameStateStore.getState().resolveOutingChoiceAction("decline");
    const resolved = useGameStateStore.getState().state!;
    expect(resolved.outingEventSession?.kind).toBe("outing-choice-result");
    if (resolved.outingEventSession?.kind !== "outing-choice-result") {
      throw new Error("expected persisted outing result session");
    }
    const resultTexts = resolved.outingEventSession.resultEvents
      .filter((event) => "text" in event)
      .map((event) => event.text);
    expect(resultTexts.join("\n")).toContain("婉拒");
    expect(resolved.eventLog.some((event) =>
      "text" in event && resultTexts.includes(event.text))).toBe(false);

    useGameStateStore.getState().closeOutingChoiceResultAction();
    const closed = useGameStateStore.getState().state!;
    expect(closed.outingEventSession).toBeNull();
    const committedCount = closed.eventLog.filter((event) =>
      "text" in event && resultTexts.includes(event.text)).length;
    expect(committedCount).toBe(resultTexts.length);

    useGameStateStore.getState().closeOutingChoiceResultAction();
    const closedAgain = useGameStateStore.getState().state!;
    expect(closedAgain.eventLog.filter((event) =>
      "text" in event && resultTexts.includes(event.text))).toHaveLength(committedCount);
  });
});

describe("useGameStateStore — morning menu actions", () => {
  it("drops night-owned dialogue before opening the next day", () => {
    const s = buildInitialState(0);
    const stale: ObservationEvent = {
      kind: "DIALOGUE_LINE",
      timestamp: 0,
      charaNum: 1,
      text: "夜间结算残留",
      form: "PRINTFORML",
    };
    useGameStateStore.setState({
      state: s,
      dialogueQueue: [{
        id: "event:night",
        owner: "event",
        dayIndex: -1,
        priority: 90,
        interruptible: false,
        transcript: [stale],
        choice: null,
      }],
      pendingArrivalEvents: [stale],
    });

    useGameStateStore.getState().openEyesAction();

    expect(useGameStateStore.getState().dialogueQueue.flatMap((session) => session.transcript))
      .not.toContainEqual(stale);
    expect(useGameStateStore.getState().pendingArrivalEvents).not.toEqual([stale]);
  });

  it("puts same-room EVENT 2 morning dialogue into the popup queue", () => {
    const s = buildInitialState(0);
    s.homeLocation = "神社:霊夢私室";
    s.morningRanDay = undefined;
    s.master.location = s.homeLocation;
    const homeRoom = locationToRoomId(s.homeLocation) ?? 311;
    s.master.state.CFLAG[CFLAG_ID.初期位置] = homeRoom;
    s.master.state.CFLAG[CFLAG_ID.現在位置] = homeRoom;
    s.charas[1]!.location = s.homeLocation;
    s.charas[1]!.state.CFLAG[CFLAG_ID.初期位置] = homeRoom;
    s.charas[1]!.state.CFLAG[CFLAG_ID.現在位置] = homeRoom;
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    runtime.configureIntent({
      dialogueRouter: {
        collect: () => [],
        resolveEventKojo: (_charaNum: number, arm: number) => arm === 2
          ? [{ text: "早安，今天也请多关照。", form: "PRINTFORML", line: 1 }]
          : [],
        resolveSpEventKojo: () => [],
      } as never,
    });
    useGameStateStore.setState({ state: s, dialogueQueue: [] });

    useGameStateStore.getState().openEyesAction();

    expect(useGameStateStore.getState().dialogueQueue.flatMap((session) => session.transcript))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "DIALOGUE_LINE", charaNum: 1, text: "早安，今天也请多关照。" }),
      ]));
    const after = useGameStateStore.getState().state!;
    expect(after.eventLog.some((event) => event.kind === "DIALOGUE_LINE" && event.text === "早安，今天也请多关照。"))
      .toBe(false);
    expect(useGameStateStore.getState().dialogueQueue.flatMap((session) => session.transcript)
      .filter((event) => event.kind === "DIALOGUE_LINE" && event.text === "早安，今天也请多关照。")).toHaveLength(1);
  });

  it("keeps morning EVENT 2 dialogue queued when [100] is pressed after sleep settlement", () => {
    const s = buildInitialState(0);
    s.morningRanDay = s.time.dayIndex;
    const morningLine: ObservationEvent = {
      kind: "DIALOGUE_LINE",
      timestamp: 1,
      charaNum: 1,
      text: "%MASTER%睁开眼，眼前是灵梦的面庞。",
      form: "PRINTFORMDL",
    };
    useGameStateStore.setState({
      state: s,
      dialogueQueue: [{
        id: "event:morning",
        owner: "event",
        dayIndex: s.time.dayIndex,
        priority: 90,
        interruptible: false,
        transcript: [morningLine],
        choice: null,
      }],
      pendingArrivalEvents: [morningLine],
      pendingKojoChoice: null,
    });

    useGameStateStore.getState().openEyesAction();

    expect(useGameStateStore.getState().dialogueQueue.flatMap((session) => session.transcript))
      .toContainEqual(morningLine);
    expect(useGameStateStore.getState().dialogueQueue.every((session) =>
      session.dayIndex === s.time.dayIndex)).toBe(true);
  });

  it("finishSleepAction resolves a pending sleep session through the live router path", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 480, forced: true };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.dailyEventLastRunDay = s.time.dayIndex + 1;
    useGameStateStore.setState({ state: s });

    expect(() => useGameStateStore.getState().finishSleepAction()).not.toThrow();

    const after = useGameStateStore.getState().state!;
    expect(after.sleepSession).toBeNull();
    expect(after.master.state.CFLAG[CFLAG_SLEEP]).toBe(0);
    expect(after.eventLog.length).toBeGreaterThan(s.eventLog.length);
    const nightEvents = after.nightReport ?? [];
    expect(after.eventLog.some((event) => nightEvents.includes(event))).toBe(false);
  });

  it("P0-1: a throwing finishPlayerSleep rolls back partial settlement before waking", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 480, forced: true };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    const beforeTick = s.time.tickValue;
    const beforeMoney = s.money;
    useGameStateStore.setState({ state: s });

    // Force the settlement pipeline to throw (simulating a DAYEVENT/router
    // regression). Previously this skipped set() 鈫?sleepSession stayed set 鈫?    // NightSettlementScreen was permanently pending (auto-settlement dead).
    const spy = vi
      .spyOn(runtime, "finishPlayerSleep")
      .mockImplementation((state) => {
        // Simulate a throw after real settlement writes have begun.
        state.time.tickValue += 1440;
        state.money += 999;
        throw new Error("boom");
      });

    expect(() => useGameStateStore.getState().finishSleepAction()).not.toThrow();

    const after = useGameStateStore.getState();
    expect(after.state!.sleepSession).toBeNull();
    expect(after.state!.master.state.CFLAG[CFLAG_SLEEP]).toBe(0);
    expect(after.error).toMatch(/sleep settlement failed.*boom/);
    expect(after.state!.time.tickValue).toBe(beforeTick);
    expect(after.state!.money).toBe(beforeMoney);
    // The fallback narration is still pushed so the player sees why they woke.
    expect(
      after.state!.eventLog.some(
        (e) => e.kind === "NARRATION" && /夜间结算出现异常/.test(e.text),
      ),
    ).toBe(true);

    spy.mockRestore();
  });

  it("DAILY_EV0 prompt rolls back the whole settlement and resumes once", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 480, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    const beforeTick = s.time.tickValue;
    const beforeMoney = s.money;
    useGameStateStore.setState({ state: s });

    const spy = vi.spyOn(runtime, "finishPlayerSleep").mockImplementation(
      (state, now, _router, _rng, dailyEvent) => {
        const events = [] as ReturnType<typeof runtime.finishPlayerSleep>;
        state.time.tickValue += 1440;
        state.money += 999;
        if (dailyEvent?.answer?.kind !== "ask_yn") {
          events.pendingDailyEvent = {
            eventId: 0,
            prompt: { kind: "ask_yn", question: "教训妖精吗？", options: [{ id: 1, label: "是" }, { id: 0, label: "否" }] },
            previewEvents: [],
            session: {
              kind: "ev0-fairy-punishment",
              eventId: 0,
              eventDay: state.time.dayIndex + 1,
              sleepSeed: dailyEvent?.sleepSeed ?? 0,
              phase: "punishment-choice",
            },
          };
          return events;
        }
        state.dailyEventSession = undefined;
        state.sleepSession = null;
        state.master.state.CFLAG[CFLAG_SLEEP] = 0;
        events.push({ kind: "NARRATION", timestamp: now(), text: `fairy:${dailyEvent.answer.value}` });
        return events;
      },
    );

    useGameStateStore.getState().finishSleepAction();
    const paused = useGameStateStore.getState().state!;
    expect(paused.dailyEventSession?.eventId).toBe(0);
    expect(paused.sleepSession).not.toBeNull();
    expect(paused.time.tickValue).toBe(beforeTick);
    expect(paused.money).toBe(beforeMoney);

    useGameStateStore.getState().resolveDailyEventPromptAction(false);
    const finished = useGameStateStore.getState().state!;
    expect(finished.dailyEventSession).toBeUndefined();
    expect(finished.sleepSession).toBeNull();
    expect(finished.time.tickValue).toBe(beforeTick + 1440);
    expect(finished.money).toBe(beforeMoney + 999);
    expect(finished.eventLog.filter((event) => event.kind === "NARRATION" && event.text === "fairy:false")).toHaveLength(1);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("P0-1: DAYEVENT SP_EVENT choices pause and resume without re-running settlement", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;

    const spy = vi.spyOn(runtime, "finishPlayerSleep").mockImplementation((state, now, router) => {
      const target = state.charas[1]!;
      target.state.PALAM[DAYEVENT_PALAM_OBEDIENCE] = (target.state.PALAM[DAYEVENT_PALAM_OBEDIENCE] ?? 0) + 1500;
      const lines = router?.resolveSpEventKojo(1, 1, state, { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }, [4, 1]) ?? [];
      state.sleepSession = null;
      state.master.state.CFLAG[CFLAG_SLEEP] = 0;
      return lines.map((line) => ({
        kind: "DIALOGUE_LINE" as const,
        timestamp: now(),
        charaNum: 1,
        text: line.text,
        form: line.form,
      }));
    });

    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveSpEventKojoInteractive: (
        charaNum: number,
        subid: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || subid !== 1) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "DAYEVENT pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[stay]" }, { label: "[leave]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `DAYEVENT picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().finishSleepAction();
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "dayevent",
      charaNum: 1,
      subid: 1,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "DAYEVENT pre-choice")).toBe(true);
    const afterSettlement = paused.state!.charas[1]!.state.PALAM[DAYEVENT_PALAM_OBEDIENCE] ?? 0;
    expect(afterSettlement).toBeGreaterThan(0);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    expect(resumed.state!.charas[1]!.state.PALAM[DAYEVENT_PALAM_OBEDIENCE]).toBe(afterSettlement);
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("DAYEVENT pre-choice");
    expect(allText).toContain("DAYEVENT picked 1");
    spy.mockRestore();
  });

  it("P0-1: EVENT kojo choices pause and resume without re-running settlement", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    let settlementRuns = 0;
    const spy = vi.spyOn(runtime, "finishPlayerSleep").mockImplementation((state, now, router) => {
      settlementRuns += 1;
      state.sleepSession = null;
      const lines = router?.resolveEventKojo(1, 2, state, { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }, [1, 1]) ?? [];
      return lines.map((line) => ({
        kind: "DIALOGUE_LINE" as const,
        timestamp: now(),
        charaNum: 1,
        text: line.text,
        form: line.form,
      }));
    });
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 2) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "EVENT pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[yes]" }, { label: "[no]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `EVENT picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().finishSleepAction();
    expect(useGameStateStore.getState().pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 2,
      choices: [],
    });
    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    expect(settlementRuns).toBe(1);
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("EVENT pre-choice");
    expect(allText).toContain("EVENT picked 1");
    spy.mockRestore();
  });

  it("P0-1: real sleep settlement captures EVENT31 tsubuyaki choices", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    // This case isolates the EVENT 31 continuation. Mark the modular daily
    // event table as already settled for the wake day so it cannot own the
    // earlier continuation boundary.
    s.dailyEventLastRunDay = s.time.dayIndex + 1;
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 31) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "TSUBUYAKI pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[listen]" }, { label: "[sleep]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `TSUBUYAKI picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().finishSleepAction();
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 31,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "TSUBUYAKI pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("TSUBUYAKI pre-choice");
    expect(allText).toContain("TSUBUYAKI picked 1");
  });

  it("sleep fast-forward settles work without exposing unobserved EVENT13 dialogue", () => {
    const s = buildInitialState(0);
    s.time = { ...s.time, tickValue: 1000, hourOfDay: 16 };
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 1020, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.dailyEventLastRunDay = s.time.dayIndex + 1;
    s.master.location = s.homeLocation!;
    s.charas[1]!.location = s.homeLocation!;
    s.charas[1]!.homeLocation = "test-home";
    s.charas[1]!.state.CFLAG[CFLAG_SLEEP] = 0;
    s.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    s.charas[1]!.state.CFLAG[325] = 5; // 行動=working before projection; no active work at 17:00 -> EVENT13 end.
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 13) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "SCHEDULE pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[bye]" }, { label: "[stay]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `SCHEDULE picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    // finishSleepAction salts the sleep/schedule seed with Math.random. This
    // fixture tests work completion, so pin the sleep/schedule seed to keep
    // the expected wake-up action reproducible.
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      useGameStateStore.getState().finishSleepAction();
      const settled = useGameStateStore.getState();
      expect(settled.pendingKojoChoice).toBeNull();
      expect(settled.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text.includes("SCHEDULE"))).not.toBe(true);
      expect(settled.state!.charas[1]!.state.CFLAG[325]).toBe(0);
    } finally { random.mockRestore(); }
  });

  it("P0-1: real sleep settlement captures EVENT22 onanism choices", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.dailyEventLastRunDay = s.time.dayIndex + 1;
    s.charas[1]!.state.CFLAG[CFLAG_PENT_UP] = 1000;
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 22) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "ONANISM pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[watch]" }, { label: "[leave]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `ONANISM picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().finishSleepAction();
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 22,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "ONANISM pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("ONANISM pre-choice");
    expect(allText).toContain("ONANISM picked 1");
  });

  it("P0-1: real sleep settlement captures EVENT21 fall-state choices", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.dailyEventLastRunDay = s.time.dayIndex + 1;
    s.charas[1]!.state.CFLAG[CFLAG_FAVOR] = 3000;
    s.charas[1]!.state.CFLAG[CFLAG_TRUST] = 700;
    s.charas[1]!.state.ABL[ABL_INTIMACY] = 10;
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 21) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "FALL pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[accept]" }, { label: "[wait]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `FALL picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().finishSleepAction();
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 21,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "FALL pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("FALL pre-choice");
    expect(allText).toContain("FALL picked 1");
  });

  it("keeps diary page menus in the active book and never replays a cached choice", () => {
    const state = buildInitialState(0);
    state.diaryMaxPage = { 1: 8 };
    state.diaryFlags = { 1: { 1: 1, 5: 3, 8: 2 } };
    state.diaryPageSet = { 1: { 1: 1, 3: 5 } };
    const start: ObservationEvent = { kind: "NARRATION", surface: "diary", timestamp: 1,
      text: "首页", diary: { kind: "authored", bookTitle: "灵梦的日记", pageId: "authored:1", authorId: 1,
        body: "首页", authoredSlot: 1, contents: [{ slot: 1, unread: false }, { slot: 3, unread: true }] } };
    const render = vi.fn((_id: number, page: number, _s: runtime.GameState, rng: { int(max: number): number },
      args: number[], choices: number[], mode: string) => {
      expect([page, args, mode]).toEqual([5, [5, 3], "指令"]);
      return { status: "resolved", unsupportedEffects: [], unsupportedPredicates: [], diagnostics: [],
        pending: choices.length ? null : { line: 1, options: [{ label: "看" }, { label: "等" }] },
        lines: [{ text: choices.length ? "选择" + choices[0] : "先做选择", line: 1, form: "PRINTFORML" }],
        effects: [{ kind: "memory", memory: "ONCE", charaNum: 1, key: "第五页" + rng.int(1) }] };
    });
    runtime.configureIntent({ dialogueRouter: {
      hasDiaryKojo: () => true, resolveDiaryKojoInteractive: render,
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
    } as never });
    useGameStateStore.setState({ state, pendingArrivalEvents: [start], pendingKojoChoice: null,
      dialogueQueue: [{ id: "book", owner: "command", priority: 90, interruptible: false, transcript: [start], choice: null }] });
    const ui = useGameStateStore.getState;
    ui().turnDiaryPageAction("stale", 3);
    ui().turnDiaryPageAction("book", 8);
    expect(render).not.toHaveBeenCalled();
    ui().turnDiaryPageAction("book", 3);
    expect(ui().pendingKojoChoice).toMatchObject({ kind: "diary", page: 5 });
    expect(ui().state?.diaryFlags?.[1]?.[5]).toBe(3);
    expect(ui().state?.kojoMemory?.[1]?.once["第五页0"]).toBeUndefined();
    ui().resolveKojoChoiceAction(5);
    expect(render).toHaveBeenCalledTimes(1);
    ui().resolveKojoChoiceAction(1);
    expect(ui().pendingKojoChoice).toBeNull();
    expect(ui().state?.diaryFlags?.[1]).toEqual({ 1: 1, 5: 1, 8: 2 });
    expect(ui().state?.kojoMemory?.[1]?.once["第五页0"]).toBe(true);
    expect(ui().pendingArrivalEvents?.at(-1)).toMatchObject({ diary: { body: "选择1", authoredSlot: 3 } });
    ui().turnDiaryPageAction("book", 1);
    expect(ui().pendingArrivalEvents?.at(-1)).toMatchObject({ diary: { body: "首页",
      contents: [{ slot: 1, unread: false }, { slot: 3, unread: false }] } });
    ui().turnDiaryPageAction("book", 3);
    expect(ui().pendingArrivalEvents?.at(-1)).toMatchObject({ diary: { body: "选择1" } });
    expect(render).toHaveBeenCalledTimes(2);
    expect(ui().state?.time).toEqual(state.time);
  });

  it.each(["text", "choice", "choice-first"])("retries an unread diary page once its prerequisite is read (%s)", (mode) => {
    const state = buildInitialState(0);
    state.diaryMaxPage = { 1: 3 };
    state.diaryFlags = { 1: { 1: 1, 2: 3, 3: 3 } };
    state.diaryPageSet = { 1: { 1: 1, 2: 2, 3: 3 } };
    const start: ObservationEvent = { kind: "NARRATION", surface: "diary", timestamp: 1,
      text: "首页", diary: { kind: "authored", bookTitle: "灵梦的日记", pageId: "authored:1", authorId: 1,
        body: "首页", authoredSlot: 1, contents: [1, 2, 3].map(slot => ({ slot, unread: slot !== 1 })) } };
    const line = (text: string): KojoNode => ({ type: "lines", lines: [{ form: "PRINTFORMW", line: 1, text }] });
    const choice: KojoNode = { type: "choice", line: 2, options: [
      { label: "看附记", value: "0", body: line("附记") }, { label: "看后记", value: "1", body: line("后记") },
    ] };
    const answer: KojoNode = mode === "text" ? line("附记") : mode === "choice-first"
      ? choice : { type: "seq", children: [line("翻开夹页"), choice] };
    const body = mode === "choice" ? "翻开夹页\n附记" : "附记";
    const router = createBrowserKojoRouter({ byChara: { 1: {
      byCommand: {}, byDiaryExist: { type: "return", line: 1, value: { kind: "number", value: 1 } },
      byDiaryText: { 0: { type: "if", arms: [
        { predicate: { kind: "arg_eq", index: 0, value: 3 }, body: line("前言") },
        { predicate: { kind: "compare", op: "==", right: { kind: "number", value: 1 },
          left: { kind: "diary_flag", subject: { kind: "number", value: 1 }, page: { kind: "number", value: 3 } },
        }, body: answer },
      ] } },
    } } });
    const render = vi.fn(router.resolveDiaryKojoInteractive!);
    runtime.configureIntent({ dialogueRouter: { ...router, resolveDiaryKojoInteractive: render } });
    useGameStateStore.setState({ state, pendingArrivalEvents: [start], pendingKojoChoice: null,
      dialogueQueue: [{ id: "book", owner: "command", priority: 90, interruptible: false, transcript: [start], choice: null }] });
    const ui = useGameStateStore.getState;
    ui().turnDiaryPageAction("book", 2);
    expect(ui().pendingArrivalEvents?.at(-1)).toMatchObject({ diary: { body: "这一页暂时无法阅读。", unread: true } });
    expect(ui().state?.diaryFlags?.[1]?.[2]).toBe(3);
    ui().turnDiaryPageAction("book", 3);
    expect(ui().state?.diaryFlags?.[1]?.[3]).toBe(1);
    ui().turnDiaryPageAction("book", 2);
    if (mode !== "text") {
      expect(ui().pendingKojoChoice).toMatchObject({ kind: "diary", page: 2 });
      expect(ui().state?.diaryFlags?.[1]?.[2]).toBe(3);
      ui().resolveKojoChoiceAction(0);
    }
    expect(ui().pendingArrivalEvents?.at(-1)).toMatchObject({ diary: { body, unread: false } });
    expect(ui().pendingArrivalEvents).toHaveLength(3);
    expect(ui().state?.diaryFlags?.[1]?.[2]).toBe(1);
    render.mockClear();
    ui().turnDiaryPageAction("book", 3);
    ui().turnDiaryPageAction("book", 2);
    expect(ui().pendingArrivalEvents?.at(-1)).toMatchObject({ diary: { body } });
    expect(render).not.toHaveBeenCalled();
  });

  it("holds detailed diary effects until the player answers, replaying the original mode, state and random cursor", () => {
    const s = buildInitialState(0);
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    const input = s.money;
    const observed: unknown[] = [];
    const autoPick = vi.fn(() => { throw Error("noninteractive default was selected"); });
    const hooks = {
      resolveDailyKojoInteractive: vi.fn(), resolveDayEventCondition: vi.fn(),
      resolvePalamKojoDetailed: vi.fn(), resolveDiaryHook: vi.fn(), resolveMarkKojoDetailed: vi.fn(),
    };
    const stubRouter = {
      ...hooks,
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      resolveSpEventKojoInteractive: () => ({ lines: [], pending: null }),
      resolveDiaryKojoDetailed: autoPick, resolveDiaryKojo: autoPick,
      resolveDiaryKojoInteractive: (_id: number, _page: number, state: runtime.GameState,
        rng: { int(max: number): number }, _args: number[], picks: number[], mode: string) => {
        observed.push([mode, state.money, rng.int(1000000)]);
        return {
          status: "resolved", unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
          effects: [{ kind: "memory", memory: "ONCE", key: "read", charaNum: 1 }],
          lines: [{ text: picks.length ? "page answer " + picks[0] : "page", form: "PRINTFORML", line: 1 }],
          pending: picks.length ? null : { line: 2, options: [{ label: "one" }, { label: "two" }] },
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });
    const settlement = vi.spyOn(runtime, "finishPlayerSleep").mockImplementation((state, now, router, rng) => {
      rng!.int(2);
      for (const name of Object.keys(hooks)) expect(router?.[name as keyof typeof router]).toBeTypeOf("function");
      const page = router!.resolveDiaryKojoDetailed!(1, 5, state, rng!, [5, 2], "デイリー");
      expect(page.effects).toEqual([]);
      state.money += 100;
      state.sleepSession = null;
      return page.lines.map(line => ({ kind: "DIALOGUE_LINE" as const, timestamp: now(), charaNum: 1, text: line.text, form: line.form }));
    });
    try {
      useGameStateStore.getState().finishSleepAction();
      expect(useGameStateStore.getState().pendingKojoChoice).toMatchObject({ kind: "diary", page: 5 });
      expect(useGameStateStore.getState().state?.kojoMemory?.[1]?.once.read).toBeUndefined();
      useGameStateStore.getState().resolveKojoChoiceAction(1);
      const resumed = useGameStateStore.getState();
      expect(observed).toHaveLength(2);
      expect(observed[0]).toEqual(["デイリー", input, expect.any(Number)]);
      expect(observed[1]).toEqual(observed[0]);
      expect(resumed.pendingKojoChoice).toBeNull();
      expect(resumed.state?.kojoMemory?.[1]?.once.read).toBe(true);
      expect(resumed.state?.money).toBe(input + 100);
      expect(settlement).toHaveBeenCalledOnce();
      expect(autoPick).not.toHaveBeenCalled();
    } finally { settlement.mockRestore(); }
  });

  it("P0-1: diary kojo choices pause and resume without re-running settlement", () => {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 420, forced: false };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    let settlementRuns = 0;
    const spy = vi.spyOn(runtime, "finishPlayerSleep").mockImplementation((state, now, router) => {
      settlementRuns += 1;
      state.sleepSession = null;
      const lines = router?.resolveDiaryKojo?.(1, 5, state, { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }, [5, 1]) ?? [];
      return lines.map((line) => ({
        kind: "DIALOGUE_LINE" as const,
        timestamp: now(),
        charaNum: 1,
        text: line.text,
        form: line.form,
      }));
    });
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveDiaryKojo: () => [],
      resolveDiaryKojoInteractive: (
        charaNum: number,
        page: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || page !== 5) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "DIARY pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[read]" }, { label: "[close]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `DIARY picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().finishSleepAction();
    expect(useGameStateStore.getState().pendingKojoChoice).toMatchObject({
      kind: "diary",
      charaNum: 1,
      page: 5,
      choices: [],
    });
    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    expect(settlementRuns).toBe(1);
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("DIARY pre-choice");
    expect(allText).toContain("DIARY picked 1");
    spy.mockRestore();
  });

  it("[100] 鐫佸紑鐪肩潧 appends the new-day narration only when clicked", () => {
    useGameStateStore.getState().newGame();
    useGameStateStore.getState().openEyesAction();
    const s = useGameStateStore.getState().state!;
    const last = s.eventLog[s.eventLog.length - 1]!;
    expect(last.kind).toBe("NARRATION");
    if (last.kind !== "NARRATION") throw new Error("narrow");
    expect(last.text).toContain("睁开眼睛");
  });

  it("6b/S2: opening eyes clears sleepSession without moving the clock backward", () => {
    useGameStateStore.getState().newGame();
    const before = useGameStateStore.getState().state!;
    // A new game has a sleepSession (slice 6b); it starts at 08:00 while
    // masterWakeMinute is 07:00.
    expect(before.sleepSession).not.toBeNull();
    const tickBefore = before.time.tickValue;
    expect(tickBefore).toBe(480);
    useGameStateStore.getState().openEyesAction();
    const after = useGameStateStore.getState().state!;
    expect(after.sleepSession).toBeNull();
    // Opening eyes never pulls the clock backward: target 420 <= current 480
    // is a no-op, so the clock remains at 480.
    expect(after.time.tickValue).toBe(480);
    expect(after.time.hourOfDay).toBe(8);
    // No backward movement.
    expect(after.time.tickValue).toBeGreaterThanOrEqual(tickBefore);
  });

  it("P0-1: openEyesAction captures morning EVENT2 choices", () => {
    const s = buildInitialState(0);
    s.master.location = "elsewhere";
    s.charas[1]!.location = s.homeLocation!;
    s.charas[1]!.state.CFLAG[CFLAG_SLEEP] = 0;
    s.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 2) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "OHAYO pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[morning]" }, { label: "[quiet]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `OHAYO picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().openEyesAction();
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 2,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "OHAYO pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("OHAYO pre-choice");
    expect(allText).toContain("OHAYO picked 1");
  });

  it("openEyesAction queues an ordinary morning EVENT2 line in the interaction box", () => {
    const s = buildInitialState(0);
    s.master.location = "elsewhere";
    s.charas[1]!.location = s.homeLocation!;
    s.charas[1]!.state.CFLAG[CFLAG_SLEEP] = 0;
    s.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    runtime.configureIntent({
      dialogueRouter: {
        collect: () => [],
        resolveSpEventKojo: () => [],
        resolveEventKojo: (charaNum: number, arm: number) =>
          charaNum === 1 && arm === 2
            ? [{ text: "早安，终于醒了。", form: "PRINTFORML" as const, line: 1 }]
            : [],
      } as never,
    });
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().openEyesAction();

    const current = useGameStateStore.getState();
    expect(current.dialogueQueue[0]?.owner).toBe("event");
    expect(current.pendingArrivalEvents?.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "早安，终于醒了。",
    )).toBe(true);
  });

  it("闅欓棿鍟嗗簵 purchase uses the real shopBuy backend (money 鈫?item)", () => {
    useGameStateStore.getState().newGame();
    const before = useGameStateStore.getState().state!;
    const moneyBefore = before.money;
    const result = useGameStateStore.getState().buyCatalogItemAction(40, 1);
    const after = useGameStateStore.getState().state!;
    expect(result.ok).toBe(true);
    expect(after.money).toBe(moneyBefore - result.total);
    expect(itemCount(after, 40)).toBe(1);
    expect(after.eventLog.some((e) => e.kind === "NARRATION" && /隙间商店/.test(e.text))).toBe(true);
  });

  it("keeps failed mixed orders out of the save and logs exactly one successful checkout", () => {
    const state = buildInitialState(0);
    state.money = 1000;
    state.items = {};
    useGameStateStore.setState({ state });
    const buy = useGameStateStore.getState().buyCatalogBatchAction;
    expect(buy([{ itemId: 40, qty: 3 }, { itemId: 45, qty: 2 }]).ok).toBe(false);
    expect(useGameStateStore.getState().state).toBe(state);
    expect(buy([{ itemId: 40, qty: 2 }, { itemId: 45, qty: 4 }])).toMatchObject({ ok: true, total: 1000 });
    const current = useGameStateStore.getState().state!;
    expect(current.money).toBe(0);
    expect(current.items).toMatchObject({ 40: 2, 45: 4 });
    expect(current.eventLog).toHaveLength(state.eventLog.length + 1);
    expect(current.eventLog.at(-1)).toMatchObject({ kind: "NARRATION", text: expect.stringMatching(/隙间商店.*×2.*×4/) });
  });

  it("SHOP [104] item use consumes stock and commits COMF490 recovery/time effects", () => {
    useGameStateStore.getState().newGame();
    const seeded = runtime.cloneGameState(useGameStateStore.getState().state!);
    seeded.items = { ...seeded.items, 121: 1 };
    seeded.master.state.MAXBASE[BASE_ID.体力] = 1000;
    seeded.master.state.MAXBASE[BASE_ID.気力] = 1000;
    seeded.master.state.BASE[BASE_ID.体力] = 100;
    seeded.master.state.BASE[BASE_ID.気力] = 100;
    const tickBefore = seeded.time.tickValue;
    useGameStateStore.setState({ state: seeded });

    const result = useGameStateStore.getState().useInventoryItemAction(121);
    const after = useGameStateStore.getState().state!;
    expect(result.ok).toBe(true);
    expect(itemCount(after, 121)).toBe(0);
    expect(after.master.state.BASE[BASE_ID.体力]).toBe(400);
    expect(after.master.state.BASE[BASE_ID.気力]).toBe(400);
    expect(after.time.tickValue).toBe(tickBefore + 5);
    expect(after.eventLog.at(-1)).toMatchObject({ kind: "NARRATION", text: "吃巧克力。" });
  });

  it("灞呬綇鐜璁惧畾 updates the wake minute used by sleep", () => {
    useGameStateStore.getState().newGame();
    const before = useGameStateStore.getState().state!.eventLog.length;
    useGameStateStore.getState().setWakeMinuteAction(420);
    const after = useGameStateStore.getState().state!;
    expect(after.masterWakeMinute).toBe(420);
    expect(after.eventLog).toHaveLength(before + 1);
    expect(after.eventLog[after.eventLog.length - 1]).toMatchObject({
      kind: "NARRATION",
      text: "起床预定时刻设定为 07:00。",
    });
  });

  it("P1-1: setHomeLocationAction writes the home location", () => {
    useGameStateStore.getState().newGame();
    const before = useGameStateStore.getState().state!.eventLog.length;
    useGameStateStore.getState().setHomeLocationAction("test-home");
    const after = useGameStateStore.getState().state!;
    expect(after.homeLocation).toBe("test-home");
    expect(after.master.homeLocation).toBe("test-home");
    expect(after.eventLog).toHaveLength(before + 1);
    expect(after.eventLog[after.eventLog.length - 1]).toMatchObject({
      kind: "NARRATION",
      text: expect.stringContaining("test-home"),
    });
  });
});

// 睁眼等待门 — the agent-night sidecar is no longer truncated at day-break:
// openEyes awaits it, the morning menu surfaces nightCycleStatus, and the
// 「不再等待」 escape hatch cancels it.
describe("useGameStateStore — agent night wait gate", () => {
  function envelope(request: { user: string }): { charaNum: number; dayIndex: number; contextHash: string } {
    const charaNum = Number(request.user.match(/"charaNum"\s*:\s*(\d+)/)?.[1]);
    const dayIndex = Number(request.user.match(/"dayIndex"\s*:\s*(\d+)/)?.[1]);
    const contextHash = request.user.match(/"contextHash"\s*:\s*"([^"]+)"/)?.[1] ?? "";
    return { charaNum, dayIndex, contextHash };
  }

  function responseFor(request: { user: string }): string {
    return JSON.stringify({
      schemaVersion: 2,
      ...envelope(request),
      attitudeToPlayer: { text: "我愿意按自己的步调继续了解主人公。" },
      interestingEvent: null,
      nextTendency: { text: "明天想先完成自己的日常，再看看有没有机会说话。" },
      diaryText: "今天安安静静地过完了。偶尔想起和那个人说过的话，心里并不觉得讨厌。明天若还能碰见，也许可以照自己的步调，再多聊上几句。",
    });
  }

  function setupNightState() {
    const s = buildInitialState(0);
    s.sleepSession = { startedAtTick: s.time.tickValue, requestedWakeMinute: 480, forced: true };
    s.master.state.CFLAG[CFLAG_SLEEP] = 1;
    s.dailyEventLastRunDay = s.time.dayIndex + 1;
    s.agentRuntime!.settings.masterEnabled = true;
    s.agentRuntime!.activeRoster = [1];
    s.agentRuntime!.previousRoster = [1];
    // Pin roster selection to the post-settlement day so the night pipeline's
    // selectRosterAtNight cannot expand activeRoster past our single chara —
    // keeps the provider call count deterministic for the gate assertions.
    s.agentRuntime!.rosterSelectedDay = s.time.dayIndex + 1;
    useAiStore.setState({
      settings: { ...DEFAULT_AI_SETTINGS, enabled: true, baseUrl: "http://example.test/v1", model: "test-model" },
    });
    useGameStateStore.setState({ state: s });
    return s;
  }

  it("archives prior actual evidence at dawn with the model disabled", async () => {
    const s = setupNightState();
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: false } });
    const tick = s.time.tickValue - 5;
    const receipt = { id: "actual-dawn-receipt", schemaVersion: 1 as const, factClass: "runtime-hard" as const,
      kind: "character-interaction" as const, startTick: tick, endTick: tick, actorIds: [0, 1],
      participantIds: [0, 1], locationIds: ["神社:境内"], visibility: { participantIds: [0, 1], witnessIds: [], public: false },
      sourceIds: ["actual-dawn-receipt"], contextHash: "actual-dawn-context", payload: { summary: "两人当面确认了来访。" } };
    s.acceptedExperiences = [receipt];
    stageWorldMemory(s, receipt);
    const complete = vi.fn(async () => "{}");
    configureAgentNightProviderForTests({ complete });
    useGameStateStore.getState().finishSleepAction();
    await useGameStateStore.getState().awaitNightCycle();
    const after = useGameStateStore.getState().state!;
    expect(after.agentRuntime!.pendingWorldEvidence).toEqual([]);
    expect(archivedCharacterBlocks(after.agentRuntime, 1).some(block => block.record.sourceId === "world-evidence:actual-dawn-receipt")).toBe(true);
    expect(complete).not.toHaveBeenCalled();
  });

  afterEach(() => {
    configureAgentNightProviderForTests(null);
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS } });
  });

  it("awaitNightCycle resolves immediately when no cycle has been launched", async () => {
    await expect(useGameStateStore.getState().awaitNightCycle()).resolves.toBeUndefined();
  });

  it("tracks nightCycleStatus and resolves the wait after the cycle commits", async () => {
    setupNightState();
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => responseFor(request),
    });

    useGameStateStore.getState().finishSleepAction();

    // The wait gate exists the moment the synchronous settlement returns.
    const wait = useGameStateStore.getState().awaitNightCycle();
    await expect(wait).resolves.toBeUndefined();
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().nightCycleStatus).toBeNull();
    });
    // The night generation really committed (not silently dropped).
    const after = useGameStateStore.getState().state!;
    expect(after.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
    expect(after.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
  });

  it("keeps day-break gated after Agent Night finishes until automatic L3 settles", async () => {
    setupNightState();
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => responseFor(request),
    });
    const originalNarrativeAction = useGameStateStore.getState().runNarrativeDirectorAction;
    let finishNarrative!: (accepted: boolean) => void;
    const narrativeAction = vi.fn(() => new Promise<boolean>((resolve) => {
      finishNarrative = resolve;
    }));
    useGameStateStore.setState({ runNarrativeDirectorAction: narrativeAction });

    try {
      useGameStateStore.getState().finishSleepAction();
      await vi.waitFor(() => expect(narrativeAction).toHaveBeenCalledWith({ allowFree: true, autoSelect: true }));
      await vi.waitFor(() => {
        expect(useGameStateStore.getState().state!.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
      });

      let dayBreakReleased = false;
      const wait = useGameStateStore.getState().awaitNightCycle().then(() => {
        dayBreakReleased = true;
      });
      await Promise.resolve();
      expect(dayBreakReleased).toBe(false);
      expect(useGameStateStore.getState().nightCycleStatus?.running).toBe(true);

      finishNarrative(true);
      await wait;
      expect(dayBreakReleased).toBe(true);
      expect(useGameStateStore.getState().nightCycleStatus).toBeNull();
    } finally {
      useGameStateStore.setState({ runNarrativeDirectorAction: originalNarrativeAction });
    }
  });

  it("openEyesAction no longer aborts an in-flight night cycle", async () => {
    setupNightState();
    let providerSignal: AbortSignal | undefined;
    let finish!: () => void;
    configureAgentNightProviderForTests({
      complete: (request: { user: string }, signal?: AbortSignal) => {
        providerSignal = signal;
        return new Promise<string>((resolve) => { finish = () => resolve(responseFor(request)); });
      },
    });

    useGameStateStore.getState().finishSleepAction();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));

    // Direct action call (no handler-level wait) must NOT cancel the cycle —
    // the old contract aborted it here and dropped the whole night's work.
    useGameStateStore.getState().openEyesAction();
    expect(providerSignal?.aborted).toBe(false);

    finish();
    await useGameStateStore.getState().awaitNightCycle();
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().state!.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
    });
  });

  it("abandonNightCycleAction cancels a pending cycle and settles the wait", async () => {
    setupNightState();
    let providerSignal: AbortSignal | undefined;
    configureAgentNightProviderForTests({
      complete: (_request: { user: string }, signal?: AbortSignal) => {
        providerSignal = signal;
        return new Promise<string>((_resolve, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
      },
    });

    useGameStateStore.getState().finishSleepAction();
    await vi.waitFor(() => expect(useGameStateStore.getState().nightCycleStatus?.running).toBe(true));
    const wait = useGameStateStore.getState().awaitNightCycle();

    useGameStateStore.getState().abandonNightCycleAction();

    await expect(wait).resolves.toBeUndefined();
    await vi.waitFor(() => expect(useGameStateStore.getState().nightCycleStatus).toBeNull());
    expect(providerSignal?.aborted).toBe(true);
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().state!.agentRuntime!.cognitions).toEqual({});
    });
  });

  it("waits for an in-flight diary before serializing a manual save", async () => {
    setupNightState();
    useAiStore.getState().updateSettings({ dialogueActionApiKey: "test-diary-key" });
    vi.spyOn(aiTransport, "providerResponse").mockResolvedValue({ ok: true, json: async () => ({
      answers: { diary: { type: "choice", choice: "write" } },
    }) } as Response);
    let finish!: () => void;
    configureAgentNightProviderForTests({
      complete: async request => {
        if (!request.user.trimStart().startsWith("{")) return responseFor(request);
        const input = JSON.parse(request.user);
        return new Promise<string>(resolve => {
          finish = () => resolve(JSON.stringify({ charaNum: input.charaNum, dayIndex: input.dayIndex, contextHash: input.contextHash,
            text: "今天安安静静地过完了。偶尔想起和那个人说过的话，心里并不觉得讨厌。明天若还能碰见，也许可以照自己的步调，再多聊上几句。" }));
        });
      },
    });
    const saveSpy = vi.spyOn(bridge, "saveState").mockResolvedValue(undefined);
    vi.spyOn(bridge, "listSaveSlots").mockResolvedValue(EMPTY_SLOTS);

    useGameStateStore.getState().finishSleepAction();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));

    const saving = useGameStateStore.getState().save(PROJECT, 2);
    await Promise.resolve();
    expect(saveSpy).not.toHaveBeenCalled();

    finish();
    await expect(saving).resolves.toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const savedState = saveSpy.mock.calls[0]![2] as ReturnType<typeof buildInitialState>;
    expect(savedState.agentRuntime!.cognitions[1]!.diaries).toHaveLength(1);

    // Simulate the persisted JSON crossing the bridge, then verify the diary
    // survives the normal migration/load path as well.
    vi.spyOn(bridge, "loadState").mockResolvedValue(JSON.parse(JSON.stringify(savedState)));
    expect(await useGameStateStore.getState().restore(PROJECT, 2)).toBe(true);
    expect(useGameStateStore.getState().state!.agentRuntime!.cognitions[1]!.diaries).toHaveLength(1);
  });
});

// KOJO-CHOICE-PLAN P3 — store session: first-meeting pause + resume. The
// router stub yields a 2-option choice on the first call and the picked
// branch on the resumed call; the store must persist the seed/choices so
// the replay is deterministic and the buffer accumulates pre-choice lines.
describe("useGameStateStore — pendingKojoChoice session (P3)", () => {
  it("uses the encounter reader even for a walk-in first meeting without a choice", () => {
    runtime.configureIntent({ dialogueRouter: {
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [{ text: "初次见面。", form: "PRINTFORMW" }],
    } as never });
    const state = buildInitialState(0);
    state.master.location = "神社:本堂";
    state.master.state.CFLAG[CFLAG_SLEEP] = 0;
    state.sleepSession = null;
    state.charas[2]!.location = "神社:居間";
    state.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
    useGameStateStore.setState({ state });
    useGameStateStore.getState().walkPathAction(["神社:居間"]);
    const active = useGameStateStore.getState().dialogueQueue[0]!;
    expect(active.owner).toBe("encounter");
    expect(active.choice).toBeNull();
    expect(active.transcript).toContainEqual(expect.objectContaining({ text: "初次见面。" }));
  });

  it("pauses on first meet, buffers pendingArrivalEvents, and sets pendingKojoChoice", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoInteractive: () => ({
        lines: [{ text: "想让我做什么？", form: "PRINTFORMW" as const }],
        pending: { options: [{ label: "[接受]" }, { label: "[拒绝]" }], line: 0 },
      }),
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    return useGameStateStore.getState().load(PROJECT).then(() => {
      const s0 = useGameStateStore.getState().state!;
      // A real room-entry transition owns first-meeting.
      const next = runtime.cloneGameState(s0);
      next.master.location = "神社:本堂";
      next.master.state.CFLAG[CFLAG_SLEEP] = 0;
      next.sleepSession = null;
      next.charas[2]!.location = "神社:居間";
      next.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
      useGameStateStore.setState({ state: next });

      useGameStateStore.getState().walkPathAction(["神社:居間"]);
      const st = useGameStateStore.getState();
      expect(st.pendingArrivalEvents).not.toBeNull();
      expect(st.pendingKojoChoice).not.toBeNull();
      expect(st.pendingKojoChoice!.charaNum).toBe(2);
      expect(st.pendingKojoChoice!.choices).toEqual([]);
      expect(st.pendingKojoChoice!.options.map((o) => o.label)).toEqual(["[接受]", "[拒绝]"]);
      expect(st.state!.charas[2]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);
    });
  });

  it("resolveKojoChoiceAction(1) replays with seed and the picked branch body lands in pendingArrivalEvents", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoInteractive: (
        _n: number,
        _s: unknown,
        _r: unknown,
        choices: readonly number[],
      ) => {
        if (choices.length === 0) {
          return {
            lines: [{ text: "想让我做什么？", form: "PRINTFORMW" as const }],
            pending: { options: [{ label: "[接受]" }, { label: "[拒绝]" }], line: 0 },
          };
        }
        return {
          lines: [{ text: `选择了 ${choices[0]}`, form: "PRINTFORMW" as const }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    return useGameStateStore.getState().load(PROJECT).then(() => {
      const s0 = useGameStateStore.getState().state!;
      const next = runtime.cloneGameState(s0);
      next.master.location = "神社:本堂";
      next.master.state.CFLAG[CFLAG_SLEEP] = 0;
      next.sleepSession = null;
      next.charas[2]!.location = "神社:居間";
      next.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
      useGameStateStore.setState({ state: next });

      useGameStateStore.getState().walkPathAction(["神社:居間"]);
      // Before the pick: pending present, buffer holds the pre-choice line.
      expect(useGameStateStore.getState().pendingKojoChoice).not.toBeNull();
      useGameStateStore.getState().resolveKojoChoiceAction(1);
      const st = useGameStateStore.getState();
      // Session cleared (kojo finished), buffer accumulated both the pre-choice
      // and the picked-branch body.
      expect(st.pendingKojoChoice).toBeNull();
      expect(st.state!.charas[2]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
      const allText = (st.pendingArrivalEvents ?? [])
        .filter((e) => e.kind === "DIALOGUE_LINE")
        .map((e) => (e as { text: string }).text);
      expect(allText).toContain("想让我做什么？");
      expect(allText).toContain("选择了 1");
    });
  });

  it("does not duplicate an encounter prefix when replay includes its arrival wrapper", () => {
    const previous = runtime.currentIntentDeps();
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoInteractive: (
        _charaNum: number,
        _state: unknown,
        _rng: unknown,
        choices: readonly number[],
      ) => choices.length === 0
        ? {
            lines: [{ text: "replayed prefix", form: "PRINTFORMW" as const }],
            pending: { options: [{ label: "[1]" }, { label: "[2]" }], line: 0 },
          }
        : {
            lines: [
              { text: "replayed prefix", form: "PRINTFORMW" as const },
              { text: `picked ${choices[0]}`, form: "PRINTFORMW" as const },
            ],
            pending: null,
          },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    try {
      const state = buildInitialState(0);
      state.time.season = 1;
      state.time.date = 2;
      const room = "replay-room";
      state.master.location = "replay-start";
      state.master.state.CFLAG[CFLAG_SLEEP] = 0;
      state.sleepSession = null;
      state.charas[2]!.location = room;
      state.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
      useGameStateStore.setState({ state });

      useGameStateStore.getState().walkPathAction([room]);
      expect(useGameStateStore.getState().pendingKojoChoice).not.toBeNull();
      useGameStateStore.getState().resolveKojoChoiceAction(1);

      const dialogue = (useGameStateStore.getState().pendingArrivalEvents ?? [])
        .filter((event) => event.kind === "DIALOGUE_LINE")
        .map((event) => event.text);
      expect(dialogue).toEqual(["replayed prefix", "picked 1"]);
      expect(dialogue.filter((text) => text === "replayed prefix")).toHaveLength(1);
      // The replay regenerates the generic first-meeting wrapper, but that
      // wrapper belongs to the scene band, not the active InteractionBox.
      // Keeping it out of the popup prevents the greeting from appearing a
      // second time when the player picks the first branch.
      expect(
        useGameStateStore.getState().pendingArrivalEvents?.filter((event) => event.kind === "NARRATION"),
      ).toHaveLength(0);
      expect(
        useGameStateStore.getState().state!.eventLog.filter(
          (event) => event.kind === "NARRATION" && event.text.includes("向初次见面的"),
        ),
      ).toHaveLength(1);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it("continues a staged prompt before settling its command", () => {
    const previous = runtime.currentIntentDeps();
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 900012,
      stagedPrompt: true,
      prompt: (ctx) => {
        const values = ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : [];
        if (values.length === 0) return pickOne("first", [{ id: "first", label: "first" }]);
        if (values.length === 1) return pickOne("second", [{ id: "second", label: "second" }]);
        return null;
      },
      handler: (ctx) => ({
        state: runtime.cloneGameState(ctx.state as runtime.GameState),
        events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: "staged command settled" }],
        outcome: "ok" as const,
      }),
    });
    try {
      runtime.configureIntent({ catalog });
      useGameStateStore.setState({ state: buildInitialState(0) });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 900012 });
      expect(useGameStateStore.getState().pendingPrompt!.spec.question).toBe("first");

      useGameStateStore.getState().resolvePromptAnswer(pickOneAnswer("first"));
      expect(useGameStateStore.getState().pendingPrompt!.spec.question).toBe("second");
      expect(useGameStateStore.getState().pendingPrompt!.selections).toEqual(["first"]);

      useGameStateStore.getState().resolvePromptAnswer(pickOneAnswer("second"));
      expect(useGameStateStore.getState().pendingPrompt).toBeNull();
      expect(useGameStateStore.getState().state!.eventLog.some(
        (event) => "text" in event && event.text === "staged command settled",
      )).toBe(true);
    } finally {
      runtime.configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it.each([true, false])("returns from a Christmas Eve date after the separate gift decision (%s)", give => {
    const state = buildInitialState(0);
    state.time = { ...state.time, date: 24, season: 4 };
    state.sleepSession = null;
    state.homeLocation = "神社:倉庫";
    state.items = { [ITEM_ID.聖誕禮物]: 1 };
    const partner = state.charas[1]!;
    partner.state.CFLAG[CFLAG_ID.好感度] = 10;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里:大通り" });
    partner.state.CFLAG[CFLAG_ID.好感度] = 20;
    useGameStateStore.setState({ state });
    const get = useGameStateStore.getState;
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 19998 });
    expect(get().pendingPrompt?.spec.question).toContain("确定要回家吗");
    get().resolvePromptAnswer(yesNoAnswer(true));
    expect(get().pendingPrompt?.spec.options.map(option => option.label)).toEqual(["送礼", "不送，回家"]);
    expect(get().state).toBe(state);
    get().resolvePromptAnswer(yesNoAnswer(give));
    expect(get().pendingPrompt).toBeNull();
    const result = get().state!;
    expect(itemCount(result, ITEM_ID.聖誕禮物)).toBe(give ? 0 : 1);
    expect(result.dateSession).toBeNull();
    expect(result.time.tickValue).toBeGreaterThan(state.time.tickValue);
    expect(result.eventLog.some(e => e.kind === "NARRATION" && e.text.startsWith("把圣诞礼物送给了"))).toBe(give);
  });

  it("continues to later first-meeting characters after resolving an earlier choice", () => {
    const room = "test-room";
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoInteractive: (
        charaNum: number,
        _state: unknown,
        _rng: unknown,
        choices: readonly number[],
      ) => {
        if (charaNum === 1) {
          return choices.length === 0
            ? {
                lines: [{ text: "first pre-choice", form: "PRINTFORMW" as const }],
                pending: {
                  options: [{ label: "[one]" }, { label: "[two]" }],
                  line: 0,
                },
              }
            : {
                lines: [{ text: `first picked ${choices[0]}`, form: "PRINTFORMW" as const }],
                pending: null,
              };
        }
        return {
          lines: [{ text: "second greeting", form: "PRINTFORMW" as const }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });

    const state = buildInitialState(0);
    state.master.location = room;
    state.master.state.CFLAG[CFLAG_SLEEP] = 0;
    state.sleepSession = null;
    state.charas[1]!.location = room;
    state.charas[2]!.location = room;
    state.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 0;
    state.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
    const preChoice = {
      kind: "DIALOGUE_LINE" as const,
      timestamp: 0,
      charaNum: 1,
      text: "first pre-choice",
      form: "PRINTFORMW" as const,
    };
    const choice = {
      kind: "encounter" as const,
      charaNum: 1,
      seed: 123,
      choices: [],
      options: [{ label: "[one]" }, { label: "[two]" }],
      transcriptStart: 0,
      encounterContinuation: {
        kind: "arrived" as const,
        location: room,
        candidateCharaNums: [2],
      },
    };
    useGameStateStore.setState({
      state,
      dialogueQueue: [{
        id: "encounter:test",
        owner: "encounter",
        priority: 80,
        interruptible: false,
        transcript: [preChoice],
        choice,
      }],
      pendingArrivalEvents: [preChoice],
      pendingKojoChoice: choice,
    });

    useGameStateStore.getState().resolveKojoChoiceAction(1);

    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    expect(resumed.state!.charas[1]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(resumed.state!.charas[2]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    const dialogue = (resumed.pendingArrivalEvents ?? [])
      .filter((event) => event.kind === "DIALOGUE_LINE")
      .map((event) => event.text);
    expect(dialogue).toContain("first picked 1");
    expect(dialogue).toContain("second greeting");
  });

  it("ordinary same-room commands do not start or consume first-meeting", () => {
    let encounterCalls = 0;
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => {
        encounterCalls += 1;
        return [{ text: "unexpected encounter", form: "PRINTFORMW" as const }];
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    const next = buildInitialState(0);
    next.master.location = "神社:居間";
    next.master.state.CFLAG[CFLAG_SLEEP] = 0;
    next.sleepSession = null;
    next.charas[2]!.location = "神社:居間";
    next.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 0;
    useGameStateStore.setState({ state: next });

    useGameStateStore.getState().applyIntentAction({ kind: "NOOP", reason: "ordinary command" });

    const st = useGameStateStore.getState();
    expect(encounterCalls).toBe(0);
    expect(st.state!.charas[2]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);
    expect(st.pendingArrivalEvents).toBeNull();
    expect(st.pendingKojoChoice).toBeNull();
  });

  it("command kojo choices pause in the same InteractionBox session and resume without re-settling the command", () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      collectInteractive: (
        _chara: number,
        commandNo: number,
        _s: unknown,
        _r: unknown,
        choices: readonly number[],
      ) => {
        if (commandNo !== 368) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "要聊什么？", form: "PRINTFORMW" as const }],
            pending: { options: [{ label: "[天气]" }, { label: "[近况]" }], line: 0 },
          };
        }
        return {
          lines: [
            { text: "要聊什么？", form: "PRINTFORMW" as const },
            { text: `聊了 ${choices[0]}`, form: "PRINTFORMW" as const },
          ],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    return useGameStateStore.getState().load(PROJECT).then(() => {
      const s0 = useGameStateStore.getState().state!;
      const next = runtime.cloneGameState(s0);
      next.master.location = "神社:居间";
      next.charas[1]!.location = "神社:居间";
      next.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
      next.freeActions = { 1: { type: 2, remainingMinutes: 30 } };
      useGameStateStore.setState({ state: next });

      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 368,
      });
      const paused = useGameStateStore.getState();
      expect(paused.pendingKojoChoice).toMatchObject({
        kind: "command",
        charaNum: 1,
        commandNo: 368,
        choices: [],
      });
      const eventCountAfterSettle = paused.state!.eventLog.length;
      expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "要聊什么？")).toBe(true);

      useGameStateStore.getState().resolveKojoChoiceAction(1);
      const resumed = useGameStateStore.getState();
      expect(resumed.pendingKojoChoice).toBeNull();
      expect(resumed.state!.eventLog.length).toBe(eventCountAfterSettle);
      const allText = (resumed.pendingArrivalEvents ?? [])
        .filter((e) => e.kind === "DIALOGUE_LINE")
        .map((e) => (e as { text: string }).text);
      expect(allText).toContain("要聊什么？");
      expect(allText).toContain("聊了 1");
      expect(allText.filter((text) => text === "要聊什么？")).toHaveLength(1);
    });
  });

  it("resumes a VM command continuation with its authored button value instead of replaying the router", async () => {
    vi.spyOn(bridge, "loadState").mockResolvedValue(null);
    const resumeContinuation = vi.fn((_id: string, value: number) => ({
      pending: null,
      resolution: {
        status: "resolved" as const,
        lines: [{ text: `VM selected ${value}`, form: "PRINTFORMW" as const }],
        effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      },
    }));
    const collectContinuation = vi.fn(() => ({
      continuationId: "vm-session-1",
      pending: { options: [{ label: "authored choice" }], values: [91], line: 4 },
      resolution: {
        status: "resolved" as const,
        lines: [{ text: "VM prefix", form: "PRINTFORMW" as const }],
        effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      },
    }));
    runtime.configureIntent({ dialogueRouter: {
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      collectContinuation, resumeContinuation,
    } as never });
    await useGameStateStore.getState().load(PROJECT);
    const s0 = useGameStateStore.getState().state!;
    const next = runtime.cloneGameState(s0);
    next.master.location = "绁炵ぞ:居间";
    next.charas[1]!.location = "绁炵ぞ:居间";
    next.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    next.freeActions = { 1: { type: 2, remainingMinutes: 30 } };
    useGameStateStore.setState({ state: next });

    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 368 });
    expect(useGameStateStore.getState().pendingKojoChoice).toMatchObject({
      continuationId: "vm-session-1", continuationValues: [91], options: [{ label: "authored choice" }],
    });
    useGameStateStore.getState().resolveKojoChoiceAction(0);
    expect(resumeContinuation).toHaveBeenCalledWith("vm-session-1", 91);
    const text = (useGameStateStore.getState().pendingArrivalEvents ?? [])
      .filter((event) => event.kind === "DIALOGUE_LINE")
      .map((event) => (event as { text: string }).text);
    expect(text).toEqual(["VM prefix", "VM selected 91"]);
  });

  it("P0-1: applyIntent EVENT kojo choices pause and resume without re-running the intent", () => {
    const catalog = new CommandCatalog();
    let handlerRuns = 0;
    catalog.register({
      commandNo: 900001,
      handler: (ctx) => {
        handlerRuns += 1;
        const next = runtime.cloneGameState(ctx.state as runtime.GameState);
        const lines = ctx.dialogueRouter?.resolveEventKojo(1, 13, next, ctx.rng, [1]) ?? [];
        return {
          state: next,
          events: lines.map((line) => ({
            kind: "DIALOGUE_LINE" as const,
            timestamp: ctx.now(),
            charaNum: 1,
            text: line.text,
            form: line.form,
          })),
          outcome: "ok",
        };
      },
    });
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        _charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (arm !== 13) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "SCHED pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[ok]" }, { label: "[skip]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `SCHED picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ catalog, dialogueRouter: stubRouter as never });
    const s = buildInitialState(0);
    s.master.location = "test-room";
    const target = s.charas[1]!;
    target.location = "test-room";
    target.homeLocation = "test-home";
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 900001,
    });
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 13,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "SCHED pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    expect(handlerRuns).toBe(1);
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("SCHED pre-choice");
    expect(allText).toContain("SCHED picked 1");
  });

  it("P0-1: walk destination EVENT kojo choices pause and resume", () => {
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 4) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "WALK pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[greet]" }, { label: "[leave]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `WALK picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    const s = buildInitialState(0);
    s.master.location = "神社:本堂";
    s.charas[1]!.location = "神社:居間";
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().walkPathAction(["神社:居間"]);
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 4,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "WALK pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("WALK pre-choice");
    expect(allText).toContain("WALK picked 1");
  });

  it("P0-1: mid-walk encounter EVENT kojo choices pause and resume", () => {
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        _args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 4) return { lines: [], pending: null };
        if (choices.length === 0) {
          return {
            lines: [{ text: "ENCOUNTER pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[chat]" }, { label: "[move]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `ENCOUNTER picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    const s = buildInitialState(0);
    s.master.location = "神社:本堂";
    s.charas[1]!.location = "神社:土間";
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().walkPathAction(["神社:土間", "神社:居間"]);
    expect(useGameStateStore.getState().state!.walkSession?.encounter).toMatchObject({
      charaNum: 1,
      location: "神社:土間",
    });

    useGameStateStore.getState().resolveWalkEncounterAction("greet");
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 4,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "ENCOUNTER pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("ENCOUNTER pre-choice");
    expect(allText).toContain("ENCOUNTER picked 1");
  });

  it("P0-1: locked-door sneak EVENT12 kojo choices pause and resume", () => {
    const stubRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEventKojoInteractive: (
        charaNum: number,
        arm: number,
        _state: unknown,
        _rng: unknown,
        args: readonly number[] | undefined,
        choices: readonly number[],
      ) => {
        if (charaNum !== 1 || arm !== 12 || args?.[0] !== 1 || args?.[1] !== 1) {
          return { lines: [], pending: null };
        }
        if (choices.length === 0) {
          return {
            lines: [{ text: "SNEAK pre-choice", form: "PRINTFORMW" as const, line: 1 }],
            pending: { options: [{ label: "[enter]" }, { label: "[leave]" }], line: 2 },
          };
        }
        return {
          lines: [{ text: `SNEAK picked ${choices[0]}`, form: "PRINTFORMW" as const, line: 3 }],
          pending: null,
        };
      },
    };
    runtime.configureIntent({ dialogueRouter: stubRouter as never });
    const s = buildInitialState(0);
    s.master.location = "神社:走廊";
    const owner = s.charas[1]!;
    owner.location = "神社:霊夢私室";
    owner.homeLocation = "神社:霊夢私室";
    owner.callName = "灵梦";
    owner.state.CFLAG[CFLAG_SLEEP] = 1;
    owner.state.EXP[EXP_SLEEP_SEX] = 300; // 睡眠姦経験: suppress wake roll, use EVENT12 [1,1].
    s.walkSession = {
      remaining: [],
      dest: "神社:霊夢私室",
      stepsTaken: 2,
      prevLocation: "神社:走廊",
      lockedDoor: {
        location: "神社:霊夢私室",
        ownerCharaNum: 1,
        ownerName: "灵梦",
      },
    };
    useGameStateStore.setState({ state: s });

    useGameStateStore.getState().resolveWalkEncounterAction("sneak");
    const paused = useGameStateStore.getState();
    expect(paused.pendingKojoChoice).toMatchObject({
      kind: "event",
      charaNum: 1,
      arm: 12,
      choices: [],
    });
    expect(paused.pendingArrivalEvents?.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "SNEAK pre-choice")).toBe(true);

    useGameStateStore.getState().resolveKojoChoiceAction(1);
    const resumed = useGameStateStore.getState();
    expect(resumed.pendingKojoChoice).toBeNull();
    const allText = (resumed.pendingArrivalEvents ?? [])
      .filter((e) => e.kind === "DIALOGUE_LINE")
      .map((e) => (e as { text: string }).text);
    expect(allText).toContain("SNEAK pre-choice");
    expect(allText).toContain("SNEAK picked 1");
  });
});

describe("narrative interaction-window handoff", () => {
  /** A live state whose single Arc has a promised interaction window that is
   * open right now at the player's location. */
  function windowState(arcId: string) {
    const state = buildInitialState(1);
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    arc.id = arcId;
    arc.maintenance = {
      conflict: null,
      confirmedChanges: [],
      disposition: "wait",
      waitOn: null,
      nextChance: {
        earliestTick: state.time.tickValue - 20,
        latestTick: state.time.tickValue + 120,
        locationIds: [state.master.location],
        onMiss: "defer",
      },
      lastFailure: null,
      recentScenes: [],
      consumedEvidenceIds: [],
      plannedBeats: [],
      evolution: {
        attemptsToday: 1,
        pendingPlayerIntents: [{ capabilityId: "time:10", reason: "requires a foreground player encounter", createdAtTick: state.time.tickValue }],
      },
    };
    state.storyArcs = [arc];
    // Mirror a real pre-work morning (all shifts idle) so no deterministic
    // foreground owner conflicts with the handoff.
    if (state.workRuntime) {
      state.workRuntime.entries = state.workRuntime.entries.map((entry) => ({ ...entry, status: "ready" as const }));
    }
    return state;
  }

  afterEach(() => {
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS } });
  });

  it("pins an open window without spending retries before a provider starts", async () => {
    useGameStateStore.setState({ state: windowState("arc:free-story:window-1") });
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, apiKey: "k", narrativeEnabled: true } });
    const original = useGameStateStore.getState().runNarrativeDirectorAction;
    const director = vi.fn(async (_options?: { playerIntent?: string; pinArcId?: string }) => true);
    useGameStateStore.setState({ runNarrativeDirectorAction: director });
    try {
      useGameStateStore.getState().clearArrivalPopup();
      await vi.waitFor(() => expect(director).toHaveBeenCalledTimes(1));
      expect(director).toHaveBeenCalledWith(expect.objectContaining({
        allowFree: false,
        autoSelect: true,
        manual: false,
        pinArcId: "arc:free-story:window-1",
      }));
      expect(String(director.mock.calls[0]![0]!.playerIntent)).toContain("互动窗口");

      // This stub started no provider. A gate refusal must not consume the
      // two actual authoring attempts, so the next readiness hook can try it.
      useGameStateStore.getState().clearArrivalPopup();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(director).toHaveBeenCalledTimes(2);
    } finally {
      useGameStateStore.setState({ runNarrativeDirectorAction: original });
    }
  });

  it("never hands off when the narrative provider is unavailable", async () => {
    useGameStateStore.setState({ state: windowState("arc:free-story:window-2") });
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: false, apiKey: "", narrativeEnabled: true } });
    const original = useGameStateStore.getState().runNarrativeDirectorAction;
    const director = vi.fn(async () => true);
    useGameStateStore.setState({ runNarrativeDirectorAction: director });
    try {
      useGameStateStore.getState().clearArrivalPopup();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(director).not.toHaveBeenCalled();
    } finally {
      useGameStateStore.setState({ runNarrativeDirectorAction: original });
    }
  });
});
