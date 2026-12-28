import type { Narration, ObservationEvent } from "../../schemas/types.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { CFLAG_ID, TCVAR_ID } from "../state/settlement.js";
import { isTimeStopped } from "../command/h-mode.js";
import {
  acceptExperience, ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
  knowsIdentifiedObservation, observedActionPayload,
  publicActionSubjects, reportedObservationPayload, validateObservationAncestry,
  type AcceptedExperience, type PublicActionFact,
} from "../experience.js";
import { memoryContentId } from "./memory-archive.js";
import { stageWorldMemory } from "./world-memory.js";
import { eligibleAgentCharaNums } from "./roster.js";
import { privateRoomOwner } from "../world/private-room.js";
import { ROOM_CATALOG_BY_LOCATION } from "../world/room-catalog.js";
import { checkHehai } from "../world/detection.js";
import { relationOf } from "../world/relation.js";
import { placeFlagsOf } from "../world/location-predicates.js";
import { hasPlace, PLACE_BATH, PLACE_PRIVATE, PLACE_TOILET } from "../world/place-flags.js";

const MAX_SCOPE = 16; // AcceptedExperience visibility/participant cap.
const RELAY_INTERVAL = 120;
const MAX_DAILY_RELAYS = 4;
const NEWS_LIFETIME = 3 * 1440;

function label(value: string | undefined, fallback: string, limit = 32): string {
  return value?.replace(/[\u0000-\u001f\u007f]/gu, " ").trim().slice(0, limit) || fallback;
}

function charaName(state: Readonly<GameState>, id: number): string {
  return id === 0 ? label(state.master.callName, "主人公") : label(state.charas[id]?.callName, "一位熟人");
}

export function isPublicActionLocation(state: Readonly<GameState>, location: string): boolean {
  return !!location && Object.hasOwn(ROOM_CATALOG_BY_LOCATION, location)
    && location !== state.master.homeLocation && location !== state.homeLocation
    && !hasPlace(placeFlagsOf(location), PLACE_PRIVATE | PLACE_BATH | PLACE_TOILET)
    && privateRoomOwner(state, location) === null;
}

type DoorwayFact = Extract<PublicActionFact, { action: "doorway" }>;
const DOORWAY_BEHAVIOR: Record<DoorwayFact["behavior"], string> = {
  knock: "在门前敲门", listen: "靠在门边停留", try: "试着推门", unlock: "拿钥匙试门", force: "用力尝试打开门",
};

function canWitness(slot: CharaSlot | undefined, location: string): boolean {
  return !!slot && slot.location === location && !slot.state.CFLAG[CFLAG_ID.睡眠]
    && !slot.state.CFLAG[CFLAG_ID.衰弱] && !slot.state.CFLAG[CFLAG_ID.诶嘿嘿];
}

function factFromResult(result: NonNullable<Narration["commandResult"]>): PublicActionFact | undefined {
  if (result.commandNo === 449) {
    return result.catcherId === null ? { action: "catch-bug", catcherId: null }
      : { action: "catch-bug", catcherId: result.catcherId, species: label(result.species, "虫子", 80) };
  }
  if (result.commandNo === 413) return {
    action: "cook", helperId: result.helperId, dish: label(result.dish, "料理", 80), practice: result.practice,
  };
  // A listener reaction is local to COM416, not a witnessed battle.
  if (result.commandNo !== 480 && result.commandNo !== 483) return;
  return { action: "duel", game: result.commandNo === 480 ? "danmaku" : "insect",
    opponentId: result.opponentId, playerWon: result.playerWon };
}

function identifiedSummary(state: Readonly<GameState>, fact: PublicActionFact): string {
  const player = charaName(state, 0);
  if (fact.action === "catch-bug") {
    return fact.catcherId === null ? `${player}捕虫时一无所获。`
      : `${charaName(state, fact.catcherId)}捕捉到了${fact.species}。`;
  }
  if (fact.action === "cook") {
    const people = fact.helperId > 0 ? `${player}和${charaName(state, fact.helperId)}一起` : player;
    return `${people}${fact.practice ? "练习制作" : "做出了"}${fact.dish}。`;
  }
  if (fact.action === "doorway") return `${player}${DOORWAY_BEHAVIOR[fact.behavior]}。`;
  const opponent = charaName(state, fact.opponentId);
  const contest = fact.game === "danmaku" ? "弹幕" : "斗虫";
  return `${player}与${opponent}进行了${contest}比试，${fact.playerWon ? player : opponent}获胜。`;
}

function anonymousSummary(fact: PublicActionFact): string {
  if (fact.action === "catch-bug") return fact.catcherId === null ? "看见有人捕虫，没有抓到。" : "看见有人抓到了虫子。";
  if (fact.action === "cook") return fact.practice ? "看见有人在练习料理。" : "看见有人做好了一道菜。";
  if (fact.action === "doorway") return `看见有人${DOORWAY_BEHAVIOR[fact.behavior]}。`;
  return fact.game === "danmaku" ? "看见一场弹幕比试结束了。" : "看见一场斗虫比试结束了。";
}

function newsTopic(fact: PublicActionFact): string {
  if (fact.action === "catch-bug") return "那次捕虫";
  if (fact.action === "cook") return fact.practice ? "那次料理练习" : "做的那道菜";
  if (fact.action === "doorway") return "那次门前碰见的事";
  return fact.game === "danmaku" ? "那场弹幕比试" : "那次斗虫";
}

/** The player-facing line uses the current scene's natural time reference.
 * The evidence keeps its absolute original date and transmission ancestry. */
function publicNewsProse(state: Readonly<GameState>, fact: PublicActionFact, originalTick: number, heardAt: number,
  teller: number, recipient: number, earlierTeller?: number): string {
  const elapsedDays = Math.floor(heardAt / 1440) - Math.floor(originalTick / 1440);
  const when = elapsedDays === 0 ? "早些时候" : elapsedDays === 1 ? "昨天" : "前些天";
  const who = (id: number) => id === 0 ? "你" : charaName(state, id);
  const from = charaName(state, teller), to = charaName(state, recipient);
  let detail: string;
  if (fact.action === "catch-bug") {
    detail = fact.catcherId === null ? `你${when}捕虫扑了个空` : `${who(fact.catcherId)}${when}抓到了${fact.species}`;
  } else if (fact.action === "cook") {
    detail = `你${when}${fact.helperId > 0 ? `和${who(fact.helperId)}一起` : ""}${fact.practice ? "练习制作了" : "做出了"}${fact.dish}`;
  } else if (fact.action === "doorway") {
    detail = `你${when}${DOORWAY_BEHAVIOR[fact.behavior]}`;
  } else {
    detail = `${when}你和${who(fact.opponentId)}的${fact.game === "danmaku" ? "弹幕" : "斗虫"}比试中，赢下来的是${fact.playerWon ? "你" : who(fact.opponentId)}`;
  }
  if (earlierTeller !== undefined) return `${from}告诉${to}，自己从${charaName(state, earlierTeller)}那里听说${detail}。`;
  return fact.action === "catch-bug" ? `${from}和${to}聊起捕虫，提到${detail}。`
    : fact.action === "cook" || fact.action === "doorway" ? `${from}向${to}说起${detail}。`
      : `${from}和${to}聊起那场比试，说${detail}。`;
}

function append(state: GameState, experience: AcceptedExperience): boolean {
  const result = acceptExperience(state.acceptedExperiences ?? [], experience);
  if (!result.accepted) return false;
  state.acceptedExperiences = result.experiences;
  stageWorldMemory(state, result.experience!);
  return true;
}

function chunks<T>(values: readonly T[]): T[][] {
  const groups: T[][] = [];
  for (let offset = 0; offset < values.length; offset += MAX_SCOPE) groups.push(values.slice(offset, offset + MAX_SCOPE));
  return groups;
}

/**
 * Called only from a successful Runtime command settlement with its typed
 * result. No authored dialogue, generated prose, numeric deltas, or guessed
 * target is accepted as evidence of a public action.
 */
export function recordPublicActionResult(
  before: Readonly<GameState>, state: GameState, commandNo: number, events: readonly ObservationEvent[],
): void {
  if (!state.agentRuntime?.settings.masterEnabled || before.master.charaNum !== 0
    || before.training || state.training || isTimeStopped(before) || isTimeStopped(state)
    || state.time.tickValue <= before.time.tickValue || state.master.location !== before.master.location
    || !canWitness(before.master, before.master.location) || !isPublicActionLocation(before, before.master.location)
    || !isPublicActionLocation(state, state.master.location)) return;
  const outcomes = events.flatMap(event =>
    event.kind === "NARRATION" && event.commandResult?.commandNo === commandNo ? [event.commandResult] : []);
  if (outcomes.length !== 1) return;
  const fact = factFromResult(outcomes[0]!);
  if (!fact) return;
  const subjects = publicActionSubjects(fact);
  const location = state.master.location;
  if (subjects.some(id => id > 0 && (!state.charas[id] || !canWitness(before.charas[id], location)))) return;
  const identified: number[] = [], anonymous: number[] = [];
  for (const id of eligibleAgentCharaNums(state)) {
    if (subjects.includes(id) || !canWitness(before.charas[id], location) || !canWitness(state.charas[id], location)) continue;
    // A new stranger sees the incident but has no authority to name its
    // participants. Existing acquaintances have an identified view.
    const known = !!before.charas[id]!.state.CFLAG[CFLAG_ID.认识]
      && subjects.every(subject => subject === 0 || relationOf(id, subject) !== 0);
    (known ? identified : anonymous).push(id);
  }
  if (subjects.length === 1 && identified.length + anonymous.length === 0) return;
  const originId = `world-action:${memoryContentId(JSON.stringify({
    commandNo, startTick: before.time.tickValue, endTick: state.time.tickValue,
    eventOffset: before.eventLog.length, location, fact,
  }))}`;
  recordScopedPublicFact(state, fact, originId, before.time.tickValue, location, identified, anonymous);
}

function recordScopedPublicFact(state: GameState, fact: PublicActionFact, originId: string, startTick: number, location: string, identified: number[], anonymous: number[]): void {
  const subjects = publicActionSubjects(fact);
  const common = {
    schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION, factClass: "runtime-hard" as const, kind: "observed-action" as const,
    startTick, endTick: state.time.tickValue, locationIds: [location], contextHash: originId,
  };
  const knownGroups = chunks(identified);
  if (!knownGroups.length) knownGroups.push([]);
  for (const [index, witnesses] of knownGroups.entries()) {
    const id = `${originId}:identified:${index}`;
    append(state, { ...common, id, actorIds: subjects, participantIds: subjects,
      visibility: { participantIds: index === 0 ? subjects : [], witnessIds: witnesses, public: false }, sourceIds: [id],
      payload: { version: 1, originId, detailGrade: "identified", sharePolicy: "ordinary-result",
        fact, summary: identifiedSummary(state, fact) } });
  }
  for (const [index, observers] of chunks(anonymous).entries()) {
    const id = `${originId}:anonymous:${index}`;
    append(state, { ...common, id, actorIds: observers, participantIds: observers,
      visibility: { participantIds: observers, witnessIds: [], public: false }, sourceIds: [id],
      payload: { version: 1, originId, detailGrade: "anonymous", sharePolicy: "local-only",
        activity: fact.action, summary: anonymousSummary(fact) } });
  }
}

/** Only the action visibly undertaken in the public hall may travel as news.
 * The destination room, resident, lock, permission and listening result are
 * absent from both identified and anonymous public slices. */
export function recordPublicDoorwayObservation(state: GameState, startTick: number, location: string, actionId: string,
  behavior: DoorwayFact["behavior"], witnesses: readonly { id: number; identified: boolean }[]): Set<number> {
  if (!state.agentRuntime?.settings.masterEnabled || state.training || isTimeStopped(state)
    || state.master.location !== location || !canWitness(state.master, location) || !isPublicActionLocation(state, location)
    || state.time.tickValue <= startTick) return new Set();
  const eligible = new Set(eligibleAgentCharaNums(state));
  const identified: number[] = [], anonymous: number[] = [];
  for (const witness of witnesses) {
    if (!eligible.has(witness.id) || !canWitness(state.charas[witness.id], location)) continue;
    (witness.identified ? identified : anonymous).push(witness.id);
  }
  if (identified.length + anonymous.length) {
    const originId = `doorway:${memoryContentId(actionId)}`;
    recordScopedPublicFact(state, { action: "doorway", behavior }, originId, startTick, location, identified, anonymous);
  }
  return new Set([...identified, ...anonymous]);
}

function freeToTalk(state: GameState, slot: CharaSlot): boolean {
  const activity = checkHehai(slot, state);
  // Upstream free actions 2 (meal), 12 (rest) and 13 (drink) leave room for
  // a brief conversation. Do not interrupt reading, work or other activities.
  const openMoment = activity === 1 || activity === 4 && [2, 12, 13].includes(state.freeActions?.[slot.charaNum]?.type ?? -1);
  return canWitness(slot, slot.location) && openMoment
    && !slot.state.CFLAG[CFLAG_ID.同行] && !slot.state.CFLAG[CFLAG_ID.招待] && !slot.state.CFLAG[CFLAG_ID.陪睡中]
    && !slot.state.TCVAR[TCVAR_ID.泥酔] && state.dateSession?.partner !== slot.charaNum
    && !state.narrativeEvents?.some(event => event.status === "active" && event.participantIds.includes(slot.charaNum));
}

/** An actual, bounded directed exchange at a world-clock boundary. Sharing
 * is limited to identified observations, compatible idle NPC pairs currently
 * together, and two hops. Only the actual nearby awake player may overhear
 * the resulting ambient line. No remote request or change to gameplay time. */
export function relayOrdinaryNews(state: GameState, startTick: number, endTick: number,
  now: () => number, playerMayObserve = true): ObservationEvent[] {
  if (!state.agentRuntime?.settings.masterEnabled || state.training || isTimeStopped(state)
    || endTick <= startTick || endTick % RELAY_INTERVAL !== 0) return [];
  const experiences = state.acceptedExperiences ?? [];
  const sourceId = `news-relay:${endTick}`;
  if (experiences.some(entry => entry.sourceIds.includes(sourceId))) return [];
  const today = Math.floor(endTick / 1440);
  const daily = experiences.filter(entry => entry.kind === "reported-observation" && Math.floor(entry.endTick / 1440) === today);
  if (daily.length >= MAX_DAILY_RELAYS) return [];
  const used = new Set(daily.flatMap(entry => entry.participantIds));
  const recent = experiences.filter(entry => entry.endTick < endTick && entry.endTick >= endTick - NEWS_LIFETIME
    && (observedActionPayload(entry)?.detailGrade === "identified" || reportedObservationPayload(entry)?.hop === 1))
    .sort((a, b) => b.endTick - a.endTick || a.id.localeCompare(b.id));
  if (!recent.length) return [];
  const available = eligibleAgentCharaNums(state).filter(id => !used.has(id) && freeToTalk(state, state.charas[id]!));
  const availableSet = new Set(available);
  const locations = new Map<string, number[]>();
  for (const id of available) {
    const room = state.charas[id]!.location;
    const residents = locations.get(room) ?? [];
    residents.push(id);
    locations.set(room, residents);
  }
  for (const source of recent) {
    const priorReport = reportedObservationPayload(source);
    const original = observedActionPayload(source);
    const originId = priorReport?.originId ?? original!.originId;
    const root = priorReport ? experiences.find(entry => entry.id === priorReport.rootSliceId) : source;
    const rootFact = root && observedActionPayload(root);
    if (!root || rootFact?.detailGrade !== "identified" || root.endTick < endTick - NEWS_LIFETIME) continue;
    const tellers = priorReport ? [priorReport.recipientId] : [...source.visibility.participantIds, ...source.visibility.witnessIds];
    for (const teller of [...new Set(tellers)].filter(id => availableSet.has(id)).sort((a, b) => a - b)) {
      const location = state.charas[teller]!.location;
      if (!isPublicActionLocation(state, location)) continue;
      const recipients = (locations.get(location) ?? []).filter(id => id !== teller && relationOf(teller, id) > 100
        && relationOf(id, teller) > 0 && !(priorReport?.viaIds.includes(id))
        && !knowsIdentifiedObservation(experiences, originId, id, endTick))
        .sort((a, b) => relationOf(teller, b) - relationOf(teller, a) || a - b);
      const recipient = recipients[0];
      if (recipient === undefined) continue;
      const viaIds = [...(priorReport?.viaIds ?? []), teller];
      const content = root.payload.summary;
      const date = `第${Math.floor(root.endTick / 1440) + 1}日`;
      const topic = newsTopic(rootFact.fact);
      const prefix = priorReport
        ? `${charaName(state, teller)}跟${charaName(state, recipient)}提起从${charaName(state, viaIds[0]!)}那儿听来的${date}的消息，`
        : `${charaName(state, teller)}和${charaName(state, recipient)}聊起${date}${topic}，说自己当时就在场，`;
      const summary = prefix + content;
      const overheard = playerMayObserve && canWitness(state.master, location);
      const id = `${originId}:reported:${recipient}`;
      const report: AcceptedExperience = {
        id, schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION, factClass: "runtime-hard", kind: "reported-observation",
        actorIds: [teller], participantIds: [teller, recipient], locationIds: [location],
        visibility: { participantIds: [teller, recipient], witnessIds: overheard ? [0] : [], public: false },
        startTick: endTick, endTick, sourceIds: [sourceId], contextHash: originId,
        payload: { version: 1, originId, rootSliceId: root.id, parentId: source.id, originTick: root.endTick,
          tellerId: teller, recipientId: recipient, viaIds, hop: priorReport ? 2 : 1,
          subjectIds: publicActionSubjects(rootFact.fact), reportedContent: content, summary },
      };
      if (validateObservationAncestry(experiences, report).length || !append(state, report)) continue;
      return overheard ? [{ kind: "NARRATION", timestamp: now(), presentation: "ambient",
        text: publicNewsProse(state, rootFact.fact, root.endTick, endTick, teller, recipient, priorReport?.viaIds[0]) }] : [];
    }
  }
  return [];
}
