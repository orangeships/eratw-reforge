/**
 * Command-side time operations and state accessors. Retain the established
 * imports for handlers. Modules called by the world clock import the leaves
 * below directly so they cannot initialize the command time path recursively.
 */
import type { GameState, CharaSlot } from "./game-state.js";
import type { ObservationEvent } from "../../schemas/types.js";
import { advanceClock, applyEraTimeAdjustment } from "../world/clock.js";
import { CFLAG_ID, FLAG_ID } from "./settlement-ids.js";

export * from "./settlement-ids.js";
export * from "./settlement-math.js";
export * from "./base-recovery.js";
export { TFLAG_ID } from "./tflag.js";

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

/**
 * Read a chara's current location (CFLAG:現在位置). `charaNum === 0`
 * is the MASTER; any other id is an NPC from `state.charas`.
 * Returns `0` when the chara or the CFLAG slot is unset (ERA default
 * for a fresh `Record` lookup).
 */
export function getLocation(state: GameState, charaNum: number): number {
  const slot = charaNum === 0 ? state.master : state.charas[charaNum];
  return slot?.state.CFLAG[CFLAG_ID.現在位置] ?? 0;
}

/**
 * Write a chara's current location. Throws if `charaNum` refers to an
 * NPC slot that does not yet exist in `state.charas` — callers must
 * initialize the chara before moving them.
 */
export function setLocation(
  state: GameState,
  charaNum: number,
  locId: number,
): void {
  const slot = charaNum === 0 ? state.master : state.charas[charaNum];
  if (!slot) {
    throw new Error(`setLocation: unknown charaNum ${charaNum}`);
  }
  slot.state.CFLAG[CFLAG_ID.現在位置] = locId;
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/**
 * Advance the in-game clock by `delta` minutes (ERA `TIME` units). This is
 * the per-command time path (~20 handlers + `make-comf-handler`).
 *
 * Phase 8: delegates to the single clock authority `advanceClock`
 * (`runtime/world/clock.ts`), so a command's time advance now also
 * recomputes `hourOfDay` / `dayIndex` AND fires the day-end settlement
 * (`runDayEnd`) on a midnight cross — faithfully to eraTW (day-end fires
 * when `TIME` crosses a day boundary, not only on sleep).
 *
 * **Return value (Phase 8 两图收口, R1 fix):** returns the day-end
 * NARRATION events produced when this advance crosses one or more
 * midnights (the wage/cleaning cashout lines). Callers that surface
 * events to the player (e.g. `makeComfHandler`) splice these into their
 * result so a command run late at night narrates the day rollover the
 * same way sleep does. The TIME_TICK signal is filtered out — it's an
 * internal clock heartbeat the UI reads straight off `state.time`. Most
 * call sites still use this as a `void` statement (no churn); they simply
 * ignore the return, which for the common no-midnight-cross case is `[]`.
 */
export function advanceTimeTicks(
  state: GameState,
  delta: number,
): ObservationEvent[] {
  if (delta <= 0) return [];
  if (queueCommandTimeOperation(state, "elapsed", delta)) return [];
  // DAY-CYCLE-PLAN §S3: runDayEnd defaults to true — a command that crosses
  // midnight (熬夜) now fires day-end (wages / gate resets / dirt / calendar /
  // weather forecast), faithful to eraTW's @INFO_GO_NEXTDAY (INFO.ERB:1232).
  // The prior `{ runDayEnd: false }` (commit 20e0372a, no stated reason) made
  // staying up past midnight silently skip the whole day-end.
  const before = state.time.tickValue;
  const { events } = advanceClock(state, delta, () => 0);
  const elapsed = Math.max(0, state.time.tickValue - before);
  if (elapsed > 0 && state.turnContext?.frame) {
    state.turnContext.frame.elapsedMinutes =
      (state.turnContext.frame.elapsedMinutes ?? 0) + elapsed;
  }
  // Surface only the day-end NARRATIONs (wage/cleaning cashout); the
  // TIME_TICK is an internal clock signal, not player-facing here.
  return events.filter((e) => e.kind === "NARRATION");
}

/**
 * Apply a command's signed ERA TIME cost. Positive costs are elapsed world
 * time; negative source corrections adjust the clock without replaying or
 * reversing world-time side effects.
 */
export function applyCommandTimeCost(
  state: GameState,
  deltaMinutes: number,
): ObservationEvent[] {
  if (deltaMinutes >= 0) return advanceTimeTicks(state, deltaMinutes);
  const adjustment = Math.trunc(deltaMinutes);
  if (adjustment < 0 && queueCommandTimeOperation(state, "adjustment", adjustment)) return [];
  return applyEraTimeAdjustment(state, deltaMinutes, () => 0).events
    .filter((event) => event.kind === "NARRATION");
}

function queueCommandTimeOperation(
  state: GameState,
  kind: "elapsed" | "adjustment",
  minutes: number,
): boolean {
  const frame = state.turnContext?.frame;
  if (!frame?.batchCommandTime) return false;
  if (kind === "elapsed" && (state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) return true;

  frame.commandTimeOrigin ??= {
    tickValue: state.time.tickValue,
    dayIndex: state.time.dayIndex,
    hourOfDay: state.time.hourOfDay,
  };
  frame.commandTimeOperations ??= [];
  frame.commandTimeOperations.push({ kind, minutes });

  // Commands can inspect their post-cost TIME (for cooldowns and authored
  // timestamp fields), while world-time effects wait for one final clock run.
  state.time.tickValue += minutes;
  state.time.dayIndex = Math.max(state.time.dayIndex, Math.floor(state.time.tickValue / 1440));
  const minuteOfDay = ((state.time.tickValue % 1440) + 1440) % 1440;
  state.time.hourOfDay = Math.floor(minuteOfDay / 60);
  return true;
}

/** Commit this H command's queued elapsed-time segments after its handler. */
export function flushCommandTimeBatch(
  state: GameState,
  now: () => number,
): ObservationEvent[] {
  const frame = state.turnContext?.frame;
  if (!frame?.batchCommandTime) return [];

  const operations = frame.commandTimeOperations ?? [];
  const origin = frame.commandTimeOrigin;
  frame.batchCommandTime = false;
  delete frame.commandTimeOperations;
  delete frame.commandTimeOrigin;
  if (!origin || operations.length === 0) return [];

  // Restore the command-start clock, then replay each contiguous elapsed-time
  // segment as one authoritative advance. Signed TIME corrections remain
  // distinct because they do not replay world-time side effects.
  state.time.tickValue = origin.tickValue;
  state.time.dayIndex = origin.dayIndex;
  state.time.hourOfDay = origin.hourOfDay;

  const events: ObservationEvent[] = [];
  for (let index = 0; index < operations.length;) {
    const operation = operations[index]!;
    if (operation.kind === "adjustment") {
      const adjusted = applyEraTimeAdjustment(state, operation.minutes, now);
      events.push(...adjusted.events.filter((event) => event.kind === "NARRATION"));
      index++;
      continue;
    }

    let elapsedMinutes = operation.minutes;
    index++;
    while (index < operations.length && operations[index]!.kind === "elapsed") {
      elapsedMinutes += operations[index]!.minutes;
      index++;
    }
    const before = state.time.tickValue;
    const advanced = advanceClock(state, elapsedMinutes, now);
    const elapsed = Math.max(0, state.time.tickValue - before);
    if (elapsed > 0) {
      frame.elapsedMinutes = (frame.elapsedMinutes ?? 0) + elapsed;
    }
    events.push(...advanced.events.filter((event) => event.kind === "NARRATION"));
  }
  return events;
}

// ---------------------------------------------------------------------------
// MASTER CFLAG accessors
// ---------------------------------------------------------------------------

/**
 * Write `state.master.state.CFLAG[id] = value`. Use this for the
 * MASTER's per-character flags (睡眠, 就寝時間, 同行, …). For
 * non-master charas, use `state.charas[N].state.CFLAG[id] = value`
 * directly — Phase 7 will add a `setCharaCflag` helper when the
 * pattern stabilizes.
 */
export function setMasterCflag(
  state: GameState,
  id: number,
  value: number,
): void {
  state.master.state.CFLAG[id] = value;
}

/** Read `state.master.state.CFLAG[id]`. Returns `0` if unset. */
export function getMasterCflag(state: GameState, id: number): number {
  return state.master.state.CFLAG[id] ?? 0;
}

// ---------------------------------------------------------------------------
// Chara-slot CFLAG / BASE accessors (mirror the MASTER helpers)
// ---------------------------------------------------------------------------

/**
 * Resolve the chara slot for `charaNum` (`0` = master, else `state.charas[id]`).
 * Throws if the NPC slot does not exist — callers must initialise the chara
 * before writing.
 */
function resolveSlot(state: GameState, charaNum: number): CharaSlot {
  const slot = charaNum === 0 ? state.master : state.charas[charaNum];
  if (!slot) {
    throw new Error(`resolveSlot: unknown charaNum ${charaNum}`);
  }
  return slot;
}

/** Write a chara's `CFLAG[id] = value`. `charaNum === 0` writes the MASTER. */
export function setCharaCflag(
  state: GameState,
  charaNum: number,
  id: number,
  value: number,
): void {
  resolveSlot(state, charaNum).state.CFLAG[id] = value;
}

/** Read a chara's `CFLAG[id]`. Returns `0` if unset. `charaNum === 0` reads MASTER. */
export function getCharaCflag(
  state: GameState,
  charaNum: number,
  id: number,
): number {
  return resolveSlot(state, charaNum).state.CFLAG[id] ?? 0;
}

/** Write a chara's `ABL[id] = value`. `charaNum === 0` writes the MASTER. */
export function setCharaAbl(
  state: GameState,
  charaNum: number,
  id: number,
  value: number,
): void {
  resolveSlot(state, charaNum).state.ABL[id] = value;
}

/** Read a chara's `ABL[id]`. Returns `0` if unset. `charaNum === 0` reads MASTER. */
export function getCharaAbl(
  state: GameState,
  charaNum: number,
  id: number,
): number {
  return resolveSlot(state, charaNum).state.ABL[id] ?? 0;
}

/** Write a chara's `BASE[id] = value`. `charaNum === 0` writes the MASTER. */
export function setCharaBase(
  state: GameState,
  charaNum: number,
  id: number,
  value: number,
): void {
  resolveSlot(state, charaNum).state.BASE[id] = value;
}

/** Read a chara's `BASE[id]`. Returns `0` if unset. `charaNum === 0` reads MASTER. */
export function getCharaBase(
  state: GameState,
  charaNum: number,
  id: number,
): number {
  return resolveSlot(state, charaNum).state.BASE[id] ?? 0;
}


/** Write `state.master.state.BASE[id] = value`. */
export function setMasterBase(
  state: GameState,
  id: number,
  value: number,
): void {
  state.master.state.BASE[id] = value;
}

/** Read `state.master.state.BASE[id]`. Returns `0` if unset. */
export function getMasterBase(state: GameState, id: number): number {
  return state.master.state.BASE[id] ?? 0;
}

/** Write `state.master.state.TALENT[id] = value` (namespace-safe accessor). */
export function setMasterTalent(
  state: GameState,
  id: number,
  value: number,
): void {
  state.master.state.TALENT[id] = value;
}

/** Read `state.master.state.TALENT[id]`. Returns `0` if unset. */
export function getMasterTalent(state: GameState, id: number): number {
  return state.master.state.TALENT[id] ?? 0;
}

/** Write `state.master.state.ABL[id] = value` (namespace-safe accessor). */
export function setMasterAbl(
  state: GameState,
  id: number,
  value: number,
): void {
  state.master.state.ABL[id] = value;
}

/** Read `state.master.state.ABL[id]`. Returns `0` if unset. */
export function getMasterAbl(state: GameState, id: number): number {
  return state.master.state.ABL[id] ?? 0;
}

/** Write `state.master.state.EXP[id] = value` (namespace-safe accessor). */
export function setMasterExp(
  state: GameState,
  id: number,
  value: number,
): void {
  state.master.state.EXP[id] = value;
}

/** Read `state.master.state.EXP[id]`. Returns `0` if unset. */
export function getMasterExp(state: GameState, id: number): number {
  return state.master.state.EXP[id] ?? 0;
}
