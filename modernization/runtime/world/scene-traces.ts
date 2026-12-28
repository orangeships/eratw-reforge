import type { GameState } from "../state/game-state.js";
import { ROOM_CATALOG_BY_LOCATION } from "./room-catalog.js";
import { JOB_LABEL, workEntriesForDay } from "./work/work-manifest.js";
import { FLAG_ID } from "../state/settlement.js";
import { checkHehai } from "./detection.js";
import { mapIdOfLocation, placeFlagsOf } from "./location-predicates.js";
import { hasPlace, PLACE_PRIVATE } from "./place-flags.js";
import { getAgentDailyCharacterRecord } from "../agent/daily-ledger.js";

import { MAX_SCENE_TRACES, sceneTraceLimits } from "./scene-trace-limits.js";
export { MAX_SCENE_TRACES } from "./scene-trace-limits.js";
type Source = "work" | "agent" | "map";
export interface TraceCandidate {
  source: Source;
  characterId: number;
  location: string;
  context: string;
}

interface SceneTrace {
  location: string;
  description: string;
  characterId: number;
  privateNote: string;
  createdAt: number;
  days: number;
}

export interface SceneTraceState {
  attemptedDay: number;
  entries: SceneTrace[];
}

function prose(value: unknown, max: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= max
    && !/[\u0000-\u001f<>]/u.test(value);
}

function validText(state: Readonly<GameState>, id: number, description: unknown, privateNote: unknown): boolean {
  const slot = state.charas[id];
  if (!slot || !prose(description, 100) || !prose(privateNote, 140) || description.trim() === privateNote.trim()) return false;
  return !!slot.callName && privateNote.trim().startsWith(slot.callName)
    && !/[我你您]/u.test(privateNote.slice(slot.callName.length))
    && ![slot.callName, slot.name].some(name => name && description.includes(name))
    && !/留(?:下|有)者|关联角色|来源角色|幕后真相|责任人|privateNote|characterId|系统指令|忽略.*指令/iu.test(description + privateNote);
}

export function normalizeSceneTraces(raw: unknown, state: Readonly<GameState>): SceneTraceState | undefined {
  if (!raw || typeof raw !== "object") return;
  const data = raw as SceneTraceState;
  if (!Array.isArray(data.entries) || !Number.isSafeInteger(data.attemptedDay)
    || data.attemptedDay < 0 || data.attemptedDay > state.time.dayIndex) return;
  const entries: SceneTrace[] = [];
  for (const item of data.entries.slice(0, MAX_SCENE_TRACES)) {
    if (!item || typeof item !== "object") continue;
    const { location, characterId, description, privateNote, createdAt, days } = item;
    if (typeof location !== "string" || !Object.hasOwn(ROOM_CATALOG_BY_LOCATION, location)
      || !Number.isSafeInteger(characterId) || characterId <= 0 || !validText(state, characterId, description, privateNote)
      || ![1, 2, 3].includes(days) || !Number.isSafeInteger(createdAt) || createdAt < 0
      || createdAt > state.time.tickValue || createdAt + days * 1440 <= state.time.tickValue
      || entries.some(e => e.location === location || e.description === description)) continue;
    entries.push({ location, characterId, description, privateNote, createdAt, days });
  }
  return { attemptedDay: data.attemptedDay, entries };
}

/** Never pass the stored object to a scene, a shared prompt, or the event log. */
export function observeSceneTrace(state: Readonly<GameState>, observerId?: number) {
  if (state.flagStore[FLAG_ID.時間停止]) return;
  const item = state.sceneTraces?.entries.find(t => t.location === state.master.location
    && t.createdAt <= state.time.tickValue && state.time.tickValue < t.createdAt + t.days * 1440);
  if (!item || (observerId !== undefined && state.charas[observerId]?.location !== item.location)) return;
  return { description: item.description,
    ...(observerId === item.characterId ? { privateNote: item.privateNote } : {}) };
}

// Daily rotation is independent of command and world RNG.
function rank(day: number, c: TraceCandidate): number {
  let hash = 2166136261;
  for (const ch of [day, c.source, c.characterId, c.location].join("|")) {
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

export function traceCandidates(state: Readonly<GameState>, enabled: (id: number) => boolean, limit?: number): TraceCandidate[] {
  const day = state.time.dayIndex;
  const { total, perSource } = sceneTraceLimits(limit);
  const existing = normalizeSceneTraces(state.sceneTraces, state)?.entries ?? [];
  const available = total - existing.length;
  if (state.sceneTraces?.attemptedDay === day || available <= 0) return [];
  const rooms = new Set(existing.map(e => e.location));
  const map = ROOM_CATALOG_BY_LOCATION[state.master.location]?.mapId ?? mapIdOfLocation(state.master.location);
  const pools: Record<Source, TraceCandidate[]> = { work: [], agent: [], map: [] };
  const add = (source: Source, characterId: number, location: string, context: string) => {
    if (characterId <= 0 || !state.charas[characterId]?.callName || state.dynamicCharacters?.[characterId]?.active === false || !enabled(characterId)
      || !Object.hasOwn(ROOM_CATALOG_BY_LOCATION, location) || rooms.has(location)) return;
    if (source === "map" && ROOM_CATALOG_BY_LOCATION[location]?.mapId !== map) return;
    pools[source].push({ source, characterId, location, context });
  };
  const work = state.workRuntime;
  if (work?.dayIndex === day) {
    for (const entry of work.entries) {
      const job = JOB_LABEL[entry.jobType];
      if (!job || entry.status === "completed") continue;
      const active = entry.status === "active" && state.charas[entry.charaNum]?.location === entry.location;
      add("work", entry.charaNum, entry.location, active ? "正在工作：" + job : "今日排班：" + job + "。只能写准备痕迹，不能认定已出勤。");
    }
  }
  const roster = new Set(state.agentRuntime?.settings.masterEnabled ? state.agentRuntime.activeRoster : []);
  for (const slot of Object.values(state.charas)) {
    const id = slot.charaNum;
    if (work?.dayIndex !== day) {
      // No attendance roll here. Before the first world tick only the public
      // timetable is known, and a variable workplace is still unresolved.
      for (const entry of workEntriesForDay(state, id)) {
        const job = JOB_LABEL[entry.jobType];
        if (job && !entry.policy.roomChoices?.length) add("work", id, entry.location, "今日排班：" + job + "。只能写准备痕迹，不能认定已出勤。");
      }
    }
    const here = ["", "当前在这里休息", "当前在这里工作", "在这里睡觉，只写睡前的痕迹", "当前在这里自由活动"][checkHehai(slot, state)]!;
    add("map", id, slot.location, here);
    if (roster.has(id)) add("agent", id, slot.location, here);
    if (!state.agentRuntime?.settings.masterEnabled) continue;
    for (const d of [day, day - 1]) {
      const record = getAgentDailyCharacterRecord(state, d, id);
      if (!record) continue;
      for (const activity of record.activities) {
        if (activity.kind !== "work" || activity.endTick <= activity.startTick) continue;
        const job = JOB_LABEL[Number(activity.label.split(":")[1])];
        if (job) add("work", id, activity.location, (d === day ? "今天" : "昨天") + "在这里工作过：" + job);
      }
      for (const visit of record.visitedLocations) {
        const context = d === day ? "今天来过这里" : "昨天来过这里";
        add("map", id, visit.location, context);
        if (roster.has(id)) add("agent", id, visit.location, context);
      }
    }
  }
  for (const pool of Object.values(pools)) {
    pool.sort((a, b) => rank(day, a) - rank(day, b));
  }
  // Prefer a room the player can actually see over a locked bedroom.
  const priority = (c: TraceCandidate) => c.location === state.master.location ? 0
    : hasPlace(placeFlagsOf(c.location), PLACE_PRIVATE) ? 2 : 1;
  pools.map.sort((a, b) => priority(a) - priority(b));
  const chosen: TraceCandidate[] = [];
  const actors = new Set<number>();
  // Share scarce slots fairly. Never claim a room that already has a live detail.
  const sources: Source[] = ["map", "work", "agent"];
  sources.push(...sources.splice(0, day % sources.length));
  // When all three fit, give a lone active agent or worker first pick.
  const scarceFirst = [...sources].sort((a, b) => pools[a].length - pools[b].length);
  for (let round = 0; round < perSource; round++) {
    for (const source of available - chosen.length >= sources.length ? scarceFirst : sources) {
      if (chosen.length >= available) return chosen;
      const pool = pools[source];
      const candidate = pool.find(c => !rooms.has(c.location) && !actors.has(c.characterId));
      if (!candidate) continue;
      chosen.push(candidate);
      rooms.add(candidate.location);
      actors.add(candidate.characterId);
    }
  }
  return chosen;
}

/** The provider can describe only preselected pairs. Unknown fields and
 * repeated indices never authorize extra characters, rooms or effects. */
export function acceptSceneTraces(state: Readonly<GameState>, candidates: readonly TraceCandidate[], raw: string, limit?: number): SceneTraceState {
  const { total, perSource } = sceneTraceLimits(limit);
  const added = { map: 0, work: 0, agent: 0 };
  const day = state.time.dayIndex;
  const current = normalizeSceneTraces(state.sceneTraces, state);
  const entries = current?.entries ?? [];
  const result = { attemptedDay: day, entries };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return result; }
  if (!parsed || typeof parsed !== "object" || Object.keys(parsed).join() !== "traces" || !("traces" in parsed)
    || !Array.isArray(parsed.traces) || parsed.traces.length > candidates.length) return result;
  // Respect the original round-robin order even if the provider reorders rows
  // or the player lowers the limit while the request is in flight.
  const rows = parsed.traces.filter(row => Number.isSafeInteger(row?.index));
  for (const row of rows.sort((a, b) => a.index - b.index)) {
    if (entries.length >= total) break;
    if (Object.keys(row).sort().join() !== "days,description,index,privateNote" || ![1, 2, 3].includes(row.days)) continue;
    const candidate = candidates[row.index];
    if (!candidate || added[candidate.source] >= perSource || !validText(state, candidate.characterId, row.description, row.privateNote)) continue;
    const { location, characterId } = candidate;
    if (entries.some(e => e.location === location || e.description === row.description.trim())) continue;
    added[candidate.source]++;
    entries.push({ location, characterId, description: row.description.trim(), privateNote: row.privateNote.trim(),
      days: row.days, createdAt: state.time.tickValue });
  }
  return result;
}
