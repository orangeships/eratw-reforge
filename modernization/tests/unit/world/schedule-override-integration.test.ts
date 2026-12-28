/**
 * Schedule-provider seam × scheduler integration: an OVERRIDE_SCHEDULE
 * registered via applyIntent actually moves the NPC to the override location
 * when reprojectSchedules crosses into the active agent slot — and a barred
 * override (non-小人 → 虫籠) is dropped so the deterministic model runs instead
 * (the validator applies to schedule-driven moves). No LLM: the override is a
 * deterministic stated location, gated by @MAP_CAN_MOVE_0.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { applyIntent } from "../../../runtime/intent/index.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import {
  agentOverrideProvider,
  setScheduleProvider,
  clearScheduleOverrides,
} from "../../../runtime/world/schedule-provider.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import type { AgentIntent } from "../../../schemas/types.js";

const NOW = () => 1718467200000;

function stateWith留琴(tickValue: number): GameState {
  return {
    time: { tickValue, dayIndex: 0, hourOfDay: Math.floor(tickValue / 60), date: 1, season: 1 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      2: {
        charaNum: 2,
        callName: "留琴",
        location: "神社:小的倉庫",
        homeLocation: "神社:小的倉庫",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

beforeEach(() => {
  clearScheduleOverrides();
  setScheduleProvider(agentOverrideProvider);
});

describe("OVERRIDE_SCHEDULE × scheduler — override wins, barred falls back", () => {
  it("a registered agent override moves the NPC to the override location", () => {
    // 09:00 morning — 留琴 is not in her 18-21 cook window, so the deterministic
    // model would roam/home her. An agent override pins her at 境内 08:00-12:00.
    const state = stateWith留琴(480); // 08:00
    const intent: AgentIntent = {
      kind: "OVERRIDE_SCHEDULE",
      charaNum: 2,
      schedule: {
        charaNum: 2,
        slots: [{ startTime: 480, endTime: 720, activity: "神社:境内", source: "agent" }],
      },
    };
    applyIntent(state, intent, NOW); // registers the override (no time advance)

    // Advance time 09:00 → 10:00; the override slot is active at 10:00.
    reprojectSchedules(state, 540, 600, NOW);
    expect(state.charas[2]!.location).toBe("神社:境内");
    // setSlotLocation dual-writes CFLAG[300] (the position bridge).
    expect(state.charas[2]!.state.CFLAG[CFLAG_ID.現在位置]).toBeDefined();
  });

  it("a barred override (non-小人 → 虫籠) is dropped; deterministic model runs", () => {
    const state = stateWith留琴(480);
    const intent: AgentIntent = {
      kind: "OVERRIDE_SCHEDULE",
      charaNum: 2,
      schedule: {
        charaNum: 2,
        slots: [{ startTime: 480, endTime: 720, activity: "神社:小人的虫籠", source: "agent" }],
      },
    };
    applyIntent(state, intent, NOW);
    reprojectSchedules(state, 540, 600, NOW);
    // 留琴 (not 小人) cannot enter 虫籠 → override rejected → deterministic.
    // She must NOT have been routed into the barred room.
    expect(state.charas[2]!.location).not.toBe("神社:小人的虫籠");
  });

  it("with no override registered, behavior is unchanged (deterministic)", () => {
    // No OVERRIDE_SCHEDULE issued → provider returns null → deterministic model.
    // 留琴 at 08:00 (not her 18-21 work window): deterministic = roam or stay.
    const state = stateWith留琴(540);
    reprojectSchedules(state, 540, 600, NOW);
    // She remains a shrine room (roam never leaves 神社) — never an off-shrine
    // or barred location. The point: no override ⇒ deterministic path, unchanged.
    expect(state.charas[2]!.location.startsWith("神社:")).toBe(true);
  });
});
