/**
 * Phase 2.6 — Schemas / validator.ts tests.
 *
 * Three concerns:
 *   1. validateIntent — accepts the 4 valid kinds, rejects malformed
 *      ones, exercises every branch.
 *   2. isObservationEvent — type guard with the 5 kinds.
 *   3. assertSnapshotReadonly — runtime read-only guard.
 *
 * Per AGENTs.md / plan §7 gate 1.4: this file does NOT contain any
 * LLM call site. Verified by `rg` from the verification doc.
 */

import { describe, it, expect } from "vitest";
import {
  assertSnapshotReadonly,
  isObservationEvent,
  validateIntent,
} from "../../schemas/validator.js";
import {
  mockCommandIssued,
  mockDialogueCandidate,
  mockEmptyWorldSnapshot,
  mockFlagChanged,
  mockIssueCommandIntent,
  mockNoopIntent,
  mockOverrideScheduleIntent,
  mockProposeDialogueIntent,
  mockTimeTick,
  mockDialogueDue,
  mockStateDelta,
} from "../../schemas/mock.js";

describe("schemas/validator — validateIntent", () => {
  it("accepts each of the 4 valid intent kinds", () => {
    expect(validateIntent(mockIssueCommandIntent()).ok).toBe(true);
    expect(validateIntent(mockProposeDialogueIntent()).ok).toBe(true);
    expect(validateIntent(mockOverrideScheduleIntent()).ok).toBe(true);
    expect(validateIntent(mockNoopIntent()).ok).toBe(true);
  });

  it("rejects an object with no .kind", () => {
    const r = validateIntent({} as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/kind/);
  });

  it("rejects an unknown .kind", () => {
    const r = validateIntent({ kind: "SUMMON_DEMON" } as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/SUMMON_DEMON/);
  });

  it("rejects a negative actor / commandNo", () => {
    const r1 = validateIntent(mockIssueCommandIntent(-1, 300));
    expect(r1.ok).toBe(false);
    const r2 = validateIntent(mockIssueCommandIntent(0, -1));
    expect(r2.ok).toBe(false);
  });

  it("rejects an ISSUE_COMMAND with empty variant.code", () => {
    const r = validateIntent(mockIssueCommandIntent(0, 300, { charaNum: 1, code: "" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/variant\.code/);
  });

  it("rejects a NOOP with a non-string reason", () => {
    const r = validateIntent({ kind: "NOOP", reason: 42 } as never);
    expect(r.ok).toBe(false);
  });

  it("rejects a PROPOSE_DIALOGUE with an empty alternatives array", () => {
    const r = validateIntent({
      kind: "PROPOSE_DIALOGUE",
      charaNum: 1,
      candidate: { charaNum: 1, alternatives: [] },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/alternatives/);
  });

  it("rejects a DialogueCandidate where lineRange is [10, 5] (end < start)", () => {
    const bad = {
      kind: "PROPOSE_DIALOGUE",
      charaNum: 1,
      candidate: {
        charaNum: 1,
        alternatives: [
          { text: "x", kojoFile: "y.ERB", lineRange: [10, 5] as [number, number] },
        ],
      },
    };
    const r = validateIntent(bad as never);
    expect(r.ok).toBe(false);
  });

  it("rejects a CharacterSchedule with an invalid source", () => {
    const r = validateIntent({
      kind: "OVERRIDE_SCHEDULE",
      charaNum: 1,
      schedule: {
        charaNum: 1,
        slots: [
          { startTime: 0, endTime: 100, activity: "test", source: "bogus" as never },
        ],
      },
    });
    expect(r.ok).toBe(false);
  });
});

describe("schemas/validator — isObservationEvent", () => {
  it("accepts each of the 5 valid event kinds", () => {
    expect(isObservationEvent(mockCommandIssued())).toBe(true);
    expect(isObservationEvent(mockStateDelta())).toBe(true);
    expect(isObservationEvent(mockTimeTick())).toBe(true);
    expect(isObservationEvent(mockFlagChanged())).toBe(true);
    expect(isObservationEvent(mockDialogueDue())).toBe(true);
  });

  it("rejects non-events", () => {
    expect(isObservationEvent(null)).toBe(false);
    expect(isObservationEvent({})).toBe(false);
    expect(isObservationEvent({ kind: "DOES_NOT_EXIST", timestamp: 0 })).toBe(false);
  });

  it("rejects an event with a non-integer timestamp", () => {
    expect(isObservationEvent({ ...mockCommandIssued(), timestamp: 1.5 })).toBe(false);
  });

  it("rejects a STATE_DELTA with an unknown namespace", () => {
    expect(
      isObservationEvent({
        ...mockStateDelta(),
        fields: [{ namespace: "WHATEVER", id: 0, delta: 1 }],
      }),
    ).toBe(false);
  });
});

describe("schemas/validator — assertSnapshotReadonly", () => {
  it("accepts an empty snapshot", () => {
    expect(() => assertSnapshotReadonly(mockEmptyWorldSnapshot())).not.toThrow();
  });

  it("rejects a snapshot with a function-typed value", () => {
    const bad = { ...mockEmptyWorldSnapshot(), charas: [{ charaNum: 1, name: "x", callName: "y", boom: () => 42 }] } as never;
    expect(() => assertSnapshotReadonly(bad)).toThrow(/function-typed/);
  });

  it("rejects a snapshot with a Symbol-keyed property", () => {
    const s = mockEmptyWorldSnapshot();
    (s as unknown as Record<symbol, unknown>)[Symbol.for("leaky")] = 1;
    expect(() => assertSnapshotReadonly(s)).toThrow(/symbol-keyed/);
  });
});
