import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { cloneGameState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { CFLAG_ID, FLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { prepareDialogueActionInput } from "../../../modernization/runtime/ai-state/dialogue-action.js";
import { settleDialogueAction } from "../../../modernization/runtime/ai-state/dialogue-action-settlement.js";
import { deferUnprocessedProgramHook } from "../../../modernization/runtime/story/dialogue-hook.js";
import { recordStoryInteraction } from "../../../modernization/runtime/story/interaction-progress.js";
import { memoryPublicationContext, trackMemoryCommit } from "../ai/memory-archive.js";
import { prepareHookPublication, hookReplyChoice } from "../ai/hook-publication.js";
import { bindStoryChoice } from "../ai/story-choice.js";
import { createNarrativeDialogueLease } from "../ai/dialogue-state-lease.js";
import { cancelRealtimeAiKojo, generateRealtimeAiKojo, judgeRealtimeDialogueAction, cancelDialogueActionJudge } from "../ai/kojo-runtime.js";
import { currentAiCharacterProfile, currentAiSettings, useAiStore } from "../ai/store.js";
import type { AiGeneratedLine, PreparedAiKojoRequest } from "../ai/types.js";
import { continuationEnabled } from "../ai/continuation.js";
import { commandLabel } from "../ai/context.js";
import { publishEverydayScene } from "../ai/everyday-scene.js";
import { commitPlayerEffects, dialogueWithReplies, replacedAuthorKeys, spokenForDecision } from "./ai-dialogue-output.js";
import { ownsDialogueRequest, type DialogueHost } from "./dialogue-request.js";
import { dialogueQueueMirrors, type DialogueSession, type DialogueEnqueueRequest } from "./dialogue-session.js";

/**
 * AI-first settlement deferral for one command. `base` is the pre-command
 * authoritative state the streaming request's owner checks against; the
 * deterministic `projected` result publishes only when the world has not
 * moved on (`get().state === base`), together with the final AI transcript.
 * Idempotent: whichever of publish/failure path reaches it first wins.
 */
interface CommandPublication {
  /** A null reader drops an empty fallback. All unrelated readers remain live. */
  reader: Pick<DialogueSession, "transcript" | "everyday" | "storyChoiceGrant"> | null;
  replacedKeys?: readonly string[];
}

interface DeferredSettlement {
  readonly state: GameState;
  replaceState(state: GameState): void;
  publish(presentation?: CommandPublication): void;
}

function createDeferredSettlement(host: DialogueHost, base: GameState, projected: GameState, prepared: PreparedAiKojoRequest): DeferredSettlement {
  let settlementCommitted = false;
  const owns = ownsDialogueRequest(prepared);
  const lease = prepared.hookGrant ? createNarrativeDialogueLease(base, prepared.target) : null;
  return {
    get state() { return projected; },
    replaceState(state) { if (!settlementCommitted) projected = state; },
    publish(presentation?: CommandPublication): void {
      if (settlementCommitted) return;
      settlementCommitted = true;
      // A load/reset replaces the state object and cancels AI. Never let an
      // obsolete request overwrite that newer authoritative state.
      const live = host.get();
      const index = live.dialogueQueue.findIndex(owns);
      if (index < 0 && live.dialogueQueue.some(session => session.id === prepared.sessionId)) return;
      const rebased = lease && live.state && (live.state === base || index >= 0)
        ? lease.merge(projected, live.state) : null;
      if ((!lease && live.state === base) || rebased) {
        const replacedKeys = presentation?.replacedKeys ?? [];
        const result = {
          state: rebased ?? projected,
          error: null,
          ...(replacedKeys.length > 0
            ? { replacedAuthorLineKeys: [...live.replacedAuthorLineKeys, ...replacedKeys].slice(-80) }
            : {}),
        };
        // A settings subscriber can run synchronously on the first completed
        // reader. It must already see the settled state when the request clears.
        if (presentation && index >= 0) {
          const queue = [...live.dialogueQueue];
          if (presentation.reader) queue[index] = { ...queue[index]!, ...presentation.reader, aiRequestId: undefined };
          else queue.splice(index, 1);
          host.set({ ...result, ...dialogueQueueMirrors(queue) });
        } else {
          host.set(result);
        }
        host.onSettled();
      } else if (index >= 0) {
        // The world or the hook changed while waiting. Leave that state and
        // its other readers untouched, and clear only this stale request.
        host.set(dialogueQueueMirrors(live.dialogueQueue.filter(session => !owns(session))));
      }
    },
  };
}

/**
 * Stream one realtime AI kojo into its owner-bound dialogue session —
 * the shared presentation contract of the command AI path: parseable
 * partial lines publish immediately, the final validated lines publish
 * atomically with the deferred deterministic settlement, and a failure
 * restores the authored fallback transcript (or removes an empty session)
 * and still settles. `baseState` must be the state identity the prepared
 * request was built against.
 */
export function streamAiIntoSession(host: DialogueHost, params: {
  prepared: PreparedAiKojoRequest;
  baseState: GameState;
  /** Authored transcript restored when the final strict validation fails. */
  fallbackTranscript: readonly ObservationEvent[];
  /** Deterministic events appended under the final AI lines. */
  settlementEvents: readonly ObservationEvent[];
  projected: GameState;
  showPending(): void;
  onFinalized?: () => void;
  onFailed?: () => void;
}): void {
  const { prepared, baseState, fallbackTranscript, settlementEvents } = params;
  const settlement = createDeferredSettlement(host, baseState, params.projected, prepared);
  const owns = ownsDialogueRequest(prepared);
  let released = false;
  const detached = () => {
    if (released) return true;
    if (host.get().dialogueQueue.some(owns)) return false;
    // A dismissed reader cannot grant actions or hide authored events. Load
    // and reset also detach it, but the state check rejects those commits.
    settlement.publish();
    return true;
  };
  let hookResult: unknown;
  let storyProgress: unknown;
  let storyChoiceGrant: DialogueSession["storyChoiceGrant"];
  const lease = prepared.hookGrant ? createNarrativeDialogueLease(baseState, prepared.target) : null;
  const hookContext = prepared.hookGrant ? memoryPublicationContext(baseState, prepared.target) : null;
  const ownsHookRequest = () => {
    const current = host.get();
    return lease?.accepts(current.state) === true && memoryPublicationContext(current.state!, prepared.target) === hookContext
      && currentAiSettings().enabled && currentAiCharacterProfile(prepared.target).enabled
      && owns(current.dialogueQueue[0]);
  };
  const successfulPresentationEvents = prepared.presentationMode === "replace-authored"
    ? settlementEvents.filter((event) => event.kind !== "DIALOGUE_LINE")
    : settlementEvents;
  const publishFallback = (transcript: readonly ObservationEvent[], keepEmpty = false) => {
    settlement.publish({ reader: transcript.length || keepEmpty ? { transcript: [...transcript] } : null });
  };
  const replaceStreamingAiLines = (
    lines: ReadonlyArray<AiGeneratedLine>,
    pending: boolean,
  ): void => {
    const ui = host.get();
    if (released) return;
    if (ui.state !== baseState && !lease?.accepts(ui.state)) {
      cancelRealtimeAiKojo(prepared.requestId);
      if (!pending) settlement.publish();
      return;
    }
    const index = ui.dialogueQueue.findIndex(owns);
    if (index === -1) {
      console.warn("[AI-KOJO] reply dropped: session gone from queue", {
        wantId: prepared.sessionId,
        queue: host.get().dialogueQueue.map((s) => ({ id: s.id, owner: s.owner, aiRequestId: s.aiRequestId })),
      });
      return; // Session was closed; never attach late text elsewhere.
    }
    const generated = dialogueWithReplies(lines, prepared.target);
    const transcript: ObservationEvent[] = [...generated, ...(pending ? [] : successfulPresentationEvents)];
    if (!pending) transcript.push(...commitPlayerEffects(prepared, settlement.state));
    if (pending) {
      const queue = [...ui.dialogueQueue];
      queue[index] = { ...queue[index]!, transcript, everyday: undefined, storyChoiceGrant: undefined };
      host.set(dialogueQueueMirrors(queue));
      return;
    }
    settlement.publish({
      reader: {
        transcript,
        everyday: !storyChoiceGrant && lines.at(-1)?.aiChoice
          ? prepared.everydayPlan && !prepared.everydayPlan.background ? "scene"
            : prepared.completion.sceneCommand ? "chat" : undefined
          : undefined,
        storyChoiceGrant,
      },
      replacedKeys: replacedAuthorKeys(prepared, lines, settlementEvents),
    });
    if (!storyChoiceGrant) publishEverydayScene(prepared, lines);
  };
  const release = () => {
    const current = host.get();
    if (released || !current.dialogueQueue.some(owns)) return;
    released = true;
    unregister();
    // Only publish what the command had already earned in its original mode.
    // Do not accept an unfinished reply, action, story signal or choice.
    publishFallback(settlementEvents);
    cancelDialogueActionJudge(prepared.requestId);
    cancelRealtimeAiKojo(prepared.requestId);
    params.onFailed?.();
  };
  // Register before exposing the pending reader to synchronous settings subscribers.
  const unregister = host.modeChange.register(prepared, release);
  params.showPending();
  if (released) return;
  // The dialogue session receives parseable partial lines immediately. The
  // owner-bound session remains pending until strict final validation and
  // deterministic settlement complete.
  void generateRealtimeAiKojo(
    prepared,
    (partialLines) => replaceStreamingAiLines(partialLines, true),
    undefined,
    undefined,
    (result) => { hookResult = result; },
    (result) => { storyProgress = result; },
  )
    .then(async (lines) => {
      if (detached()) return;
      let finalLines = lines;
      const ownsRequest = () => {
        const current = host.get();
        return current.state === baseState && current.dialogueQueue.some(owns);
      };
      const actionsEnabled = () => currentAiSettings().enabled && currentAiSettings().dialogueActionsEnabled === true
        && currentAiCharacterProfile(prepared.target).enabled;
      const input = prepared.sessionId.startsWith("command:")
        && !prepared.hookGrant
        && (!prepared.feature || prepared.feature === "command-kojo")
        && !lines.some(line => line.aiChoice) && !continuationEnabled(prepared.settings) && prepared.settings.dialogueActionsEnabled && ownsRequest() && actionsEnabled()
        ? prepareDialogueActionInput(settlement.state, prepared.target, prepared.requestId,
          commandLabel(prepared.commandNo, baseState, prepared.target), spokenForDecision(lines)) : null;
      if (input) {
        replaceStreamingAiLines(lines, true);
        const started = Date.now();
        const proposal = await judgeRealtimeDialogueAction(input, prepared.settings);
        if (detached()) return;
        if (ownsRequest() && actionsEnabled()) {
          const result = settleDialogueAction(settlement.state, input, proposal);
          useAiStore.getState().patchDebugEntry(prepared.requestId, { dialogueActionResult: { result: result.result,
            action: proposal && typeof proposal === "object" ? (proposal as { action?: unknown }).action : null,
            route: "command-kojo", target: prepared.target, durationMs: Date.now() - started } });
          if (result.result === "accepted") settlement.replaceState(result.state);
        }
      }
      console.log("[AI-KOJO] resolved", lines.length, "lines, queue:", host.get().dialogueQueue.map((s) => s.id).join(","));
      if (prepared.hookGrant) {
        const candidate = await trackMemoryCommit(prepareHookPublication({ state: settlement.state, prepared, lines,
          result: hookResult, isCurrent: ownsHookRequest }));
        if (detached()) return;
        if (!candidate) {
          publishFallback(fallbackTranscript, true);
          return;
        }
        host.syncFacts(candidate, [prepared.target]);
        settlement.replaceState(candidate);
        const choice = hookReplyChoice(candidate, prepared.sessionId);
        if (choice) finalLines = lines.map((line, index) => ({ ...line, aiChoice: index === lines.length - 1 ? choice : undefined }));
      }
      if (currentAiSettings().enabled && currentAiSettings().narrativeEnabled && currentAiCharacterProfile(prepared.target).enabled && prepared.storyGrants?.length) {
        recordStoryInteraction(settlement.state, { id: prepared.requestId, sessionId: prepared.sessionId,
          speakerId: prepared.target, commandNo: prepared.commandNo, lines,
          grants: prepared.storyGrants, signals: storyProgress, origin: prepared.storyEvidenceOrigin });
      }
      const boundChoice = bindStoryChoice(settlement.state, prepared, finalLines);
      storyChoiceGrant = boundChoice.grant;
      replaceStreamingAiLines(boundChoice.lines, false);
      params.onFinalized?.();
    })
    .catch(async (error) => {
      // A provisional stream is presentation-only. If the final strict
      // validator rejects it, remove it, restore the complete authored
      // transcript (including replacement-mode reference lines), publish
      // deterministic output, and settle the already-computed result.
      if (released) return;
      let restoredTranscript = error instanceof Error && error.message === "AI request cancelled"
        ? settlementEvents : fallbackTranscript;
      if (prepared.commandNo === 449 && prepared.routeStatus === "not-authored"
        && (prepared.feature === "witness-kojo" || !prepared.feature || prepared.feature === "command-kojo")
        && !baseState.flagStore[FLAG_ID.時間停止] && !baseState.charas[prepared.target]?.state.CFLAG[CFLAG_ID.睡眠]
        && currentAiSettings().enabled && currentAiSettings().kojoEnabled && currentAiCharacterProfile(prepared.target).enabled
        && !(error instanceof Error && error.message === "AI request cancelled") && !fallbackTranscript.some(e => e.kind === "DIALOGUE_LINE")) {
        const result = fallbackTranscript.find(e => e.kind === "NARRATION" && e.commandResult?.commandNo === 449);
        if (result?.kind === "NARRATION" && result.commandResult?.commandNo === 449) {
          const { catcherId, species } = result.commandResult;
          const text = catcherId === null ? "啊，差一点！等它落稳了再试试？"
            : catcherId === prepared.target ? `看，我抓到了！是${species}。` : `抓到了！是${species}啊。`;
          restoredTranscript = [...fallbackTranscript, { kind: "DIALOGUE_LINE", timestamp: Date.now(), charaNum: prepared.target, text, form: "PRINTFORML" }];
        }
      }
      if (prepared.hookGrant && ownsHookRequest()) {
        const h = settlement.state.narrativeHooks?.find(h => h.id === prepared.hookGrant!.hookId);
        if (!h?.fallback) {
          const candidate = cloneGameState(settlement.state);
          if (deferUnprocessedProgramHook(candidate, prepared.hookGrant, "本次剧情对话生成失败")) settlement.replaceState(candidate);
        }
        if (h?.fallback) {
          const fallbackLines = h.fallback.map(text => ({ text, form: "PRINTFORML" as const }));
          try {
            const candidate = await trackMemoryCommit(prepareHookPublication({ state: settlement.state, prepared,
              lines: fallbackLines, result: { hookId: h.id, revision: h.revision, disposition: "raise",
                lineIds: fallbackLines.map((_, index) => `reply:${index}`) }, isCurrent: ownsHookRequest }));
            if (detached()) return;
            if (candidate) {
              host.syncFacts(candidate, [prepared.target]);
              settlement.replaceState(candidate);
              const choice = hookReplyChoice(candidate, prepared.sessionId);
              restoredTranscript = [...fallbackLines.map((line, index) => ({ kind: "DIALOGUE_LINE" as const,
                timestamp: Date.now(), charaNum: prepared.target, text: line.text, form: line.form,
                ...(choice && index === fallbackLines.length - 1 ? { aiChoice: choice } : {}) })), ...fallbackTranscript];
            }
          } catch (archiveError) {
            useAiStore.getState().patchDebugEntry(prepared.requestId, { status: "error", error: String(archiveError) });
          }
        }
        useAiStore.getState().patchDebugEntry(prepared.requestId, { status: "error", error: String(error) });
      }
      if (released) return;
      publishFallback(restoredTranscript);
      params.onFailed?.();
    }).finally(unregister);
}

/** The AI-first queue-head request for a prepared realtime kojo. */
export function commandAiSessionRequest(prepared: PreparedAiKojoRequest): DialogueEnqueueRequest {
  return {
    id: prepared.sessionId,
    gmScene: !!prepared.completion.gm,
    owner: "command",
    // AI-first presentation: keep deterministic output projected but
    // undisplayed until this request finishes or fails.
    transcript: [],
    aiRequestId: prepared.requestId,
    aiCharaNum: prepared.target,
    aiSettlesCommand: true,
  };
}
