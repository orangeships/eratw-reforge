import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { projectCalendarAgenda } from "../../../runtime/world/calendar-agenda.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";

describe("world/calendar-agenda", () => {
  it("lists Monday cleaning only for characters in this save, including Yumeko if present", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 };
    const work = () => projectCalendarAgenda(state, 1)[0]!.items.filter(item => item.kind === "work");
    expect(work()).toEqual([]);
    state.charas[103] = { charaNum: 103, callName: "梦子", location: "人偶洋馆前", state: emptyCharaSlotState() };
    expect(work()).toEqual([expect.objectContaining({
      participantIds: [103], startMinute: 420, endMinute: 660, label: "清扫",
    })]);
  });

  it("merges deterministic festival, date and banquet state without mutation", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 24 * 1440 + 480, dayIndex: 24, hourOfDay: 8, season: 4, date: 25 };
    state.charas[1] = {
      charaNum: 1,
      callName: "灵梦",
      location: "博丽神社",
      state: emptyCharaSlotState(),
    };
    state.worldEvents = [
      {
        kind: "date-plan",
        id: "date-1",
        partner: 1,
        seed: 1,
        phase: "scheduled",
        createdAtTick: state.time.tickValue,
        scheduledStartTick: 25 * 1440 + 600,
        location: "人间之里",
      },
      {
        kind: "banquet",
        id: "banquet-1",
        templateId: 1,
        seed: 2,
        venue: "博丽神社",
        scheduledStartTick: 24 * 1440 + 1080,
        forcedEndTick: 25 * 1440,
        phase: "scheduled",
        participants: [1],
        hosts: [1],
        guests: [],
        excluded: [],
        workRemaining: {},
        cleanupRemaining: {},
        initialScale: 1,
        finalScale: 1,
      },
    ];
    const snapshot = structuredClone(state);

    const days = projectCalendarAgenda(state, 2);

    expect(days[0]?.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "festival", label: "聖誕節" }),
      expect.objectContaining({ kind: "banquet", worldEventId: "banquet-1" }),
    ]));
    expect(days[1]?.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "date", participantIds: [1], worldEventId: "date-1" }),
    ]));
    expect(state).toEqual(snapshot);
  });

  it("wraps winter day 31 to spring day 1", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 0, dayIndex: 0, hourOfDay: 0, season: 4, date: 31 };
    const days = projectCalendarAgenda(state, 2);
    expect(days.map((day) => [day.season, day.date])).toEqual([[4, 31], [1, 1]]);
  });
});
