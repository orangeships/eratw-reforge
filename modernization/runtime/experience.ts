import type { GameState } from "./state/game-state.js";

/**
 * A-Slim S0/S1 — bounded, accepted narrative experience.
 *
 * Experience is system-accepted narrative history. It is not character
 * knowledge (AgentObservation), subjective cognition, or a source of
 * canonical gameplay state. This module is browser-safe and has no model or
 * persistence dependency.
 */

export const ACCEPTED_EXPERIENCE_SCHEMA_VERSION = 1 as const;
export const MAX_ACCEPTED_EXPERIENCES = 256;
export const MAX_SELECTED_EXPERIENCES = 8;
export const MAX_L1_EXPERIENCES = 3;
export const L1_EXPERIENCE_LOOKBACK_TICKS = 7 * 24 * 60;

const MAX_ID_LENGTH = 160;
export const MAX_SUMMARY_LENGTH = 300;
const MAX_CHARACTER_IDS = 16;
const MAX_LOCATION_IDS = 8;
const MAX_SOURCE_IDS = 16;

export type AcceptedExperienceFactClass =
  | "runtime-hard"
  | "character-soft"
  | "story-runtime";

export type RuntimeHardExperienceKind =
  | "story-interaction"
  | "character-interaction"
  | "observed-action"
  | "reported-observation"
  | "relationship-event"
  | "commitment-event"
  | "commission-event"
  | "world-event";

export type CharacterSoftExperienceKind =
  | "reading"
  | "walk"
  | "solo-practice"
  | "reflection"
  | "personal-activity"
  | "freeform-interaction";

export type StoryRuntimeExperienceKind = "story-beat";

export type AcceptedExperienceKind =
  | RuntimeHardExperienceKind
  | CharacterSoftExperienceKind
  | StoryRuntimeExperienceKind;

export interface AcceptedExperienceVisibility {
  participantIds: number[];
  witnessIds: number[];
  public: boolean;
}

export interface SummaryExperiencePayload {
  summary: string;
}

/** Public, settled action results. No inventory ownership, numerical grades,
 * private motives or model narration is part of the shared fact. */
export type PublicActionFact =
  | { action: "catch-bug"; catcherId: number | null; species?: string }
  | { action: "cook"; helperId: number; dish: string; practice: boolean }
  | { action: "duel"; game: "danmaku" | "insect"; opponentId: number; playerWon: boolean }
  | { action: "doorway"; behavior: "knock" | "listen" | "try" | "unlock" | "force" };

export type ObservedActionExperiencePayload = SummaryExperiencePayload & ({
  version: 1;
  originId: string;
  detailGrade: "identified";
  sharePolicy: "ordinary-result";
  fact: PublicActionFact;
} | {
  version: 1;
  originId: string;
  detailGrade: "anonymous";
  sharePolicy: "local-only";
  activity: PublicActionFact["action"];
});

/** This is proof that a report was conveyed, with its original observed
 * content and ancestry, not a second independent witness of the action. */
export interface ReportedObservationExperiencePayload extends SummaryExperiencePayload {
  version: 1;
  originId: string;
  rootSliceId: string;
  parentId: string;
  originTick: number;
  tellerId: number;
  recipientId: number;
  viaIds: number[];
  hop: 1 | 2;
  subjectIds: number[];
  reportedContent: string;
}

export interface CommitmentExperiencePayload extends SummaryExperiencePayload {
  commitmentId: string;
  status: "made" | "completed" | "failed" | "cancelled";
}

export interface CommissionExperiencePayload extends SummaryExperiencePayload {
  commissionId: string;
  status: "accepted" | "completed" | "failed" | "expired" | "declined";
}

export interface StoryBeatExperiencePayload extends SummaryExperiencePayload {
  programId: string;
  beatId: string;
  outcomeId: string;
}

/** Published speech/settlement evidence, never proof that an asserted action occurred. */
export interface StoryInteractionExperiencePayload extends SummaryExperiencePayload {
  source: "dialogue" | "command" | "choice" | "world";
  sessionId: string;
  commandNo: number;
  speakerId: number;
  truncated?: boolean;
  lines: Array<{ id: string; speaker: "player" | "character" | "runtime"; text: string }>;
}

export type AcceptedExperiencePayload =
  | SummaryExperiencePayload
  | ObservedActionExperiencePayload
  | ReportedObservationExperiencePayload
  | CommitmentExperiencePayload
  | CommissionExperiencePayload
  | StoryInteractionExperiencePayload
  | StoryBeatExperiencePayload;

export interface AcceptedExperience {
  id: string;
  schemaVersion: typeof ACCEPTED_EXPERIENCE_SCHEMA_VERSION;
  factClass: AcceptedExperienceFactClass;
  kind: AcceptedExperienceKind;
  startTick: number;
  endTick: number;
  actorIds: number[];
  participantIds: number[];
  locationIds: string[];
  visibility: AcceptedExperienceVisibility;
  sourceIds: string[];
  contextHash: string;
  payload: AcceptedExperiencePayload;
}

export interface AcceptedExperienceAcceptance {
  accepted: boolean;
  experiences: AcceptedExperience[];
  diagnostics: string[];
  experience?: AcceptedExperience;
}

export interface L1ExperienceQuery {
  /** Every observer must be allowed to know the selected fact. */
  observerIds: readonly number[];
  /** Current command actor/target or Ambient participants. */
  relatedCharacterIds: readonly number[];
  /** Current authoritative location, when the route has one. */
  locationId?: string;
}

const RUNTIME_HARD_KINDS = new Set<AcceptedExperienceKind>([
  "story-interaction",
  "character-interaction",
  "observed-action",
  "reported-observation",
  "relationship-event",
  "commitment-event",
  "commission-event",
  "world-event",
]);

const CHARACTER_SOFT_KINDS = new Set<AcceptedExperienceKind>([
  "reading",
  "walk",
  "solo-practice",
  "reflection",
  "personal-activity",
  "freeform-interaction",
]);

const STORY_RUNTIME_KINDS = new Set<AcceptedExperienceKind>(["story-beat"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(record).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function isBoundedString(value: unknown, maxLength = MAX_ID_LENGTH): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function isUniqueIntegerArray(value: unknown, maxLength: number): value is number[] {
  return Array.isArray(value)
    && value.length <= maxLength
    && value.every((entry) => Number.isSafeInteger(entry) && entry >= 0)
    && new Set(value).size === value.length;
}

function isUniqueStringArray(value: unknown, maxLength: number): value is string[] {
  return Array.isArray(value)
    && value.length <= maxLength
    && value.every((entry) => isBoundedString(entry))
    && new Set(value).size === value.length;
}

function validCharaId(value: unknown, positive = false): value is number {
  return Number.isSafeInteger(value) && Number(value) >= (positive ? 1 : 0);
}

function isPublicActionFact(value: unknown): value is PublicActionFact {
  if (!isRecord(value)) return false;
  if (value.action === "catch-bug") {
    return hasExactKeys(value, ["action", "catcherId", ...(value.catcherId === null ? [] : ["species"])])
      && (value.catcherId === null || validCharaId(value.catcherId) && isBoundedString(value.species, 80));
  }
  if (value.action === "cook") {
    return hasExactKeys(value, ["action", "helperId", "dish", "practice"])
      && validCharaId(value.helperId) && isBoundedString(value.dish, 80) && typeof value.practice === "boolean";
  }
  if (value.action === "doorway") return hasExactKeys(value, ["action", "behavior"])
    && ["knock", "listen", "try", "unlock", "force"].includes(String(value.behavior));
  return value.action === "duel" && hasExactKeys(value, ["action", "game", "opponentId", "playerWon"])
    && (value.game === "danmaku" || value.game === "insect") && validCharaId(value.opponentId, true)
    && typeof value.playerWon === "boolean";
}

export function publicActionSubjects(fact: PublicActionFact): number[] {
  if (fact.action === "doorway") return [0];
  const other = fact.action === "catch-bug" ? fact.catcherId : fact.action === "cook" ? fact.helperId : fact.opponentId;
  return other && other > 0 ? [0, other] : [0];
}

function samePublicAction(left: PublicActionFact, right: PublicActionFact): boolean {
  if (left.action === "catch-bug" && right.action === "catch-bug")
    return left.catcherId === right.catcherId && left.species === right.species;
  if (left.action === "cook" && right.action === "cook")
    return left.helperId === right.helperId && left.dish === right.dish && left.practice === right.practice;
  if (left.action === "doorway" && right.action === "doorway") return left.behavior === right.behavior;
  return left.action === "duel" && right.action === "duel" && left.game === right.game
    && left.opponentId === right.opponentId && left.playerWon === right.playerWon;
}

function validatePayload(kind: AcceptedExperienceKind, value: unknown): string | null {
  if (!isRecord(value)) return "payload must be an object";
  if (kind === "observed-action") {
    if (value.version !== 1 || !isBoundedString(value.originId)) return "observation origin is invalid";
    if (value.detailGrade === "identified") {
      if (!hasExactKeys(value, ["summary", "version", "originId", "detailGrade", "sharePolicy", "fact"])
        || value.sharePolicy !== "ordinary-result" || !isPublicActionFact(value.fact)) return "identified observation is invalid";
    } else if (value.detailGrade !== "anonymous" || value.sharePolicy !== "local-only"
      || !hasExactKeys(value, ["summary", "version", "originId", "detailGrade", "sharePolicy", "activity"])
      || !["catch-bug", "cook", "duel", "doorway"].includes(String(value.activity))) return "anonymous observation is invalid";
  } else if (kind === "reported-observation") {
    if (!hasExactKeys(value, ["summary", "version", "originId", "rootSliceId", "parentId", "originTick", "tellerId",
      "recipientId", "viaIds", "hop", "subjectIds", "reportedContent"])
      || value.version !== 1 || !isBoundedString(value.originId) || !isBoundedString(value.rootSliceId) || !isBoundedString(value.parentId)
      || !validCharaId(value.originTick) || !validCharaId(value.tellerId, true) || !validCharaId(value.recipientId, true)
      || (value.hop !== 1 && value.hop !== 2) || !isUniqueIntegerArray(value.viaIds, 2) || value.viaIds.length !== value.hop
      || value.viaIds.some(id => id <= 0) || value.viaIds.at(-1) !== value.tellerId || value.viaIds.includes(value.recipientId)
      || !isUniqueIntegerArray(value.subjectIds, MAX_CHARACTER_IDS) || !value.subjectIds.includes(0)
      || !isBoundedString(value.reportedContent, MAX_SUMMARY_LENGTH)
      || typeof value.summary !== "string" || value.summary.length <= value.reportedContent.length
      || !value.summary.endsWith(value.reportedContent)) return "reported observation is invalid";
  } else if (kind === "commitment-event") {
    if (!hasExactKeys(value, ["summary", "commitmentId", "status"])) return "commitment payload has unknown or missing fields";
    if (!isBoundedString(value.commitmentId)) return "commitmentId is invalid";
    if (!["made", "completed", "failed", "cancelled"].includes(String(value.status))) return "commitment status is invalid";
  } else if (kind === "commission-event") {
    if (!hasExactKeys(value, ["summary", "commissionId", "status"])) return "commission payload has unknown or missing fields";
    if (!isBoundedString(value.commissionId)) return "commissionId is invalid";
    if (!["accepted", "completed", "failed", "expired", "declined"].includes(String(value.status))) return "commission status is invalid";
  } else if (kind === "story-interaction") {
    if (!hasExactKeys(value, ["summary", "source", "sessionId", "commandNo", "speakerId", "lines", ...("truncated" in value ? ["truncated"] : [])])
      || value.truncated !== undefined && typeof value.truncated !== "boolean"
      || !["dialogue", "command", "choice", "world"].includes(String(value.source)) || !isBoundedString(value.sessionId)
      || !Number.isSafeInteger(value.commandNo) || !Number.isSafeInteger(value.speakerId) || Number(value.speakerId) <= 0
      || !Array.isArray(value.lines) || value.lines.length < 1 || value.lines.length > 9
      || value.lines.some(line => !isRecord(line) || !hasExactKeys(line, ["id", "speaker", "text"])
        || !isBoundedString(line.id) || !["player", "character", "runtime"].includes(String(line.speaker)) || !isBoundedString(line.text, 1200))
      || new Set(value.lines.map(line => isRecord(line) ? line.id : null)).size !== value.lines.length) return "story interaction evidence is invalid";
  } else if (kind === "story-beat") {
    if (!hasExactKeys(value, ["summary", "programId", "beatId", "outcomeId"])) return "story payload has unknown or missing fields";
    if (!isBoundedString(value.programId) || !isBoundedString(value.beatId) || !isBoundedString(value.outcomeId)) {
      return "story payload ids are invalid";
    }
  } else if (!hasExactKeys(value, ["summary"])) {
    return "payload has unknown or missing fields";
  }
  if (!isBoundedString(value.summary, MAX_SUMMARY_LENGTH)) return "summary is invalid";
  return null;
}

/** Return all fail-closed contract diagnostics for an untrusted value. */
export function validateAcceptedExperience(value: unknown): string[] {
  if (!isRecord(value)) return ["experience must be an object"];
  const diagnostics: string[] = [];
  if (!hasExactKeys(value, [
    "id",
    "schemaVersion",
    "factClass",
    "kind",
    "startTick",
    "endTick",
    "actorIds",
    "participantIds",
    "locationIds",
    "visibility",
    "sourceIds",
    "contextHash",
    "payload",
  ])) diagnostics.push("experience has unknown or missing fields");
  if (!isBoundedString(value.id)) diagnostics.push("id is invalid");
  if (value.schemaVersion !== ACCEPTED_EXPERIENCE_SCHEMA_VERSION) diagnostics.push("schemaVersion is unsupported");

  const factClass = value.factClass;
  const kind = value.kind;
  const knownFactClass = factClass === "runtime-hard" || factClass === "character-soft" || factClass === "story-runtime";
  const knownKind = typeof kind === "string"
    && (RUNTIME_HARD_KINDS.has(kind as AcceptedExperienceKind)
      || CHARACTER_SOFT_KINDS.has(kind as AcceptedExperienceKind)
      || STORY_RUNTIME_KINDS.has(kind as AcceptedExperienceKind));
  if (!knownFactClass) diagnostics.push("factClass is invalid");
  if (!knownKind) diagnostics.push("kind is invalid");
  if (knownFactClass && knownKind) {
    const allowed = factClass === "runtime-hard"
      ? RUNTIME_HARD_KINDS
      : factClass === "character-soft"
        ? CHARACTER_SOFT_KINDS
        : STORY_RUNTIME_KINDS;
    if (!allowed.has(kind as AcceptedExperienceKind)) diagnostics.push("kind does not belong to factClass");
  }

  if (!Number.isSafeInteger(value.startTick) || Number(value.startTick) < 0) diagnostics.push("startTick is invalid");
  if (!Number.isSafeInteger(value.endTick) || Number(value.endTick) < Number(value.startTick)) diagnostics.push("endTick is invalid");
  if (!isUniqueIntegerArray(value.actorIds, MAX_CHARACTER_IDS) || value.actorIds.length === 0) diagnostics.push("actorIds are invalid");
  if (!isUniqueIntegerArray(value.participantIds, MAX_CHARACTER_IDS) || value.participantIds.length === 0) diagnostics.push("participantIds are invalid");
  if (Array.isArray(value.actorIds) && Array.isArray(value.participantIds)) {
    const participantIds = value.participantIds;
    if (value.actorIds.some((id) => !participantIds.includes(id))) diagnostics.push("actors must be participants");
  }
  if (!isUniqueStringArray(value.locationIds, MAX_LOCATION_IDS)) diagnostics.push("locationIds are invalid");
  if (!isUniqueStringArray(value.sourceIds, MAX_SOURCE_IDS) || value.sourceIds.length === 0) diagnostics.push("sourceIds are invalid");
  if (!isBoundedString(value.contextHash)) diagnostics.push("contextHash is invalid");

  if (!isRecord(value.visibility)) {
    diagnostics.push("visibility is invalid");
  } else {
    const visibility = value.visibility;
    if (!hasExactKeys(visibility, ["participantIds", "witnessIds", "public"])) diagnostics.push("visibility has unknown or missing fields");
    if (!isUniqueIntegerArray(visibility.participantIds, MAX_CHARACTER_IDS)) diagnostics.push("visibility participantIds are invalid");
    if (!isUniqueIntegerArray(visibility.witnessIds, MAX_CHARACTER_IDS)) diagnostics.push("visibility witnessIds are invalid");
    if (typeof visibility.public !== "boolean") diagnostics.push("visibility public is invalid");
    if (Array.isArray(visibility.participantIds) && Array.isArray(value.participantIds)) {
      const participantIds = value.participantIds;
      if (visibility.participantIds.some((id) => !participantIds.includes(id))) {
        diagnostics.push("visible participants must be event participants");
      }
    }
  }

  if (knownKind) {
    const payloadDiagnostic = validatePayload(kind as AcceptedExperienceKind, value.payload);
    if (payloadDiagnostic) diagnostics.push(payloadDiagnostic);
  }
  if (kind === "story-interaction" && isRecord(value.payload) && isRecord(value.visibility)) {
    const expected = [0, value.payload.speakerId];
    if (!Array.isArray(value.actorIds) || value.actorIds.join() !== expected.join()
      || !Array.isArray(value.participantIds) || value.participantIds.join() !== expected.join()
      || !Array.isArray(value.visibility.participantIds) || value.visibility.participantIds.join() !== expected.join()
      || !Array.isArray(value.visibility.witnessIds) || value.visibility.witnessIds.length || value.visibility.public !== false) diagnostics.push("story interaction speaker visibility is invalid");
  }

  if (kind === "observed-action" && isRecord(value.payload) && isRecord(value.visibility)) {
    const visibility = value.visibility;
    if (visibility.public !== false) diagnostics.push("observation cannot grant universal knowledge");
    if (value.payload.detailGrade === "identified" && isPublicActionFact(value.payload.fact)) {
      const expected = publicActionSubjects(value.payload.fact);
      if (!Array.isArray(value.actorIds) || value.actorIds.join() !== expected.join()
        || !Array.isArray(value.participantIds) || value.participantIds.join() !== expected.join())
        diagnostics.push("observation subjects do not match the action");
    }
    if (value.payload.detailGrade === "anonymous" && (
      !Array.isArray(value.actorIds) || value.actorIds.some(id => id === 0)
      || !Array.isArray(value.participantIds) || value.actorIds.join() !== value.participantIds.join()
      || !Array.isArray(visibility.participantIds) || visibility.participantIds.join() !== value.actorIds.join()
      || !Array.isArray(visibility.witnessIds) || visibility.witnessIds.length !== 0))
      diagnostics.push("anonymous observation has invalid observer scope");
  }
  if (kind === "reported-observation" && isRecord(value.payload) && isRecord(value.visibility)) {
    const expected = [value.payload.tellerId, value.payload.recipientId];
    if (Number(value.payload.originTick) >= Number(value.endTick)
      || !Array.isArray(value.actorIds) || value.actorIds.join() !== String(value.payload.tellerId)
      || !Array.isArray(value.participantIds) || value.participantIds.join() !== expected.join()
      || !Array.isArray(value.visibility.participantIds) || value.visibility.participantIds.join() !== expected.join()
      || !Array.isArray(value.visibility.witnessIds) || value.visibility.witnessIds.some(id => id !== 0)
      || value.visibility.public !== false) diagnostics.push("report recipient visibility or timing is invalid");
  }

  if (factClass === "character-soft"
    && Array.isArray(value.actorIds)
    && Array.isArray(value.participantIds)
    && isRecord(value.visibility)) {
    const visibility = value.visibility;
    const actorId = value.actorIds[0];
    const visibleParticipants = Array.isArray(visibility.participantIds)
      ? visibility.participantIds
      : [];
    const participantIds = value.participantIds as number[];
    const commonInvalid = value.actorIds.length !== 1
      || !participantIds.includes(actorId)
      || visibleParticipants.length !== participantIds.length
      || visibleParticipants.some((id, index) => id !== participantIds[index])
      || !Array.isArray(visibility.witnessIds)
      || visibility.witnessIds.length !== 0
      || visibility.public !== false;
    const legacySoftInvalid = kind !== "freeform-interaction"
      && (participantIds.length !== 1 || participantIds[0] !== actorId);
    if (commonInvalid || legacySoftInvalid) {
      diagnostics.push("character-soft experience has invalid private participants");
    }
  }
  return diagnostics;
}

export function isAcceptedExperience(value: unknown): value is AcceptedExperience {
  return validateAcceptedExperience(value).length === 0;
}

export function observedActionPayload(value: AcceptedExperience): ObservedActionExperiencePayload | undefined {
  return value.kind === "observed-action" ? value.payload as ObservedActionExperiencePayload : undefined;
}

export function reportedObservationPayload(value: AcceptedExperience): ReportedObservationExperiencePayload | undefined {
  return value.kind === "reported-observation" ? value.payload as ReportedObservationExperiencePayload : undefined;
}

export function observationOrigin(value: AcceptedExperience): string | undefined {
  return observedActionPayload(value)?.originId ?? reportedObservationPayload(value)?.originId;
}

/** An anonymous sighting does not establish who acted. Only an identified
 * sighting or an actual communicated report can supply that identity. */
export function knowsIdentifiedObservation(experiences: readonly AcceptedExperience[], originId: string,
  observerId: number, throughTick: number): boolean {
  return experiences.some(entry => entry.endTick <= throughTick && observationOrigin(entry) === originId
    && (observedActionPayload(entry)?.detailGrade === "identified" || entry.kind === "reported-observation")
    && isExperienceVisibleTo(entry, observerId));
}

/** Validate the claim against the actual visible source chain. Historical
 * receipts may outlive an evicted root in the bounded hot collection, but
 * such a detached receipt cannot originate a new relay. */
export function validateObservationAncestry(
  existing: readonly AcceptedExperience[], candidate: AcceptedExperience, allowEvicted = false,
): string[] {
  const observed = observedActionPayload(candidate);
  if (observed) {
    const activity = observed.detailGrade === "identified" ? observed.fact.action : observed.activity;
    for (const other of existing) {
      if (other.id === candidate.id) continue;
      const sibling = observedActionPayload(other);
      if (!sibling || sibling.originId !== observed.originId) continue;
      const siblingActivity = sibling.detailGrade === "identified" ? sibling.fact.action : sibling.activity;
      if (other.startTick !== candidate.startTick || other.endTick !== candidate.endTick
        || other.locationIds.join() !== candidate.locationIds.join() || activity !== siblingActivity
        || (observed.detailGrade === "identified" && sibling.detailGrade === "identified"
          && (!samePublicAction(observed.fact, sibling.fact) || observed.summary !== sibling.summary)))
        return ["observation scopes disagree about the originating action"];
      if ([...candidate.visibility.participantIds, ...candidate.visibility.witnessIds]
        .some(observer => isExperienceVisibleTo(other, observer))) return ["observer scope is already represented"];
    }
    return [];
  }
  const payload = reportedObservationPayload(candidate);
  if (!payload) return [];
  const parent = existing.find(entry => entry.id === payload.parentId);
  const root = existing.find(entry => entry.id === payload.rootSliceId);
  const original = root && observedActionPayload(root);
  if (root && (original?.detailGrade !== "identified" || original.originId !== payload.originId
    || root.endTick !== payload.originTick || root.payload.summary !== payload.reportedContent
    || publicActionSubjects(original.fact).join() !== payload.subjectIds.join()))
    return ["reported observation contradicts its original sighting"];
  if (parent) {
    if (!isExperienceVisibleTo(parent, payload.tellerId) || parent.endTick >= candidate.startTick)
      return ["reported observation source is unknown to teller or too recent"];
    const previous = reportedObservationPayload(parent);
    const firsthand = observedActionPayload(parent);
    if (payload.hop === 1) {
      if (firsthand?.detailGrade !== "identified" || parent.id !== payload.rootSliceId
        || firsthand.originId !== payload.originId) return ["firsthand report has invalid source"];
    } else if (!previous || previous.recipientId !== payload.tellerId || previous.hop + 1 !== payload.hop
      || previous.rootSliceId !== payload.rootSliceId || previous.originId !== payload.originId
      || previous.originTick !== payload.originTick || previous.reportedContent !== payload.reportedContent
      || previous.subjectIds.join() !== payload.subjectIds.join()
      || [...previous.viaIds, payload.tellerId].join() !== payload.viaIds.join())
      return ["forwarded report does not match its received source"];
  }
  if ((!root || !parent) && !allowEvicted) return ["reported observation source is unavailable"];
  return [];
}

function cloneExperience(experience: AcceptedExperience): AcceptedExperience {
  return {
    ...experience,
    actorIds: [...experience.actorIds],
    participantIds: [...experience.participantIds],
    locationIds: [...experience.locationIds],
    visibility: {
      participantIds: [...experience.visibility.participantIds],
      witnessIds: [...experience.visibility.witnessIds],
      public: experience.visibility.public,
    },
    sourceIds: [...experience.sourceIds],
    payload: structuredClone(experience.payload),
  };
}

/** Keep the newest bounded entries with a stable tie-breaker and chronological output. */
export function pruneAcceptedExperiences(
  experiences: readonly AcceptedExperience[],
  limit = MAX_ACCEPTED_EXPERIENCES,
): AcceptedExperience[] {
  const safeLimit = Math.max(0, Math.trunc(limit));
  const sorted = experiences
    .map(cloneExperience)
    .sort((left, right) => left.endTick - right.endTick || left.startTick - right.startTick || left.id.localeCompare(right.id));
  return safeLimit === 0 ? [] : sorted.slice(-safeLimit);
}

/** Validate and append once. A repeated id or source event is a zero-write rejection. */
export function acceptExperience(
  existing: readonly AcceptedExperience[],
  candidate: unknown,
  limit = MAX_ACCEPTED_EXPERIENCES,
): AcceptedExperienceAcceptance {
  const diagnostics = validateAcceptedExperience(candidate);
  if (diagnostics.length > 0) return { accepted: false, experiences: [...existing], diagnostics };
  const accepted = candidate as AcceptedExperience;
  const ancestry = validateObservationAncestry(existing, accepted);
  if (ancestry.length > 0) return { accepted: false, experiences: [...existing], diagnostics: ancestry };
  const report = reportedObservationPayload(accepted);
  if (report && knowsIdentifiedObservation(existing, report.originId, report.recipientId, accepted.endTick))
    return { accepted: false, experiences: [...existing], diagnostics: ["recipient already knows the observation"] };
  if (existing.some((entry) => entry.id === accepted.id)) {
    return { accepted: false, experiences: [...existing], diagnostics: ["experience id already accepted"] };
  }
  const knownSources = new Set(existing.flatMap((entry) => entry.sourceIds));
  if (accepted.sourceIds.some((sourceId) => knownSources.has(sourceId))) {
    return { accepted: false, experiences: [...existing], diagnostics: ["source event already accepted"] };
  }
  const experience = cloneExperience(accepted);
  return {
    accepted: true,
    experiences: pruneAcceptedExperiences([...existing, experience], limit),
    diagnostics: [],
    experience,
  };
}

/** Undefined observer means a player/system view that can only read public entries. */
export function getVisibleExperiences(
  experiences: readonly AcceptedExperience[],
  observerCharaNum?: number,
  limit = MAX_SELECTED_EXPERIENCES,
): AcceptedExperience[] {
  const visible = experiences.filter((experience) => experience.visibility.public
    || (observerCharaNum !== undefined
      && (experience.visibility.participantIds.includes(observerCharaNum)
        || experience.visibility.witnessIds.includes(observerCharaNum))));
  return pruneAcceptedExperiences(visible, limit);
}

/** Single source of truth for "may this observer know this fact". Routes that
 * publish an information boundary to a model must reuse this rather than
 * re-deriving visibility, which would let the two drift apart. */
export function isExperienceVisibleTo(experience: AcceptedExperience, observerId: number): boolean {
  return experience.visibility.public
    || experience.visibility.participantIds.includes(observerId)
    || experience.visibility.witnessIds.includes(observerId);
}

const isVisibleToObserver = isExperienceVisibleTo;

function stableIdCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Select the small, observer-safe Experience slice consumed by an L1 route.
 *
 * The Agent master switch gates consumption. Lazy Materialization has no read
 * gate: disabling Lazy stops new proposals but keeps already accepted history
 * available. Character relevance outranks location-only relevance.
 */
export function selectRelevantExperiencesForL1(
  state: Readonly<GameState>,
  query: L1ExperienceQuery,
): AcceptedExperience[] {
  if (!state.agentRuntime?.settings.masterEnabled || query.observerIds.length === 0) return [];

  const nowTick = state.time.tickValue;
  const oldestIncludedTick = nowTick - L1_EXPERIENCE_LOOKBACK_TICKS;
  const relatedCharacterIds = new Set(query.relatedCharacterIds);

  const ranked = (state.acceptedExperiences ?? [])
    .filter(isAcceptedExperience)
    .filter((experience) => experience.endTick <= nowTick && experience.endTick >= oldestIncludedTick)
    .filter((experience) => query.observerIds.every((observerId) => isVisibleToObserver(experience, observerId)))
    .map((experience) => {
      const characterRelevant = experience.actorIds.some((id) => relatedCharacterIds.has(id))
        || experience.participantIds.some((id) => relatedCharacterIds.has(id))
        || reportedObservationPayload(experience)?.subjectIds.some(id => relatedCharacterIds.has(id));
      const locationRelevant = query.locationId !== undefined
        && experience.locationIds.includes(query.locationId);
      return { experience, relevance: characterRelevant ? 2 : locationRelevant ? 1 : 0 };
    })
    .filter((entry) => entry.relevance > 0)
    .sort((left, right) => right.relevance - left.relevance
      || right.experience.endTick - left.experience.endTick
      || right.experience.startTick - left.experience.startTick
      || stableIdCompare(left.experience.id, right.experience.id))
    .map(({ experience }) => experience);
  // Prefer a visible identified firsthand observation over incoming hearsay.
  // The teller's own act of speaking is still an actual social experience.
  const firsthand = new Set(ranked.filter(entry => observedActionPayload(entry)?.detailGrade === "identified")
    .map(entry => observationOrigin(entry)));
  const represented = new Set<string>();
  return ranked.filter(entry => {
    const root = observationOrigin(entry);
    if (!root) return true;
    const report = reportedObservationPayload(entry);
    const sent = report && query.observerIds.includes(report.tellerId);
    if (report && firsthand.has(root) && !sent) return false;
    const scope = sent ? `${root}:sent:${report!.recipientId}`
      : observedActionPayload(entry)?.detailGrade === "anonymous" ? `${root}:anonymous` : root;
    if (represented.has(scope)) return false;
    represented.add(scope);
    return true;
  }).slice(0, MAX_L1_EXPERIENCES);
}

function formatExperienceTick(tick: number): string {
  const minuteOfDay = ((tick % 1440) + 1440) % 1440;
  const day = Math.floor(tick / 1440) + 1;
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return `第${day}日 ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Format only accepted event time, kind, and summary for prompt minimization. */
export function formatExperiencesForL1(
  experiences: readonly AcceptedExperience[],
): string[] {
  return experiences.map((experience) => {
    const start = formatExperienceTick(experience.startTick);
    const end = formatExperienceTick(experience.endTick);
    const eventTime = start === end ? start : `${start} 至 ${end}`;
    const observed = observedActionPayload(experience);
    const category = observed ? observed.detailGrade === "anonymous" ? "匿名目击" : "亲历或目击"
      : experience.kind === "reported-observation" ? "实际转述" : experience.kind;
    return `${eventTime}；${category}：${experience.payload.summary}`;
  });
}
