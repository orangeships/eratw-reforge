// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAiGeneratedState } from "../../../modernization/runtime/agent/init.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { migrateGameState } from "../../../modernization/runtime/state/game-state-migration.js";
import { advanceClock } from "../../../modernization/runtime/world/clock.js";
import { ROOM_CATALOG } from "../../../modernization/runtime/world/room-catalog.js";
import { JOB_ID } from "../../../modernization/runtime/world/work/work-manifest.js";
import { acceptSceneTraces, normalizeSceneTraces, observeSceneTrace, traceCandidates } from "../../../modernization/runtime/world/scene-traces.js";
import { sceneForPresentation } from "../game/scene-intro.js";
import { buildInitialState, useGameStateStore as store } from "../state/game-state-store.js";
import { cancelSceneTraceBatch, startSceneTraceBatch } from "./scene-traces.js";
import { DEFAULT_AI_SETTINGS, normalizeAiSettings, useAiStore } from "./store.js";
import type { AiCompletionRequest } from "./types.js";

const rooms = ROOM_CATALOG.filter(r => r.mapId === 0);
const remote = ROOM_CATALOG.filter(r => r.mapId === 1);
const description = "几只酒碗倒扣在廊边。";
const privateNote = "萃香收拾时忘了带走酒碗。";
const row = { index: 0, description, privateNote, days: 2 };
const response = (item = row) => JSON.stringify({ traces: [item] });
const enabled = (id: number) => id >= 1 && id <= 6;
function setup() {
  const s = buildInitialState(0);
  s.sleepSession = null;
  s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  s.master.location = rooms[0]!.location;
  s.agentRuntime!.settings.masterEnabled = true;
  s.agentRuntime!.activeRoster = [3, 4];
  s.workRuntime = { dayIndex: 0, entries: [] };
  for (let id = 1; id <= 6; id++) {
    const room = id <= 2 ? rooms[id - 1]! : remote[id]!;
    const slot = s.charas[id]!;
    slot.location = room.location;
    slot.callName = id === 1 ? "萃香" : "角色" + id;
    if (id >= 5) s.workRuntime.entries.push({
      entryKey: String(id), charaNum: id, jobType: JOB_ID.清掃, startMin: 480, endMin: 720,
      workRoomId: room.roomId, location: room.location, workload: 1, wage: 1, noHelp: 0, giftId: 0,
      status: id === 5 ? "active" : "ready",
    });
  }
  useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, sceneTracesEnabled: true } });
  store.setState({ state: s, dialogueQueue: [], nightCycleStatus: null });
  return s;
}
afterEach(() => {
  cancelSceneTraceBatch();
  store.setState({ dialogueQueue: [] });
  useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
  useAiStore.getState().resetEphemeral();
});

describe("daily scene traces", () => {
  it("samples each source twice without moving characters or depending on L2 for work and map", () => {
    const s = setup();
    const candidates = traceCandidates(s, enabled);
    expect(candidates).toEqual(traceCandidates(s, enabled));
    expect(candidates.map(c => c.source).sort()).toEqual(["agent", "agent", "map", "map", "work", "work"]);
    expect(candidates.find(c => c.characterId === 6)?.context).toContain("准备");
    expect(candidates.find(c => c.characterId === 5)?.context).toContain("正在工作");
    expect(candidates.filter(c => c.source === "map").map(c => c.characterId).sort()).toEqual([1, 2]);
    s.agentRuntime!.settings.masterEnabled = false;
    expect(traceCandidates(s, id => enabled(id) && id !== 2).map(c => c.source).sort()).toEqual(["map", "work", "work"]);
  });

  it("projects only visible details in the room and expires after full game days", () => {
    const s = setup();
    const candidates = traceCandidates(s, id => id === 1);
    s.sceneTraces = acceptSceneTraces(s, candidates, response());
    const location = s.master.location;
    const view = sceneForPresentation({ location, exits: [], displayName: location, id: "test", intro: "走廊" }, s, []);
    expect(view?.ambientProse).toContain(description);
    expect(view?.intro).toBe("走廊");
    expect(JSON.stringify(view)).not.toContain(privateNote);
    expect(observeSceneTrace(s, 1)).toEqual({ description, privateNote });
    expect(observeSceneTrace(s, 2)).toBeUndefined();
    s.charas[2]!.location = location;
    expect(observeSceneTrace(s, 2)).toEqual({ description });
    advanceClock(s, 2879, () => 0, { runDayEnd: false });
    expect(observeSceneTrace(s)).toEqual({ description });
    advanceClock(s, 1, () => 0, { runDayEnd: false });
    expect(s.sceneTraces.entries).toHaveLength(0);
  });

  it("fails closed on invented grants, malformed JSON, attribution leaks and invalid duration", () => {
    const s = setup();
    const candidates = traceCandidates(s, id => id === 1);
    for (const raw of ["no", response({ ...row, index: -1 }), response({ ...row, days: 4 }),
      response({ ...row, description: "萃香的碗。" }), response({ ...row, privateNote: "我忘了。" }),
      JSON.stringify({ traces: [{ ...row, location: "别处" }] })]) {
      expect(acceptSceneTraces(s, candidates, raw).entries).toEqual([]);
    }
  });

  it("keeps ten by default, rejects pre-schema data and clears with AI", () => {
    const s = setup();
    s.time.dayIndex = 1;
    s.time.tickValue += 1440;
    const entries = ROOM_CATALOG.slice(0, 10).map((r, i) => ({
      location: r.location, characterId: 1, createdAt: 480, days: 3, description: description + i, privateNote,
    }));
    s.sceneTraces = normalizeSceneTraces({ attemptedDay: 0, entries }, s);
    expect(s.sceneTraces?.entries).toHaveLength(10);
    expect(traceCandidates(s, () => true)).toEqual([]);
    const raw = JSON.parse(JSON.stringify(s));
    expect(migrateGameState(raw, s).state.sceneTraces).toEqual(s.sceneTraces);
    expect(migrateGameState({ ...raw, schemaVersion: 43 }, s).state.sceneTraces).toBeUndefined();
    expect(clearAiGeneratedState(s).sceneTraces).toBeUndefined();
    s.sceneTraces!.entries.pop();
    expect(traceCandidates(s, () => true)).toHaveLength(1);
  });

  it("scales all sources together and bounds old or invalid preferences", () => {
    const s = setup();
    expect(normalizeAiSettings({}).sceneTraceLimit).toBe(10);
    expect(normalizeAiSettings({ sceneTraceLimit: 100 }).sceneTraceLimit).toBe(50);
    expect(normalizeAiSettings({ sceneTraceLimit: 0 }).sceneTraceLimit).toBe(1);
    expect(traceCandidates(s, enabled, 5).map(c => c.source).sort()).toEqual(["agent", "map", "work"]);
    expect(traceCandidates(s, enabled, 1)).toHaveLength(1);
    for (let id = 7; id <= 12; id++) {
      const room = id < 9 ? rooms[id]! : remote[id]!;
      s.charas[id]!.location = room.location;
      if (id === 9 || id === 10) s.agentRuntime!.activeRoster.push(id);
      if (id >= 11) s.workRuntime!.entries.push({ ...s.workRuntime!.entries[0]!, charaNum: id, location: room.location });
    }
    const candidates = traceCandidates(s, id => id <= 12, 20);
    expect(candidates).toHaveLength(12);
    const traces = candidates.map((c, index) => ({ ...row, index, description: description + index,
      privateNote: s.charas[c.characterId]!.callName + "忘了收碗。" }));
    s.sceneTraces = acceptSceneTraces(s, candidates, JSON.stringify({ traces }), 20);
    expect(s.sceneTraces.entries).toHaveLength(12);
    const reloaded = migrateGameState(JSON.parse(JSON.stringify(s)), s).state;
    expect(reloaded.sceneTraces?.entries).toHaveLength(12);
    reloaded.time.dayIndex++;
    expect(traceCandidates(reloaded, () => true, 5)).toEqual([]);
    expect(acceptSceneTraces(reloaded, candidates, response(), 5).entries).toHaveLength(12);
  });

  it("applies a lower live limit while a larger request is outstanding", async () => {
    setup();
    const complete = vi.fn(async (req: AiCompletionRequest) => {
      const input = JSON.parse(req.user) as Array<{ index: number; name: string }>;
      expect(input.length).toBeGreaterThan(1);
      return JSON.stringify({ traces: input.reverse().map(({ index, name }) => ({
        ...row, index, description: description + index, privateNote: name + "忘了收碗。",
      })) });
    });
    startSceneTraceBatch(store, { complete });
    useAiStore.getState().updateSettings({ sceneTraceLimit: 1 });
    await Promise.resolve();
    expect(store.getState().state?.sceneTraces?.entries.map(t => t.description)).toEqual([description + 0]);
  });

  it("prefers the current room for the local draw and keeps a scarce L2 candidate", () => {
    const s = setup();
    s.agentRuntime!.activeRoster = [2];
    s.charas[3]!.location = rooms[2]!.location;
    const candidates = traceCandidates(s, enabled);
    expect(candidates.filter(c => c.source === "map")[0]?.location).toBe(s.master.location);
    expect(candidates.find(c => c.source === "agent")?.characterId).toBe(2);
  });

  it("never launches at night, while asleep, or when disabled", () => {
    const s = setup();
    const provider = { complete: vi.fn() };
    s.time.hourOfDay = 19;
    startSceneTraceBatch(store, provider);
    s.time.hourOfDay = 9;
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    startSceneTraceBatch(store, provider);
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
    startSceneTraceBatch(store, provider);
    expect(provider.complete).not.toHaveBeenCalled();
    expect(s.sceneTraces).toBeUndefined();
  });

  it("returns immediately, waits for realtime settlement, and merges only the new field", async () => {
    setup();
    let resolve!: (raw: string) => void;
    const complete = vi.fn((_req: AiCompletionRequest) => new Promise<string>(r => { resolve = r; }));
    startSceneTraceBatch(store, { complete });
    const input = JSON.parse(complete.mock.calls[0]![0].user);
    const candidate = input.find((c: { name: string }) => c.name === "萃香") ?? input[0];
    const live = store.getState().state!;
    expect(live.sceneTraces).toEqual({ attemptedDay: 0, entries: [] });
    const moved = { ...live, master: { ...live.master, location: remote[0]!.location } };
    store.setState({ state: moved, dialogueQueue: [{ aiRequestId: "pending" }] as ReturnType<typeof store.getState>["dialogueQueue"] });
    resolve(response({ ...row, index: candidate.index, privateNote: candidate.name + "忘了收碗。" }));
    await Promise.resolve();
    expect(store.getState().state).toBe(moved);
    store.setState({ dialogueQueue: [] });
    await Promise.resolve();
    expect(store.getState().state?.master).toBe(moved.master);
    expect(store.getState().state?.sceneTraces?.entries[0]?.location).toBe(candidate.location);
    startSceneTraceBatch(store, { complete });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("does not retry failures or let pending responses cross the day boundary", async () => {
    setup();
    const failure = vi.fn(async () => { throw new Error("offline"); });
    startSceneTraceBatch(store, { complete: failure });
    await Promise.resolve();
    startSceneTraceBatch(store, { complete: failure });
    expect(failure).toHaveBeenCalledTimes(1);
    const next = structuredClone(store.getState().state!);
    advanceClock(next, 1440, () => 0, { runDayEnd: false });
    store.setState({ state: next });
    const complete = vi.fn(async (_req: AiCompletionRequest, _signal: AbortSignal) => response());
    startSceneTraceBatch(store, { complete });
    const evening = structuredClone(store.getState().state!);
    advanceClock(evening, 660, () => 0, { runDayEnd: false });
    store.setState({ state: evening });
    expect(complete.mock.calls[0]![1].aborted).toBe(true);
    await Promise.resolve();
    expect(store.getState().state).toBe(evening);
  });

  it("abandons stale responses on disable even if the provider ignores abort", async () => {
    setup();
    const complete = vi.fn(async (_req: AiCompletionRequest, _signal: AbortSignal) => response());
    startSceneTraceBatch(store, { complete });
    useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
    expect(complete.mock.calls[0]![1].aborted).toBe(true);
    await Promise.resolve();
    expect(store.getState().state?.sceneTraces?.entries).toEqual([]);
  });
});
