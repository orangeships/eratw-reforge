import type { GameState } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID, getMasterBase, setMasterBase } from "../state/settlement.js";
import { eligibleForDialogueEffects } from "./relationship.js";

const limits = { 金钱: 1000, 体力: 500 } as const;
type Resource = keyof typeof limits;
type Deltas = Partial<Record<Resource, number>>;
type Ranges = Partial<Record<Resource, readonly [number, number]>>;

/** Local to a single live request. Neither the grant nor a proposed change is
 * part of the dialogue, observation history, player input or save file. */
export interface PlayerEffectGrant {
  readonly ranges: Ranges;
  readonly settled: Deltas;
  readonly staged: boolean;
  stage(raw: unknown): boolean;
  commit(state: GameState, owner: string): string | undefined;
}

function resources(state: Readonly<GameState>) {
  return { 金钱: state.money, 体力: getMasterBase(state, BASE_ID.体力) };
}

export function issuePlayerEffects(state: Readonly<GameState>, speaker: number, requestId: string,
  before: Readonly<GameState> = state): PlayerEffectGrant | undefined {
  if (!requestId || !eligibleForDialogueEffects(state, speaker)
    || state.sleepSession?.forced || state.master.state.CFLAG[CFLAG_ID.睡眠]) return;
  const current = resources(state);
  const prior = resources(before);
  const max = state.master.state.MAXBASE[BASE_ID.体力];
  const ranges: Ranges = {};
  const settled: Deltas = {};
  for (const key of ["金钱", "体力"] as const) {
    const floor = key === "金钱" ? 0 : 1;
    const ceiling = key === "金钱" ? Number.MAX_SAFE_INTEGER : max;
    const value = current[key];
    if (!Number.isSafeInteger(value) || ceiling === undefined || !Number.isSafeInteger(ceiling)
      || value < floor || value > ceiling || ceiling <= floor) continue;
    ranges[key] = [Math.max(-limits[key], floor - value), Math.min(limits[key], ceiling - value)];
    if (value !== prior[key]) settled[key] = value - prior[key];
  }
  if (!Object.keys(ranges).length) return;
  const tick = state.time.tickValue;
  const location = state.master.location;
  let pending: Deltas | undefined;
  let closed = false;
  return {
    ranges, settled,
    get staged() { return !!pending && !closed; },
    stage(raw) {
      if (closed || pending || !raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const entries = Object.entries(raw);
      if (!entries.length || entries.length > 2) return false;
      const checked: Deltas = {};
      for (const [key, delta] of entries) {
        if (key !== "金钱" && key !== "体力") return false;
        const range = ranges[key];
        if (!range || !Number.isSafeInteger(delta) || delta === 0 || delta < range[0] || delta > range[1]) return false;
        checked[key] = delta;
      }
      pending = checked;
      return true;
    },
    commit(next, owner) {
      if (closed || !pending || owner !== requestId) return;
      closed = true;
      if (next.time.tickValue !== tick || next.master.location !== location || next.sleepSession?.forced
        || next.master.state.CFLAG[CFLAG_ID.睡眠] || !next.charas[speaker]
        || next.money !== current.金钱 || getMasterBase(next, BASE_ID.体力) !== current.体力
        || next.master.state.MAXBASE[BASE_ID.体力] !== max) return;
      const applied = pending;
      if (applied.金钱) next.money += applied.金钱;
      if (applied.体力) setMasterBase(next, BASE_ID.体力, current.体力 + applied.体力);
      const changes = (["金钱", "体力"] as const).flatMap(key => {
        const delta = applied[key];
        return delta ? [key + (delta > 0 ? "+" : "") + delta] : [];
      });
      return "玩家　" + changes.join(" · ");
    },
  };
}
