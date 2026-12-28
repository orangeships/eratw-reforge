/**
 * A-track (录像式 oracle) — replay a recorded trace in the modern runtime
 * and diff each step's after-state against the golden (emuera) after-state.
 *
 *   steps = parseTrace(text9902.sav)
 *   seed  = goldenToGameState(steps[0].state)        // baseline
 *   for step in steps[1..]:
 *     state' = applyIntent(state, ISSUE_COMMAND(step.commandNo, step.target))
 *     diffs  = diffGoldenState(step.state, state')
 *     → Report divergences: every entry is a located field mismatch
 *       (charaNum.namespace[id]: eraTW=<v> ours=<v|absent>).
 *
 * Replay scope and known limitations live in `trace.ts`. The short version:
 *   - `flagStore` is empty in the seed (FLAG not in the dump) → commands
 *     gated on FLAG replay with FLAG=0.
 *   - `location` is "" in the seed → WorldScheduler may relocate NPCs on
 *     the first tick. `diffGoldenState` does not diff `location`, so this
 *     is invisible to the diff.
 *   - The WorldScheduler runs `applyNaturalDrift` per command, which is
 *     what we WANT to verify against eraTW — drift bugs surface as
 *     divergences. The B-track `base-natural-drift.ts` targets parity,
 *     but cross-checks are the oracle's job, not assumed.
 */

import { applyIntent, configureIntent, type Now } from "../runtime/intent/index.js";
import type { CommandCatalog } from "../runtime/command/index.js";
import type { DialogueRouter } from "../runtime/kojo/types.js";
import type { GameState } from "../runtime/state/game-state.js";
import { roomIdToLocation, setSlotLocation } from "../runtime/world/room-id-location.js";
import type { Divergence } from "./golden-state.js";
import { diffGoldenState, formatDivergences } from "./golden-state.js";
import { type TraceStep, goldenToGameState } from "./trace.js";

/** eraTW's 移動 command. Its modern handler (`move.ts`) is a 5B MOCK that cycles
 *  CFLAG[300] through [310,311,312] — it has no real destination, because the
 *  chosen room is a UI input the trace's CMD header never recorded. Left alone,
 *  the mock id poisons every later location-gated step (wrong room → wrong gate).
 *  The destination IS recoverable: the golden AFTER-state of the move step holds
 *  the real `CFLAG[300]現在位置`. We reconcile the master there so the rest of the
 *  replay runs from the correct room. The move step's own CFLAG[300] then matches
 *  by construction (destination is a recorded input, not a settlement compute). */
const MOVE_COMMAND = 400;

function reconcileMoveDestination(state: GameState, step: TraceStep): void {
  if (step.commandNo !== MOVE_COMMAND) return;
  const goldenRoomId = step.state.master.CFLAG?.[300];
  if (!goldenRoomId) return;
  const loc = roomIdToLocation(goldenRoomId);
  if (loc) setSlotLocation(state.master, loc); // syncs string + CFLAG[300]
  else state.master.state.CFLAG[300] = goldenRoomId; // unmapped room: sync id only
}

export interface ReplayDeps {
  catalog: CommandCatalog;
  dialogueRouter: DialogueRouter;
}

export interface ReplayStepResult {
  seq: number;
  commandNo: number;
  target: number;
  /** Empty array = this step matches eraTW on every field the oracle diffs. */
  divergences: Divergence[];
  /** The (possibly evolved) state AFTER this step's applyIntent. Use it to
   *  continue the replay manually or to dump for debugging. */
  stateAfter: import("../runtime/state/game-state.js").GameState;
}

/**
 * Replay `steps[1..]` against the modern runtime, seeded from `steps[0]`
 * (the baseline = state at recording-start). Returns one `ReplayStepResult`
 * per recorded command (NOT per baseline). `configureIntent({ catalog,
 * dialogueRouter })` is called once with the supplied deps — caller is
 * responsible for the catalog's registration (e.g. `registerDailyHandlers`).
 */
export function replayAndDiff(
  steps: TraceStep[],
  deps: ReplayDeps,
  now: Now = () => 0,
): ReplayStepResult[] {
  if (steps.length <= 1) return [];
  configureIntent({ catalog: deps.catalog, dialogueRouter: deps.dialogueRouter });
  let state = goldenToGameState(steps[0]!.state);
  const results: ReplayStepResult[] = [];
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i]!;
    const target = step.target > 0 ? step.target : undefined;
    const r = applyIntent(
      state,
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: step.commandNo, target },
      now,
    );
    state = r.state;
    // The 移動 mock has no real destination — reconcile the master to the room
    // the golden after-state records so downstream location gates stay correct.
    reconcileMoveDestination(state, step);
    results.push({
      seq: step.seq,
      commandNo: step.commandNo,
      target: step.target,
      divergences: diffGoldenState(step.state, state),
      stateAfter: state,
    });
  }
  return results;
}

/** Convenience: format a step result (or array) as a human-readable report. */
export function formatReplayResults(rs: readonly ReplayStepResult[]): string {
  if (rs.length === 0) return "replay: no command steps in trace";
  const blocks: string[] = [];
  for (const r of rs) {
    const head = `step seq=${r.seq} com=${r.commandNo} tgt=${r.target}`;
    if (r.divergences.length === 0) {
      blocks.push(`${head} ✓`);
    } else {
      blocks.push(`${head} ✗\n${formatDivergences(r.divergences)}`);
    }
  }
  return blocks.join("\n");
}
