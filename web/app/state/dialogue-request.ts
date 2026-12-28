import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { dialogueQueueMirrors, DialogueSession } from "./dialogue-session.js";

/** A reader can start a second request. Neither ID alone identifies its current turn. */
export interface DialogueRequest {
  readonly sessionId: string;
  readonly requestId: string;
}

export function ownsDialogueRequest({ sessionId, requestId }: DialogueRequest) {
  return (session: DialogueSession | undefined) => session?.id === sessionId && session.aiRequestId === requestId;
}

export function hasPendingRealtimeAi(queue: readonly DialogueSession[]): boolean {
  return queue.some(session => session.aiRequestId !== undefined);
}

/** Free chat and post-choice presentation never hold back command costs. */
export function hasPendingDeferringAi(queue: readonly DialogueSession[]): boolean {
  return queue.some(session => session.aiRequestId !== undefined && session.aiSettlesCommand === true);
}

/**
 * Local to the store instance. Only requests with a deterministic command
 * or a completed author choice register here. A settings change must release
 * those owners before it replaces the state. Loading a save just discards them.
 */
export class DialogueModeChange {
  private readonly owners = new Map<string, { sessionId: string; release: () => void }>();

  register({ sessionId, requestId }: DialogueRequest, release: () => void): () => void {
    const owner = { sessionId, release };
    this.owners.set(requestId, owner);
    return () => {
      // A late finally must not unregister a newer owner.
      if (this.owners.get(requestId) === owner) this.owners.delete(requestId);
    };
  }

  release(queue: readonly DialogueSession[]): void {
    for (const { id, aiRequestId } of queue) {
      if (!aiRequestId) continue;
      const owner = this.owners.get(aiRequestId);
      if (!owner || owner.sessionId !== id) continue;
      this.owners.delete(aiRequestId);
      owner.release();
    }
  }

  discard(): void {
    this.owners.clear();
  }
}

type DialogueSnapshot = {
  state: GameState | null;
  dialogueQueue: readonly DialogueSession[];
  replacedAuthorLineKeys: readonly string[];
};
type DialoguePatch = Partial<Pick<DialogueSnapshot, "state" | "replacedAuthorLineKeys"> & { error: string | null }>
  & (ReturnType<typeof dialogueQueueMirrors> | { dialogueQueue?: never });

/** The caller owns the only state. Queue writes always include both reader mirrors. */
export interface DialogueHost {
  get(): DialogueSnapshot;
  set(patch: DialoguePatch): void;
  modeChange: DialogueModeChange;
  syncFacts(state: GameState, relatedCharacters: readonly number[]): void;
  onSettled(): void;
}
