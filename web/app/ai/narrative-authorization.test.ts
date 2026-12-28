import { describe, expect, it } from "vitest";
import { narrativeDirectorStillAuthorized } from "./narrative-authorization.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import type { AiSettings } from "./types.js";
import { buildInitialState } from "../state/game-state-store.js";

const ENABLED: AiSettings = { ...DEFAULT_AI_SETTINGS, enabled: true, apiKey: "k", narrativeEnabled: true };

function stateAt(tick: number, location: string) {
  const state = buildInitialState(1);
  state.time.tickValue = tick;
  state.time.dayIndex = Math.floor(tick / 1440);
  state.master.location = location;
  state.agentRuntime!.settings.masterEnabled = true;
  return state;
}

describe("narrativeDirectorStillAuthorized", () => {
  it("rejects changed Agent, key, character gates and a removed new-story cast", () => {
    const state = stateAt(37_860, "神社:境内");
    state.agentRuntime!.activeRoster = [1];
    const input = { settings: ENABLED, state, requestDayIndex: 26, snapshotTick: 37_860,
      snapshotLocation: state.master.location, pinned: true, participantIds: [0, 1], requireActiveRoster: true };
    expect(narrativeDirectorStillAuthorized(input)).toBe(true);
    expect(narrativeDirectorStillAuthorized({ ...input, settings: { ...ENABLED, apiKey: "" } })).toBe(false);
    expect(narrativeDirectorStillAuthorized({ ...input, settings: { ...ENABLED,
      characterProfiles: { ...ENABLED.characterProfiles, 1: { ...ENABLED.characterProfiles[1]!, enabled: false } } } })).toBe(false);
    state.agentRuntime!.activeRoster = [];
    expect(narrativeDirectorStillAuthorized(input)).toBe(false);
    expect(narrativeDirectorStillAuthorized({ ...input, requireActiveRoster: false })).toBe(true);
    state.agentRuntime!.settings.masterEnabled = false;
    expect(narrativeDirectorStillAuthorized({ ...input, requireActiveRoster: false })).toBe(false);
  });
  it("aborts an unpinned pass once the clock or place has moved", () => {
    const base = {
      settings: ENABLED,
      requestDayIndex: 26,
      snapshotTick: 37_860,
      snapshotLocation: "人間之里:北大街",
      pinned: false,
    };
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_860, "人間之里:北大街") })).toBe(true);
    // One game minute is enough to invalidate an unmoved-world contract.
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_861, "人間之里:北大街") })).toBe(false);
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_860, "人間之里:鈴奈庵") })).toBe(false);
  });

  // 「走到窗口地点反而作废了交接」 (2026-09-18): the handoff is triggered by
  // walking, so it must survive the walking — including pre-authoring, where
  // the request is compiled while the player is somewhere else entirely.
  it("keeps a pinned pass authorized anywhere inside the same game day", () => {
    const base = {
      settings: ENABLED,
      requestDayIndex: 26,
      snapshotTick: 37_860,
      snapshotLocation: "人間之里:北大街",
      pinned: true,
    };
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_860, "人間之里:北大街") })).toBe(true);
    // The player may be moving (the very trigger of the handoff)…
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_905, "人間之里:鈴奈庵") })).toBe(true);
    // …or somewhere the promise never mentioned: delivery is the event's
    // window's business, not the request's.
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_905, "人間之里:稗田邸") })).toBe(true);
  });

  it("refuses after the day rolls, the settings close, or the state disappears", () => {
    const base = {
      settings: ENABLED,
      requestDayIndex: 26,
      snapshotTick: 37_860,
      snapshotLocation: "人間之里:北大街",
      pinned: true,
    };
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(37_860, "人間之里:北大街") })).toBe(true);
    // Next game day: the promise belongs to the day it was made on.
    expect(narrativeDirectorStillAuthorized({ ...base, state: stateAt(38_880, "人間之里:北大街") })).toBe(false);
    expect(narrativeDirectorStillAuthorized({ ...base, state: null })).toBe(false);
    expect(narrativeDirectorStillAuthorized({
      ...base,
      settings: { ...ENABLED, narrativeEnabled: false },
      state: stateAt(37_860, "人間之里:北大街"),
    })).toBe(false);
    expect(narrativeDirectorStillAuthorized({
      ...base,
      settings: { ...ENABLED, enabled: false },
      state: stateAt(37_860, "人間之里:北大街"),
    })).toBe(false);
  });
});
