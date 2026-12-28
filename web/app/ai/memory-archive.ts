import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { getVisibleExperiences } from "../../../modernization/runtime/experience.js";
import { currentRegionWeather } from "../../../modernization/runtime/weather/region-override.js";
import type { AgentRuntimeState } from "../../../modernization/runtime/agent/types.js";
import {
  createMemoryArchive, createMemoryBlock, memoryRecordAsEpisode, normalizeMemoryArchive, validateMemoryBlock,
  type AgentMemoryArchiveV1, type AgentMemoryBlockV1, type AgentMemoryRecordV1,
} from "../../../modernization/runtime/agent/memory-archive.js";
import { loadMemoryBlock, persistMemoryBlock } from "../ipc/memory-archive-storage.js";
import { CharacterMemoryIndex, mergeMemoryRecall, type MemoryRecallScope, type RecalledMemory, type SharedExchangeMemory } from "./memory-recall.js";
import { clearMemoryVectorCache, memoryVectorCache, type LocalMemoryEncoder } from "./memory-hybrid.js";
import { localEmbeddingStatus, localMemoryEncoder } from "./local-embedding.js";
import { changeDialoguePin, pinnedDialogueIds } from "./memory-pins.js";
import { worldMemoryObservers, worldMemoryRecord } from "../../../modernization/runtime/agent/world-memory.js";

// Immutable cold data; never attached to or cloned with the current GameState.
const blocks = new Map<string, AgentMemoryBlockV1>();
const commits = new Set<Promise<unknown>>();
const recallIndexes = new Map<number, CharacterMemoryIndex>();

/** Ignore other characters' private cognition while retaining this reply's world dependencies. */
export function memoryPublicationContext(state: GameState, actor: number): string {
  const directive = state.activeEventContext?.participantIds.includes(actor) ? state.activeEventContext : null;
  return JSON.stringify({
    time: state.time, master: state.master, target: state.charas[actor], money: state.money,
    flags: state.flagStore, weather: currentRegionWeather(state), directive,
    present: Object.values(state.charas).filter(slot => slot.location === state.master.location).map(slot => slot.charaNum).sort((a, b) => a - b),
    cognition: state.agentRuntime?.cognitions[actor],
    experiences: getVisibleExperiences(state.acceptedExperiences ?? [], actor),
    head: state.agentRuntime?.memoryArchive?.heads[actor],
    hooks: state.narrativeHooks?.filter(h => h.speakerId === actor),
    enabled: state.agentRuntime?.settings.masterEnabled, permit: state.aiDialogueAccompany?.[actor],
  });
}

export async function trackMemoryCommit<T>(operation: Promise<T>): Promise<T> {
  commits.add(operation);
  try { return await operation; } finally { commits.delete(operation); }
}

export async function awaitMemoryCommits(): Promise<void> {
  while (commits.size) await Promise.all([...commits]);
}

export function clearMemoryArchiveCache(): void {
  blocks.clear();
  recallIndexes.clear();
  clearMemoryVectorCache();
}

function indexFor(runtime: Pick<AgentRuntimeState, "memoryArchive"> | undefined, actor: number): CharacterMemoryIndex {
  const head = runtime?.memoryArchive?.heads[actor] ?? null;
  const cached = recallIndexes.get(actor);
  if (cached?.head === head) return cached;
  const index = new CharacterMemoryIndex(actor);
  for (const block of archivedCharacterBlocks(runtime, actor)) index.append(block);
  recallIndexes.set(actor, index);
  return index;
}

export async function hydrateMemoryArchive(value: unknown): Promise<void> {
  const root = normalizeMemoryArchive(value);
  if (!root) return;
  await Promise.all(Object.entries(root.heads).map(async ([actor, head]) => {
    const actorId = Number(actor);
    const cached = recallIndexes.get(actorId);
    if (cached?.head === head) {
      const cursor = root.reflectedThrough[actorId];
      if (cursor && !cached.has(cursor)) throw new Error("Memory reflection cursor is outside this save branch");
      return;
    }
    const seen = new Set<string>();
    const ancestry: AgentMemoryBlockV1[] = [];
    let id: string | null = head;
    while (id) {
      if (seen.has(id)) throw new Error("Cyclic memory archive");
      seen.add(id);
      const block: AgentMemoryBlockV1 = blocks.get(id) ?? await loadMemoryBlock(id);
      if (block.record.charaNum !== actorId) throw new Error("Memory archive owner mismatch");
      blocks.set(id, block);
      ancestry.push(block);
      id = block.parentId;
    }
    const cursor = root.reflectedThrough[Number(actor)];
    if (cursor && !seen.has(cursor)) throw new Error("Memory reflection cursor is outside this save branch");
    const index = new CharacterMemoryIndex(actorId);
    for (const block of ancestry.reverse()) index.append(block);
    recallIndexes.set(actorId, index);
  }));
  if (Object.keys(root.reflectedThrough).some(actor => !root.heads[Number(actor)])) throw new Error("Memory cursor has no character root");
}

export function archivedCharacterBlocks(runtime: Pick<AgentRuntimeState, "memoryArchive"> | undefined, actor: number): AgentMemoryBlockV1[] {
  let id: string | null = runtime?.memoryArchive?.heads[actor] ?? null;
  const result: AgentMemoryBlockV1[] = [], seen = new Set<string>();
  while (id) {
    if (seen.has(id)) throw new Error("Cyclic memory archive");
    seen.add(id);
    const block = blocks.get(id);
    if (!block || block.record.charaNum !== actor) throw new Error("Memory archive is not hydrated for this character");
    result.push(block);
    id = block.parentId;
  }
  return result.reverse();
}

/** Writes candidates first; callers publish the returned roots only after their owner guard. */
export async function prepareMemoryRecords(runtime: AgentRuntimeState, records: readonly AgentMemoryRecordV1[]): Promise<AgentMemoryArchiveV1> {
  await hydrateMemoryArchive(runtime.memoryArchive);
  const root = structuredClone(runtime.memoryArchive ?? createMemoryArchive());
  for (const record of records) {
    const branch = { memoryArchive: root };
    const existing = indexFor(branch, record.charaNum).source(record.sourceId);
    if (existing) {
      if (createMemoryBlock(existing.parentId, record).id !== existing.id) throw new Error("Memory source already has different content");
      continue;
    }
    const block = createMemoryBlock(root.heads[record.charaNum] ?? null, record);
    await persistMemoryBlock(block);
    blocks.set(block.id, block);
    indexFor(branch, record.charaNum).append(block);
    root.heads[record.charaNum] = block.id;
  }
  return root;
}

/** Candidates only. The store publishes the root and clears the durable
 * outbox together once the owning state is still current. */
export async function preparePendingWorldMemory(runtime: AgentRuntimeState): Promise<AgentMemoryArchiveV1 | undefined> {
  const queue = [...(runtime.pendingWorldEvidence ?? [])].sort((a, b) => a.endTick - b.endTick || a.id.localeCompare(b.id));
  const records = queue.flatMap(experience => worldMemoryObservers(experience)
    .flatMap(actor => worldMemoryRecord(experience, actor) ?? []));
  if (!records.length) return runtime.memoryArchive;
  return prepareMemoryRecords(runtime, records);
}

function queuedWorldMemoryIndex(runtime: Pick<AgentRuntimeState, "pendingWorldEvidence">, actor: number): CharacterMemoryIndex | undefined {
  const index = new CharacterMemoryIndex(actor);
  for (const experience of runtime.pendingWorldEvidence ?? []) {
    const record = worldMemoryRecord(experience, actor);
    if (record && !index.source(record.sourceId)) index.append(createMemoryBlock(index.head, record));
  }
  return index.head ? index : undefined;
}

/** Import only surviving, normalized legacy content; never invent deleted history. */
export async function importLegacyMemories(state: GameState): Promise<void> {
  const runtime = state.agentRuntime;
  if (!runtime) return;
  await hydrateMemoryArchive(runtime.memoryArchive);
  if (runtime.memoryArchive?.legacyImported) return;
  const records: AgentMemoryRecordV1[] = [];
  for (const [actorText, cognition] of Object.entries(runtime.cognitions)) {
    const charaNum = Number(actorText);
    for (const [kind, collection] of [
      ["legacy-memory", cognition.memories], ["legacy-reflection", cognition.reflections],
    ] as const) for (const entry of collection) {
      if (typeof entry.text !== "string" || !entry.text) continue;
      records.push({ kind, charaNum, sourceId: `legacy:${kind}:${entry.id}`,
        dayIndex: Math.max(0, Math.trunc(entry.createdDay ?? 0)), tick: Math.max(0, Math.trunc(entry.createdTick ?? 0)),
        location: null, lines: [{ speaker: "character", text: entry.text }], details: entry, incomplete: true });
    }
    for (const episode of cognition.pendingEpisodes ?? []) records.push({
      kind: "legacy-dialogue", charaNum, sourceId: episode.id, sessionId: episode.sessionId,
      dayIndex: episode.dayIndex, tick: episode.createdTick, location: null,
      lines: episode.lines, details: { choices: episode.choices }, incomplete: true,
    });
  }
  const root = await prepareMemoryRecords(runtime, records);
  root.legacyImported = true;
  runtime.memoryArchive = root;
}

export function pendingArchivedDialogues(runtime: AgentRuntimeState, actor: number, dayIndex: number): AgentMemoryBlockV1[] {
  const list = archivedCharacterBlocks(runtime, actor);
  const cursor = runtime.memoryArchive?.reflectedThrough[actor];
  const start = cursor ? list.findIndex(b => b.id === cursor) + 1 : 0;
  const selected: AgentMemoryBlockV1[] = [];
  let characters = 0;
  for (const block of list.slice(start)) {
    if (!["ai-dialogue", "ai-choice", "legacy-dialogue"].includes(block.record.kind) || block.record.dayIndex > dayIndex) continue;
    const size = block.record.lines.reduce((sum, line) => sum + line.text.length, 0);
    if (selected.length && characters + size > 32_000) break;
    selected.push(block);
    characters += size;
    if (selected.length === 12) break;
  }
  return selected;
}

export function archivedEpisodes(runtime: AgentRuntimeState, actor: number, dayIndex: number) {
  return pendingArchivedDialogues(runtime, actor, dayIndex).map(b => memoryRecordAsEpisode(b.record));
}

type RecallRuntime = Pick<AgentRuntimeState, "memoryArchive" | "pendingWorldEvidence"> & Partial<Pick<AgentRuntimeState, "settings">>;

function recallSources(runtime: RecallRuntime, actor: number, scope: MemoryRecallScope) {
  let cold: CharacterMemoryIndex | undefined;
  try {
    if (runtime.memoryArchive?.heads[actor]) cold = indexFor(runtime, actor);
  } catch {
    // A missing cold block must never prevent ordinary dialogue preparation.
    // Save hydration itself continues to report invalid or incomplete archives.
  }
  const pending = scope.includeWorldEvidence === false ? undefined : queuedWorldMemoryIndex(runtime, actor);
  return { cold, pending };
}

export function getLocalMemoryEncoder(): LocalMemoryEncoder | undefined {
  return localEmbeddingStatus() === "ready" ? localMemoryEncoder : undefined;
}

/** Explicit, bounded local preparation only. Never hydrates an old save,
 * changes the published branch or consumes a Night reflection cursor. */
export async function warmCharacterMemoryVectors(
  runtime: RecallRuntime | undefined, actor: number, cue: string, encoder: LocalMemoryEncoder | undefined,
  scope: MemoryRecallScope = {},
): Promise<void> {
  if (!runtime || !encoder || scope.signal?.aborted) return;
  const { cold, pending } = recallSources(runtime, actor, scope);
  const archived = cold?.vectorSeeds(cue, scope, encoder) ?? [];
  const queued = pending?.vectorSeeds(cue, scope, encoder) ?? [];
  const rows = [...queued.slice(0, 2), ...archived, ...queued.slice(2)]
    .slice(0, Math.min(8, Math.max(1, Math.trunc(scope.documentBatch ?? 8))));
  await memoryVectorCache(encoder).warm(actor, cue, rows, scope.signal);
}

export function retrieveCharacterMemories(
  runtime: RecallRuntime | undefined, actor: number, cue = "", limit = 3,
  scope: MemoryRecallScope = {},
): RecalledMemory[] {
  if (!cue.trim() || !runtime) return [];
  const capacity = Math.max(0, Math.min(limit, 3));
  const { cold, pending } = recallSources(runtime, actor, scope);
  const pins = cold && scope.preferPinned && runtime.settings?.masterEnabled ? pinnedDialogueIds(cold, scope) : undefined;
  const oldHits = cold?.recall(cue, capacity, scope, { pins }) ?? [];
  const newHits = pending?.recall(cue, capacity, scope) ?? [];
  const first = oldHits[0]?.sourceId;
  const priority = first && pins?.has(cold?.source(first)?.id ?? "") ? first : undefined;
  const hits = oldHits.length && newHits.length ? mergeMemoryRecall(cue, [...oldHits, ...newHits], capacity, priority) : [...oldHits, ...newHits];
  return hits.map(hit => {
    if (hit.kind !== "world-evidence" || !hit.sessionId?.startsWith("world-commitment:")) return hit;
    // The newest actual outcome can have different wording from the initial
    // agreement. Attach it even when the topic matched only the older promise.
    const latest = [cold?.latestWorldEvidence(hit.sessionId, scope), pending?.latestWorldEvidence(hit.sessionId, scope)]
      .filter((entry): entry is RecalledMemory => !!entry)
      .sort((a, b) => b.tick - a.tick || b.sourceId.localeCompare(a.sourceId))[0];
    if (!latest || latest.sourceId === hit.sourceId || latest.tick < hit.tick) return hit;
    const { sourceId, dayIndex, tick, text } = latest;
    return { ...hit, followUp: { sourceId, dayIndex, tick, text } };
  });
}

/** The journal reads only the already hydrated, published index. Never scan
 * entire character histories to populate a selector, or expose a pending
 * write's head while the archive is being published. */
function journalIndex(state: GameState, actor: number): CharacterMemoryIndex | undefined {
  const runtime = state.agentRuntime;
  const index = recallIndexes.get(actor);
  if (!runtime?.settings.masterEnabled || !state.charas[actor] || !index?.head
      || runtime.memoryArchive?.heads[actor] !== index.head) return;
  return index;
}

function journalScope(state: GameState): MemoryRecallScope {
  return { tick: state.time.tickValue, dayIndex: state.time.dayIndex, includeWorldEvidence: false };
}

export function playerDialogueActors(state: GameState): number[] {
  const scope = journalScope(state);
  return Object.keys(state.agentRuntime?.memoryArchive?.heads ?? {}).map(Number)
    .flatMap(actor => {
      const last = journalIndex(state, actor)?.recentPlayerBlocks(scope)[0];
      return last ? [{ actor, tick: last.record.tick }] : [];
    }).sort((a, b) => b.tick - a.tick || a.actor - b.actor).map(entry => entry.actor);
}

export function playerDialogues(state: GameState, actor: number, cue: string) {
  const index = journalIndex(state, actor);
  if (!index) return { entries: [], pinned: 0 };
  const scope = journalScope(state);
  const pins = pinnedDialogueIds(index, scope);
  const entries: { id: string; day: number; text: string; pinned: boolean }[] = [];
  const add = (id: string, text?: string) => {
    const block = index.playerBlock(id, scope);
    if (!block || entries.some(entry => entry.id === id)) return;
    const original = text ?? block.record.lines.map(line =>
      `${line.speaker === "player" ? "玩家" : "角色"}：${line.text}`).join("\n");
    entries.push({ id, day: block.record.dayIndex, text: original.length > 480 ? original.slice(0, 479) + "…" : original,
      pinned: pins.has(id) });
  };
  if (cue.trim()) {
    for (const result of index.recall(cue, 6, scope, { playerOnly: true, pins })) {
      const block = index.source(result.sourceId);
      if (block) add(block.id, result.text);
    }
  } else {
    for (const id of pins) add(id);
    for (const block of index.recentPlayerBlocks(scope).slice(0, 6)) add(block.id);
  }
  return { entries, pinned: pins.size };
}

/** A two-person scene can call back to a jointly spoken exchange. Never
 * send inner thoughts, incomplete drafts, pin choices or archival IDs. */
export function sharedTableDialogue(state: Readonly<GameState>, actor: number, cue: string) {
  if (!cue.trim()) return;
  const index = journalIndex(state, actor);
  const [hit] = index?.recall(cue, 1, { ...journalScope(state), encoder: getLocalMemoryEncoder() },
    { playerOnly: true }) ?? [];
  return hit && { day: hit.dayIndex + 1, text: hit.text };
}

/** A recent response the player actually made, in order of play. Pins and
 * old unrelated private lines must not steer every ordinary encounter. */
export function recentSharedChoice(state: GameState, actor: number) {
  const index = journalIndex(state, actor);
  const match = index?.recentPlayerBlocks(journalScope(state)).find(({ record }) =>
    record.kind === "ai-choice" && state.time.tickValue - record.tick <= 2 * 1440);
  if (!match) return;
  return { day: match.record.dayIndex + 1, text: match.record.lines.slice(-4)
    .map(line => (line.speaker === "player" ? "玩家" : "角色") + "：" + line.text).join("\n").slice(0, 320) };
}

export function setPlayerDialoguePin(state: GameState, actor: number, id: string, pinned: boolean): boolean {
  const index = journalIndex(state, actor);
  return !!index && changeDialoguePin(index, id, pinned, journalScope(state));
}

/** No-topic reunion cue. Take the last actual shared exchange, never an
 * anonymous sighting, subjective reflection, or a third party's report. */
export function retrieveLastSharedExchange(
  runtime: Pick<AgentRuntimeState, "memoryArchive" | "pendingWorldEvidence"> | undefined, actor: number,
  scope: MemoryRecallScope & { tick: number },
): SharedExchangeMemory | undefined {
  if (!runtime) return;
  let cold: SharedExchangeMemory | undefined;
  try { cold = indexFor(runtime, actor).latestSharedExchange(scope); } catch { /* Cold cache unavailable. */ }
  const pending = queuedWorldMemoryIndex(runtime, actor)?.latestSharedExchange(scope);
  const latest = [cold, pending].filter((entry): entry is SharedExchangeMemory => !!entry)
    .sort((a, b) => b.tick - a.tick || b.sourceId.localeCompare(a.sourceId))[0];
  if (!latest || scope.tick - latest.tick < 1440 || scope.excludeSourceIds?.has(latest.sourceId)
    || (latest.sessionId && scope.excludeSessionIds?.has(latest.sessionId))) return;
  // Older ordinary details remain searchable by topic; a spontaneous reunion
  // gets only its dated anchor, never an invented continuation.
  if (scope.tick - latest.tick > 4 * 1440) {
    const { detail: _detail, ...dated } = latest;
    return dated;
  }
  return latest;
}

export function exportMemoryBlocks(runtime: AgentRuntimeState | undefined): AgentMemoryBlockV1[] {
  const all = new Map<string, AgentMemoryBlockV1>();
  for (const actor of Object.keys(runtime?.memoryArchive?.heads ?? {}))
    for (const block of archivedCharacterBlocks(runtime, Number(actor))) all.set(block.id, block);
  return structuredClone([...all.values()]);
}

export async function importMemoryBlocks(values: readonly unknown[]): Promise<void> {
  const checked = values.map(value => validateMemoryBlock(value));
  for (const block of checked) {
    await persistMemoryBlock(block);
    blocks.set(block.id, block);
  }
}
