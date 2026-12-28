import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { cloneGameState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import type { CommandTimingHandle } from "../ai/command-perf.js";
import { createNarrativeDialogueLease } from "../ai/dialogue-state-lease.js";
import { attachHookChoice, prepareAcceptedHookPublication } from "../ai/hook-publication.js";
import { trackMemoryCommit } from "../ai/memory-archive.js";
import { ownsDialogueRequest, type DialogueHost, type DialogueRequest } from "./dialogue-request.js";
import { dialogueQueueMirrors } from "./dialogue-session.js";

/** An authored story reply may wait for local memory storage with AI off.
 * The command still costs its turn if storage fails or the reader closes. */
export function publishOfflineHook(host: DialogueHost, params: {
  request: DialogueRequest;
  base: GameState;
  projected: GameState;
  hook: { id: string; speakerId: number };
  transcript: readonly ObservationEvent[];
  timing: CommandTimingHandle | null;
  showPending(): void;
}): void {
  const { request, base, projected, hook, transcript, timing } = params;
  const lease = createNarrativeDialogueLease(base, hook.speakerId);
  const owns = ownsDialogueRequest(request);
  const owner = () => {
    const current = host.get();
    return lease.accepts(current.state) && owns(current.dialogueQueue[0]);
  };
  const rollbackHook = (current: GameState) => {
    const rollback = cloneGameState(projected);
    const original = base.narrativeHooks?.find(h => h.id === hook.id);
    rollback.narrativeHooks = rollback.narrativeHooks?.flatMap(h =>
      h.id !== hook.id ? [h] : original ? [structuredClone(original)] : []);
    return lease.merge(rollback, current);
  };
  const withoutReply = transcript.filter(e => e.kind !== "DIALOGUE_LINE");
  const release = () => {
    const live = host.get();
    if (!live.state || !owner()) return;
    unregister();
    const published = rollbackHook(live.state);
    if (!published) return;
    const queue = live.dialogueQueue.flatMap(session => !owns(session) ? [session]
      : withoutReply.length ? [{ ...session, transcript: withoutReply, aiRequestId: undefined }] : []);
    host.set({ state: published, ...dialogueQueueMirrors(queue), error: null });
    timing?.finish("authored");
  };
  const unregister = host.modeChange.register(request, release);
  params.showPending();
  void trackMemoryCommit((async () => {
    try {
      const candidate = await prepareAcceptedHookPublication(projected, hook.id, owner);
      const live = host.get();
      const published = candidate && live.state ? lease.merge(candidate, live.state) : null;
      if (!published || !owner()) {
        // A dismissed reader may still hold its original turn. Load/reset wins.
        if (live.state === base) {
          const settled = rollbackHook(live.state);
          if (settled) host.set({ state: settled });
        }
        return;
      }
      host.syncFacts(published, [hook.speakerId]);
      const queue = live.dialogueQueue.map(session => owns(session)
        ? { ...session, transcript: attachHookChoice(published, request.sessionId, hook.speakerId, transcript), aiRequestId: undefined }
        : session);
      host.set({ state: published, ...dialogueQueueMirrors(queue), error: null });
      timing?.finish("authored");
    } catch (error) {
      const live = host.get();
      if (!live.state || !owner()) return;
      const published = rollbackHook(live.state);
      if (!published) return;
      host.syncFacts(published, [hook.speakerId]);
      const queue = live.dialogueQueue.map(session => owns(session)
        ? { ...session, transcript: withoutReply, aiRequestId: undefined } : session);
      host.set({ state: published, ...dialogueQueueMirrors(queue), error: `剧情记忆保存失败：${String(error)}` });
      timing?.fail("ai");
    } finally {
      unregister();
      const { dialogueQueue } = host.get();
      if (dialogueQueue.some(owns)) host.set(dialogueQueueMirrors(dialogueQueue.filter(session => !owns(session))));
    }
  })());
}
