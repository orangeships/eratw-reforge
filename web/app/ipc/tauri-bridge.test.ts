// @vitest-environment jsdom

/**
 * Multi-slot save persistence (localStorage backend — the browser player
 * build's path). Verifies slot isolation, the day/place/name summary, and
 * most-recent-slot resolution for「继续游戏」.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { vi } from "vitest";
import * as memoryStorage from "./memory-archive-storage.js";
import {
  saveState,
  loadState,
  slotInfo,
  listSaveSlots,
  mostRecentSlot,
  installSeedSaveIfEmpty,
  SAVE_SLOTS,
  type SaveSummary,
} from "./tauri-bridge";

const KEY = "browser-player";
const summary = (day: number): SaveSummary => ({ day, place: "神社:本堂", name: "阿求" });

describe("tauri-bridge — 3 save slots (localStorage)", () => {
  beforeEach(() => window.localStorage.clear());

  it("strips the host AI mode at serialization without changing the live snapshot", async () => {
    const live = { aiPresentationActive: true, tag: "test", agentRuntime: { settings: { masterEnabled: true } } };
    await saveState(KEY, 1, live);
    expect(await loadState(KEY, 1)).toEqual({ tag: "test", agentRuntime: { settings: { masterEnabled: true } } });
    expect(live.aiPresentationActive).toBe(true);
  });

  it("does not require IndexedDB for ordinary saves with no historical archive", async () => {
    const unavailable = vi.spyOn(memoryStorage, "readMemorySave").mockRejectedValue(new Error("IndexedDB disabled"));
    await saveState(KEY, 1, { tag: "ordinary-off" });
    expect(await loadState(KEY, 1)).toEqual({ tag: "ordinary-off" });
    expect(unavailable).not.toHaveBeenCalled();
    unavailable.mockRestore();
  });

  it("rejects an unavailable migrated archive instead of loading an empty or stale save", async () => {
    window.localStorage.setItem(`eratw:game-state:${encodeURIComponent(KEY)}`, JSON.stringify({ version: 2, memoryIndexedDb: true, state: null }));
    const unavailable = vi.spyOn(memoryStorage, "readMemorySave").mockRejectedValue(new Error("IndexedDB disabled"));
    try {
      await expect(loadState(KEY, 1)).rejects.toMatchObject({ name: "MemoryArchiveLoadError" });
    } finally { unavailable.mockRestore(); }
  });

  it("keeps each slot's state isolated", async () => {
    await saveState(KEY, 1, { tag: "one" }, summary(1));
    await saveState(KEY, 2, { tag: "two" }, summary(2));
    await saveState(KEY, 3, { tag: "three" }, summary(3));

    expect(await loadState(KEY, 1)).toEqual({ tag: "one" });
    expect(await loadState(KEY, 2)).toEqual({ tag: "two" });
    expect(await loadState(KEY, 3)).toEqual({ tag: "three" });
  });

  it("slot 1 reuses the legacy base key; 2/3 get a suffix", async () => {
    await saveState(KEY, 1, { tag: "legacy" }, summary(1));
    // The legacy single-save key was the un-suffixed base key.
    const legacyRaw = window.localStorage.getItem(`eratw:game-state:${encodeURIComponent(KEY)}`);
    expect(legacyRaw).not.toBeNull();
    expect(JSON.parse(legacyRaw!).state).toEqual({ tag: "legacy" });
    // slot 2 lives under a distinct suffixed key.
    expect(window.localStorage.getItem(`eratw:game-state:${encodeURIComponent(KEY + "::slot2")}`)).toBeNull();
    await saveState(KEY, 2, { tag: "two" }, summary(2));
    expect(window.localStorage.getItem(`eratw:game-state:${encodeURIComponent(KEY + "::slot2")}`)).not.toBeNull();
  });

  it("reports slot metadata (exists / savedAt / summary)", async () => {
    await saveState(KEY, 2, { tag: "two" }, summary(7));
    const info = await slotInfo(KEY, 2);
    expect(info.exists).toBe(true);
    expect(info.savedAt).toBeGreaterThan(0);
    expect(info.summary).toEqual({ day: 7, place: "神社:本堂", name: "阿求" });

    const empty = await slotInfo(KEY, 1);
    expect(empty.exists).toBe(false);
    expect(empty.savedAt).toBeNull();
    expect(empty.summary).toBeNull();
  });

  it("listSaveSlots returns all three in order", async () => {
    await saveState(KEY, 3, { tag: "three" }, summary(3));
    const slots = await listSaveSlots(KEY);
    expect(slots.map((s) => s.slot)).toEqual([...SAVE_SLOTS]);
    expect(slots[2]!.exists).toBe(true);
    expect(slots[0]!.exists).toBe(false);
  });

  it("mostRecentSlot picks the newest save, or null when all empty", async () => {
    expect(await mostRecentSlot(KEY)).toBeNull();
    await saveState(KEY, 1, { tag: "one" }, summary(1));
    // Ensure a strictly later savedAt for slot 3.
    await new Promise((r) => setTimeout(r, 2));
    await saveState(KEY, 3, { tag: "three" }, summary(3));
    expect(await mostRecentSlot(KEY)).toBe(3);
  });

  it("loads a raw legacy (pre-envelope) state too", async () => {
    // Simulate an old single save that stored the bare state.
    window.localStorage.setItem(
      `eratw:game-state:${encodeURIComponent(KEY)}`,
      JSON.stringify({ tag: "raw-legacy" }),
    );
    expect(await loadState(KEY, 1)).toEqual({ tag: "raw-legacy" });
    const info = await slotInfo(KEY, 1);
    expect(info.exists).toBe(true);
    expect(info.savedAt).toBeNull(); // no savedAt in a raw legacy blob
  });

  it("installs the bundled starter save only into an empty player", async () => {
    const seed = { state: { tag: "converted-save35" }, summary: summary(316) };
    expect(await installSeedSaveIfEmpty(KEY, seed)).toBe(true);
    expect(await loadState(KEY, 1)).toEqual(seed.state);
    expect(await installSeedSaveIfEmpty(KEY, { state: { tag: "must-not-overwrite" } })).toBe(false);
    expect(await loadState(KEY, 1)).toEqual(seed.state);
  });
});
