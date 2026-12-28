/**
 * Phase 2.6 — Schemas / types.ts smoke tests.
 *
 * These tests don't exercise every field; they verify the closed
 * enums, the readonly-array structural guards, and that the mock
 * factories produce values that match the types.
 */

import { describe, it, expect } from "vitest";
import {
  AGENT_INTENT_KINDS,
  OBSERVATION_EVENT_KINDS,
  type AgentIntent,
  type DialogueCandidate,
  type IssueCommandIntent,
  type NoopIntent,
  type ObservationEvent,
  type OverrideScheduleIntent,
  type ProposeDialogueIntent,
  type WorldSnapshot,
} from "../../schemas/types.js";
import {
  MOCK_TS,
  mockAllIntentKinds,
  mockCommandIssued,
  mockDialogueCandidate,
  mockDialogueDue,
  mockEmptyWorldSnapshot,
  mockFlagChanged,
  mockIssueCommandIntent,
  mockNoopIntent,
  mockOverrideScheduleIntent,
  mockProposeDialogueIntent,
  mockStateDelta,
  mockTimeTick,
  mockCharacterSchedule,
} from "../../schemas/mock.js";

describe("schemas/types — closed enums", () => {
  it("OBSERVATION_EVENT_KINDS has the 10 documented kinds in order", () => {
    expect(OBSERVATION_EVENT_KINDS).toEqual([
      "COMMAND_ISSUED",
      "STATE_DELTA",
      "TIME_TICK",
      "FLAG_CHANGED",
      "DIALOGUE_DUE",
      "STATUS_MESSAGE",
      "NARRATION",
      "DIALOGUE_LINE",
      "KOJO_HOST_EVENT",
      "EVENT_PROMPT",
    ]);
  });

  it("AGENT_INTENT_KINDS has the 4 documented kinds in order", () => {
    expect(AGENT_INTENT_KINDS).toEqual([
      "ISSUE_COMMAND",
      "PROPOSE_DIALOGUE",
      "OVERRIDE_SCHEDULE",
      "NOOP",
    ]);
  });
});

describe("schemas/types — ObservationEvent factory contracts", () => {
  it("mockCommandIssued produces a CommandIssued", () => {
    const e = mockCommandIssued();
    expect(e.kind).toBe("COMMAND_ISSUED");
    expect(e.timestamp).toBe(MOCK_TS);
    expect(e.actor).toBe(0);
    expect(e.commandNo).toBe(300);
  });

  it("mockStateDelta defaults to subject=1, one CFLAG:0 +1", () => {
    const e = mockStateDelta();
    expect(e.kind).toBe("STATE_DELTA");
    expect(e.subject).toBe(1);
    expect(e.fields).toEqual([{ namespace: "CFLAG", id: 0, delta: 1 }]);
  });

  it("mockTimeTick / mockFlagChanged / mockDialogueDue are well-typed", () => {
    expect(mockTimeTick().kind).toBe("TIME_TICK");
    expect(mockFlagChanged().kind).toBe("FLAG_CHANGED");
    expect(mockDialogueDue().kind).toBe("DIALOGUE_DUE");
  });
});

describe("schemas/types — AgentIntent factory contracts", () => {
  it("mockAllIntentKinds returns one of each kind", () => {
    const intents: AgentIntent[] = mockAllIntentKinds();
    expect(intents.map((i) => i.kind).sort()).toEqual(
      [...AGENT_INTENT_KINDS].sort(),
    );
  });

  it("mockIssueCommandIntent accepts an optional variant", () => {
    const noVariant: IssueCommandIntent = mockIssueCommandIntent();
    expect(noVariant.variant).toBeUndefined();
    const withVariant = mockIssueCommandIntent(0, 300, { charaNum: 1, code: "1" });
    expect(withVariant.variant).toEqual({ charaNum: 1, code: "1" });
  });

  it("mockProposeDialogueIntent wires a default candidate", () => {
    const intent: ProposeDialogueIntent = mockProposeDialogueIntent();
    expect(intent.candidate.charaNum).toBe(1);
    expect(intent.candidate.alternatives[0].lineRange).toBeNull();
  });

  it("mockNoopIntent carries a reason", () => {
    const intent: NoopIntent = mockNoopIntent("agent decided to wait");
    expect(intent.kind).toBe("NOOP");
    expect(intent.reason).toBe("agent decided to wait");
  });

  it("mockOverrideScheduleIntent ships mixed deterministic + agent slots", () => {
    const intent: OverrideScheduleIntent = mockOverrideScheduleIntent();
    const slots = intent.schedule.slots;
    expect(slots.filter((s) => s.source === "deterministic").length).toBe(2);
    expect(slots.filter((s) => s.source === "agent").length).toBe(1);
  });
});

describe("schemas/types — WorldSnapshot structural readonly", () => {
  it("mockEmptyWorldSnapshot has the 9 expected fields, two of which are null", () => {
    const snap: WorldSnapshot = mockEmptyWorldSnapshot();
    expect(snap.takenAt).toBe(MOCK_TS);
    expect(snap.charas).toEqual([]);
    expect(snap.flagUniverse).toEqual([]);
    expect(snap.commandCatalog).toEqual([]);
    expect(snap.functionIndex).toEqual([]);
    expect(snap.kojoMap).toEqual([]);
    expect(snap.genericHandlers).toEqual([]);
    expect(snap.timeOfDay).toBeNull();
    expect(snap.locationMap).toBeNull();
  });
});

describe("schemas/types — DialogueCandidate lineRange is nullable", () => {
  it("mockDialogueCandidate uses null lineRange (2.3-kojo deferred body parsing)", () => {
    const cd: DialogueCandidate = mockDialogueCandidate();
    expect(cd.alternatives.every((a) => a.lineRange === null)).toBe(true);
  });
});
