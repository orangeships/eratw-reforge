import type { CharaSlot, GameState } from "../state/game-state.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { isForeignPrivateRoom, privateRoomResidents, residentHomeLocations } from "./private-room.js";
import { placeFlagsOf } from "./location-predicates.js";
import { hasPlace, PLACE_ONEROOM } from "./place-flags.js";
import { deriveCheckSeed, resolveAbilityCheck, type AbilityCheckReceipt } from "./checks.js";
import { createRng } from "../command/rng.js";
import { isRoomExit } from "./room-edges.js";
import { privateOccupationBlocksVisit, disablePrivateOccupations, normalizePrivateOccupations, type PrivateOccupations } from "./private-occupation.js";

export type DoorLockKind = "key" | "latch";
export type DoorActivity = "absent" | "sleep" | "private" | "work" | "rest" | "idle";
export type DoorPermissionKind = "once" | "regular" | "unattended" | "denied";

export interface DoorPermit {
  grantedBy: number;
  kind: DoorPermissionKind;
  grantedAt: number;
  expiresAt?: number;
}

export interface DoorKey {
  doorId: string;
  grantedBy: number;
  keyVersion: number;
  grantedAt: number;
}

export interface DoorCheckCache {
  condition: string;
  result: AbilityCheckReceipt;
}

export interface PrivateDoorState {
  doorId: string;
  residents: number[];
  kind: DoorLockKind;
  locked: boolean;
  changedAt: number;
  version: number;
  keyVersion: number;
  signature: string;
  activity: DoorActivity;
  reason: "activity" | "sleep" | "opened" | "unlocked" | "forced";
  roll: number | null;
  permits: DoorPermit[];
  checks: Partial<Record<"listen" | "notice" | "force", DoorCheckCache>>;
}

export interface PrivateAccessState {
  enabled: boolean;
  seed: number;
  visitSequence: number;
  doors: Record<string, PrivateDoorState>;
  keys: DoorKey[];
  occupations?: PrivateOccupations;
}

export interface PrivateDoorVisit {
  id: string;
  revision: number;
  location: string;
  from: string;
  crossMinutes: 1 | 2 | 4;
  phase: "idle" | "identity" | "answered" | "locked" | "opened";
  feedback: string;
  responder?: number;
  identified?: boolean;
  knownLocked?: boolean;
  check?: AbilityCheckReceipt;
}

export function canRespondAtDoor(state: Readonly<GameState>, slot: CharaSlot): boolean {
  const cf = slot.state.CFLAG;
  return !cf[CFLAG_ID.睡眠] && !cf[CFLAG_ID.衰弱] && !cf[CFLAG_ID.陪睡中] && !slot.state.TCVAR[TCVAR_ID.泥酔]
    && !(state.flagStore[FLAG_ID.時間停止] && !cf[CFLAG_ID.時間停止行動]);
}

export function doorActivity(state: Readonly<GameState>, slot: CharaSlot, room: string): DoorActivity {
  if (slot.location !== room) return "absent";
  if (slot.state.CFLAG[CFLAG_ID.睡眠]) return "sleep";
  if (slot.state.CFLAG[CFLAG_ID.行动] === 5) return "work";
  if (privateOccupationBlocksVisit(state, slot.charaNum) || slot.state.CFLAG[CFLAG_ID.诶嘿嘿]) return "private";
  const free = state.freeActions?.[slot.charaNum];
  if (free && free.remainingMinutes > 0 && [12, 18].includes(free.type)) return "rest";
  return "idle";
}

const LOCK_CHANCE: Record<DoorActivity, number> = { absent: 55, sleep: 100, private: 90, work: 20, rest: 30, idle: 10 };

function activityFor(state: Readonly<GameState>, residents: number[], room: string): { activity: DoorActivity; signature: string } {
  const activities = residents.map(id => doorActivity(state, state.charas[id]!, room));
  const priority: DoorActivity[] = ["sleep", "private", "work", "rest", "idle", "absent"];
  return { activity: priority.find(activity => activities.includes(activity)) ?? "absent",
    signature: residents.map((id, i) => `${id}:${activities[i]}`).join("|") };
}

export function configurePrivateAccess(state: GameState, enabled: boolean): void {
  state.privateAccess ??= { enabled: false, seed: deriveCheckSeed(0x34a762f1, state.time.tickValue, state.master.charaNum),
    visitSequence: 0, doors: {}, keys: [] };
  state.privateAccess.enabled = enabled;
  if (!enabled) disablePrivateOccupations(state);
  if (!enabled && state.walkSession?.privateDoor) state.walkSession = null;
  if (enabled) syncPrivateDoors(state);
}

export function needsPrivateDoor(state: Readonly<GameState>, location: string): boolean {
  return state.privateAccess?.enabled === true && isForeignPrivateRoom(state, location);
}

/** Refresh at actual simulation transitions only. A stable activity/ownership
 * signature preserves the original lock and any deliberate unlocking. */
export function refreshPrivateDoor(state: GameState, location: string): PrivateDoorState | undefined {
  const access = state.privateAccess;
  if (!access?.enabled || !isForeignPrivateRoom(state, location)) return;
  const residents = privateRoomResidents(state, location);
  const { activity, signature } = activityFor(state, residents, location);
  const prior = access.doors[location];
  const kind: DoorLockKind = hasPlace(placeFlagsOf(location), PLACE_ONEROOM) ? "key" : "latch";
  const ownershipChanged = !!prior && (prior.kind !== kind || prior.residents.join() !== residents.join());
  if (prior && !ownershipChanged && prior.signature === signature) return prior;
  const version = (prior?.version ?? 0) + 1;
  const keyVersion = (prior?.keyVersion ?? 1) + (ownershipChanged ? 1 : 0);
  const waking = !ownershipChanged && prior?.activity === "sleep" && activity !== "sleep";
  const roll = waking || activity === "sleep" || (kind === "latch" && activity === "absent") ? null
    : createRng(deriveCheckSeed(access.seed, location, version, signature)).int(100);
  const locked = !waking && (activity === "sleep" || (roll !== null && roll < LOCK_CHANCE[activity]));
  const door: PrivateDoorState = { doorId: location, residents, kind, activity, signature, locked, version, keyVersion,
    changedAt: state.time.tickValue, reason: waking ? "opened" : activity === "sleep" ? "sleep" : "activity", roll,
    permits: ownershipChanged ? [] : prior?.permits ?? [], checks: {} };
  access.doors[location] = door;
  if (ownershipChanged) access.keys = access.keys.filter(key => key.doorId !== location);
  return door;
}

export function syncPrivateDoors(state: GameState): void {
  const access = state.privateAccess;
  if (!access?.enabled) return;
  const rooms = residentHomeLocations(state);
  for (const room of Object.keys(access.doors)) {
    if (!isForeignPrivateRoom(state, room)) {
      delete access.doors[room];
      access.keys = access.keys.filter(key => key.doorId !== room);
    }
  }
  for (const room of rooms) refreshPrivateDoor(state, room);
}

export function doorPermission(state: Readonly<GameState>, door: PrivateDoorState): boolean {
  const valid = door.permits.filter(permit => door.residents.includes(permit.grantedBy)
    && (permit.expiresAt === undefined || permit.expiresAt > state.time.tickValue));
  if (valid.some(permit => permit.kind === "denied")) return false;
  return valid.some(permit => permit.kind === "unattended" || permit.kind !== "denied" && (
    state.charas[permit.grantedBy]?.location === door.doorId));
}

export function hasDoorKey(state: Readonly<GameState>, door: PrivateDoorState): boolean {
  return door.kind === "key" && !!state.privateAccess?.keys.some(key => key.doorId === door.doorId
    && key.keyVersion === door.keyVersion && door.residents.includes(key.grantedBy));
}

/** Credentials the player can inspect in their inventory. Room occupancy and
 * current lock state are intentionally not part of this projection. */
export function heldDoorKeys(state: Readonly<GameState>): DoorKey[] {
  const access = state.privateAccess;
  if (!access?.enabled) return [];
  return access.keys.filter(key => {
    const door = access.doors[key.doorId];
    return door?.kind === "key" && door.keyVersion === key.keyVersion
      && isForeignPrivateRoom(state, key.doorId) && door.residents.join() === privateRoomResidents(state, key.doorId).join()
      && door.residents.includes(key.grantedBy);
  });
}

export function grantDoorPermit(state: GameState, door: PrivateDoorState, grantedBy: number, kind: DoorPermissionKind): void {
  door.permits = door.permits.filter(permit => permit.grantedBy !== grantedBy);
  door.permits.push({ grantedBy, kind, grantedAt: state.time.tickValue,
    ...(kind === "once" || kind === "denied" ? { expiresAt: state.time.tickValue + (kind === "once" ? 60 : 120) } : {}) });
}

export function consumeDoorPermit(door: PrivateDoorState): void {
  door.permits = door.permits.filter(permit => permit.kind !== "once");
}

export function openPrivateLock(state: GameState, door: PrivateDoorState, reason: "opened" | "unlocked" | "forced"): void {
  if (door.locked) {
    door.locked = false;
    door.version++;
    door.changedAt = state.time.tickValue;
    door.reason = reason;
    door.checks = {};
  }
}

export function doorEntryWillingness(slot: CharaSlot): "none" | "visit" | "regular" | "key" {
  if (slot.state.CFLAG[CFLAG_ID.勃然大怒] || !slot.state.CFLAG[CFLAG_ID.认识]) return "none";
  const favor = slot.state.CFLAG[CFLAG_ID.好感度] ?? 0;
  const trust = slot.state.CFLAG[CFLAG_ID.信頼度] ?? 0;
  if (slot.state.TALENT[TALENT_ID.恋慕] || favor >= 2000 && trust >= 500) return "key";
  if (slot.state.TALENT[TALENT_ID.思慕] || favor >= 600 && trust >= 150) return "regular";
  if (favor >= 100 || trust >= 50) return "visit";
  return "none";
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function integer(value: unknown, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function checkReceipt(value: unknown): AbilityCheckReceipt | undefined {
  if (!object(value) || value.version !== 1 || !integer(value.roll, 1, 20) || !integer(value.ability, 0, 6)
    || !integer(value.situation, -4, 4) || !integer(value.difficulty, 6, 26) || value.total !== value.roll + value.ability + value.situation
    || !["failure", "partial", "success", "excellent"].includes(String(value.grade))) return;
  const margin = Number(value.total) - value.difficulty;
  if (value.grade === "excellent" ? margin < 5 : value.grade === "success" ? margin < 0 || margin >= 5
    : value.grade === "partial" ? margin < -4 || margin >= 0 : margin >= 0) return;
  return { version: 1, roll: value.roll, ability: value.ability, situation: value.situation, difficulty: value.difficulty,
    total: Number(value.total), grade: value.grade as AbilityCheckReceipt["grade"] };
}

/** Restore only valid, still-owned room state. Old saves default off, and
 * checking or loading a door does not draw another lock or skill roll. */
export function normalizePrivateAccess(value: unknown, state: Readonly<GameState>): PrivateAccessState | undefined {
  if (!object(value) || typeof value.enabled !== "boolean" || !integer(value.seed, 0, 0xffffffff)
    || !integer(value.visitSequence) || !object(value.doors) || !Array.isArray(value.keys)) return;
  const doors: Record<string, PrivateDoorState> = {};
  const now = state.time.tickValue;
  for (const [location, raw] of Object.entries(value.doors)) {
    if (!object(raw) || !isForeignPrivateRoom(state, location) || raw.doorId !== location || !Array.isArray(raw.residents)) continue;
    const residents = privateRoomResidents(state, location);
    const kind = hasPlace(placeFlagsOf(location), PLACE_ONEROOM) ? "key" : "latch";
    if (raw.residents.join() !== residents.join() || raw.kind !== kind || typeof raw.locked !== "boolean"
      || !integer(raw.changedAt, 0, now) || !integer(raw.version, 1) || !integer(raw.keyVersion, 1)
      || typeof raw.signature !== "string" || raw.signature.length > 1024 || !["absent", "sleep", "private", "work", "rest", "idle"].includes(String(raw.activity))
      || !["activity", "sleep", "opened", "unlocked", "forced"].includes(String(raw.reason))
      || (raw.roll !== null && !integer(raw.roll, 0, 99)) || !Array.isArray(raw.permits)) continue;
    const permits: DoorPermit[] = [];
    for (const permit of raw.permits) {
      if (!object(permit) || !integer(permit.grantedBy, 1) || !residents.includes(permit.grantedBy)
        || permits.some(previous => previous.grantedBy === permit.grantedBy) || !integer(permit.grantedAt, 0, now)
        || !["once", "regular", "unattended", "denied"].includes(String(permit.kind))
        || (permit.expiresAt !== undefined && !integer(permit.expiresAt, permit.grantedAt))) continue;
      permits.push({ grantedBy: permit.grantedBy, kind: permit.kind as DoorPermissionKind, grantedAt: permit.grantedAt,
        ...(permit.expiresAt !== undefined ? { expiresAt: Number(permit.expiresAt) } : {}) });
    }
    const checks: PrivateDoorState["checks"] = {};
    if (object(raw.checks)) for (const method of ["listen", "notice", "force"] as const) {
      const cached = raw.checks[method];
      if (!object(cached) || typeof cached.condition !== "string" || cached.condition.length > 512) continue;
      const checked = checkReceipt(cached.result);
      if (!checked || (method === "force" ? checked.difficulty !== (kind === "key" ? 18 : 14)
        : method === "notice" ? checked.difficulty !== 16 : ![10, 14].includes(checked.difficulty))) continue;
      const replayed = resolveAbilityCheck(deriveCheckSeed(value.seed, location, method, cached.condition),
        checked.ability, checked.situation, checked.difficulty, method !== "listen");
      if (replayed.roll === checked.roll && replayed.grade === checked.grade) checks[method] = { condition: cached.condition, result: checked };
    }
    doors[location] = { doorId: location, residents, kind, locked: raw.locked, changedAt: raw.changedAt, version: raw.version,
      keyVersion: raw.keyVersion, signature: raw.signature, activity: raw.activity as DoorActivity, reason: raw.reason as PrivateDoorState["reason"],
      roll: raw.roll as number | null, permits, checks };
  }
  const keys: DoorKey[] = [];
  for (const raw of value.keys) {
    if (!object(raw) || typeof raw.doorId !== "string" || !integer(raw.grantedBy, 1) || !integer(raw.keyVersion, 1) || !integer(raw.grantedAt, 0, now)) continue;
    const door = doors[raw.doorId];
    if (door?.kind !== "key" || !door.residents.includes(raw.grantedBy) || door.keyVersion !== raw.keyVersion || keys.some(key => key.doorId === raw.doorId)) continue;
    keys.push({ doorId: raw.doorId, grantedBy: raw.grantedBy, keyVersion: raw.keyVersion, grantedAt: raw.grantedAt });
  }
  const occupations = normalizePrivateOccupations(value.occupations, state, value.enabled);
  return { enabled: value.enabled, seed: value.seed, visitSequence: value.visitSequence, doors, keys,
    ...(occupations ? { occupations } : {}) };
}

export function normalizePrivateDoorVisit(value: unknown, state: Readonly<GameState>): PrivateDoorVisit | undefined {
  if (!object(value) || !state.privateAccess?.enabled || typeof value.id !== "string" || !/^door:[1-9]\d*$/.test(value.id)
    || Number(value.id.slice(5)) > state.privateAccess.visitSequence || !integer(value.revision)
    || typeof value.location !== "string" || typeof value.from !== "string" || value.from !== state.master.location
    || !needsPrivateDoor(state, value.location) || !isRoomExit(value.from, value.location)
    || (value.crossMinutes !== 1 && value.crossMinutes !== 2 && value.crossMinutes !== 4) || !["idle", "identity", "answered", "locked", "opened"].includes(String(value.phase))
    || typeof value.feedback !== "string" || value.feedback.length > 512) return;
  const responder = integer(value.responder, 1) && state.charas[value.responder] ? value.responder : undefined;
  const check = checkReceipt(value.check);
  return { id: value.id, revision: value.revision, location: value.location, from: value.from, crossMinutes: value.crossMinutes,
    phase: value.phase as PrivateDoorVisit["phase"], feedback: value.feedback, ...(responder ? { responder, identified: value.identified === true } : {}),
    ...(typeof value.knownLocked === "boolean" ? { knownLocked: value.knownLocked } : {}), ...(check ? { check } : {}) };
}
