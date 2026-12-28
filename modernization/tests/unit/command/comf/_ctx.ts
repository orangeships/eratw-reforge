/**
 * Phase 7 — `makeComfCtx`: a `ComfCtx` builder for decoupled ComfDef tests.
 *
 * Strategy: each command's test pins ITS OWN extraction — the SOURCE
 * base map (`buildSources`), `favorBias`, params, and `body` side-writes
 * — read straight from the ERB. The shared SOURCE→PALAM→好感 settlement
 * (`applySourceCheck`) is owned by the talk/headpat integration tests, so
 * per-command tests don't re-derive the whole chain. This keeps porting
 * (and parallel porting) tractable and the regression net coefficient-exact.
 */

import type { ComfCtx, ComfOutcome } from "../../../../runtime/command/comf/comf-def.js";
import type { GameState, CharaSlot } from "../../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { CFLAG_ID } from "../../../../runtime/state/settlement.js";

export interface ComfCtxOpts {
  /** Target ABL levels (id → level). */
  abl?: Record<number, number>;
  /** Target CFLAG values (id → value). Include CFLAG_ID.好感度 to set `favor`. */
  cflag?: Record<number, number>;
  /** Target TALENT values. */
  talent?: Record<number, number>;
  /** Master ABL levels (for masterAbility scaling / body). */
  masterAbl?: Record<number, number>;
  /** Rolled outcome (default 0 = 通常). */
  outcome?: ComfOutcome;
  /** next-state clock (body markers read these). */
  tickValue?: number;
  dayIndex?: number;
  /** hourOfDay / season / date — populate `ctx.state.time` for narrations
   * that read the current clock (e.g. COMF495 P-21 weather scenery). */
  hourOfDay?: number;
  season?: number;
  date?: number;
  /**
   * Whether a present target slot exists (default `true`). Set `false` to
   * test master-centric commands acting alone (`requiresTarget: false`).
   */
  hasTarget?: boolean;
}

/** Build a minimal `ComfCtx` for calling a `ComfDef`'s lambdas in isolation. */
export function makeComfCtx(opts: ComfCtxOpts = {}): ComfCtx {
  const t: CharaSlot = {
    charaNum: 1,
    location: "x",
    state: { ...emptyCharaSlotState(), ABL: { ...opts.abl }, CFLAG: { ...opts.cflag }, TALENT: { ...opts.talent } },
  };
  const master: CharaSlot = {
    charaNum: 0,
    location: "x",
    state: { ...emptyCharaSlotState(), ABL: { ...opts.masterAbl } },
  };
  const next: GameState = {
    time: { tickValue: opts.tickValue ?? 0, dayIndex: opts.dayIndex ?? 0, hourOfDay: 0 },
    master,
    charas: { 1: t },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
  // `ctx.state.time` is read by narrations that describe the current
  // moment (e.g. COMF495 weather scenery). Mirror the requested clock.
  const ctxState: GameState = {
    ...next,
    time: {
      tickValue: opts.tickValue ?? 0,
      dayIndex: opts.dayIndex ?? 0,
      hourOfDay: opts.hourOfDay ?? 0,
      season: opts.season,
      date: opts.date,
    },
  };
  return {
    ctx: { state: ctxState, actor: 0, target: 1, commandNo: 0, rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }, now: () => 0 } as ComfCtx["ctx"],
    next,
    t,
    master,
    outcome: opts.outcome ?? 0,
    hasTarget: opts.hasTarget ?? true,
    tAbl: (id) => t.state.ABL[id] ?? 0,
    mAbl: (id) => master.state.ABL[id] ?? 0,
    tCflag: (id) => t.state.CFLAG[id] ?? 0,
    tTalent: (id) => t.state.TALENT[id] ?? 0,
    favor: t.state.CFLAG[CFLAG_ID.好感度] ?? 0,
  };
}
