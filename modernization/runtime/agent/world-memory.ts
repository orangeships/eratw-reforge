import type { GameState } from "../state/game-state.js";
import {
  isAcceptedExperience, observedActionPayload, observationOrigin, reportedObservationPayload,
  validateObservationAncestry, type AcceptedExperience, type CommitmentExperiencePayload,
} from "../experience.js";
import type { AgentMemoryRecordV1 } from "./memory-archive.js";

/** An accepted hard fact with an actual, explicit observer. Universal story
 * background alone does not establish that any particular character saw it. */
export function isWorldMemoryExperience(value: unknown): value is AcceptedExperience {
  return isAcceptedExperience(value) && value.factClass === "runtime-hard"
    && (value.kind === "observed-action" || value.kind === "reported-observation"
      || value.kind === "commitment-event" || value.kind === "character-interaction"
      || value.kind === "commission-event" || value.kind === "relationship-event" || value.kind === "world-event")
    && worldMemoryObservers(value).length > 0;
}

export function worldMemoryObservers(experience: AcceptedExperience): number[] {
  return [...new Set([...experience.visibility.participantIds, ...experience.visibility.witnessIds])]
    .filter(id => id > 0).sort((a, b) => a - b);
}

/** The hot ring may evict an entry before the next save or dawn. Keep an
 * exact copy in the durable outbox until the archive root has been published. */
export function stageWorldMemory(state: GameState, experience: AcceptedExperience): void {
  const runtime = state.agentRuntime;
  if (!runtime?.settings.masterEnabled || !isWorldMemoryExperience(experience)) return;
  const pending = runtime.pendingWorldEvidence ??= [];
  if (pending.some(entry => entry.id === experience.id)) return;
  pending.push(structuredClone(experience));
}

/** Never apply the 256-entry hot ring limit to the uncommitted outbox. */
export function normalizeWorldMemoryQueue(value: unknown, now: number): AcceptedExperience[] {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, AcceptedExperience>();
  const sources = new Set<string>();
  for (const candidate of value) {
    if (!isWorldMemoryExperience(candidate) || candidate.endTick > now || unique.has(candidate.id)
      || candidate.sourceIds.some(id => sources.has(id))) continue;
    unique.set(candidate.id, candidate);
    for (const id of candidate.sourceIds) sources.add(id);
  }
  const entries = [...unique.values()];
  const origins = new Map<string, AcceptedExperience[]>();
  for (const entry of entries) {
    const origin = observationOrigin(entry);
    if (!origin) continue;
    const siblings = origins.get(origin) ?? [];
    siblings.push(entry);
    origins.set(origin, siblings);
  }
  const invalid = new Set(entries.filter(entry => {
    const origin = observationOrigin(entry);
    if (!origin) return false;
    const related = [...(origins.get(origin) ?? [])];
    const report = reportedObservationPayload(entry);
    if (report) for (const id of [report.parentId, report.rootSliceId]) {
      const source = unique.get(id);
      if (source && !related.includes(source)) related.push(source);
    }
    return validateObservationAncestry(related, entry, true).length > 0;
  }).map(entry => entry.id));
  return entries.filter(entry => {
    const report = reportedObservationPayload(entry);
    return !invalid.has(entry.id) && (!report || (!invalid.has(report.parentId) && !invalid.has(report.rootSliceId)));
  })
    .sort((a, b) => a.endTick - b.endTick || a.id.localeCompare(b.id));
}

export function worldMemorySourceId(experience: AcceptedExperience): string {
  return `world-evidence:${experience.id}`;
}

/** Deduplicate the observation root, but preserve the separate act of telling
 * someone. An anonymous sighting never becomes an identified recollection. */
export function worldMemoryGroup(experience: AcceptedExperience, actor: number): string {
  const root = observationOrigin(experience);
  const report = reportedObservationPayload(experience);
  if (root) {
    if (report?.tellerId === actor) return `world-evidence:${root}:sent:${report.recipientId}`;
    if (observedActionPayload(experience)?.detailGrade === "anonymous") return `world-evidence:${root}:anonymous`;
    return `world-evidence:${root}`;
  }
  if (experience.kind === "commitment-event") {
    return `world-commitment:${(experience.payload as CommitmentExperiencePayload).commitmentId}`;
  }
  if (experience.kind === "character-interaction" && experience.contextHash.startsWith("meeting:")) {
    return `world-commitment:${experience.contextHash}`;
  }
  return worldMemorySourceId(experience);
}

export function worldMemoryText(experience: AcceptedExperience, actor: number): string {
  const observed = observedActionPayload(experience);
  const report = reportedObservationPayload(experience);
  const commitment = experience.kind === "commitment-event" ? experience.payload as CommitmentExperiencePayload : undefined;
  const labels = { made: "当时确认的约定", completed: "约定已兑现", failed: "确认的约定未兑现", cancelled: "约定已取消" };
  const label = observed ? observed.detailGrade === "anonymous" ? "匿名目击" : "亲历或目击"
    : report ? report.tellerId === actor ? "曾向他人转述" : "从他人处听说"
      : commitment ? labels[commitment.status] : "当时的实际经历";
  return `${label}：${experience.payload.summary}`;
}

/** A per-owner cold record is mechanically projected from the accepted slice.
 * Its full provenance is local data; L1 only receives the small labeled text. */
export function worldMemoryRecord(experience: AcceptedExperience, actor: number): AgentMemoryRecordV1 | undefined {
  if (!isWorldMemoryExperience(experience) || !worldMemoryObservers(experience).includes(actor)) return;
  return {
    kind: "world-evidence", charaNum: actor, sourceId: worldMemorySourceId(experience),
    sessionId: worldMemoryGroup(experience, actor), dayIndex: Math.floor(experience.endTick / 1440),
    tick: experience.endTick, location: experience.locationIds[0] ?? null,
    lines: [{ speaker: "character", text: worldMemoryText(experience, actor) }],
    details: structuredClone(experience),
  };
}

export function validateWorldMemoryRecord(record: AgentMemoryRecordV1): boolean {
  if (!isWorldMemoryExperience(record.details)) return false;
  const expected = worldMemoryRecord(record.details, record.charaNum);
  return !!expected && record.sourceId === expected.sourceId && record.sessionId === expected.sessionId
    && record.dayIndex === expected.dayIndex && record.tick === expected.tick && record.location === expected.location
    && record.lines.length === 1 && record.lines[0]?.speaker === "character"
    && record.lines[0].text === expected.lines[0]!.text && !record.incomplete;
}
