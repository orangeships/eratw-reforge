import type { GameState, CharaSlot } from "../state/game-state.js";
import type { ObservationEvent } from "../../schemas/types.js";
import type { DialogueRouter } from "../kojo/types.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID, advanceTimeTicks, setMasterBase } from "../state/settlement.js";
import { createRng } from "../command/rng.js";
import { followCompanions } from "../state/companion-follow.js";
import { acceptExperience, ACCEPTED_EXPERIENCE_SCHEMA_VERSION } from "../experience.js";
import { stageWorldMemory } from "../agent/world-memory.js";
import { isPublicActionLocation, recordPublicDoorwayObservation } from "../agent/social-knowledge.js";
import { setSlotLocation } from "./room-id-location.js";
import { isRoomExit } from "./room-edges.js";
import { mapCanApproachRoom } from "./map-can-move.js";
import { reprojectSchedules } from "./scheduler.js";
import { applyCharaAwake, planCharaAwake } from "./chara-awake.js";
import { checkSucceeded, deriveCheckSeed, resolveAbilityCheck, type AbilityCheckReceipt } from "./checks.js";
import { privateOccupationBlocksVisit, interruptPrivateOccupation } from "./private-occupation.js";
import {
  canRespondAtDoor, consumeDoorPermit, doorActivity, doorEntryWillingness, doorPermission, grantDoorPermit,
  hasDoorKey, needsPrivateDoor, openPrivateLock, refreshPrivateDoor, type PrivateDoorState, type PrivateDoorVisit,
} from "./private-door-state.js";

export type PrivateDoorAction = "door-knock" | "door-listen" | "door-try" | "door-leave" | "door-identify"
  | "door-ask-regular" | "door-ask-key" | "door-unlock" | "door-force" | "door-enter";

interface DoorOption {
  id: PrivateDoorAction;
  label: string;
  detail?: string;
}

export interface PrivateDoorView {
  id: string;
  revision: number;
  room: string;
  text: string;
  options: DoorOption[];
  check?: AbilityCheckReceipt;
}

const name = (room: string) => room.split(":").at(-1) ?? room;
const charaName = (slot: CharaSlot) => slot.callName ?? "住在这里的人";
const quiet = "你贴近门听了一会儿，没能分辨出什么。";

/** Read-only and player-visible. No occupant list, hidden lock or hidden die
 * is projected; a new session always starts with the same four actions. */
export function privateDoorView(state: Readonly<GameState>): PrivateDoorView | undefined {
  const visit = state.walkSession?.privateDoor;
  if (!visit) return;
  const door = state.privateAccess?.doors[visit.location];
  const options: DoorOption[] = [
    { id: "door-knock", label: "敲门" },
    { id: "door-listen", label: "贴近门听声音" },
    { id: "door-try", label: "尝试开门" },
  ];
  if (visit.identified && visit.responder && door?.residents.includes(visit.responder)) {
    options.unshift({ id: "door-ask-regular", label: "问问以后能不能来" },
      { id: "door-ask-key", label: "问有没有备用钥匙" });
  }
  if (visit.knownLocked === true) {
    if (door && hasDoorKey(state, door)) options.unshift({ id: "door-unlock", label: "使用自己的钥匙" });
    options.push({ id: "door-force", label: "强行打开", detail: "会发出声响" });
  }
  if (visit.phase === "identity") options.unshift({ id: "door-identify", label: "报上自己的名字" });
  if (visit.phase === "opened") options.unshift({ id: "door-enter", label: "进去" });
  options.push({ id: "door-leave", label: "离开" });
  return { id: visit.id, revision: visit.revision, room: name(visit.location),
    text: visit.revision === 0 ? "你在门外停下脚步。" : visit.feedback, options,
    ...(visit.check ? { check: visit.check } : {}) };
}

/** Standing at an actual directed exit is the only way to open this session. */
export function approachPrivateDoor(state: GameState, location: string, crossMinutes: 1 | 2 | 4): PrivateDoorVisit | undefined {
  const access = state.privateAccess;
  const from = state.master.location;
  if (!access?.enabled || !needsPrivateDoor(state, location) || !isRoomExit(from, location)
    || !mapCanApproachRoom(state, location).can || !refreshPrivateDoor(state, location)) return;
  const visit: PrivateDoorVisit = { id: `door:${++access.visitSequence}`, revision: 0, location, from, crossMinutes,
    phase: "idle", feedback: `走到了${name(location)}的门前。` };
  state.walkSession = { remaining: [], dest: location, prevLocation: from, stepsTaken: 0, privateDoor: visit };
  return visit;
}

type DoorDeps = { dialogueRouter?: DialogueRouter };

function spend(state: GameState, minutes: number, now: () => number, seed: number, deps?: DoorDeps): ObservationEvent[] {
  if (state.flagStore[FLAG_ID.時間停止]) {
    setMasterBase(state, BASE_ID.TSP, Math.max(0, (state.master.state.BASE[BASE_ID.TSP] ?? 0) - minutes * 3));
    return [];
  }
  const oldTick = state.time.tickValue;
  const events = advanceTimeTicks(state, minutes);
  if (state.time.tickValue > oldTick) events.push(...reprojectSchedules(state, oldTick, state.time.tickValue, now,
    { dialogueRouter: deps?.dialogueRouter, rng: createRng(seed) }));
  return events;
}

function narr(now: () => number, text: string): ObservationEvent {
  return { kind: "NARRATION", timestamp: now(), text };
}

function reply(now: () => number, slot: CharaSlot, text: string): ObservationEvent {
  return { kind: "DIALOGUE_LINE", timestamp: now(), charaNum: slot.charaNum, text, form: "PRINTFORML" };
}

function occupantList(state: GameState, location: string): CharaSlot[] {
  return Object.values(state.charas).filter(slot => slot.location === location && canRespondAtDoor(state, slot))
    .sort((a, b) => a.charaNum - b.charaNum);
}

function clearResponse(visit: PrivateDoorVisit): void {
  delete visit.responder;
  delete visit.identified;
}

function setFeedback(visit: PrivateDoorVisit, events: ObservationEvent[], now: () => number,
  phase: PrivateDoorVisit["phase"], text: string): void {
  visit.phase = phase;
  visit.feedback = text;
  events.push(narr(now, text));
}

/** Witness-specific minimum fact. The record never contains a private
 * activity, hidden identity, a failed inference, or other observers' facts. */
function rememberDoor(state: GameState, visit: PrivateDoorVisit, observer: number, identified: boolean,
  detail: string, channel: string, shared = false): void {
  if (!state.agentRuntime?.settings.masterEnabled || !state.charas[observer]) return;
  const id = `${visit.id}:${visit.revision}:${channel}:${observer}`;
  const actorIds = identified ? [0, observer] : [observer];
  const accepted = acceptExperience(state.acceptedExperiences ?? [], {
    id, schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION, factClass: "runtime-hard", kind: "character-interaction",
    startTick: state.time.tickValue, endTick: state.time.tickValue, actorIds, participantIds: actorIds,
    locationIds: [visit.from], visibility: { participantIds: shared && identified ? [0, observer] : [observer], witnessIds: [], public: false },
    sourceIds: [id], contextHash: visit.id, payload: { summary: detail.slice(0, 300) },
  });
  if (accepted.accepted) {
    state.acceptedExperiences = accepted.experiences;
    stageWorldMemory(state, accepted.experience!);
  }
}

function rememberHallWitnesses(state: GameState, visit: PrivateDoorVisit, previous: readonly { id: number; identified: boolean }[],
  action: PrivateDoorAction, startTick: number, wasPublic: boolean): void {
  const behaviors: Partial<Record<PrivateDoorAction, string>> = {
    "door-knock": "在门前敲门", "door-listen": "靠在门边停留", "door-try": "试着推门",
    "door-unlock": "拿出钥匙试门", "door-force": "用力尝试打开门", "door-enter": "来到门口",
  };
  const behavior = behaviors[action];
  if (!behavior) return;
  const present = occupantList(state, visit.from);
  const stillPresent = previous.filter(witness => present.some(slot => slot.charaNum === witness.id));
  const publicBehaviors = { "door-knock": "knock", "door-listen": "listen", "door-try": "try", "door-unlock": "unlock", "door-force": "force" } as const;
  const publicBehavior = action in publicBehaviors ? publicBehaviors[action as keyof typeof publicBehaviors] : undefined;
  const shared = wasPublic && publicBehavior ? recordPublicDoorwayObservation(state, startTick, visit.from,
    `${visit.id}:${visit.revision}:${action}`, publicBehavior, stillPresent) : new Set<number>();
  for (const slot of present) {
    const witness = stillPresent.find(item => item.id === slot.charaNum);
    if (!witness || shared.has(slot.charaNum)) continue;
    const identified = witness.identified;
    rememberDoor(state, visit, slot.charaNum, identified,
      `看见${identified ? state.master.callName ?? "主人公" : "有人"}${behavior}。`, "hall");
  }
}

function rememberKnock(state: GameState, visit: PrivateDoorVisit, heard: readonly number[], force = false): void {
  for (const id of heard) rememberDoor(state, visit, id, false,
    force ? "听见门上传来很响的碰撞声。" : "听见有人在门外敲门。", force ? "door-impact" : "knock");
}

function getCheck(state: GameState, door: PrivateDoorState, method: "listen" | "notice" | "force", condition: string,
  ability: number, situation: number, difficulty: number, binary = false): AbilityCheckReceipt {
  const previous = door.checks[method];
  if (previous?.condition === condition) return previous.result;
  const result = resolveAbilityCheck(deriveCheckSeed(state.privateAccess!.seed, door.doorId, method, condition), ability, situation, difficulty, binary);
  door.checks[method] = { condition, result };
  return result;
}

function doorResponder(state: GameState, door: PrivateDoorState): CharaSlot | undefined {
  const occupants = occupantList(state, door.doorId);
  return occupants.find(slot => door.residents.includes(slot.charaNum)) ?? occupants[0];
}

/** Presentation request for one audible answer. Never part of the save. */
export interface DoorSpeech {
  target: number;
  eventIndex: number;
  identified: boolean;
  fact: string;
  opened?: boolean;
}

function maybeSpeakThroughDoor(state: GameState, visit: PrivateDoorVisit, door: PrivateDoorState, events: ObservationEvent[], now: () => number): DoorSpeech | undefined {
  const resident = doorResponder(state, door);
  clearResponse(visit);
  if (resident && privateOccupationBlocksVisit(state, resident.charaNum)) {
    setFeedback(visit, events, now, "answered", "里面传来一句：‘稍等一下，现在不太方便。’");
    return { target: resident.charaNum, eventIndex: events.length - 1, identified: false, fact: "有人敲门，暂不方便，请对方稍等，不透露原因。" };
  }
  if (!resident || doorActivity(state, resident, door.doorId) === "private") {
    setFeedback(visit, events, now, "idle", "等了一会儿，门里没有回应。");
    return;
  }
  visit.responder = resident.charaNum;
  setFeedback(visit, events, now, "identity", "门内传来一声询问：“谁呀？”");
  return { target: resident.charaNum, eventIndex: events.length - 1, identified: false, fact: "有人敲门，询问来者身份，尚未同意开门。" };
}

function answerIdentity(state: GameState, visit: PrivateDoorVisit, door: PrivateDoorState, events: ObservationEvent[], now: () => number): DoorSpeech | undefined {
  const resident = state.charas[visit.responder ?? -1];
  if (!resident || resident.location !== door.doorId || !canRespondAtDoor(state, resident)) {
    clearResponse(visit);
    setFeedback(visit, events, now, "idle", "报了名字，里面却没有再回话。");
    return;
  }
  visit.identified = true;
  const player = state.master.callName || "主人公";
  events.push(narr(now, `你隔着门报上了自己的名字。`));
  const activity = doorActivity(state, resident, door.doorId);
  const willing = doorEntryWillingness(resident);
  const owns = door.residents.includes(resident.charaNum);
  const mayVisit = owns && activity !== "private" && activity !== "work" && willing !== "none"
    && !door.permits.some(permit => permit.grantedBy !== resident.charaNum && permit.kind === "denied"
      && (permit.expiresAt === undefined || permit.expiresAt > state.time.tickValue));
  if (mayVisit) {
    if (!doorPermission(state, door)) grantDoorPermit(state, door, resident.charaNum, "once");
    openPrivateLock(state, door, "opened");
    visit.knownLocked = false;
    visit.phase = "opened";
    visit.feedback = `“是${player}啊，进来吧。”里面传来脚步声，门开了。`;
    events.push(reply(now, resident, `是${player}啊，进来吧。`), narr(now, "里面传来脚步声，门开了。"));
    rememberDoor(state, visit, resident.charaNum, true, `${player}报上姓名，${charaName(resident)}允许了这次到访。`, "invite", true);
    return { target: resident.charaNum, eventIndex: events.length - 2, identified: true, opened: true, fact: "来客已报上名字，允许这次来访，请对方进门。" };
  } else {
    const message = activity === "work" ? "我手头还有事，晚点再来好吗？"
      : activity === "private" ? "等等……现在不太方便。" : owns ? "有什么事就在门外说吧。今天不方便招待。" : "我只是来做客的，你还是等房主回来吧。";
    if (owns && activity === "idle" && willing === "none") grantDoorPermit(state, door, resident.charaNum, "denied");
    visit.phase = "answered";
    visit.feedback = message;
    events.push(reply(now, resident, message));
    rememberDoor(state, visit, resident.charaNum, true, `${player}报上姓名，${charaName(resident)}当时没有同意入室。`, "answer", true);
    return { target: resident.charaNum, eventIndex: events.length - 1, identified: true,
      fact: "来客已报上名字，本次不让进门。" + (activity === "work" ? "工作中，请对方晚点来。" : !owns ? "自己只是客人，无权邀请。" : "现在不方便，不解释隐私。") };
  }
}

function askLater(state: GameState, visit: PrivateDoorVisit, door: PrivateDoorState, key: boolean, events: ObservationEvent[], now: () => number): DoorSpeech | undefined {
  const resident = state.charas[visit.responder ?? -1];
  if (!visit.identified || !resident || !door.residents.includes(resident.charaNum) || resident.location !== door.doorId
    || !canRespondAtDoor(state, resident) || ["private", "work"].includes(doorActivity(state, resident, door.doorId))) {
    clearResponse(visit);
    setFeedback(visit, events, now, "idle", "门里没有再回应。");
    return;
  }
  const willingness = doorEntryWillingness(resident);
  let message: string;
  if (key && door.kind !== "key") message = "这扇门是从里面闩上的，没有备用钥匙。";
  else if (key && willingness === "key") {
    if (!hasDoorKey(state, door)) state.privateAccess!.keys.push({ doorId: door.doorId, grantedBy: resident.charaNum,
      keyVersion: door.keyVersion, grantedAt: state.time.tickValue });
    message = "备用钥匙给你吧。来之前还是记得问我一声。";
  } else if (!key && (willingness === "regular" || willingness === "key")) {
    grantDoorPermit(state, door, resident.charaNum, willingness === "key" ? "unattended" : "regular");
    message = willingness === "key" ? "以后我不在的时候，你也可以进来。不过私人物品不要随便动。" : "我在的时候可以来，先敲一下门就好。";
  } else message = key ? "还不太方便把钥匙给你。" : "还是每次来之前问我一下吧。";
  visit.feedback = message;
  events.push(reply(now, resident, message));
  const fact = key ? door.kind !== "key" ? "门是插闩，没有备用钥匙。" : willingness === "key" ? "同意交给来客备用钥匙。" : "拒绝给备用钥匙。"
    : willingness === "key" ? "同意以后不在家时也能进入，不许动私人物品。" : willingness === "regular" ? "同意以后自己在家时来，先敲门。" : "不同意长期许可，每次都需询问。";
  rememberDoor(state, visit, resident.charaNum, true, `${state.master.callName ?? "主人公"}询问日后访问的事。${fact}`, "permission", true);
  return { target: resident.charaNum, eventIndex: events.length - 1, identified: true, fact };
}

function listen(state: GameState, visit: PrivateDoorVisit, door: PrivateDoorState, events: ObservationEvent[], now: () => number): void {
  const occupants = occupantList(state, door.doorId);
  const audible = occupants.find(slot => {
    const act = doorActivity(state, slot, door.doorId);
    return act === "work" || act === "private" || (state.freeActions?.[slot.charaNum]?.remainingMinutes ?? 0) > 0;
  });
  let text = quiet;
  if (audible) {
    const act = doorActivity(state, audible, door.doorId);
    const level = state.master.state.ABL[ABL_ID.教養] ?? 0;
    const crowd = occupantList(state, visit.from).length > 2 ? -2 : 0;
    const signature = `${door.version}:${audible.charaNum}:${act}:${state.freeActions?.[audible.charaNum]?.type ?? ""}:${visit.from}:${level}:${crowd}`;
    const result = getCheck(state, door, "listen", signature, level, crowd, act === "work" ? 10 : 14);
    if (checkSucceeded(result)) text = act === "work" ? "里面传来断断续续翻动东西的声音。" : "门后似乎有些轻微的动静。";
    else if (result.grade === "partial") text = "隐约听到了点声音，没能确定是什么。";
  }
  visit.feedback = text;
  events.push(narr(now, text));
  const observer = occupants[0];
  if (observer) {
    const level = observer.state.ABL[ABL_ID.教養] ?? 0;
    const result = getCheck(state, door, "notice", `${door.version}:${observer.charaNum}:${visit.from}:${level}`, level, 0, 16, true);
    if (checkSucceeded(result)) {
      rememberDoor(state, visit, observer.charaNum, false, "察觉门外似乎有人停留。", "noticed");
      if (doorActivity(state, observer, door.doorId) !== "private") {
        visit.responder = observer.charaNum;
        visit.identified = false;
        visit.phase = "identity";
        visit.feedback += " 里面有人问：“外面有人吗？”";
        events.push(narr(now, "里面有人问：“外面有人吗？”"));
      }
    }
  }
}

function enterRoom(state: GameState, visit: PrivateDoorVisit, door: PrivateDoorState, now: () => number,
  events: ObservationEvent[], deps?: DoorDeps): boolean {
  const before = state.time.tickValue;
  events.push(...spend(state, visit.crossMinutes, now, deriveCheckSeed(state.privateAccess!.seed, visit.id, visit.revision, "cross"), deps));
  const latest = refreshPrivateDoor(state, door.doorId);
  const active = state.walkSession?.privateDoor;
  if (active?.id !== visit.id || active.revision !== visit.revision) return true;
  visit = active;
  if (!latest || latest.locked || state.master.location !== visit.from || !mapCanApproachRoom(state, visit.location).can) {
    visit.knownLocked = latest?.locked === true;
    setFeedback(visit, events, now, latest?.locked ? "locked" : "idle", "门前的情况变了，没能进去。");
    return false;
  }
  const permitted = doorPermission(state, latest);
  const residents = occupantList(state, visit.location).filter(slot => latest.residents.includes(slot.charaNum));
  const occupied = residents.find(slot => privateOccupationBlocksVisit(state, slot.charaNum));
  if (occupied) {
    // A general invitation or a key is not a current invitation to interrupt
    // private time. The resident stops the visitor at the threshold.
    interruptPrivateOccupation(state, occupied.charaNum, "visitor");
    events.push(reply(now, occupied, "等一下，先让我收拾好。"), narr(now, "门刚推开，里面的人便请你稍后再来。"));
    const identified = !!occupied.state.CFLAG[CFLAG_ID.认识];
    rememberDoor(state, visit, occupied.charaNum, identified,
      `${identified ? state.master.callName ?? "主人公" : "有人"}推开了门，房主请对方稍后再来。`, "answer", identified);
    if (permitted) consumeDoorPermit(latest);
    state.walkSession = null;
    return true;
  }
  if (!permitted) {
    for (const owner of residents) {
      const player = state.master.callName ?? "主人公";
      rememberDoor(state, visit, owner.charaNum, !!owner.state.CFLAG[CFLAG_ID.认识],
        `${owner.state.CFLAG[CFLAG_ID.认识] ? player : "有人"}未经允许推开了房门。`, "uninvited");
    }
    const refusing = residents.find(slot => doorEntryWillingness(slot) === "none" || ["private", "work"].includes(doorActivity(state, slot, visit.location)));
    if (refusing) {
      events.push(reply(now, refusing, "请先出去，好吗？下次先敲门。"), narr(now, "门刚推开，就被里面的人拦了下来。"));
      grantDoorPermit(state, latest, refusing.charaNum, "denied");
      state.walkSession = null;
      return true;
    }
    if (residents[0]) events.push(reply(now, residents[0], "下次进来之前先和我说一声呀。"));
  }
  setSlotLocation(state.master, visit.location);
  if (permitted) consumeDoorPermit(latest);
  const companions = Object.values(state.charas).filter(slot => slot.location === visit.from && slot.state.CFLAG[CFLAG_ID.同行]);
  followCompanions(state, Math.max(0, state.time.tickValue - before), 1);
  const waiting = companions.filter(slot => slot.location !== visit.location).map(charaName);
  if (waiting.length) events.push(narr(now, `${waiting.join("、")}留在了门外。`));
  events.push(narr(now, `推门走进了${name(visit.location)}。`));
  state.walkSession = null;
  return true;
}

/** Settle only a displayed action against the live door. The session revision
 * is checked by the store; the rule layer also rejects unavailable actions. */
export function resolvePrivateDoor(state: GameState, action: PrivateDoorAction, now: () => number, deps?: DoorDeps): {
  events: ObservationEvent[]; done: boolean; doorSpeech?: DoorSpeech;
} {
  let visit = state.walkSession?.privateDoor;
  if (!visit) return { events: [], done: true };
  if (!state.privateAccess?.enabled || state.master.location !== visit.from || !needsPrivateDoor(state, visit.location)
    || !isRoomExit(visit.from, visit.location) || !mapCanApproachRoom(state, visit.location).can) {
    state.walkSession = null;
    return { events: [narr(now, "你已经不在可以操作这扇门的位置了。")], done: true };
  }
  if (!privateDoorView(state)?.options.some(option => option.id === action)) return { events: [], done: false };
  visit.revision++;
  delete visit.check;
  const events: ObservationEvent[] = [];
  if (action === "door-leave") {
    state.walkSession = null;
    return { events: [narr(now, "从门前退开了。")], done: true };
  }
  const startTick = state.time.tickValue;
  const hallPublic = isPublicActionLocation(state, visit.from);
  const hall = occupantList(state, visit.from).map(slot => ({ id: slot.charaNum, identified: !!slot.state.CFLAG[CFLAG_ID.认识] }));
  const heard = occupantList(state, visit.location).map(slot => slot.charaNum);
  const seed = deriveCheckSeed(state.privateAccess.seed, visit.id, visit.revision, action);
  const minutes = action === "door-force" ? 5 : action === "door-enter" ? 0 : 1;
  if (minutes) events.push(...spend(state, minutes, now, seed, deps));
  const door = refreshPrivateDoor(state, visit.location);
  const active = state.walkSession?.privateDoor;
  if (!door || state.master.location !== visit.from || active?.id !== visit.id || active.revision !== visit.revision) {
    state.walkSession = null;
    return { events, done: true };
  }
  visit = active;
  rememberHallWitnesses(state, visit, hall, action, startTick, hallPublic);
  let doorSpeech: DoorSpeech | undefined;
  if (action === "door-knock") {
    rememberKnock(state, visit, heard);
    events.push(narr(now, "轻轻敲了敲门。"));
    doorSpeech = maybeSpeakThroughDoor(state, visit, door, events, now);
  } else if (action === "door-identify") doorSpeech = answerIdentity(state, visit, door, events, now);
  else if (action === "door-ask-regular" || action === "door-ask-key") doorSpeech = askLater(state, visit, door, action === "door-ask-key", events, now);
  else if (action === "door-listen") listen(state, visit, door, events, now);
  else if (action === "door-unlock") {
    if (hasDoorKey(state, door)) {
      openPrivateLock(state, door, "unlocked");
      visit.knownLocked = false;
      setFeedback(visit, events, now, "opened", "钥匙在锁孔里转动，门锁打开了。");
    } else setFeedback(visit, events, now, "locked", "这把钥匙已经不能打开眼前的门。");
  } else if (action === "door-force") {
    if (!door.locked) {
      visit.knownLocked = false;
      setFeedback(visit, events, now, "opened", "门已经可以推开了。");
    } else {
      rememberKnock(state, visit, heard, true);
      const ability = state.master.state.ABL[ABL_ID.戦闘能力] ?? 0;
      const size = state.master.state.TALENT[TALENT_ID.体型] ?? 0;
      const lowEnergy = (state.master.state.BASE[BASE_ID.体力] ?? 0) < 100 ? -2 : 0;
      const situation = Math.max(-4, Math.min(4, size + lowEnergy));
      const result = getCheck(state, door, "force", `${door.version}:${ability}:${situation}:${visit.from}`, ability, situation, door.kind === "key" ? 18 : 14, true);
      visit.check = result;
      if (checkSucceeded(result)) {
        openPrivateLock(state, door, "forced");
        visit.knownLocked = false;
        setFeedback(visit, events, now, "opened", "门锁伴着一声响动松开了。要进去吗？");
      } else {
        visit.knownLocked = true;
        setFeedback(visit, events, now, "locked", "试了试，门仍然没有打开。");
      }
      // A loud actual disturbance may wake the resident using the ordinary
      // sleep lifecycle. Only perceived response is visible outside.
      for (const id of door.residents) {
        const slot = state.charas[id]!;
        if (slot.location !== door.doorId || !slot.state.CFLAG[CFLAG_ID.睡眠] || state.flagStore[FLAG_ID.時間停止]) continue;
        if ((slot.state.TCVAR[TCVAR_ID.睡眠深度] ?? 0) > 100) continue;
        const plan = planCharaAwake(state, id, false);
        if (plan) {
          applyCharaAwake(state, id, plan);
          rememberDoor(state, visit, id, false, "门上传来的响动惊醒了自己。", "woken");
          events.push(narr(now, "门后传来一阵响动。"));
        }
      }
    }
  } else if (action === "door-try" || action === "door-enter") {
    if (door.locked) {
      visit.knownLocked = true;
      setFeedback(visit, events, now, "locked", "转了转门把，锁着。");
    } else return { events, done: enterRoom(state, visit, door, now, events, deps) };
  }
  return { events, done: false, ...(doorSpeech ? { doorSpeech } : {}) };
}
