import { describe, expect, it } from "vitest";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import {
  advanceDialogueSession,
  enqueueDialogueSession,
  mergeReplayedTranscript,
  replaceActiveDialogueSession,
  type DialogueSession,
} from "./dialogue-session.js";

function line(text: string): ObservationEvent {
  return {
    kind: "DIALOGUE_LINE",
    timestamp: 0,
    charaNum: 1,
    form: "PRINTFORMW",
    text,
  };
}

function session(
  id: string,
  priority: number,
  interruptible = false,
): DialogueSession {
  return {
    id,
    owner: "event",
    priority,
    interruptible,
    transcript: [line(id)],
    choice: null,
  };
}

describe("dialogue session queue", () => {
  it("does not replace an active non-interruptible session", () => {
    const queue = enqueueDialogueSession(
      [session("active", 10)],
      session("higher", 100),
    );
    expect(queue.map((entry) => entry.id)).toEqual(["active", "higher"]);
  });

  it("orders waiting sessions by priority and FIFO within a priority", () => {
    let queue = [session("active", 100)];
    queue = enqueueDialogueSession(queue, session("low", 10));
    queue = enqueueDialogueSession(queue, session("high-a", 50));
    queue = enqueueDialogueSession(queue, session("high-b", 50));
    expect(queue.map((entry) => entry.id)).toEqual([
      "active",
      "high-a",
      "high-b",
      "low",
    ]);
    expect(advanceDialogueSession(queue)[0]?.id).toBe("high-a");
  });

  it("replaces the active transcript without changing its session id", () => {
    const queue = replaceActiveDialogueSession(
      [session("stable", 100), session("next", 50)],
      [line("updated")],
      null,
    );
    expect(queue[0]?.id).toBe("stable");
    expect(queue[0]?.transcript.map((event) => "text" in event ? event.text : "")).toEqual([
      "updated",
    ]);
    expect(queue[1]?.id).toBe("next");
  });
});

describe("mergeReplayedTranscript", () => {
  it("replaces a full replay so pre-choice lines are not duplicated", () => {
    const current = [
      { kind: "NARRATION", timestamp: 0, text: "command prose" } as ObservationEvent,
      line("before choice"),
    ];
    const merged = mergeReplayedTranscript(
      current,
      1,
      [line("before choice"), line("picked branch")],
    );
    expect(merged.map((event) => "text" in event ? event.text : "")).toEqual([
      "command prose",
      "before choice",
      "picked branch",
    ]);
  });

  it("drops replay-only wrapper events before replacing an encounter transcript", () => {
    const merged = mergeReplayedTranscript(
      [line("before choice")],
      0,
      [
        { kind: "NARRATION", timestamp: 0, text: "first-meeting wrapper" } as ObservationEvent,
        line("before choice"),
        line("picked branch"),
      ],
    );
    expect(merged.map((event) => "text" in event ? event.text : "")).toEqual([
      "before choice",
      "picked branch",
    ]);
  });

  it("appends suffix-only adapter output after the retained replay prefix", () => {
    const merged = mergeReplayedTranscript(
      [line("before choice")],
      0,
      [line("picked branch")],
    );
    expect(merged.map((event) => "text" in event ? event.text : "")).toEqual([
      "before choice",
      "picked branch",
    ]);
  });
});
