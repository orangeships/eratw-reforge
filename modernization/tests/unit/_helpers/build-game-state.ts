/**
 * Phase 5A — minimal `GameState` builders for command-runtime tests.
 *
 * Lives in `tests/unit/_helpers/` so individual command tests can
 * import the same fixtures without each test re-rolling a master
 * `CharaSlotState` + WorldSnapshot by hand. 5B+ handlers will use
 * `buildSeededGameState()` to get a master with non-zero BASE values
 * so settlement deltas are observable in tests.
 *
 * Scope: just enough state for resolver/catalog/rng/types tests. Does
 * NOT add NPCs (5B `move.ts` introduces the first non-master chara).
 */

import type { GameState } from "../../../runtime/state/index.js";
import {
  buildSeededMasterState,
  emptyCharaSlotState,
} from "../../../runtime/state/index.js";
import { BASE_ID } from "../../../runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

/** All-empty `GameState`: no master stats, no NPCs, no flags, no events.
 *
 *  Exception: the master's 気力 (BASE id 1) is seeded to 100. Almost every
 *  command's `@COM_ABLE` gate has `SIF BASE:MASTER:気力 <= 0 → RETURN 0`
 *  (faithfully wired via the generated COMABLE_GATES, UI review 2026-06-20),
 *  so an all-zero master would block every command — 気力=0 is the
 *  "exhausted" edge case, not the default. Seeding it keeps the command
 *  fixtures exercising settlement rather than the stamina gate. */
export function buildEmptyGameState(): GameState {
  const master = emptyCharaSlotState();
  master.BASE[1] = 100; // 気力 — see note above.
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, location: "", state: master },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/**
 * `GameState` with the master seeded to the REAL upstream new-game BASE
 * values (体力/気力 2000/2000, TSP 100/100, 精力 0/0 per
 * `buildSeededMasterState` — `NEWGAME_MAKE.ERB:22-28`). Use this when a
 * handler test needs to assert "体力 went from 2000 to 1990".
 */
/**
 * Give the master — and optionally one target — enough BASE to pay an H
 * command's DOWNBASE.
 *
 * An H-family command now verifies the resources it is about to spend and
 * refuses safely when they are short (`h-base-resources.ts`, H-CORE-SCOPE
 * 2.12). `buildEmptyGameState()` seeds only 気力 (see its note), so a fixture
 * that does not call this will see `execCheck` refuse before ever reaching
 * settlement. Same rationale as that 気力 seed: let the fixture exercise the
 * arm under test rather than the resource gate.
 */
export function seedHResources(state: GameState, target?: number): void {
  for (const slot of [state.master, target === undefined ? undefined : state.charas[target]]) {
    if (!slot) continue;
    slot.state.BASE[BASE_ID.体力] = 2000;
    slot.state.BASE[BASE_ID.気力] = 2000;
  }
}

export function buildSeededGameState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, location: "", state: buildSeededMasterState() },
    charas: {},
    flagStore: {},
    money: 99999, // NEWGAME default 特典 (NEWGAME_BONUS.ERB:70).
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}