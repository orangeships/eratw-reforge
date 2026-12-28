/**
 * `applyIntent` core contract tests.
 *
 * Pins reducer purity, validation, event-log closure, and the current
 * fail-closed behavior for unknown commands.
 *
 * Contract (per `modernization/runtime/intent/apply-intent.ts`):
 *   - Input state is never mutated.
 *   - Output state's `eventLog` is exactly `state.eventLog +
 *     result.appended` (same order, same references).
 *   - Validation failure appends ONE `STATUS_MESSAGE` with
 *     `source: "validator"` and `text: "intent rejected: <reason>"`.
 *   - `NOOP` appends ONE `STATUS_MESSAGE` "no-op acknowledged"
 *     with `source: "apply_intent"`.
 *   - an unknown `ISSUE_COMMAND` appends `COMMAND_ISSUED` and an
 *     unavailable `STATUS_MESSAGE` without changing gameplay state.
 *   - `PROPOSE_DIALOGUE` and `OVERRIDE_SCHEDULE` each append
 *     ONE `STATUS_MESSAGE` describing which phase will handle
 *     them.
 *   - `now` is injected; tests pin the timestamp.
 */

import { describe, it, expect } from "vitest";
import {
  type GameState,
  cloneGameState,
  emptyCharaSlotState,
} from "../../runtime/state/index.js";
import {
  applyIntent,
  type ApplyIntentResult,
} from "../../runtime/intent/index.js";
import type {
  AgentIntent,
  ObservationEvent,
  StatusMessage,
} from "../../schemas/types.js";
import { isObservationEvent } from "../../schemas/validator.js";

const PINNED_TS = 1718467200000; // 2024-06-15T00:00:00Z (matches MOCK_TS)
const now = () => PINNED_TS;

/** Build a minimal-but-valid GameState for applyIntent tests. */
function makeState(): GameState {
  return {
    // hourOfDay consistent with tickValue: 0 (00:00). advanceClock now
    // derives the pre-advance hour from tickValue regardless, but keeping
    // the fixture self-consistent avoids confusion.
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 0 },
    master: {
      charaNum: 0,
      location: "神社",
      state: emptyCharaSlotState(),
    },
    charas: {},
    flagStore: {},
    eventLog: [],
    readOnlyMetadata: {
      takenAt: PINNED_TS,
      charas: [],
      flagUniverse: [],
      commandCatalog: [],
      functionIndex: [],
      kojoMap: [],
      genericHandlers: [],
      timeOfDay: null,
      locationMap: null,
    },
  };
}

describe("Phase 4 — applyIntent stub purity", () => {
  it("input state is not mutated (eventLog reference unchanged)", () => {
    const s = makeState();
    const logRef = s.eventLog;
    applyIntent(s, { kind: "NOOP", reason: "test" }, now);
    expect(s.eventLog).toBe(logRef);
    expect(s.eventLog.length).toBe(0);
  });

  it("output state has the same non-eventLog fields as input", () => {
    const s = makeState();
    const out = applyIntent(s, { kind: "NOOP", reason: "test" }, now);
    expect(out.state.time).toBe(s.time);
    expect(out.state.master).toBe(s.master);
    expect(out.state.charas).toBe(s.charas);
    expect(out.state.flagStore).toBe(s.flagStore);
    expect(out.state.readOnlyMetadata).toBe(s.readOnlyMetadata);
  });

  it("result.appended matches the new tail of state.eventLog", () => {
    const s = makeState();
    const r = applyIntent(s, { kind: "NOOP", reason: "test" }, now);
    expect(r.state.eventLog).toHaveLength(s.eventLog.length + r.appended.length);
    const tail = r.state.eventLog.slice(s.eventLog.length);
    expect(tail).toEqual(r.appended);
  });
});

describe("Phase 4 — applyIntent NOOP branch (Phase 8.4 rewired to scheduler)", () => {
  it("NOOP emits exactly one TIME_TICK (per MS_PER_TICK interval)", () => {
    // Phase 8.4: NOOP now drives the WorldScheduler with the
    // default real-time delta (MS_PER_TICK = 1500ms = 1 in-game
    // minute). The scheduler emits one TIME_TICK. The Phase 4
    // "no-op acknowledged" STATUS_MESSAGE is gone.
    const r = applyIntent(
      makeState(),
      { kind: "NOOP", reason: "user typed noop" },
      now,
    );
    expect(r.appended).toHaveLength(1);
    const e = r.appended[0]!;
    expect(e.kind).toBe("TIME_TICK");
    expect(r.state.time.tickValue).toBe(1);
  });
});

describe("Phase 4 — applyIntent ISSUE_COMMAND branch", () => {
  it("appends COMMAND_ISSUED then a queued-status message (un-ported commandNo)", () => {
    // 5F: commandNo 300 now RESOLVES (会話). 999 is now ported (Wave 0
    // sentinel) → use 777, a genuinely-unknown id (not in the upstream
    // 270, not synthetic nav) so the fallback assertion stays stable as
    // coverage approaches 270/270.
    const r = applyIntent(
      makeState(),
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 777 },
      now,
    );
    expect(r.appended).toHaveLength(2);
    const [first, second] = r.appended;
    expect(first?.kind).toBe("COMMAND_ISSUED");
    if (first?.kind !== "COMMAND_ISSUED") throw new Error("narrow");
    expect(first.actor).toBe(0);
    expect(first.commandNo).toBe(777);
    expect(first.timestamp).toBe(PINNED_TS);
    expect(second?.kind).toBe("STATUS_MESSAGE");
    if (second?.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(second.text).toBe("command 777 is unavailable");
  });

  it("carries variant through validation on a live command", () => {
    const intent: AgentIntent = {
      kind: "ISSUE_COMMAND",
      actor: 0,
      commandNo: 300,
      variant: { charaNum: 1, code: "1" },
    };
    const r = applyIntent(makeState(), intent, now);
    expect(r.validation.ok).toBe(true);
    expect(r.appended.some((event) => event.kind === "COMMAND_ISSUED")).toBe(true);
  });
});

describe("Phase 4 — applyIntent PROPOSE_DIALOGUE branch", () => {
  it("appends one STATUS_MESSAGE pointing at Phase 6", () => {
    const r = applyIntent(
      makeState(),
      {
        kind: "PROPOSE_DIALOGUE",
        charaNum: 1,
        candidate: {
          charaNum: 1,
          alternatives: [
            {
              text: "「……あら？」",
              kojoFile: "kojo/K1.ERB",
              lineRange: null,
            },
          ],
        },
      },
      now,
    );
    expect(r.appended).toHaveLength(1);
    const e = r.appended[0]!;
    expect(e.kind).toBe("STATUS_MESSAGE");
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.text).toBe(
      "dialogue candidate registered for chara 1",
    );
  });
});

describe("Phase 4 — applyIntent OVERRIDE_SCHEDULE branch", () => {
  it("registers the override + appends an accurate STATUS_MESSAGE", () => {
    const r = applyIntent(
      makeState(),
      {
        kind: "OVERRIDE_SCHEDULE",
        charaNum: 1,
        schedule: {
          charaNum: 1,
          slots: [
            { startTime: 0, endTime: 100, activity: "work", source: "agent" },
          ],
        },
      },
      now,
    );
    expect(r.appended).toHaveLength(1);
    const e = r.appended[0]!;
    expect(e.kind).toBe("STATUS_MESSAGE");
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.text).toBe(
      "schedule override registered for chara 1 (1 slot(s))",
    );
  });
});

describe("Phase 4 — applyIntent validator branch", () => {
  it("rejects ISSUE_COMMAND with negative actor via validator status", () => {
    // `validateIntent` itself rejects, so applyIntent should never be
    // called with such an intent by code, but the cast path is the
    // same. We hand-craft an invalid intent that survives the TS
    // type system.
    const bad = {
      kind: "ISSUE_COMMAND",
      actor: -1,
      commandNo: 300,
    } as unknown as AgentIntent;
    const r = applyIntent(makeState(), bad, now);
    expect(r.validation.ok).toBe(false);
    expect(r.appended).toHaveLength(1);
    const e = r.appended[0]!;
    expect(e.kind).toBe("STATUS_MESSAGE");
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.source).toBe("validator");
    expect(e.text).toMatch(/^intent rejected:/);
    expect(e.text).toMatch(/actor/);
  });

  it("rejects NOOP with non-string reason", () => {
    const bad = { kind: "NOOP", reason: 42 } as unknown as AgentIntent;
    const r = applyIntent(makeState(), bad, now);
    expect(r.validation.ok).toBe(false);
    expect(r.appended).toHaveLength(1);
    const e = r.appended[0]!;
    expect(e.kind).toBe("STATUS_MESSAGE");
    if (e.kind !== "STATUS_MESSAGE") throw new Error("narrow");
    expect(e.source).toBe("validator");
  });
});

describe("Phase 4 — applyIntent result.appended entries are all valid ObservationEvents", () => {
  it("NOOP branch emits one valid event", () => {
    const r: ApplyIntentResult = applyIntent(
      makeState(),
      { kind: "NOOP", reason: "x" },
      now,
    );
    for (const e of r.appended) {
      expect(isObservationEvent(e as ObservationEvent)).toBe(true);
    }
  });

  it("ISSUE_COMMAND branch emits two valid events", () => {
    const r = applyIntent(
      makeState(),
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300 },
      now,
    );
    for (const e of r.appended) {
      expect(isObservationEvent(e as ObservationEvent)).toBe(true);
    }
  });

  it("output state.eventLog round-trips through JSON safely", () => {
    const s = makeState();
    const r = applyIntent(s, { kind: "NOOP", reason: "x" }, now);
    const round = JSON.parse(JSON.stringify(r.state));
    expect(round).toEqual(r.state);
  });
});

describe("Phase 4 — applyIntent with non-empty starting eventLog", () => {
  it("appends to the existing log (does not overwrite)", () => {
    const s = makeState();
    const seed: StatusMessage = {
      kind: "STATUS_MESSAGE",
      timestamp: PINNED_TS - 1,
      source: "system",
      text: "boot",
    };
    s.eventLog = [seed];
    const r = applyIntent(s, { kind: "NOOP", reason: "x" }, now);
    expect(r.state.eventLog).toHaveLength(2);
    expect(r.state.eventLog[0]).toBe(seed);
    expect(r.appended).toHaveLength(1);
    expect(r.state.eventLog[1]).toBe(r.appended[0]);
  });

  it("does not see the seed event as 'appended'", () => {
    const s = makeState();
    s.eventLog = [
      {
        kind: "STATUS_MESSAGE",
        timestamp: PINNED_TS - 1,
        source: "system",
        text: "boot",
      },
    ];
    const r = applyIntent(s, { kind: "NOOP", reason: "x" }, now);
    expect(r.appended.every((e) => e.timestamp === PINNED_TS)).toBe(true);
  });
});

describe("Phase 4 — applyIntent doesn't break the cloneGameState contract", () => {
  it("cloneGameState(applyIntent(s, i).state) is independent of s", () => {
    const s = makeState();
    const r = applyIntent(s, { kind: "NOOP", reason: "x" }, now);
    const c = cloneGameState(r.state);
    expect(c).not.toBe(r.state);
    expect(c.eventLog).not.toBe(r.state.eventLog);
    c.eventLog.push({
      kind: "STATUS_MESSAGE",
      timestamp: PINNED_TS + 1,
      source: "system",
      text: "after clone",
    });
    expect(r.state.eventLog).toHaveLength(1);
  });
});
