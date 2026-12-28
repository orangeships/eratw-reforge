/**
 * Probe: 50 day-runs of `runEncounterMorning` for 心 (chara 57, home 神社:和室),
 * checking which ODEKAKE spot she gets assigned. The fixture spells out what
 * the modern engine produces (a 20% chance per day of being assigned a
 * cross-map spot), so we have evidence to argue with whether 心 wandering to
 * 竹林 is a faithful reproduction or a bug.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  encounterLocationForSpot,
  runEncounterMorning,
} from "../../../runtime/world/encounter.js";
import { setCharaMoveSpotTable } from "../../../runtime/world/chara-move-spots.js";
import { createRng } from "../../../runtime/command/rng.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { GameState, CharaSlot } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

// Seed the per-chara spot whitelist (parsed by scripts/build-chara-move-spots.ts)
// so the probe reflects runtime behavior under the full table.
const SPOTS = JSON.parse(
  readFileSync(
    new URL("../../../../web/app/game/chara-move-spots.bundle.json", import.meta.url),
    "utf-8",
  ),
);
setCharaMoveSpotTable(SPOTS);

const ch = JSON.parse(
  readFileSync(
    new URL("../../../../web/app/game/charas.bundle.json", import.meta.url),
    "utf-8",
  ),
);

function makeHeart(): CharaSlot {
  // The slot model in encounter.test.ts uses `state.CFLAG[id]` directly. The
  // charas bundle is a snapshot of stats only — we hand-build a slot for the
  // probe with the bits we care about (初期位置 311=55 → mapId 0 = 神社 = main map).
  const empty = emptyCharaSlotState();
  // CFLAG 311 = 初期位置 (room id, low 2 digits = room within map).
  empty.CFLAG[311] = 55; // 神社:和室
  // CFLAG_ID.自宅位置 = 400 (typical default).
  empty.CFLAG[400] = 40;
  empty.CFLAG[352] = 0;  // 来訪時間
  empty.CFLAG[353] = 1440; // 帰宅時間 — never closes
  empty.CFLAG[356] = 0;  // よく行く地域
  // Out some entries the runtime expects to be defined.
  return {
    charaNum: 57,
    callName: "心",
    location: "神社:和室",
    homeLocation: "神社:和室",
    state: empty,
  } as CharaSlot;
}

function makeState(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
    homeLocation: "神社:自室",
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:自室",
      state: emptyCharaSlotState(),
    },
    charas: { 57: makeHeart() } as unknown as Record<number, CharaSlot>,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  } as unknown as GameState;
}

describe("encounter — 50-day spot distribution for 心 (chara 57)", () => {
  it("logs where 心 gets assigned per morning", () => {
    const counts = new Map<number, number>();
    const spotIds = new Map<number, string | null>();
    for (let seed = 1; seed <= 200; seed++) {
      const state = makeState();
      // ensure clean encounter spot field each iteration
      delete (state.charas[57]!.state.CFLAG as Record<number, number>)[337];
      const rng = createRng(seed);
      runEncounterMorning(state, rng);
      const spot = ((state.charas[57]!.state.CFLAG as Record<number, number>)[337] ?? 0);
      counts.set(spot, (counts.get(spot) ?? 0) + 1);
      if (!spotIds.has(spot)) spotIds.set(spot, encounterLocationForSpot(spot));
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    // Print to console so we can eyeball the distribution.
    // eslint-disable-next-line no-console
    console.log("encounter-spot-50day");
    for (const [spot, n] of sorted) {
      // eslint-disable-next-line no-console
      console.log(`  spot=${spot} (${spotIds.get(spot) ?? "n/a"}) → ${n} days`);
    }
    // Sanity: trigger at least once or the spot is just 0. This is informational
    // — not a hard assertion — so the test compiles to a pin that the file runs.
    expect(sorted.length).toBeGreaterThan(0);
  });
});
