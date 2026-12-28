import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { cloneGameState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { everydayAvailable, publishEverydayScene } from "../ai/everyday-scene.js";
import { cancelRealtimeAiKojo, generateRealtimeAiKojo } from "../ai/kojo-runtime.js";
import type { AiGeneratedLine, PreparedAiKojoRequest } from "../ai/types.js";
import { commitPlayerEffects, dialogueWithReplies, replacedAuthorKeys } from "./ai-dialogue-output.js";
import { ownsDialogueRequest, type DialogueHost } from "./dialogue-request.js";
import { dialogueQueueMirrors, replaceActiveDialogueSession } from "./dialogue-session.js";

/** Both ordinary and just-answered author lines are already settled. A
 * delayed or cancelled follow-through may only append to its original reader. */
export function startEverydayFollowThrough(host: DialogueHost, pending: PreparedAiKojoRequest, settled: GameState, onFinalized?: () => void) {
  const { master: { location }, time: { tickValue } } = settled;
  const finish = (lines: AiGeneratedLine[]) => {
    const live = host.get();
    const index = live.dialogueQueue.findIndex(ownsDialogueRequest(pending));
    if (index === -1) return;
    const queue = [...live.dialogueQueue], session = queue[index]!;
    const show = index === 0 && lines.length && live.state && live.state.time.tickValue === tickValue
      && live.state.master.location === location && everydayAvailable(live.state, pending.target);
    queue[index] = { ...session, aiRequestId: undefined, pendingAfterScene: undefined,
      ...(show ? { everyday: pending.everydayPlan?.background ? undefined : "scene" as const,
        transcript: [...session.transcript, ...dialogueWithReplies(lines, pending.target)] } : {}) };
    host.set(dialogueQueueMirrors(queue));
    if (show) publishEverydayScene(pending, lines);
    if (index === 0) onFinalized?.();
  };
  void generateRealtimeAiKojo(pending).then(finish, () => finish([]));
}

/** Finish an interactive command route through the same owner-bound L1
 * presentation path as a non-interactive command. The deterministic command
 * was already settled before the authored kojo paused; only kojo effects and
 * presentation are committed here. */
export function startResolvedCommandChoiceAi(
  host: DialogueHost,
  prepared: PreparedAiKojoRequest,
  settledState: GameState,
  authoredEvents: readonly ObservationEvent[],
): boolean {
  const ui = host.get();
  const active = ui.dialogueQueue[0];
  if (!active || active.owner !== "command") return false;
  const bound = { ...prepared, sessionId: active.id };
  if (bound.everyday === "after") {
    // The player has already read and answered this authored exchange. Show
    // its actual conclusion at once, even in full-AI mode. Never replay the
    // command, hide the original lines or defer the choice's effects.
    const queue = replaceActiveDialogueSession(ui.dialogueQueue, authoredEvents, null);
    queue[0] = { ...queue[0]!, aiCharaNum: bound.target, aiRequestId: bound.requestId, pendingAfterScene: true };
    host.set({ state: settledState, ...dialogueQueueMirrors(queue), error: null });
    startEverydayFollowThrough(host, bound, settledState);
    return true;
  }
  const retainedEvents = bound.presentationMode === "replace-authored"
    ? authoredEvents.filter((event) => event.kind !== "DIALOGUE_LINE")
    : [...authoredEvents];
  const pendingQueue = replaceActiveDialogueSession(ui.dialogueQueue, [], null).map((session, index) =>
    index === 0
      ? { ...session, gmScene: !!bound.completion.gm, aiRequestId: bound.requestId, aiCharaNum: bound.target }
      : session);
  // The command has already settled. A settings switch can only restore
  // this reader, never publish a second settlement or replace a later reader.
  const owns = ownsDialogueRequest(bound);
  const restore = () => {
    const { dialogueQueue } = host.get();
    if (!dialogueQueue.some(owns)) return;
    const queue = dialogueQueue.map(session => owns(session)
      ? { ...session, transcript: [...authoredEvents], aiRequestId: undefined }
      : session);
    host.set(dialogueQueueMirrors(queue));
  };
  const release = () => {
    unregister();
    restore();
    cancelRealtimeAiKojo(bound.requestId);
  };
  const unregister = host.modeChange.register(bound, release);
  host.set({ state: settledState, ...dialogueQueueMirrors(pendingQueue), error: null });

  const replaceLines = (lines: readonly AiGeneratedLine[], pending: boolean): void => {
    const live = host.get();
    const index = live.dialogueQueue.findIndex(owns);
    if (index === -1) return;
    if (live.state !== settledState) {
      release();
      return;
    }
    const transcript: ObservationEvent[] = [
      ...dialogueWithReplies(lines, bound.target),
      ...(!pending ? retainedEvents : []),
    ];
    const next = !pending && bound.playerEffects?.staged ? cloneGameState(settledState) : undefined;
    const receipts = next ? commitPlayerEffects(bound, next) : [];
    transcript.push(...receipts);
    const queue = live.dialogueQueue.map((session, sessionIndex) =>
      sessionIndex === index
        ? { ...session, transcript, aiRequestId: pending ? bound.requestId : undefined }
        : session);
    const replaced = pending ? [] : replacedAuthorKeys(bound, lines, authoredEvents);
    host.set({
      ...dialogueQueueMirrors(queue),
      ...(next && receipts.length ? { state: next } : {}),
      ...(replaced.length ? { replacedAuthorLineKeys: [...live.replacedAuthorLineKeys, ...replaced].slice(-80) } : {}),
    });
  };

  void generateRealtimeAiKojo(bound, (lines) => replaceLines(lines, true))
    .then(lines => replaceLines(lines, false))
    .catch(restore)
    .finally(unregister);
  return true;
}

/** These readers accompany a command but never control its settlement.
 * A counter restores authored lines on failure. EVENT 27 leaves the
 * deterministic invitation card intact and only drops the failed reader. */
export function streamCommandReaction(host: DialogueHost, prepared: PreparedAiKojoRequest, reaction:
  | { kind: "invitation" }
  | { kind: "counter"; prefix: readonly ObservationEvent[]; original: readonly ObservationEvent[]; replaced: readonly string[] },
): void {
  const owns = ownsDialogueRequest(prepared);
  const render = (lines: readonly AiGeneratedLine[], pending: boolean) => {
    const { dialogueQueue } = host.get();
    const index = dialogueQueue.findIndex(owns);
    if (index < 0) return;
    const transcript: ObservationEvent[] = reaction.kind === "counter"
      ? [...reaction.prefix, ...dialogueWithReplies(lines, prepared.target)]
      : lines.map(line => ({
          kind: "DIALOGUE_LINE" as const,
          timestamp: Date.now(),
          charaNum: prepared.target,
          text: line.text,
          form: line.form,
          origin: "ai" as const,
          ...(line.performance && { performance: line.performance }),
          ...(line.aiChoice ? { aiChoice: line.aiChoice } : {}),
        }));
    const queue = [...dialogueQueue];
    queue[index] = { ...queue[index]!, transcript, aiRequestId: pending ? prepared.requestId : undefined };
    host.set(dialogueQueueMirrors(queue));
  };
  void generateRealtimeAiKojo(prepared, lines => render(lines, true))
    .then(lines => render(lines, false))
    .catch(() => {
      const ui = host.get();
      const index = ui.dialogueQueue.findIndex(owns);
      if (index < 0) return;
      if (reaction.kind === "invitation") {
        host.set(dialogueQueueMirrors(ui.dialogueQueue.filter(session => !owns(session))));
        return;
      }
      const queue = [...ui.dialogueQueue];
      queue[index] = { ...queue[index]!, transcript: [...reaction.original], aiRequestId: undefined };
      const replaced = new Set(reaction.replaced);
      host.set({
        ...dialogueQueueMirrors(queue),
        replacedAuthorLineKeys: ui.replacedAuthorLineKeys.filter(key => !replaced.has(key)),
      });
    });
}
