import { describe, expect, it, vi } from "vitest";
import { DialogueModeChange, hasPendingDeferringAi, hasPendingRealtimeAi, ownsDialogueRequest } from "./dialogue-request.js";
import { type DialogueSession, type dialogueQueueMirrors, enqueueDialogueRequests } from "./dialogue-session.js";

function reader(id: string, aiRequestId: string, aiSettlesCommand = false): DialogueSession {
  return { id, owner: "command", priority: 10, interruptible: false, transcript: [],
    choice: null, aiRequestId, aiSettlesCommand };
}

describe("dialogue request ownership", () => {
  it("releases only the matching request and session, once even on nested settings changes", () => {
    const mode = new DialogueModeChange();
    const owner = { sessionId: "book", requestId: "answer" };
    const queue = [reader("book", "answer")];
    const release = vi.fn(() => mode.release(queue));
    mode.register(owner, release);
    const otherTurns = [reader("book", "next"), reader("other", "answer")];
    expect(otherTurns.some(ownsDialogueRequest(owner))).toBe(false);
    mode.release(otherTurns);
    expect(release).not.toHaveBeenCalled();
    mode.release(queue);
    mode.release(queue);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("does not let a late finally unregister the replacement owner after reset", () => {
    const mode = new DialogueModeChange();
    const owner = { sessionId: "first", requestId: "reused" };
    const previous = vi.fn(), next = vi.fn();
    const unregister = mode.register(owner, previous);
    mode.discard();
    mode.release([reader("first", "reused")]);
    mode.register({ ...owner, sessionId: "second" }, next);
    unregister();
    mode.release([reader("second", "reused")]);
    expect(previous).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("cancels a stale day and mirrors the new active reader without blocking free chat", () => {
    const command = { ...reader("command", "cost", true), dayIndex: 1 };
    const cancel = vi.fn();
    expect(hasPendingDeferringAi([command])).toBe(true);
    const patch: Partial<ReturnType<typeof dialogueQueueMirrors>> = enqueueDialogueRequests({ dialogueQueue: [command] }, [
      { id: "chat", owner: "command", transcript: [], aiRequestId: "free" },
    ], cancel, 2);
    expect(cancel).toHaveBeenCalledWith([command]);
    expect(patch).toMatchObject({
      dialogueQueue: [{ id: "chat", dayIndex: 2 }], pendingArrivalEvents: [], pendingKojoChoice: null,
    });
    expect(hasPendingRealtimeAi(patch.dialogueQueue!)).toBe(true);
    expect(hasPendingDeferringAi(patch.dialogueQueue!)).toBe(false);
  });
});
