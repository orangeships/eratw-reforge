import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";

/** Only for the reader and command prompt. Saves always use the complete turn. */
export interface CommandScene {
  location: string;
  positions: Record<number, string>;
  logStart: number;
  logEnd: number;
  tick: number;
}

export function sceneDuringCommand(state: GameState, scene?: CommandScene): GameState {
  if (!scene || state.master.location !== scene.location || state.time.tickValue !== scene.tick) return state;
  const charas = { ...state.charas };
  for (const [key, location] of Object.entries(scene.positions)) {
    const id = Number(key);
    const slot = charas[id];
    if (slot) charas[id] = { ...slot, location };
  }
  return {
    ...state, charas,
    eventLog: [...state.eventLog.slice(0, scene.logStart), ...state.eventLog.slice(scene.logEnd)],
  };
}

export type DialogueSessionOwner =
  | "command"
  | "arrival"
  | "encounter"
  | "event"
  | "sp-event"
  | "mark"
  | "state"
  | "story"
  | "diary";

export interface DialogueChoiceSession {
  kojoTimeMs?: number;
  commandReplay?: import("../../../modernization/runtime/command/types.js").CommandKojoChoiceSession["replay"];
  kind: "encounter" | "command" | "dayevent" | "event" | "story" | "diary" | "date-confession";
  charaNum: number;
  commandNo?: number;
  subid?: number;
  arm?: number;
  page?: number;
  args?: number[];
  seed: number;
  /** Transient KOJO input, never restored over the live state or serialized to a save. */
  eventReplay?: { state: GameState; seed?: number; mode?: string };
  /** Previous pages of this reader only. Restored after an authored choice. */
  diaryHistory?: readonly ObservationEvent[];
  choices: number[];
  options: { label: string; disabled?: boolean }[];
  /** A non-replayable VM continuation token for the command owner only. */
  continuationId?: string;
  continuationValues?: (number | string)[];
  continuationInputMode?: "number" | "string";
  /** StoryProgram V1 uses stable option IDs rather than kojo numeric arms. */
  storyProgramId?: string;
  storyBeatId?: string;
  storyQuestion?: string;
  storyChoiceIds?: string[];
  /** Number of non-replayed prefix events retained before the KOJO transcript. */
  transcriptStart: number;
  /** Remaining first-meeting candidates after an interactive encounter pause. */
  encounterContinuation?: {
    kind: "arrived" | "woke";
    location: string;
    candidateCharaNums: number[];
  };
}

export interface DialogueSession {
  /** One player action, one continuous GM scene. Never opens a composer. */
  gmScene?: boolean;
  /** Live everyday exchange. Excludes scripted menus, log playback and counter events. */
  everyday?: "chat" | "scene";
  /** Optional follow-through is loading behind intact authored text. */
  pendingAfterScene?: boolean;
  /** Runtime-confirmed observation, consumed by the next in-scene action. */
  priorObservation?: string;
  /** Adopted action rows may precede the next round of this same story. */
  tableAdopted?: true;
  /** One shot, already resolved. Never dispatches another command. */
  netReplay?: import("../../../modernization/runtime/state/bug-catching.js").NpcNetReplay;
  /** Command initiated by aiCharaNum. A joint invitation belongs to this reader session. */
  npcCommandNo?: number;
  npcJointCommand?: import("../../../modernization/runtime/ai-state/continuation.js").NpcJointCommand;
  /** Restore the selected opponent when returning from a full-screen command. */
  returnTarget?: number;
  commandScene?: CommandScene;
  /** The speaker's own follow-up to the current command, before scheduled movement. */
  commandReaction?: boolean;
  id: string;
  owner: DialogueSessionOwner;
  /** Game day that owns this transient UI session; absent means legacy data. */
  dayIndex?: number;
  priority: number;
  interruptible: boolean;
  transcript: ObservationEvent[];
  choice: DialogueChoiceSession | null;
  /** Pending realtime AI request owned by this exact command session. */
  aiRequestId?: string;
  aiCharaNum?: number;
  /** This session's AI request defers a deterministic command settlement
   * (AI-first presentation): the world must not write state until it
   * settles. Free AI chat streams rebase on the live state and set no flag. */
  aiSettlesCommand?: boolean;
  /** Bound on final publication, never taken from model-supplied revisions. */
  storyChoiceGrant?: import("../../../modernization/runtime/story/interaction-progress.js").StoryInteractionGrantV1;
}

/** Only these sessions can publish and consume an AI reply menu. */
export function ownsReplyMenu(session: DialogueSession | null | undefined): session is DialogueSession & { aiCharaNum: number } {
  return !!session?.aiCharaNum && session.choice === null &&
    (session.owner === "command" || (session.owner === "event" && session.commandReaction === true));
}

export const DIALOGUE_SESSION_PRIORITY: Readonly<Record<DialogueSessionOwner, number>> = {
  command: 100,
  event: 90,
  "sp-event": 85,
  encounter: 80,
  mark: 70,
  state: 70,
  story: 95,
  arrival: 60,
  diary: 50,
};

/**
 * Keep the active non-interruptible session in place. Waiting sessions are
 * ordered by priority and remain FIFO when their priorities match.
 */
export function enqueueDialogueSession(
  queue: readonly DialogueSession[],
  session: DialogueSession,
): DialogueSession[] {
  if (queue.length === 0) return [session];
  const active = queue[0]!;
  if (active.interruptible && session.priority > active.priority) {
    return [session, ...queue];
  }

  const waiting = queue.slice(1);
  const insertAt = waiting.findIndex((candidate) => candidate.priority < session.priority);
  if (insertAt === -1) return [active, ...waiting, session];
  return [
    active,
    ...waiting.slice(0, insertAt),
    session,
    ...waiting.slice(insertAt),
  ];
}

export function replaceActiveDialogueSession(
  queue: readonly DialogueSession[],
  transcript: readonly ObservationEvent[],
  choice: DialogueChoiceSession | null,
): DialogueSession[] {
  if (queue.length === 0) return [];
  return [
    {
      ...queue[0]!,
      transcript: [...transcript],
      choice,
    },
    ...queue.slice(1),
  ];
}

export function advanceDialogueSession(
  queue: readonly DialogueSession[],
): DialogueSession[] {
  return queue.slice(1);
}

let dialogueSessionSerial = 0;

export function nextDialogueSessionId(owner: DialogueSessionOwner): string {
  dialogueSessionSerial += 1;
  return `${owner}:${dialogueSessionSerial}`;
}

export interface DialogueUiSnapshot {
  dialogueQueue: readonly DialogueSession[];
  state?: Pick<GameState, "time"> | null;
}

export interface DialogueEnqueueRequest {
  gmScene?: boolean;
  everyday?: DialogueSession["everyday"];
  netReplay?: DialogueSession["netReplay"];
  npcCommandNo?: DialogueSession["npcCommandNo"];
  npcJointCommand?: DialogueSession["npcJointCommand"];
  returnTarget?: number;
  commandScene?: DialogueSession["commandScene"];
  commandReaction?: boolean;
  id?: string;
  owner: DialogueSessionOwner;
  transcript: readonly ObservationEvent[] | null;
  choice?: DialogueChoiceSession | null;
  aiRequestId?: string;
  aiCharaNum?: number;
  /** Mirror of `DialogueSession.aiSettlesCommand` — see dialogue-session.ts. */
  aiSettlesCommand?: boolean;
  pendingAfterScene?: boolean;
  dayIndex?: number;
}

export function dialogueQueueMirrors(queue: readonly DialogueSession[]) {
  const active = queue[0] ?? null;
  return {
    dialogueQueue: [...queue],
    pendingArrivalEvents: active ? [...active.transcript] : null,
    pendingKojoChoice: active?.choice ?? null,
  };
}

export function enqueueDialogueRequests(
  ui: DialogueUiSnapshot,
  requests: readonly DialogueEnqueueRequest[],
  cancelStale: (sessions: readonly DialogueSession[]) => void,
  explicitDayIndex?: number,
) {
  const dayIndex = explicitDayIndex ?? ui.state?.time.dayIndex;
  const stale = dayIndex === undefined
    ? []
    : ui.dialogueQueue.filter((session) =>
        session.dayIndex !== undefined && session.dayIndex !== dayIndex);
  if (stale.length > 0) cancelStale(stale);
  let queue = ui.dialogueQueue.filter((session) => !stale.includes(session));
  for (const request of requests) {
    const choice = request.choice ?? null;
    if (
      (!request.transcript || request.transcript.length === 0) &&
      choice === null &&
      request.aiRequestId === undefined
    ) {
      continue;
    }
    const session: DialogueSession = {
      id: request.id ?? nextDialogueSessionId(request.owner),
      ...(request.everyday && { everyday: request.everyday }),
      ...(request.gmScene && { gmScene: true }),
      ...(request.npcCommandNo ? { npcCommandNo: request.npcCommandNo } : {}),
      ...(request.npcJointCommand ? { npcJointCommand: request.npcJointCommand } : {}),
      ...(request.netReplay ? { netReplay: request.netReplay } : {}),
      owner: request.owner,
      ...(request.commandScene ? { commandScene: request.commandScene } : {}),
      ...(request.commandReaction ? { commandReaction: true } : {}),
      ...(request.returnTarget ? { returnTarget: request.returnTarget } : {}),
      priority: DIALOGUE_SESSION_PRIORITY[request.owner],
      interruptible: false,
      transcript: request.transcript ? [...request.transcript] : [],
      choice,
      ...(request.dayIndex ?? dayIndex) !== undefined
        ? { dayIndex: request.dayIndex ?? dayIndex }
        : {},
      ...(request.aiRequestId ? { aiRequestId: request.aiRequestId } : {}),
      ...(request.aiCharaNum !== undefined ? { aiCharaNum: request.aiCharaNum } : {}),
      ...(request.aiSettlesCommand ? { aiSettlesCommand: true } : {}),
      ...(request.pendingAfterScene ? { pendingAfterScene: true } : {}),
    };
    queue = enqueueDialogueSession(queue, session);
  }
  return queue.length === ui.dialogueQueue.length &&
    queue.every((session, index) => session === ui.dialogueQueue[index])
    ? {}
    : dialogueQueueMirrors(queue);
}

export function replaceActiveDialoguePatch(
  ui: DialogueUiSnapshot,
  transcript: readonly ObservationEvent[],
  choice: DialogueChoiceSession | null,
) {
  return dialogueQueueMirrors(
    replaceActiveDialogueSession(ui.dialogueQueue, transcript, choice),
  );
}

export function advanceDialoguePatch(ui: DialogueUiSnapshot) {
  return dialogueQueueMirrors(advanceDialogueSession(ui.dialogueQueue));
}

function sameReplayEvent(left: ObservationEvent, right: ObservationEvent): boolean {
  if (left.kind !== right.kind) return false;
  if ("text" in left || "text" in right) {
    if (!("text" in left) || !("text" in right) || left.text !== right.text) return false;
  }
  if (left.kind === "DIALOGUE_LINE" && right.kind === "DIALOGUE_LINE") {
    return left.charaNum === right.charaNum && left.form === right.form;
  }
  return true;
}

/**
 * Interactive KOJO resolution replays from the start with the same seed.
 * Replace the prior replay segment when the new result includes that prefix,
 * even when an owner adapter prepends a wrapper event (for example, encounter
 * replay regenerating arrival narration that is already outside the popup).
 * Suffix-only adapters remain supported by appending their delta.
 */
export function mergeReplayedTranscript(
  current: readonly ObservationEvent[],
  transcriptStart: number,
  replay: readonly ObservationEvent[],
): ObservationEvent[] {
  const start = Math.max(0, Math.min(transcriptStart, current.length));
  const prefix = current.slice(0, start);
  const previousReplay = current.slice(start);
  let bestReplayStart = -1;
  let bestCommonPrefix = 0;
  for (let replayStart = 0; replayStart < replay.length; replayStart += 1) {
    let commonPrefix = 0;
    while (
      commonPrefix < previousReplay.length &&
      replayStart + commonPrefix < replay.length &&
      sameReplayEvent(previousReplay[commonPrefix]!, replay[replayStart + commonPrefix]!)
    ) {
      commonPrefix += 1;
    }
    if (commonPrefix > bestCommonPrefix) {
      bestReplayStart = replayStart;
      bestCommonPrefix = commonPrefix;
    }
  }

  const nextReplay = bestCommonPrefix > 0
    ? replay.slice(bestReplayStart)
    : [...previousReplay, ...replay];
  return [...prefix, ...nextReplay];
}
