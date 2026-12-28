import { describe, expect, it } from "vitest";
import { buildInitialState } from "../../../../web/app/state/game-state-store.js";
import {
  MAX_DAILY_ACTIVITIES,
  MAX_DAILY_LOCATIONS,
  MAX_LEDGER_DAYS,
  ensureCurrentAgentLedgerDay,
  finalizeAgentDailyLedgerDay,
  getAgentDailyCharacterRecord,
  recordAgentDailyActivity,
  recordAgentDailyLocationVisit,
  recordAgentDailyWorldInterval,
  validateAgentStoryClaim,
} from "../../../runtime/agent/daily-ledger.js";
import { recordDialogueSignal } from "../../../runtime/agent/recorder.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";

function enabledState() {
  const state = buildInitialState(1);
  state.agentRuntime!.settings.masterEnabled = true;
  ensureCurrentAgentLedgerDay(state);
  return state;
}

describe("AgentDailyLedgerV1", () => {
  it("is a complete no-op while Agent Runtime is disabled", () => {
    const state = buildInitialState(1);
    recordAgentDailyWorldInterval(state, 480, 510);
    recordAgentDailyLocationVisit(state, 1, "神社:境内", 510);
    expect(state.agentRuntime!.dailyLedger.days).toEqual([]);
  });

  it("does not count the day-start room as visited and keeps first-arrival order", () => {
    const state = enabledState();
    const initial = state.charas[1]!.location;
    expect(getAgentDailyCharacterRecord(state, 0, 1)?.initialLocation).toBe(initial);
    expect(getAgentDailyCharacterRecord(state, 0, 1)?.visitedLocations).toEqual([]);

    recordAgentDailyLocationVisit(state, 1, "神社:境内", 500);
    recordAgentDailyLocationVisit(state, 1, "神社:居間", 520);
    recordAgentDailyLocationVisit(state, 1, "神社:境内", 540);

    expect(getAgentDailyCharacterRecord(state, 0, 1)?.visitedLocations.map((entry) => entry.location))
      .toEqual(["神社:境内", "神社:居間"]);
  });

  it("records only positive-duration co-location, including NPC-NPC without the player", () => {
    const state = enabledState();
    state.master.location = "神社:倉庫";
    state.charas[1]!.location = "神社:境内";
    state.charas[2]!.location = "神社:境内";
    recordAgentDailyWorldInterval(state, 480, 480);
    recordAgentDailyWorldInterval(state, 480, 510);

    const one = getAgentDailyCharacterRecord(state, 0, 1)!;
    expect(one.encounters).toHaveLength(1);
    expect(one.encounters[0]).toMatchObject({ startTick: 480, endTick: 510, participants: [2] });
    expect(getAgentDailyCharacterRecord(state, 0, 2)?.encounters[0]?.participants).toEqual([1]);
    expect(one.encounters.some((entry) => entry.participants.includes(0))).toBe(false);
  });

  it("records work, free roaming, and deterministic player-command dialogue facts", () => {
    const state = enabledState();
    const slot = state.charas[1]!;
    slot.state.CFLAG[CFLAG_ID.行动] = 5;
    slot.state.CFLAG[CFLAG_ID.职种] = 7;
    recordAgentDailyWorldInterval(state, 480, 510);
    slot.state.CFLAG[CFLAG_ID.行动] = 0;
    state.freeActions = { 1: { type: 3, remainingMinutes: 30 } };
    recordAgentDailyWorldInterval(state, 510, 520);
    state.time.tickValue = 540;
    recordDialogueSignal(state, 1, "COM#300 dialogue", "主人公来找我说了会儿话。", 520);

    const activities = getAgentDailyCharacterRecord(state, 0, 1)!.activities;
    expect(activities.map((entry) => entry.kind)).toEqual(["work", "roam", "player-command-dialogue"]);
    expect(activities[2]!.label).toContain("主人公");
    expect(activities[2]).toMatchObject({ startTick: 520, endTick: 540 });
  });

  it("splits a real command activity at midnight instead of dropping it", () => {
    const state = enabledState();
    recordAgentDailyActivity(state, 1, {
      kind: "player-command-dialogue",
      startTick: 1435,
      endTick: 1445,
      location: "神社:居間",
      label: "跨日命令对话",
      participants: [0],
    });
    expect(getAgentDailyCharacterRecord(state, 0, 1)!.activities[0]).toMatchObject({ startTick: 1435, endTick: 1440 });
    expect(getAgentDailyCharacterRecord(state, 1, 1)!.activities[0]).toMatchObject({ startTick: 1440, endTick: 1445 });
  });

  it("finalizes structured favor/trust/intimacy/attitude and relationship-trait evidence", () => {
    const state = enabledState();
    const slot = state.charas[1]!;
    slot.state.CFLAG[CFLAG_ID.好感度] = (slot.state.CFLAG[CFLAG_ID.好感度] ?? 0) + 2000;
    slot.state.CFLAG[CFLAG_ID.信頼度] = (slot.state.CFLAG[CFLAG_ID.信頼度] ?? 0) + 500;
    slot.state.TALENT[TALENT_ID.思慕] = 1;
    finalizeAgentDailyLedgerDay(state, 0, 1440);

    const record = getAgentDailyCharacterRecord(state, 0, 1)!;
    expect(record.relationshipEnd?.traits.affection).toBe(true);
    expect(record.relationshipEnd?.attitude).toBeTypeOf("number");
    expect(record.relationshipChanges.map((entry) => entry.field)).toEqual(expect.arrayContaining(["favor", "trust", "stage", "affection"]));
  });

  it("applies deterministic first-kept caps and retains only the latest three days", () => {
    const state = enabledState();
    for (let index = 0; index < MAX_DAILY_ACTIVITIES + 10; index++) {
      recordAgentDailyActivity(state, 1, {
        kind: "roam", startTick: 480 + index, endTick: 480 + index,
        location: `地点${index}`, label: `行动${index}`,
      });
    }
    for (let index = 0; index < MAX_DAILY_LOCATIONS + 10; index++) {
      recordAgentDailyLocationVisit(state, 1, `地点${index}`, 600 + index);
    }
    expect(getAgentDailyCharacterRecord(state, 0, 1)?.activities).toHaveLength(MAX_DAILY_ACTIVITIES);
    expect(getAgentDailyCharacterRecord(state, 0, 1)?.visitedLocations).toHaveLength(MAX_DAILY_LOCATIONS);
    expect(getAgentDailyCharacterRecord(state, 0, 1)?.activities[0]?.label).toBe("行动0");

    for (let day = 1; day <= 4; day++) {
      state.time.dayIndex = day;
      state.time.tickValue = day * 1440 + 10;
      ensureCurrentAgentLedgerDay(state);
    }
    expect(state.agentRuntime!.dailyLedger.days).toHaveLength(MAX_LEDGER_DAYS);
    expect(state.agentRuntime!.dailyLedger.days.map((entry) => entry.dayIndex)).toEqual([2, 3, 4]);
  });

  it("validates feasible anchors and rejects nonexistent co-location claims", () => {
    const state = enabledState();
    const slot = state.charas[1]!;
    recordAgentDailyActivity(state, 1, {
      kind: "roam", startTick: 500, endTick: 560, location: slot.location, label: "散步",
    });
    const record = getAgentDailyCharacterRecord(state, 0, 1)!;
    const anchor = record.activities[0]!;
    expect(validateAgentStoryClaim(state, record, {
      startTick: 510, endTick: 530, location: slot.location, participants: [], anchorIds: [anchor.id],
    })).toEqual({ valid: true });
    expect(validateAgentStoryClaim(state, record, {
      startTick: 510, endTick: 530, location: slot.location, participants: [2], anchorIds: [anchor.id],
    })).toMatchObject({ valid: false, reason: "participants were not co-located" });
  });
});
