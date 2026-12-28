/**
 * Phase 8.1+8.3 — clock + scheduler-clock tests.
 *
 * Pins:
 *   - 1500ms real time = 1 in-game minute (MS_PER_TICK).
 *   - TIME_TICK event emitted with the new tickValue.
 *   - Scheduler delegates time advancement to the clock.
 */

import { describe, it, expect } from "vitest";
import { tickClock, advanceClock, applyEraTimeAdjustment, MS_PER_TICK } from "../../../runtime/world/clock.js";
import { runSchedulerTick } from "../../../runtime/world/scheduler.js";
import { emptyCharaSlotState, buildCharaSlot, type GameState } from "../../../runtime/state/index.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { BASE_ID, CFLAG_ID, TCVAR_ID, FLAG_ID } from "../../../runtime/state/settlement.js";

const NOW = () => 0;

function makeState(
  tickValue: number = 0,
  reimuLocation: string = "神社",
  masterLocation: string = "神社",
): GameState {
  return {
    // hourOfDay derived from tickValue (not hardcoded) so it stays
    // internally consistent — the weather-system hour-band-cross
    // detector (clock.ts::runWeatherSystemTick) compares this against
    // the post-advance hourOfDay, and a mismatched fixture value was
    // tripping a false "band crossed" narration event.
    time: {
      tickValue,
      dayIndex: Math.floor(tickValue / 1440),
      hourOfDay: Math.floor(((tickValue % 1440) + 1440) % 1440 / 60),
    },
    master: { charaNum: 0, location: masterLocation, state: emptyCharaSlotState() },
    charas: {
      1: buildCharaSlot(
        {
          id: 1, name: "博丽 灵梦", callName: "灵梦",
          BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {},
          relations: {}, unresolved: [],
        },
        reimuLocation,
      ),
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("tickClock", () => {
  it("recovers fractional TSP through the frozen-earth fragment across split time and loaded saves", () => {
    const seed = makeState(600);
    seed.items = { 998: 1 };
    seed.master.state.BASE[BASE_ID.TSP] = 10;
    seed.master.state.MAXBASE[BASE_ID.TSP] = 1250;
    const uninterrupted = structuredClone(seed);
    advanceClock(uninterrupted, 47, NOW);
    advanceClock(seed, 13, NOW);
    expect(seed.master.state.BASE[BASE_ID.TSP]).toBe(11);
    expect(seed.permafrostRecovery).toEqual({ minutes: 3, thousandths: 250 });
    const loaded = migrateGameState(JSON.parse(JSON.stringify(seed)), makeState()).state;
    advanceClock(loaded, 34, NOW);
    expect(loaded.master.state.BASE[BASE_ID.TSP]).toBe(15);
    expect(loaded.permafrostRecovery).toEqual(uninterrupted.permafrostRecovery);
    expect(loaded.items?.[998]).toBe(1);
    loaded.master.state.BASE[BASE_ID.TSP] = 1250;
    advanceClock(loaded, 1, NOW);
    expect(loaded.permafrostRecovery).toBeUndefined();
  });
  it("advances tickValue by floor(realMs / MS_PER_TICK)", () => {
    const s = makeState(0);
    const out = tickClock(s, MS_PER_TICK * 3 + 200, NOW);
    expect(out.state.time.tickValue).toBe(3);
    expect(out.events).toHaveLength(1);
    expect(out.events[0]!.kind).toBe("TIME_TICK");
  });

  it("emits no event when realMs < MS_PER_TICK", () => {
    const s = makeState(0);
    const out = tickClock(s, MS_PER_TICK - 1, NOW);
    expect(out.state.time.tickValue).toBe(0);
    expect(out.events).toHaveLength(0);
  });
});

describe("advanceClock — midnight crossing fires runDayEnd", () => {
  it("fires runDayEnd on a midnight cross (wage cashout + dayIndex)", () => {
    const s = makeState(1430);
    s.time.dayIndex = 0;
    s.money = 1000;
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    const out = advanceClock(s, 20, NOW); // 1430 → 1450 (crosses 1440)
    expect(out.state.time.tickValue).toBe(1450);
    expect(out.state.time.dayIndex).toBe(1);
    expect(out.state.time.hourOfDay).toBe(0); // 00:00..00:59
    // runDayEnd cashed the wage + cleared the credit.
    expect(out.state.money).toBe(1500);
    expect(out.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
    // Events: 1 TIME_TICK + 1 wage NARRATION.
    expect(out.events.some((e) => e.kind === "TIME_TICK")).toBe(true);
    expect(out.events.filter((e) => e.kind === "NARRATION")).toHaveLength(1);
  });

  it("fires runDayEnd once per crossed midnight (2 days, single wage)", () => {
    const s = makeState(100);
    s.time.dayIndex = 0;
    s.money = 1000;
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    s.flagStore[FLAG_ID.祈願内容] = 201;
    const out = advanceClock(s, 3000, NOW); // 100 → 3100 (crosses 1440 + 2880)
    expect(out.state.time.dayIndex).toBe(2);
    // Only the 1st crossing cashes 500 (runDayEnd cleared TCVAR); 2nd cashes 0.
    expect(out.state.money).toBe(1500);
    expect(out.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
    // Gate reset is idempotent — still 0 after 2 crossings.
    expect(out.state.flagStore[FLAG_ID.祈願内容]).toBe(0);
    // Exactly one wage NARRATION (only 1st day had wages).
    expect(out.events.filter((e) => e.kind === "NARRATION")).toHaveLength(1);
  });

  it("applies a negative ERA TIME correction without rewinding DAY or repeating day-end", () => {
    const s = makeState(1439);
    s.money = 1000;
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;

    advanceClock(s, 2, NOW); // 1439 → 1441; DAY 0 settles once
    expect(s.time.dayIndex).toBe(1);
    expect(s.money).toBe(1500);

    const corrected = applyEraTimeAdjustment(s, -4, NOW);
    expect(corrected.state.time).toMatchObject({
      tickValue: 1437,
      dayIndex: 1,
      hourOfDay: 23,
    });
    expect(corrected.events).toEqual([{
      kind: "TIME_TICK",
      timestamp: 0,
      tickValue: 1437,
    }]);

    const caughtUp = advanceClock(s, 4, NOW); // TIME -4 → 1 on the same DAY
    expect(caughtUp.state.time).toMatchObject({ tickValue: 1441, dayIndex: 1 });
    expect(caughtUp.state.money).toBe(1500);
    expect(caughtUp.events.filter((event) => event.kind === "NARRATION")).toHaveLength(0);
  });

  it("no day-end fires when no midnight is crossed", () => {
    const s = makeState(100);
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    const out = advanceClock(s, 200, NOW); // 100 → 300, no cross
    expect(out.state.time.dayIndex).toBe(0);
    expect(out.state.money).toBe(99999); // unchanged (no cashout)
    expect(out.events).toHaveLength(1); // TIME_TICK only
  });

  it("no-op on <= 0 minutes (returns no events, state untouched)", () => {
    const s = makeState(100);
    const out = advanceClock(s, 0, NOW);
    expect(out.state.time.tickValue).toBe(100);
    expect(out.events).toHaveLength(0);
  });

  // Parity QA P-16 — time is frozen during 時間停止.
  it("freezes the clock while 時間停止 is active (no advance, no events)", () => {
    const s = makeState(600);
    s.charas[1]!.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    s.charas[1]!.state.BASE[BASE_ID.絶頂余韻] = 300;
    s.flagStore[FLAG_ID.時間停止] = 1;
    const out = advanceClock(s, 30, NOW);
    expect(out.state.time.tickValue).toBe(600); // frozen
    expect(s.charas[1]!.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(300);
    expect(out.events).toHaveLength(0);
  });

  it("resumes the clock once 時間停止 is cleared", () => {
    const s = makeState(600);
    s.flagStore[FLAG_ID.時間停止] = 0;
    const out = advanceClock(s, 30, NOW);
    expect(out.state.time.tickValue).toBe(630); // normal advance
  });

  it("expires ordinary companion timers from elapsed game time and clears the master mirror", () => {
    const s = makeState(600);
    s.master.state.CFLAG[CFLAG_ID.同行] = 60;
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;

    advanceClock(s, 20, NOW);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(40);
    expect(s.master.state.CFLAG[CFLAG_ID.同行]).toBe(40);

    advanceClock(s, 40, NOW);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(s.master.state.CFLAG[CFLAG_ID.同行]).toBe(0);
  });

  it("does not expire a companion while the pair is on a date", () => {
    const s = makeState(600);
    s.master.state.CFLAG[CFLAG_ID.同行] = 60;
    s.master.state.CFLAG[CFLAG_ID.约会中] = 2;
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    s.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 2;

    advanceClock(s, 120, NOW);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(60);
    expect(s.master.state.CFLAG[CFLAG_ID.同行]).toBe(60);
  });
});

describe("H afterglow follows world time", () => {
  it("decays the master's afterglow as well as NPC afterglow", () => {
    const s = makeState(100);
    s.master.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    s.master.state.BASE[BASE_ID.絶頂余韻] = 300;
    s.master.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 100;

    advanceClock(s, 15, NOW);

    expect(s.master.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(285);
    expect(s.master.state.BASE[BASE_ID.絶頂余韻]).toBe(285);
  });

  it("continues decaying after an H session ends, outside SOURCE_CHECK", () => {
    const s = makeState(100);
    const target = s.charas[1]!;
    target.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    target.state.BASE[BASE_ID.Ｖ絶頂余韻] = 60;
    target.state.BASE[BASE_ID.絶頂余韻] = 300;

    advanceClock(s, 15, NOW);

    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(251);
    expect(target.state.BASE[BASE_ID.Ｖ絶頂余韻]).toBe(0);
    expect(target.state.BASE[BASE_ID.絶頂余韻]).toBe(251);
  });

  it("holds the ten-minute buffer and decays only the time beyond it", () => {
    const s = makeState(100);
    const target = s.charas[1]!;
    target.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    target.state.BASE[BASE_ID.絶頂余韻] = 300;
    target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 100;

    advanceClock(s, 10, NOW);
    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(300);
    expect(target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]).toBe(100);

    advanceClock(s, 5, NOW);
    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(285);
    expect(target.state.BASE[BASE_ID.絶頂余韻]).toBe(285);
    expect(target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]).toBe(0);
  });

  it("preserves buffer age across a signed ERA time correction", () => {
    const s = makeState(104);
    const target = s.charas[1]!;
    target.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    target.state.BASE[BASE_ID.絶頂余韻] = 300;
    target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 100;

    applyEraTimeAdjustment(s, -4, NOW);
    expect(s.time.tickValue).toBe(100);
    expect(target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]).toBe(96);

    advanceClock(s, 10, NOW);
    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(288);
    expect(target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]).toBe(0);
  });

  it("reaches the same afterglow state across chunked time and save restore", () => {
    const uninterrupted = makeState(100);
    const wholeTarget = uninterrupted.charas[1]!;
    wholeTarget.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    wholeTarget.state.BASE[BASE_ID.Ｖ絶頂余韻] = 120;
    wholeTarget.state.BASE[BASE_ID.絶頂余韻] = 300;
    wholeTarget.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 98;
    advanceClock(uninterrupted, 15, NOW);

    let resumed = makeState(100);
    const splitTarget = resumed.charas[1]!;
    splitTarget.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    splitTarget.state.BASE[BASE_ID.Ｖ絶頂余韻] = 120;
    splitTarget.state.BASE[BASE_ID.絶頂余韻] = 300;
    splitTarget.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 98;
    advanceClock(resumed, 5, NOW);
    resumed = migrateGameState(
      JSON.parse(JSON.stringify(resumed)),
      makeState(100),
    ).state;
    advanceClock(resumed, 10, NOW);

    const resumedTarget = resumed.charas[1]!;
    expect(resumed.time.tickValue).toBe(uninterrupted.time.tickValue);
    expect(resumedTarget.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(wholeTarget.state.BASE[BASE_ID.Ｃ絶頂余韻]);
    expect(resumedTarget.state.BASE[BASE_ID.Ｖ絶頂余韻]).toBe(wholeTarget.state.BASE[BASE_ID.Ｖ絶頂余韻]);
    expect(resumedTarget.state.BASE[BASE_ID.絶頂余韻]).toBe(wholeTarget.state.BASE[BASE_ID.絶頂余韻]);
    expect(resumedTarget.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]).toBe(wholeTarget.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]);
    expect(resumedTarget.state.TCVAR[TCVAR_ID.絶頂余韻_DECAY_REMAINDER]).toBe(wholeTarget.state.TCVAR[TCVAR_ID.絶頂余韻_DECAY_REMAINDER]);
  });
});

describe("runSchedulerTick", () => {
  it("advances time + emits TIME_TICK", () => {
    const s = makeState(0);
    const out = runSchedulerTick(s, MS_PER_TICK * 5, NOW);
    expect(out.state.time.tickValue).toBe(5);
    expect(out.events.some((e) => e.kind === "TIME_TICK")).toBe(true);
  });

  it("applies natural anger drift once to each progressed character", () => {
    const s = makeState(0, "神社:本堂", "神社");
    s.charas[1]!.state.BASE[BASE_ID.憤怒] = 100;
    s.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 0;

    const out = runSchedulerTick(s, MS_PER_TICK * 10, NOW);

    expect(out.state.time.tickValue).toBe(10);
    // BASE自然変動: 100 - trunc(10*5/(0+1)) = 50. A second application
    // in the same scheduler interval would incorrectly drive this to 0.
    expect(out.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(50);
  });

});
