/**
 * Phase 4 — `STATUS_MESSAGE` variant shape test.
 *
 * Pins the structural contract for the new `ObservationEvent`
 * variant added in Phase 4:
 *   - `OBSERVATION_EVENT_KINDS` includes `STATUS_MESSAGE`.
 *   - The variant carries `source` (one of the 4 documented
 *     sources) and `text` (non-empty string).
 *   - `validateIntent` / `isObservationEvent` accept and reject
 *     the right values.
 *   - `mockStatusMessage` returns a valid event.
 *
 * The behavioural tests (applyIntent) live in a separate file.
 */

import { describe, it, expect } from "vitest";
import {
  OBSERVATION_EVENT_KINDS,
  type ObservationEvent,
  type StatusMessage,
} from "../../schemas/types.js";
import { isObservationEvent } from "../../schemas/validator.js";
import { mockStatusMessage, MOCK_TS } from "../../schemas/mock.js";

describe("Phase 4 — STATUS_MESSAGE closed enum", () => {
  it("OBSERVATION_EVENT_KINDS includes STATUS_MESSAGE at index 5 (Phase 4's addition)", () => {
    // Phase 4.5 appended NARRATION / DIALOGUE_LINE after STATUS_MESSAGE,
    // so the full-list/order assertion now lives in schemas-types.test.ts.
    // This Phase 4 test only pins that STATUS_MESSAGE is present where
    // Phase 4 put it.
    expect(OBSERVATION_EVENT_KINDS).toContain("STATUS_MESSAGE");
    expect(OBSERVATION_EVENT_KINDS[5]).toBe("STATUS_MESSAGE");
  });
});

describe("Phase 4 — STATUS_MESSAGE factory", () => {
  it("mockStatusMessage defaults to apply_intent source and 'no-op acknowledged' text", () => {
    const e = mockStatusMessage();
    expect(e.kind).toBe("STATUS_MESSAGE");
    expect(e.timestamp).toBe(MOCK_TS);
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.source).toBe("apply_intent");
    expect(e.text).toBe("no-op acknowledged");
  });

  it("mockStatusMessage accepts a custom source", () => {
    const e = mockStatusMessage("rebuild failed", "watcher");
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.source).toBe("watcher");
    expect(e.text).toBe("rebuild failed");
  });
});

describe("Phase 4 — STATUS_MESSAGE validator", () => {
  it("accepts a well-formed STATUS_MESSAGE", () => {
    const e: StatusMessage = {
      kind: "STATUS_MESSAGE",
      timestamp: MOCK_TS,
      source: "validator",
      text: "rejected: bad actor",
    };
    expect(isObservationEvent(e)).toBe(true);
  });

  it("rejects STATUS_MESSAGE with an unknown source", () => {
    const e = {
      kind: "STATUS_MESSAGE",
      timestamp: MOCK_TS,
      source: "smuggled",
      text: "hi",
    };
    expect(isObservationEvent(e as unknown as ObservationEvent)).toBe(false);
  });

  it("rejects STATUS_MESSAGE with empty text", () => {
    const e = {
      kind: "STATUS_MESSAGE",
      timestamp: MOCK_TS,
      source: "system",
      text: "",
    };
    expect(isObservationEvent(e as unknown as ObservationEvent)).toBe(false);
  });

  it("rejects STATUS_MESSAGE with non-string text", () => {
    const e = {
      kind: "STATUS_MESSAGE",
      timestamp: MOCK_TS,
      source: "system",
      text: 42,
    };
    expect(isObservationEvent(e as unknown as ObservationEvent)).toBe(false);
  });

  it("rejects STATUS_MESSAGE with negative timestamp", () => {
    const e = {
      kind: "STATUS_MESSAGE",
      timestamp: -1,
      source: "system",
      text: "ok",
    };
    expect(isObservationEvent(e as unknown as ObservationEvent)).toBe(false);
  });
});
