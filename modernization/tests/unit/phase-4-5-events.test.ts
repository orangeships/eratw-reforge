import { describe, it, expect } from "vitest";
import { isObservationEvent } from "../../schemas/validator.js";
import { mockNarration, mockDialogueLine } from "../../schemas/mock.js";
import { OBSERVATION_EVENT_KINDS } from "../../schemas/types.js";

describe("Phase 4.5B — NARRATION / DIALOGUE_LINE events", () => {
  it("registers both new kinds in the closed enum", () => {
    expect(OBSERVATION_EVENT_KINDS).toContain("NARRATION");
    expect(OBSERVATION_EVENT_KINDS).toContain("DIALOGUE_LINE");
  });

  it("accepts a well-formed NARRATION", () => {
    expect(isObservationEvent(mockNarration("晨雾未散。"))).toBe(true);
  });

  it("rejects a NARRATION with empty text", () => {
    expect(isObservationEvent({ kind: "NARRATION", timestamp: 0, text: "" })).toBe(false);
  });

  it("rejects a NARRATION with a non-string text", () => {
    expect(isObservationEvent({ kind: "NARRATION", timestamp: 0, text: 5 })).toBe(false);
  });

  it("accepts a well-formed DIALOGUE_LINE (incl. charaNum 0 = MASTER)", () => {
    expect(isObservationEvent(mockDialogueLine(1, "何の用だ"))).toBe(true);
    expect(isObservationEvent({ kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 0, text: "嗯" })).toBe(
      true,
    );
  });

  it("rejects a DIALOGUE_LINE with a negative charaNum", () => {
    expect(
      isObservationEvent({ kind: "DIALOGUE_LINE", timestamp: 0, charaNum: -1, text: "x" }),
    ).toBe(false);
  });

  it("rejects a DIALOGUE_LINE with empty text", () => {
    expect(
      isObservationEvent({ kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "" }),
    ).toBe(false);
  });

  it("still rejects a wholly unknown kind", () => {
    expect(isObservationEvent({ kind: "BOGUS", timestamp: 0 })).toBe(false);
  });
});
