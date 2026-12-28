import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildPlayerSeed, validatePlayerSeed } from "../../../../web/scripts/build-player-seed.mjs";
import { buildInitialState } from "../../../../web/app/state/game-state-store.ts";
import { DEFAULT_DRAFT } from "../../../../web/app/game/pre/newgame-draft.ts";
import { importSaveDocument, installSeedSaveIfEmpty, loadState, slotInfo } from "../../../../web/app/ipc/tauri-bridge.ts";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.ts";

const key = "isolated-player-seed-test";
let seed;

beforeAll(async () => {
  seed = JSON.parse(await buildPlayerSeed());
}, 90_000);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("bundled player starter save", () => {
  it("reproduces a clean default new game without the packager's environment", async () => {
    vi.stubEnv("VITE_AI_DEFAULT_API_KEY", "never-ship-this-test-marker");
    vi.stubEnv("VITE_BUNDLED_AI", "1");
    vi.stubEnv("VITE_PLAYER_BUILD", "1");
    const fetch = vi.fn().mockRejectedValue(new Error("unexpected request"));
    vi.stubGlobal("fetch", fetch);
    await validatePlayerSeed(seed);
    expect(fetch).not.toHaveBeenCalled();
    expect(seed).toEqual({
      version: 1,
      savedAt: 0,
      summary: { day: 1, place: DEFAULT_DRAFT.homeLocation, name: DEFAULT_DRAFT.callName },
      state: JSON.parse(JSON.stringify(buildInitialState(0, DEFAULT_DRAFT))),
    });
    expect(seed.state.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(seed.state.agentRuntime.settings.masterEnabled).toBe(false);
    expect(seed.state).not.toHaveProperty("aiPresentationActive");
    expect(seed.state.eventLog).toHaveLength(1);
    expect(seed.state.acceptedExperiences).toEqual([]);
  }, 90_000);

  it("round-trips the starter through the actual slot reader and never overwrites existing saves", async () => {
    const entries = new Map();
    vi.stubGlobal("window", { localStorage: {
      getItem: id => entries.get(id) ?? null,
      setItem: (id, data) => entries.set(id, data),
    } });
    expect(await installSeedSaveIfEmpty(key, seed)).toBe(true);
    const loaded = await loadState(key, 1);
    expect(loaded).toEqual(seed.state);
    expect((await slotInfo(key, 1)).summary).toEqual(seed.summary);
    const migrated = migrateGameState(loaded, buildInitialState(0));
    expect(migrated.valid).toBe(true);
    expect(migrated.state.master.location).toBe(seed.summary.place);
    expect(migrated.state.time.dayIndex).toBe(0);
    expect(Object.keys(migrated.state.charas)).toEqual(Object.keys(seed.state.charas));
    const existing = { ...seed, state: { ...seed.state, money: 17 } };
    await importSaveDocument(key, 1, existing);
    expect(await installSeedSaveIfEmpty(key, seed)).toBe(false);
    expect((await loadState(key, 1)).money).toBe(17);
  });

  it("rejects a plausible save carrying extra history even with a matching summary", async () => {
    const modified = structuredClone(seed);
    modified.state.eventLog.push({ kind: "NARRATION", timestamp: 1, text: "synthetic play history" });
    await expect(validatePlayerSeed(modified)).rejects.toThrow("differs from a default new game");
  }, 90_000);
});
