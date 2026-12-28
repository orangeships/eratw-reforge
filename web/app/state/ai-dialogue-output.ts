import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { AiGeneratedLine, PreparedAiKojoRequest } from "../ai/types.js";
import { currentAiCharacterProfile, currentAiSettings } from "../ai/store.js";
import { eventInstanceKey } from "../game/event-merge.js";

export function dialogueWithReplies(lines: readonly AiGeneratedLine[], target: number): ObservationEvent[] {
  return lines.flatMap((line): ObservationEvent[] => [
    ...(line.gmCheck ? [{ kind: "NARRATION" as const, timestamp: Date.now(), tableCheck: true as const, text: line.gmCheck.text }] : []),
    { kind: "DIALOGUE_LINE", timestamp: Date.now(), charaNum: target, text: line.text, form: line.form,
      origin: "ai", ...(line.performance && { performance: line.performance }), ...(line.aiChoice ? { aiChoice: line.aiChoice } : {}) },
    ...(line.replies ?? []).map(reply => ({ kind: "DIALOGUE_LINE" as const, timestamp: Date.now(),
      charaNum: reply.speakerId, text: reply.text, form: "PRINTFORML" as const, origin: "ai" as const,
      ...(reply.performance && { performance: reply.performance }) })),
  ]);
}

export function spokenForDecision(lines: readonly AiGeneratedLine[]) {
  return lines.filter(line => line.form !== "PRINTFORMDL").map(line => line.text).join("\n");
}

/** Only call on the final, owner-checked publication candidate, after any
 * memory write. A receipt is a game result, never part of the NPC's speech. */
export function commitPlayerEffects(prepared: PreparedAiKojoRequest, state: GameState): ObservationEvent[] {
  const settings = currentAiSettings();
  if (!prepared.playerEffects?.staged || !settings.enabled || !currentAiCharacterProfile(prepared.target).enabled
    || (prepared.feature !== "ai-chat" && (!settings.kojoEnabled || (prepared.completion.gm && !settings.gmCommandsEnabled)))) return [];
  const text = prepared.playerEffects.commit(state, prepared.requestId);
  return text ? [{ kind: "NARRATION", surface: "player-change", timestamp: Date.now(), text }] : [];
}

export function replacedAuthorKeys(
  prepared: PreparedAiKojoRequest,
  lines: readonly AiGeneratedLine[],
  originals: readonly ObservationEvent[],
): string[] {
  if (!lines.length || prepared.presentationMode !== "replace-authored") return [];
  return originals.filter(event => event.kind === "DIALOGUE_LINE" && event.origin !== "ai")
    .map(eventInstanceKey);
}
