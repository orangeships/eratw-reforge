import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { cloneGameState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { applyAgentActionProposal, type AgentActionProposalV1 } from "../../../modernization/runtime/agent/action-offers.js";
import { recordInteractionSignal } from "../../../modernization/runtime/agent/recorder.js";
import { appendPlayerAiChatEpisode } from "../../../modernization/runtime/agent/mind.js";
import { prepareDialogueActionInput } from "../../../modernization/runtime/ai-state/dialogue-action.js";
import { settleDialogueAction } from "../../../modernization/runtime/ai-state/dialogue-action-settlement.js";
import { settleRelationshipProposal } from "../../../modernization/runtime/ai-state/relationship.js";
import { recordStoryPlayerInteraction } from "../../../modernization/runtime/story/reconciliation.js";
import { recordStoryletDialogue, refreshStorylets } from "../../../modernization/runtime/story/storylet-runtime.js";
import { commitHookReceipt, deferUnprocessedProgramHook } from "../../../modernization/runtime/story/dialogue-hook.js";
import { recordStoryInteraction } from "../../../modernization/runtime/story/interaction-progress.js";
import { importLegacyMemories, memoryPublicationContext, prepareMemoryRecords, trackMemoryCommit } from "../ai/memory-archive.js";
import { hookReplyChoice } from "../ai/hook-publication.js";
import { bindStoryChoice } from "../ai/story-choice.js";
import { AI_CHAT_COMMAND_NO, generateRealtimeAiKojo, judgeRealtimeDialogueAction, type PreparedAiChatRequest } from "../ai/kojo-runtime.js";
import { currentAiCharacterProfile, currentAiSettings, useAiStore } from "../ai/store.js";
import type { AiGeneratedLine } from "../ai/types.js";
import { continuationEnabled } from "../ai/continuation.js";
import { publishEverydayScene } from "../ai/everyday-scene.js";
import { commitPlayerEffects, dialogueWithReplies, spokenForDecision } from "./ai-dialogue-output.js";
import { ownsDialogueRequest, type DialogueHost } from "./dialogue-request.js";
import { dialogueQueueMirrors } from "./dialogue-session.js";

/** Free chat does not reserve a deterministic turn. Keep the owner through
 * any memory write, and rebase the accepted response on the current state. */
export function streamFreeChat(host: DialogueHost, params: {
  prepared: PreparedAiChatRequest;
  state: GameState;
  semantic: string;
  walkOpening?: string;
  onContinued(): void;
}): void {
  const { prepared, state, semantic, walkOpening } = params;
  const { get, set } = host;
  const owns = ownsDialogueRequest(prepared);
  const ownsSession = () => get().dialogueQueue.some(owns);
  const opening = prepared.openingEvent ? [prepared.openingEvent] : [];
  let proposedAction: AgentActionProposalV1 | null = null;
  let proposedRelationship: unknown;
  let proposedHookResult: unknown;
  let proposedStoryProgress: unknown;
  let actionLines: string[] = [];
  let playerTurnCurrent = false;

  const replaceAiChatLines = async (
    lines: ReadonlyArray<AiGeneratedLine>,
    pending: boolean,
    failed = false,
  ): Promise<void> => {
    const ui = get();
    const index = ui.dialogueQueue.findIndex(owns);
    if (index === -1) {
      console.warn("[AI-CHAT] reply dropped: session gone from queue", {
        wantId: prepared.sessionId,
        queue: get().dialogueQueue.map((s) => ({ id: s.id, owner: s.owner, aiRequestId: s.aiRequestId })),
      });
      return;
    }
    let nextState: GameState | undefined;
    if (!pending && !failed && ui.state && proposedRelationship !== undefined && prepared.relationshipGrant
      && currentAiSettings().enabled && currentAiSettings().relationshipChangesEnabled
      && currentAiCharacterProfile(prepared.target).enabled) {
      const candidate = cloneGameState(ui.state);
      const result = settleRelationshipProposal(candidate, prepared.relationshipGrant, proposedRelationship);
      useAiStore.getState().patchDebugEntry(prepared.requestId, { relationshipResult: result });
      if (result.status === "applied") {
        nextState = candidate;
        actionLines.push(`好感度 ${result.favorDelta >= 0 ? "+" : ""}${result.favorDelta}，信赖度 ${result.trustDelta >= 0 ? "+" : ""}${result.trustDelta}`);
      }
    }
    const transcript: ObservationEvent[] = [
      ...opening,
      prepared.playerEvent,
      ...dialogueWithReplies(lines, prepared.target),
      ...(!pending ? actionLines.map((text) => ({
        kind: "NARRATION" as const,
        timestamp: Date.now(),
        text,
      })) : []),
      ...(failed ? [{
        kind: "NARRATION" as const,
        timestamp: Date.now(),
        text: "对方一时没有回应。",
      }] : []),
    ];
    let queue = ui.dialogueQueue.map((session, sessionIndex) =>
      sessionIndex === index
        ? { ...session, transcript, aiRequestId: pending ? prepared.requestId : undefined }
        : session);
    if (!pending && !failed && ui.state?.agentRuntime) {
      let candidate = nextState ?? cloneGameState(ui.state);
      // Only the target's spoken words can be quoted as their side of an
      // exchange. Keep the original stage directions separately for replay.
      const spoken = lines.filter(line => line.form !== "PRINTFORMDL");
      if (candidate.agentRuntime!.settings.masterEnabled) {
        const publicationContext = memoryPublicationContext(ui.state, prepared.target);
        if (prepared.hookGrant && proposedHookResult !== undefined) commitHookReceipt(candidate, prepared.hookGrant, proposedHookResult,
          lines.map((line, index) => ({ id: `reply:${index}`, text: line.text })));
        await importLegacyMemories(candidate);
        const root = await prepareMemoryRecords(candidate.agentRuntime!, [{
          kind: "ai-dialogue", charaNum: prepared.target, sourceId: `chat:${prepared.requestId}`,
          sessionId: prepared.sessionId, dayIndex: candidate.time.dayIndex, tick: candidate.time.tickValue,
          location: candidate.master.location,
          lines: [...opening.map(event => ({ speaker: "character" as const, text: event.text })),
            { speaker: "player", text: prepared.playerEvent.text }, ...spoken.map(line => ({ speaker: "character" as const, text: line.text }))],
          details: { actionLines: [...actionLines], responseForms: spoken.map(line => line.form),
            ...(spoken.length < lines.length ? { responseNarration: lines.flatMap((line, index) =>
              line.form === "PRINTFORMDL" ? [{ index, text: line.text }] : []) } : {}),
            ...(prepared.hookGrant ? { hookReceipt: candidate.narrativeHooks?.find(h => h.id === prepared.hookGrant!.hookId)?.lastReceipt } : {}) },
        }]);
        const live = get();
        if (!live.dialogueQueue.some(owns)) return;
        if (prepared.hookGrant && !owns(live.dialogueQueue[0])) throw new Error("Narrative hook lost its foreground owner");
        if (!live.state || memoryPublicationContext(live.state, prepared.target) !== publicationContext
          || !currentAiSettings().enabled || !currentAiCharacterProfile(prepared.target).enabled)
          throw new Error("Dialogue changed while archiving its memory");
        if (live.state !== ui.state) {
          candidate = cloneGameState(live.state);
          if (prepared.hookGrant && proposedHookResult !== undefined) commitHookReceipt(candidate, prepared.hookGrant, proposedHookResult,
            lines.map((line, index) => ({ id: `reply:${index}`, text: line.text })));
          if (nextState && proposedRelationship !== undefined && prepared.relationshipGrant) {
            const result = settleRelationshipProposal(candidate, prepared.relationshipGrant, proposedRelationship);
            if (result.status !== "applied") throw new Error("Relationship proposal changed while archiving");
          }
        }
        const currentRoot = candidate.agentRuntime!.memoryArchive;
        candidate.agentRuntime!.memoryArchive = { ...root,
          heads: { ...root.heads, ...currentRoot?.heads, [prepared.target]: root.heads[prepared.target]! },
          reflectedThrough: { ...root.reflectedThrough, ...currentRoot?.reflectedThrough } };
        queue = live.dialogueQueue.map(session => owns(session)
          ? { ...session, transcript, aiRequestId: undefined } : session);
        nextState = candidate;
      }
      const wrote = appendPlayerAiChatEpisode(candidate.agentRuntime!, {
        charaNum: prepared.target,
        sessionId: prepared.sessionId,
        requestId: prepared.requestId,
        dayIndex: candidate.time.dayIndex,
        tick: candidate.time.tickValue,
        semantic: prepared.playerEvent.text,
        responseLines: spoken.map((line) => line.text),
      });
      // A silent response cannot form a two-speaker episode. The player
      // still addressed this character and the exchange counts as before.
      if (wrote || (candidate.agentRuntime!.settings.masterEnabled && !spoken.length && lines.length)) {
        recordInteractionSignal(candidate, prepared.target, "dialogue", 3, "自由 AI 对话");
        nextState = candidate;
      }
    }
    if (!pending && !failed && ui.state && prepared.hookGrant && proposedHookResult !== undefined
      && owns(get().dialogueQueue[0])) {
      const candidate = nextState ?? cloneGameState(get().state ?? ui.state);
      if (commitHookReceipt(candidate, prepared.hookGrant, proposedHookResult,
        lines.map((line, index) => ({ id: `reply:${index}`, text: line.text })))) nextState = candidate;
    }
    if (!pending && ui.state && prepared.hookGrant && owns(get().dialogueQueue[0])) {
      const candidate = nextState ?? cloneGameState(get().state ?? ui.state);
      const hook = candidate.narrativeHooks?.find(h => h.id === prepared.hookGrant!.hookId);
      if (hook?.lastReceipt?.sessionId !== prepared.sessionId
        && deferUnprocessedProgramHook(candidate, prepared.hookGrant, failed ? "本次剧情对话失败" : "本次回复未引出剧情")) nextState = candidate;
    }
    if (!pending && !failed && lines.length && currentAiSettings().enabled && currentAiSettings().narrativeEnabled && currentAiCharacterProfile(prepared.target).enabled && prepared.storyGrants?.length) {
      const candidate = nextState ?? cloneGameState(get().state ?? ui.state!);
      if (recordStoryInteraction(candidate, { id: prepared.requestId, sessionId: prepared.sessionId, speakerId: prepared.target,
        commandNo: AI_CHAT_COMMAND_NO, playerText: prepared.playerEvent.text, lines,
        grants: prepared.storyGrants, signals: proposedStoryProgress, origin: prepared.storyEvidenceOrigin })) nextState = candidate;
    }
    if (!pending && !failed && playerTurnCurrent && prepared.playerEffects?.staged && get().state) {
      const candidate = nextState ?? cloneGameState(get().state!);
      const receipts = commitPlayerEffects(prepared, candidate);
      if (receipts.length) {
        transcript.push(...receipts);
        nextState = candidate;
      }
    }
    if (nextState) host.syncFacts(nextState, [prepared.target]);
    if (!pending && !failed && (nextState ?? ui.state)) {
      const candidate = nextState ?? cloneGameState(ui.state!);
      recordStoryletDialogue(candidate, { id: prepared.sessionId, kind: "dialogue", speakerId: prepared.target, commandNo: AI_CHAT_COMMAND_NO, tick: candidate.time.tickValue });
      if (candidate.storylets?.length) { refreshStorylets(candidate); nextState = candidate; }
    }
    const hookChoice = nextState ? hookReplyChoice(nextState, prepared.sessionId) : undefined;
    if (hookChoice) {
      const last = transcript.reduce((found, e, index) => e.kind === "DIALOGUE_LINE" && e.charaNum === prepared.target ? index : found, -1);
      queue = queue.map(s => s.id === prepared.sessionId ? { ...s, transcript: transcript.map((e, i) =>
        i === last && e.kind === "DIALOGUE_LINE" ? { ...e, aiChoice: hookChoice } : e) } : s);
    }
    if (!pending && !failed && !hookChoice) {
      const boundChoice = bindStoryChoice(nextState ?? get().state!, prepared, lines);
      const choice = boundChoice.lines.at(-1)?.aiChoice;
      queue = queue.map(session => session.id === prepared.sessionId ? { ...session,
        storyChoiceGrant: boundChoice.grant,
        transcript: session.transcript.map(event => {
          if (event.kind !== "DIALOGUE_LINE" || !event.aiChoice) return event;
          const { aiChoice: _oldChoice, ...line } = event;
          return { ...line, ...(choice ? { aiChoice: choice } : {}) };
        }) } : session);
    }
    set({ ...dialogueQueueMirrors(queue), ...(nextState ? { state: nextState } : {}) });
    if (!pending && !failed && !hookChoice) publishEverydayScene(prepared, lines);
    if (!pending && !failed && lines.length > 0 && get().state) {
      const current = cloneGameState(get().state!);
      if (recordStoryPlayerInteraction(current, { id: prepared.requestId, targetId: prepared.target, commandNo: AI_CHAT_COMMAND_NO,
        summary: prepared.playerEvent?.kind === "DIALOGUE_LINE" ? prepared.playerEvent.text : undefined })) {
        set({ state: current });
        host.onSettled();
      }
    }
  };

  // Publish parseable partial lines in every presentation mode. A provider
  // may have produced the reply while keeping its stream open; suppressing
  // partials made the dialogue look frozen until an unrelated scene update.
  void generateRealtimeAiKojo(
    prepared,
    (partialLines) => replaceAiChatLines(partialLines, true),
    (proposal) => { proposedAction = proposal; },
    (proposal) => { proposedRelationship = proposal; },
    (result) => { proposedHookResult = result; },
    (result) => { proposedStoryProgress = result; },
  )
    .then(async (lines) => {
      if (!ownsSession()) return;
      const enabled = () => currentAiSettings().enabled && currentAiSettings().dialogueActionsEnabled === true
        && currentAiCharacterProfile(prepared.target).enabled;
      const input = !walkOpening && !lines.some(line => line.aiChoice) && !continuationEnabled(prepared.settings) && prepared.settings.dialogueActionsEnabled && enabled() && ownsSession()
        ? prepareDialogueActionInput(state, prepared.target, prepared.requestId, semantic, spokenForDecision(lines))
        : null;
      const started = Date.now();
      if (input) replaceAiChatLines(lines, true);
      const proposal = input ? await judgeRealtimeDialogueAction(input, prepared.settings) : null;
      const live = get().state;
      const sessionStillOpen = ownsSession();
      playerTurnCurrent = sessionStillOpen && live === state;
      if (live && sessionStillOpen && proposedAction) {
        const result = applyAgentActionProposal(live, prepared.target, proposedAction);
        actionLines = result.lines;
        if (result.status === "applied") {
          host.syncFacts(result.state, [prepared.target]);
          set({ state: result.state });
        }
      }
      if (input && get().state && ownsSession() && enabled()) {
        const { state: candidate, result } = settleDialogueAction(get().state!, input, proposal);
        useAiStore.getState().patchDebugEntry(prepared.requestId, {
          dialogueActionResult: { result, action: proposal && typeof proposal === "object" ? (proposal as { action?: unknown }).action : null,
            route: "free-chat", target: prepared.target, durationMs: Date.now() - started },
        });
        if (result === "accepted") {
          set({ state: candidate });
        }
      }
      console.log("[AI-CHAT] resolved", lines.length, "lines, queue:", get().dialogueQueue.map((s) => s.id).join(","));
      await trackMemoryCommit(replaceAiChatLines(lines, false));
      if (!walkOpening && (!prepared.hookGrant || prepared.settings.personalPlansEnabled) && !proposedAction && continuationEnabled(prepared.settings)) {
        params.onContinued();
      }
    })
    .catch((error) => {
      console.warn("[AI-CHAT] failed:", String(error));
      useAiStore.getState().patchDebugEntry(prepared.requestId, { status: "error", error: String(error) });
      replaceAiChatLines([], false, true);
    });
}
