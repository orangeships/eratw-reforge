/** A character's own decision, distinct from a player-controlled date or a story reservation. */
import { cloneGameState, type GameState, type CharaSlot } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "../state/settlement.js";
import { recordAgentDailyActivity, recordAgentDailyLocationVisit } from "../agent/daily-ledger.js";
import { ROOM_CATALOG_BY_LOCATION } from "./room-catalog.js";
import { canEnterRoom } from "./map-can-move.js";
import { isRoomLocked } from "./room-lock.js";
import { setSlotLocation } from "./room-id-location.js";
import { interruptFreeAction } from "./free-action.js";
import { isEventManagedWork, workRuntimeEntryAt, beginOrRefreshWork } from "./work/work-system.js";
import { betweenTime } from "./work/visit.js";
import { acceptExperience, ACCEPTED_EXPERIENCE_SCHEMA_VERSION, type CommitmentExperiencePayload } from "../experience.js";
import { memoryContentId } from "../agent/memory-archive.js";
import { stageWorldMemory } from "../agent/world-memory.js";

export const shiftChoices = {
  keep: "照常上班", delay: "推迟上班", leave: "提前下班", break: "临时离岗后返工", skip: "放弃当天剩余班次",
};
export interface PersonalDecision {
  kind: "go" | "meet" | "visit" | "shift";
  destination?: string;
  visitId?: number;
  depart: number;
  start: number;
  end: number;
  work: keyof typeof shiftChoices;
  disclosed: boolean;
}
export interface PersonalPlan extends PersonalDecision {
  actor: number;
  id: string;
  status: "planned" | "away" | "waiting" | "met" | "staying";
  /** Presence of this receipt requires the player's explicit in-person reply. */
  acceptedAt?: number;
  createdAt?: number;
  waitInterrupted?: true;
  arrivedAt?: string;
  pausedEntry?: string;
}
export interface PersonalPlans {
  pending: Record<number, PersonalPlan>;
  recent: { actor: number; tick: number; id: string; text: string }[];
}

export type PersonalMeetingReply = "accept" | "decline" | "withdraw";

export function personalMeetingReplyText(reply: PersonalMeetingReply): string {
  return reply === "accept" ? "好，我会过去。" : reply === "decline" ? "这次就不去了。" : "抱歉，这次我去不了了。";
}

export function planClock(tick: number, now: number) {
  const day = Math.floor(tick / 1440) - Math.floor(now / 1440);
  const clock = [Math.floor(tick / 60) % 24, tick % 60].map(x => String(x).padStart(2, "0")).join(":");
  return (day === 0 ? "今天" : day === 1 ? "明天" : day === -1 ? "昨天" : day > 0 ? day + "天后" : -day + "天前") + clock;
}

export function describePlan(state: Readonly<GameState>, p: PersonalPlan) {
  const now = state.time.tickValue;
  const aim = p.kind === "visit" ? "去找" + state.charas[p.visitId!]?.callName
    : p.kind === "meet" ? "在" + p.destination + "等你" : p.kind === "go" ? "在" + p.destination + "停留" : "";
  const shift = p.work !== "keep" ? shiftChoices[p.work] : "";
  return [p.depart < p.start ? planClock(p.depart, now) + "离岗" : "",
    planClock(p.start, now) + " 至 " + planClock(p.end, now), aim, shift].filter(Boolean).join(" · ");
}

/** Historic receipts use the calendar at the original event, never a relative
 * "tomorrow" that changes when it is retrieved several days later. */
function meetingWindow(plan: PersonalPlan): string {
  const time = (tick: number) => `第${Math.floor(tick / 1440) + 1}日 ${String(Math.floor(tick / 60) % 24).padStart(2, "0")}:${String(tick % 60).padStart(2, "0")}`;
  return `${time(plan.start)} 至 ${time(plan.end)} · ${plan.destination}`;
}

/** The live schedule remains the authority. These are observations of a
 * disclosed invitation, an actual answer, or a settled outcome. */
function recordMeetingEvidence(state: GameState, plan: PersonalPlan, phase: "offered" | "declined" | "encountered" | CommitmentExperiencePayload["status"],
  summary: string, shared: boolean): void {
  if (!state.agentRuntime?.settings.masterEnabled || plan.kind !== "meet") return;
  const commitmentId = `meeting:${plan.actor}:${memoryContentId(plan.id)}`;
  const order = phase === "offered" ? "00" : phase === "made" ? "10" : "20";
  const id = `${commitmentId}:${order}:${phase}`;
  const isCommitment = phase === "made" || phase === "completed" || phase === "failed" || phase === "cancelled";
  const player = state.master.charaNum;
  const result = acceptExperience(state.acceptedExperiences ?? [], {
    id, schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION, factClass: "runtime-hard",
    kind: isCommitment ? "commitment-event" : "character-interaction",
    startTick: state.time.tickValue, endTick: state.time.tickValue,
    actorIds: phase === "offered" || !shared ? [plan.actor] : [player, plan.actor],
    participantIds: [player, plan.actor], locationIds: [shared ? state.master.location : state.charas[plan.actor]!.location],
    visibility: { participantIds: shared ? [player, plan.actor] : [plan.actor], witnessIds: [], public: false },
    sourceIds: [id], contextHash: commitmentId,
    payload: isCommitment ? { summary: summary.slice(0, 300), commitmentId, status: phase } : { summary: summary.slice(0, 300) },
  });
  if (result.accepted) {
    state.acceptedExperiences = result.experiences;
    stageWorldMemory(state, result.experience!);
  }
}

export function canReplyToPersonalMeeting(state: Readonly<GameState>, plan: PersonalPlan): boolean {
  const npc = state.charas[plan.actor];
  const current = state.personalPlans?.pending[plan.actor];
  return current?.id === plan.id && plan.kind === "meet" && plan.disclosed && plan.status !== "met"
    && state.time.tickValue < plan.end && !!npc && npc.location === state.master.location
    && !state.flagStore[FLAG_ID.時間停止] && !state.training && !state.sleepSession
    && !state.master.state.CFLAG[CFLAG_ID.睡眠] && !npc.state.CFLAG[CFLAG_ID.睡眠];
}

function validPlace(state: GameState, slot: CharaSlot, place?: string): place is string {
  return !!place && Object.hasOwn(ROOM_CATALOG_BY_LOCATION, place) && !isRoomLocked(state, place)
    && canEnterRoom(state, place, slot);
}

function validDecision(state: GameState, actor: number, d: PersonalDecision) {
  return actor > 0 && !!state.charas[actor] && actor !== state.master.charaNum
    && [d.depart, d.start, d.end].every(n => Number.isSafeInteger(n) && n >= 0)
    && d.depart <= d.start && d.start < d.end && d.end - d.depart <= 1440
    && d.start <= state.time.tickValue + 7 * 1440 && typeof d.disclosed === "boolean"
    && typeof d.work === "string" && Object.hasOwn(shiftChoices, d.work)
    && (d.kind === "shift" ? d.work !== "keep" && !d.destination && d.visitId === undefined
      : d.kind === "visit" ? Number.isSafeInteger(d.visitId) && d.visitId! > 0 && d.visitId !== actor
        && !!state.charas[d.visitId!] && !d.destination
      : (d.kind === "meet" || d.kind === "go") && d.visitId === undefined && !!d.destination
        && Object.hasOwn(ROOM_CATALOG_BY_LOCATION, d.destination));
}

function record(state: GameState, plan: PersonalPlan, text: string, participants: number[] = []) {
  const tick = state.time.tickValue;
  const recent = state.personalPlans!.recent;
  recent.push({ actor: plan.actor, id: plan.id, tick, text });
  if (recent.length > 96) recent.splice(0, recent.length - 96);
  recordAgentDailyActivity(state, plan.actor, { kind: "roam", startTick: tick, endTick: tick,
    location: plan.arrivedAt ?? state.charas[plan.actor]!.location, label: text,
    participants });
}

function locked(state: GameState, slot: CharaSlot) {
  const cf = slot.state.CFLAG;
  return state.flagStore[FLAG_ID.時間停止] || cf[CFLAG_ID.睡眠] || cf[CFLAG_ID.衰弱] || cf[CFLAG_ID.同行]
    || cf[CFLAG_ID.招待] || cf[CFLAG_ID.陪睡中] || cf[CFLAG_ID.诶嘿嘿] || slot.state.TCVAR[TCVAR_ID.泥酔]
    || isEventManagedWork(cf[CFLAG_ID.职种] ?? 0) || state.dateSession?.partner === slot.charaNum
    || state.worldEvents?.some(e => e.kind === "date-plan" && e.partner === slot.charaNum &&
      (e.phase === "waiting" || (e.phase === "scheduled" && e.scheduledStartTick !== undefined
        && state.time.tickValue >= (e.arrivalTick ?? e.scheduledStartTick - 30)
        && state.time.tickValue <= (e.waitUntilTick ?? e.scheduledStartTick + 60))))
    || state.narrativeEvents?.some(e => e.status === "active" && state.time.tickValue <= e.windowEndTick
      && e.participantIds.includes(slot.charaNum));
}

// A paused entry keeps its workload and help progress. Abandonment must not
// pass through finishWork, which would award a normal completion gift.
function changeShift(state: GameState, slot: CharaSlot, plan: PersonalPlan) {
  const now = state.time.tickValue % 1440;
  const current = workRuntimeEntryAt(state, slot.charaNum, now);
  // Only the ordinary shift at the chosen departure can be ended early.
  // A later shift, including tomorrow's, needs a separate explicit decision.
  if (plan.work === "keep" || plan.work === "leave" && plan.status !== "planned"
    || plan.work === "skip" && Math.floor(plan.depart / 1440) !== state.time.dayIndex) return !current;
  if (plan.work === "skip" && Math.floor(plan.depart / 1440) === state.time.dayIndex) {
    for (const e of state.workRuntime!.entries) {
      if (e.charaNum === slot.charaNum && !isEventManagedWork(e.jobType)
        && (e.startMin >= now || betweenTime(e.startMin, e.endMin, now))) e.status = "completed";
    }
  }
  if (!current || isEventManagedWork(current.jobType)) return !current;
  if (plan.work === "leave") current.status = "completed";
  if (current.status === "active") {
    current.status = "paused";
    plan.pausedEntry = current.entryKey;
  }
  const { CFLAG, BASE, TCVAR } = slot.state;
  if (CFLAG[CFLAG_ID.行动] === 5) {
    CFLAG[CFLAG_ID.行动] = CFLAG[CFLAG_ID.职场] = CFLAG[CFLAG_ID.职种] = 0;
    TCVAR[TCVAR_ID.工资] = TCVAR[TCVAR_ID.工作礼物] = TCVAR[TCVAR_ID.没法帮忙] = 0;
    TCVAR[TCVAR_ID.工作開始] = TCVAR[TCVAR_ID.工作結束] = -1;
    if (current.status === "completed") {
      BASE[BASE_ID.仕事量] = 0;
      TCVAR[TCVAR_ID.帮忙工作量_TARGET] = 0;
    }
  }
  return true;
}

function close(state: GameState, p: PersonalPlan, outcome: string, participants: number[] = []) {
  const entry = state.workRuntime?.entries.find(e => e.entryKey === p.pausedEntry && e.charaNum === p.actor);
  if (entry?.status === "paused" && !betweenTime(entry.startMin, entry.endMin, state.time.tickValue % 1440)) {
    entry.status = "completed";
    state.charas[p.actor]!.state.BASE[BASE_ID.仕事量] = 0;
  }
  record(state, p, outcome, participants);
  delete state.personalPlans!.pending[p.actor];
}

function completeMeeting(state: GameState, plan: PersonalPlan): void {
  plan.status = "met";
  const confirmed = plan.acceptedAt !== undefined;
  const text = "在" + plan.arrivedAt + (confirmed ? "和玩家如约见面。" : "见到了玩家。");
  record(state, plan, text, [state.master.charaNum]);
  recordMeetingEvidence(state, plan, confirmed ? "completed" : "encountered", text, true);
}

/** Called at exact clock boundaries, before ordinary work and roaming. */
export function personalDestination(state: GameState, slot: CharaSlot): string | undefined {
  const p = state.personalPlans?.pending[slot.charaNum];
  const now = state.time.tickValue;
  if (!p || now < p.depart) return;
  if (now >= p.end) {
    const missed = p.kind === "meet" && p.acceptedAt !== undefined && p.status === "waiting"
      && !p.waitInterrupted && slot.location === p.arrivedAt && !locked(state, slot)
      && validPlace(state, slot, p.arrivedAt);
    const outcome = p.status === "waiting"
      ? missed ? `在${p.destination}等到约定结束，玩家未赴约。`
        : p.waitInterrupted || slot.location !== p.arrivedAt || locked(state, slot)
          ? `约见时段结束，期间等待被打断，没有确认双方见面。`
          : `在${p.destination}等候到时段结束，没有碰到玩家。`
      : p.status === "planned" || p.status === "away" ? "未能按计划到场：" + describePlan(state, p)
      : "行程结束：" + describePlan(state, p);
    if (p.kind === "meet" && p.acceptedAt !== undefined && p.status !== "met") {
      recordMeetingEvidence(state, p, missed ? "failed" : "cancelled", outcome, false);
    }
    close(state, p, outcome);
    return;
  }
  if (p.status === "met" && state.master.location !== p.arrivedAt) {
    close(state, p, "与玩家见面后各自离开。");
    return;
  }
  if (locked(state, slot)) {
    if (p.status === "waiting") p.waitInterrupted = true;
    return;
  }
  const visit = p.visitId ? state.charas[p.visitId] : undefined;
  const dest = p.arrivedAt ?? (p.kind === "visit" ? visit?.location : p.destination);
  if (p.kind !== "shift" && (!validPlace(state, slot, dest) || (visit && !p.arrivedAt && visit.state.CFLAG[CFLAG_ID.睡眠]))) {
    if (p.status === "waiting") p.waitInterrupted = true;
    return;
  }
  if (!changeShift(state, slot, p)) {
    if (p.status === "waiting") p.waitInterrupted = true;
    return;
  }
  if (p.kind === "shift" && (p.work === "leave" || p.work === "skip")) {
    close(state, p, "已调整工作：" + shiftChoices[p.work]);
    return;
  }
  if (p.status === "planned" && p.work !== "keep") record(state, p, shiftChoices[p.work]);
  if (now < p.start) {
    p.status = "away";
    // NPC movement uses the ordinary room projection, not the player's
    // movement command. An early arrival still waits for the promised time.
    return dest ?? slot.location;
  }
  if (!p.arrivedAt) {
    p.arrivedAt = dest ?? slot.location;
    p.status = p.kind === "meet" ? "waiting" : "staying";
    record(state, p, p.kind === "visit" ? "到" + dest + "找" + visit?.callName
      : p.kind === "meet" ? "在" + dest + "等候玩家" : "在" + p.arrivedAt + "停留",
      p.kind === "visit" && visit && visit.location === dest ? [visit.charaNum] : []);
  }
  if (p.status === "waiting" && state.master.location === p.arrivedAt && !state.master.state.CFLAG[CFLAG_ID.睡眠]) {
    completeMeeting(state, p);
  } else if (p.status === "waiting" && slot.location !== p.arrivedAt && now > p.start) {
    p.waitInterrupted = true;
  }
  const free = state.freeActions?.[slot.charaNum];
  if (free) {
    interruptFreeAction(state, slot, free);
    delete state.freeActions![slot.charaNum];
  }
  return p.arrivedAt;
}

/** A player response is a local spoken action against one current invitation.
 * No model output, old menu, or physical absence can acknowledge it. */
export function respondToPersonalMeeting(state: GameState, actor: number, planId: string,
  reply: PersonalMeetingReply): GameState | undefined {
  const plan = state.personalPlans?.pending[actor];
  if (!plan || plan.id !== planId || !canReplyToPersonalMeeting(state, plan)
    || !["accept", "decline", "withdraw"].includes(reply)
    || (reply === "withdraw") !== (plan.acceptedAt !== undefined)) return;
  const next = cloneGameState(state);
  const pending = next.personalPlans!.pending[actor]!;
  if (reply === "accept") {
    pending.acceptedAt = next.time.tickValue;
    const text = "玩家当面确认约见：" + meetingWindow(pending);
    record(next, pending, text, [next.master.charaNum]);
    recordMeetingEvidence(next, pending, "made", text, true);
    if (pending.status === "waiting" && pending.arrivedAt === next.master.location && pending.start <= next.time.tickValue)
      completeMeeting(next, pending);
  } else {
    const text = reply === "withdraw" ? "玩家当面取消已确认的约见。" : "玩家当面婉拒了约见。";
    recordMeetingEvidence(next, pending, reply === "withdraw" ? "cancelled" : "declined", text, true);
    close(next, pending, text, [next.master.charaNum]);
  }
  return next;
}

export function applyPersonalDecision(state: GameState, actor: number, id: string,
  decision: PersonalDecision | "cancel", previousId?: string): GameState | undefined {
  const slot = state.charas[actor];
  const old = state.personalPlans?.pending[actor];
  if (!slot || slot.location !== state.master.location || old?.id !== previousId || !id || id.length > 256
    || state.flagStore[FLAG_ID.時間停止] || slot.state.CFLAG[CFLAG_ID.睡眠] || state.master.state.CFLAG[CFLAG_ID.睡眠]
    || old?.id === id || state.personalPlans?.recent.some(e => e.id === id)) return;
  if (decision === "cancel" ? !old : !validDecision(state, actor, decision)
    || decision.depart < state.time.tickValue || (decision.destination && !validPlace(state, slot, decision.destination))
    || (decision.kind === "visit" && decision.start === state.time.tickValue &&
      !validPlace(state, slot, state.charas[decision.visitId!]!.location))) return;
  const next = cloneGameState(state);
  const npc = next.charas[actor]!;
  next.personalPlans ??= { pending: {}, recent: [] };
  if (old) {
    if (old.kind === "meet" && old.acceptedAt !== undefined && old.status !== "met")
      recordMeetingEvidence(next, old, "cancelled", "角色更改或取消了原有约见安排。", false);
    close(next, old, (decision === "cancel" ? "已取消：" : "改约，原安排作废：") + describePlan(next, old));
    if (old.work !== "keep" && old.depart <= state.time.tickValue && !locked(next, npc)) {
      const job = workRuntimeEntryAt(next, actor, next.time.tickValue % 1440);
      if (job) {
        beginOrRefreshWork(next, npc, job, next.time.tickValue % 1440);
        setSlotLocation(npc, job.location);
      }
    }
  }
  if (decision !== "cancel") {
    const { kind, destination, visitId, depart, start, end, work, disclosed } = decision;
    const plan: PersonalPlan = { kind, destination, visitId, depart, start, end, work, disclosed, id, actor,
      status: "planned", createdAt: next.time.tickValue };
    next.personalPlans.pending[actor] = plan;
    record(next, plan, "安排：" + (plan.kind === "meet" ? meetingWindow(plan) : describePlan(next, plan)),
      plan.disclosed ? [next.master.charaNum] : []);
    if (plan.kind === "meet" && plan.disclosed)
      recordMeetingEvidence(next, plan, "offered", "角色告知玩家将等候见面：" + meetingWindow(plan), true);
    const dest = personalDestination(next, npc);
    if (dest && dest !== npc.location) {
      setSlotLocation(npc, dest);
      recordAgentDailyLocationVisit(next, actor, dest, next.time.tickValue);
    }
  }
  return next;
}

export function restorePersonalPlans(value: unknown, state: GameState, supportsMeetingReplies = true): PersonalPlans | undefined {
  if (!value || typeof value !== "object") return;
  const { pending, recent } = value as PersonalPlans;
  const result: PersonalPlans = { pending: {}, recent: [] };
  if (pending && typeof pending === "object") for (const p of Object.values(pending)) {
    if (!p || !Number.isSafeInteger(p.actor) || !validDecision(state, p.actor, p)
      || typeof p.id !== "string" || !p.id || p.id.length > 256
      || !["planned", "away", "waiting", "met", "staying"].includes(p.status)
      || (p.arrivedAt !== undefined && (typeof p.arrivedAt !== "string"
        || !Object.hasOwn(ROOM_CATALOG_BY_LOCATION, p.arrivedAt) || (p.destination && p.arrivedAt !== p.destination)))
      || (p.pausedEntry !== undefined && typeof p.pausedEntry !== "string")) continue;
    if (p.end <= state.time.tickValue || p.depart > state.time.tickValue && p.status !== "planned"
      || p.arrivedAt && (p.status === "planned" || p.status === "away")
      || (p.status === "met" || p.status === "waiting") && p.kind !== "meet") continue;
    const { actor, id, status, kind, destination, visitId, depart, start, end, work, disclosed, arrivedAt, pausedEntry } = p;
    const createdAt = supportsMeetingReplies && Number.isSafeInteger(p.createdAt) && p.createdAt! >= 0
      && p.createdAt! <= state.time.tickValue && p.createdAt! <= depart ? p.createdAt : undefined;
    const acceptedAt = supportsMeetingReplies && kind === "meet" && disclosed && Number.isSafeInteger(p.acceptedAt)
      && p.acceptedAt! >= (createdAt ?? 0) && p.acceptedAt! <= state.time.tickValue && p.acceptedAt! < end
      ? p.acceptedAt : undefined;
    result.pending[actor] = { actor, id, status, kind, destination, visitId, depart, start, end, work, disclosed, arrivedAt, pausedEntry,
      ...(createdAt !== undefined ? { createdAt } : {}), ...(acceptedAt !== undefined ? { acceptedAt } : {}),
      ...(supportsMeetingReplies && kind === "meet" && p.waitInterrupted === true ? { waitInterrupted: true } : {}) };
  }
  if (Array.isArray(recent)) result.recent = recent.filter(e => e && Number.isSafeInteger(e.actor) && state.charas[e.actor]
    && Number.isSafeInteger(e.tick) && e.tick >= 0 && e.tick <= state.time.tickValue && typeof e.id === "string" && e.id.length <= 256
    && typeof e.text === "string" && e.text.length <= 300).slice(-96).map(({ actor, id, tick, text }) => ({
      actor, id, tick, text: supportsMeetingReplies ? text : text
        .replace("等到约定结束，玩家没有赴约。", "等候到时段结束，没有碰到玩家。")
        .replace("等待玩家赴约", "等候玩家")
        .replace("和玩家如约见面。", "见到了玩家。"),
    }));
  return result;
}
