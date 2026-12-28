import type { CharaSlot, GameState } from "../state/game-state.js";
import { CFLAG_ID, FLAG_ID, TCVAR_ID } from "../state/settlement.js";
import { createRng } from "../command/rng.js";
import { deriveCheckSeed } from "./checks.js";
import { isForeignPrivateRoom, privateRoomResidents } from "./private-room.js";
import { onanismThreshold } from "./onanism.js";

export const PRIVATE_OCCUPATION_MINUTES = 15;

export interface PrivateOccupation {
  id: string;
  actorId: number;
  location: string;
  startsAt: number;
  endsAt: number;
  status: "active" | "ended" | "interrupted";
  closedAt?: number;
  reason?: "elapsed" | "schedule" | "visitor" | "disabled" | "encounter";
}

export interface PrivateOccupations {
  lastWindowHour: number;
  byActor: Record<number, PrivateOccupation>;
}

function available(state: Readonly<GameState>, slot: CharaSlot, location: string): boolean {
  const flags = slot.state.CFLAG;
  const plan = state.personalPlans?.pending[slot.charaNum];
  const committed = plan && plan.depart <= state.time.tickValue && state.time.tickValue < plan.end;
  return slot.location === location && !flags[CFLAG_ID.出禁] && !flags[CFLAG_ID.睡眠]
    && !flags[CFLAG_ID.衰弱] && !flags[CFLAG_ID.陪睡中] && !flags[CFLAG_ID.诶嘿嘿]
    && !flags[CFLAG_ID.同行] && flags[CFLAG_ID.行动] !== 5 && !slot.state.TCVAR[TCVAR_ID.泥酔]
    && !state.flagStore[FLAG_ID.時間停止] && !state.freeActions?.[slot.charaNum]
    && !committed && state.dateSession?.partner !== slot.charaNum
    && isForeignPrivateRoom(state, location) && privateRoomResidents(state, location).includes(slot.charaNum);
}

function alone(state: Readonly<GameState>, slot: CharaSlot): boolean {
  return state.master.location !== slot.location && !Object.values(state.charas)
    .some(other => other.charaNum !== slot.charaNum && other.location === slot.location && !other.state.CFLAG[CFLAG_ID.出禁]);
}

/** Physical state only. Never project this record into a public observation. */
export function activePrivateOccupation(state: Readonly<GameState>, actorId: number, tick = state.time.tickValue): PrivateOccupation | undefined {
  if (!state.privateAccess?.enabled) return;
  const record = state.privateAccess.occupations?.byActor[actorId];
  const slot = state.charas[actorId];
  if (record?.status === "active" && record.startsAt <= tick && tick < record.endsAt && slot && available(state, slot, record.location)) return record;
}

/** A short recovery interval after an interrupted visit still belongs to the
 * resident, even though the occupation itself has already been closed. */
export function privateOccupationBlocksVisit(state: Readonly<GameState>, actorId: number): boolean {
  if (activePrivateOccupation(state, actorId)) return true;
  if (!state.privateAccess?.enabled) return false;
  const record = state.privateAccess.occupations?.byActor[actorId];
  const slot = state.charas[actorId];
  return !!record && !!slot && record.status === "interrupted" && record.reason === "visitor"
    && record.closedAt !== undefined && state.time.tickValue < Math.min(record.endsAt, record.closedAt + 3)
    && available(state, slot, record.location);
}

function close(record: PrivateOccupation, tick: number, reason: NonNullable<PrivateOccupation["reason"]>): void {
  if (record.status !== "active") return;
  record.status = reason === "elapsed" ? "ended" : "interrupted";
  record.closedAt = Math.min(tick, record.endsAt);
  record.reason = reason;
}

export function interruptPrivateOccupation(state: GameState, actorId: number, reason: "visitor" | "encounter"): boolean {
  const occupation = activePrivateOccupation(state, actorId);
  if (!occupation) return false;
  close(occupation, state.time.tickValue, reason);
  return true;
}

export function disablePrivateOccupations(state: GameState): void {
  for (const record of Object.values(state.privateAccess?.occupations?.byActor ?? {})) {
    close(record, state.time.tickValue, "disabled");
  }
}

export function nextPrivateOccupationEnd(state: Readonly<GameState>, after: number, before: number): number | undefined {
  if (!state.privateAccess?.enabled) return;
  let earliest = before;
  for (const occupation of Object.values(state.privateAccess.occupations?.byActor ?? {})) {
    if (occupation.status === "active" && occupation.endsAt > after && occupation.endsAt < earliest) earliest = occupation.endsAt;
  }
  return earliest < before ? earliest : undefined;
}

/** At a simulated time boundary, close invalid occupations and consider a
 * bounded, independent once-per-hour opportunity. Natural expiry has no reward.
 * Each actor gets at most one started private window per game day. */
export function syncPrivateOccupations(state: GameState, oldTick: number, tick: number, allowStart = true): void {
  const access = state.privateAccess;
  if (!access?.enabled) return;
  const ledger = access.occupations ??= { lastWindowHour: -1, byActor: {} };
  for (const record of Object.values(ledger.byActor)) {
    const slot = state.charas[record.actorId];
    if (!slot) {
      delete ledger.byActor[record.actorId];
      continue;
    }
    if (record.status !== "active") continue;
    if (tick >= record.endsAt) close(record, record.endsAt, "elapsed");
    else if (!available(state, slot, record.location)) close(record, tick, "schedule");
    else if (!alone(state, slot)) close(record, tick, "visitor");
  }
  if (!allowStart || tick <= oldTick || tick % 60 !== 0) return;
  const hour = Math.floor(tick / 60);
  if (hour <= ledger.lastWindowHour) return;
  ledger.lastWindowHour = hour;
  const hourOfDay = hour % 24;
  if (hourOfDay < 9 || hourOfDay >= 21) return;
  const day = Math.floor(tick / 1440);
  for (const slot of Object.values(state.charas)) {
    const id = slot.charaNum;
    const prior = ledger.byActor[id];
    const flags = slot.state.CFLAG;
    if (prior && Math.floor(prior.startsAt / 1440) === day) continue;
    const pentUp = flags[CFLAG_ID.溜まってる度] ?? 0;
    const threshold = onanismThreshold(slot.state);
    if (pentUp <= threshold || flags[CFLAG_ID.オナバレ] || !available(state, slot, slot.location) || !alone(state, slot)) continue;
    const chance = Math.min(30, 10 + Math.floor((pentUp - threshold) / 20));
    if (createRng(deriveCheckSeed(access.seed, "private-occupation", id, hour)).int(100) >= chance) continue;
    ledger.byActor[id] = { id: `private:${id}:${tick}`, actorId: id, location: slot.location,
      startsAt: tick, endsAt: tick + PRIVATE_OCCUPATION_MINUTES, status: "active" };
  }
}

export function normalizePrivateOccupations(value: unknown, state: Readonly<GameState>, enabled: boolean): PrivateOccupations | undefined {
  if (!value || typeof value !== "object") return;
  const raw = value as Partial<PrivateOccupations>;
  const tick = state.time.tickValue;
  if (!Number.isSafeInteger(raw.lastWindowHour) || raw.lastWindowHour! < -1 || raw.lastWindowHour! > Math.floor(tick / 60)
    || !raw.byActor || typeof raw.byActor !== "object" || Array.isArray(raw.byActor)) return;
  const byActor: Record<number, PrivateOccupation> = {};
  for (const [key, record] of Object.entries(raw.byActor)) {
    const id = Number(key);
    const slot = state.charas[id];
    if (!slot || !record || record.actorId !== id || !Number.isSafeInteger(record.startsAt) || record.startsAt < 0
      || record.startsAt > tick || record.startsAt % 60 !== 0 || record.endsAt !== record.startsAt + PRIVATE_OCCUPATION_MINUTES
      || record.id !== `private:${id}:${record.startsAt}` || typeof record.location !== "string"
      || !isForeignPrivateRoom(state, record.location) || !privateRoomResidents(state, record.location).includes(id)) continue;
    const entry: PrivateOccupation = { id: record.id, actorId: id, location: record.location,
      startsAt: record.startsAt, endsAt: record.endsAt, status: "active" };
    if (record.status !== "active") {
      if (!["ended", "interrupted"].includes(record.status) || !Number.isSafeInteger(record.closedAt)
        || record.closedAt! < record.startsAt || record.closedAt! > Math.min(record.endsAt, tick)
        || !["elapsed", "schedule", "visitor", "disabled", "encounter"].includes(record.reason ?? "")) continue;
      if ((record.status === "ended") !== (record.reason === "elapsed")) continue;
      entry.status = record.status;
      entry.closedAt = record.closedAt;
      entry.reason = record.reason;
    } else if (tick >= entry.endsAt) close(entry, entry.endsAt, "elapsed");
    else if (!enabled) close(entry, tick, "disabled");
    else if (!available(state, slot, entry.location) || !alone(state, slot)) close(entry, tick, "schedule");
    byActor[id] = entry;
  }
  return { lastWindowHour: raw.lastWindowHour!, byActor };
}
