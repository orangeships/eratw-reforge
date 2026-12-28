import type { GameState } from "../state/game-state.js";

// Only the dispatch snapshot sees this clock. No timestamp is attached to
// the player's GameState, and neither JSON nor a structured clone carries it.
const civilTime = Symbol("kojo invocation time");
type Snapshot = Readonly<GameState> & { [civilTime]?: number };

export function withKojoClock(state: Readonly<GameState>, timestampMs: number): GameState {
  const date = new Date(timestampMs);
  const year = date.getFullYear();
  if (!Number.isFinite(timestampMs) || !Number.isFinite(year) || year < 1000 || year > 9999) {
    throw new RangeError("Invalid kojo clock");
  }
  // GETTIME uses yyyyMMddHHmmssfff. The selected functions read the date,
  // not the milliseconds. Keeping seconds avoids an inexact 17-digit write.
  const ymd = year * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  const hms = date.getHours() * 10000 + date.getMinutes() * 100 + date.getSeconds();
  const value = ymd * 1_000_000_000 + hms * 1000;
  return Object.defineProperty({ ...state }, civilTime, { value });
}

export function readKojoClock(state: Snapshot): number | undefined {
  return state[civilTime];
}
