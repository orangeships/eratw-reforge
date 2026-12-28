/**
 * DAY-CYCLE-PLAN §S1 + §S2 — morning-phase table + pipeline entry guards.
 *
 * §S1 (pure move) pins:
 *   1. `MORNING_PHASES` order is the contract — the emitted-event order in
 *      `finishPlayerSleep` depends on it. Any reorder is a behavior change
 *      and must be a deliberate slice, not an accident.
 *   2. Every phase declares its upstream `BEFORETRAIN.ERB` anchor (non-empty)
 *      so a new subsystem can find its insertion slot against real anchors.
 *
 * §S2 pins the declared behavior additions:
 *   3. `runMorning` is pipeline-level same-day idempotent (`morningRanDay`).
 *   4. `openEyes` clears the sleep session, wakes the master in their 私室,
 *      and (via `pinClockToMinute`) never rewinds the clock.
 *
 * Deeper behavior (which phase fires under which deps, what it emits) is
 * covered by the sleep*.test.ts suites via `finishPlayerSleep`.
 */

import { describe, it, expect } from "vitest";
import { MORNING_PHASES, runMorning, openEyes, stubRng } from "../../../runtime/world/day-cycle.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { Qol_Dates } from "../../../runtime/state/personal-history.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../runtime/state/tflag.js";
import { FARM_ITEM } from "../../../runtime/state/farm.js";
import { ITEM_ID, itemCount } from "../../../runtime/state/items.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { runOutingDepartureEvents, resolveOutingEventSession, outingEventOpportunitySet } from "../../../runtime/world/outing-events.js";

function makeState(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 2 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}


describe("DAY-CYCLE §S1 — MORNING_PHASES table", () => {
  it("pins the phase order (the emitted-event order contract)", () => {
    expect(MORNING_PHASES.map((p) => p.id)).toEqual([
      "panty-gap-replenish",
      "work-setup",
      "estrus-cycle",
      "date-intentions",
      "visit-flags",
      "encounter",
      "commission",
      "insect-foraging",
      "miracle-mallet",
      "rabbit-day-outfit",
      "dayevent-day",
      "ohayo",
      "festival-morning",
    ]);
  });

  it("every phase carries a non-empty upstream BEFORETRAIN anchor", () => {
    for (const phase of MORNING_PHASES) {
      expect(phase.upstream, phase.id).toBeTruthy();
      expect(phase.upstream, phase.id).toMatch(/BEFORETRAIN\.ERB/);
    }
  });

  it("every phase declares only supported dependency gates", () => {
    for (const phase of MORNING_PHASES) {
      for (const n of phase.needs) {
        expect(["router", "rng"], phase.id).toContain(n);
      }
    }
  });

  it("runMorning with no router/rng still runs both deterministic daily refills", () => {
    const state = makeState();
    const events = runMorning(state, { now: () => 0 });
    expect(events).toHaveLength(2);
    expect(events[0]!.kind).toBe("NARRATION");
    expect(events[0]!.text).toContain("收藏隙间");
    expect(events[1]!.text).toContain("易书");
    expect(itemCount(state, ITEM_ID.易書)).toBe(20);
  });

  it("stubRng is deterministic (int→0, next→0.5)", () => {
    const rng = stubRng();
    expect(rng.int(100)).toBe(0);
    expect(rng.next()).toBe(0.5);
  });
});

describe("DAY-CYCLE §P9 — Personal History reconciliation in runMorning", () => {
  it("stamps 初次见面 for an already-met NPC on the morning it first holds", () => {
    const state = makeState();
    state.time.dayIndex = 3;
    state.time.tickValue = 3 * 1440 + 480;
    state.charas[1] = {
      charaNum: 1,
      callName: "霊夢",
      location: "神社",
      state: emptyCharaSlotState(),
    };
    state.charas[1].state.CFLAG[CFLAG_ID.认识] = 1; // met
    // No deps: every router/rng phase is skipped, but reconciliation still runs.
    runMorning(state, { now: () => 0 });
    expect(state.charasInfo?.[1]?.[Qol_Dates.Meet]).toBe(3);
  });

  it("does not stamp a category whose lock validator does not hold", () => {
    const state = makeState();
    state.charas[1] = { charaNum: 1, location: "神社", state: emptyCharaSlotState() };
    // 认识 == 0 → not met → 初次见面 stays unrecorded (0/undefined).
    runMorning(state, { now: () => 0 });
    expect(state.charasInfo?.[1]?.[Qol_Dates.Meet] ?? 0).toBe(0);
  });

  it("preserves the first-recorded day (does not overwrite on later mornings)", () => {
    const state = makeState();
    state.charas[1] = { charaNum: 1, location: "神社", state: emptyCharaSlotState() };
    state.charas[1].state.CFLAG[CFLAG_ID.认识] = 1;
    runMorning(state, { now: () => 0 }); // day 0 → stamp 0
    expect(state.charasInfo?.[1]?.[Qol_Dates.Meet]).toBe(0);
    state.time.dayIndex = 5;
    state.time.tickValue = 5 * 1440 + 480;
    runMorning(state, { now: () => 0 }); // day 5 → keep 0 (first-write-wins)
    expect(state.charasInfo?.[1]?.[Qol_Dates.Meet]).toBe(0);
  });
});

describe("DAY-CYCLE §S2 — runMorning idempotency + openEyes", () => {
  it("runMorning is same-day idempotent (2nd call same dayIndex → no-op)", () => {
    const state = makeState();
    expect(state.morningRanDay).toBeUndefined();
    runMorning(state, { now: () => 0 });
    expect(state.morningRanDay).toBe(0);
    // A 2nd wake path the same day (e.g. sleep then openEyes) must NOT re-run.
    const spy = { ran: false };
    const deps = {
      now: () => {
        spy.ran = true;
        return 0;
      },
    };
    const again = runMorning(state, deps);
    expect(again).toEqual([]);
  });

  it("runMorning runs again on a new dayIndex", () => {
    const state = makeState();
    runMorning(state, { now: () => 0 });
    expect(state.morningRanDay).toBe(0);
    state.time.dayIndex = 1;
    state.time.tickValue = 1440 + 480;
    runMorning(state, { now: () => 0 });
    expect(state.morningRanDay).toBe(1);
  });

  it("openEyes clears sleep, wakes in 私室, and never rewinds the clock", () => {
    const state = makeState();
    // New-game-like: asleep at 08:00 with a 07:00 wake minute, in a bedroom
    // that differs from the chosen 私室.
    state.homeLocation = "神社:自室";
    state.master.location = "神社:寝床";
    state.master.callName = "阿求"; // opening-wizard custom name
    state.masterWakeMinute = 420; // 07:00 — earlier than the 08:00 clock
    state.sleepSession = { startedAtTick: 480, requestedWakeMinute: 420, forced: false };
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;

    const events = openEyes(state, { now: () => 0, rng: stubRng() });

    expect(state.sleepSession).toBeNull();
    expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    expect(state.master.location).toBe("神社:自室");
    // Monotonic: pin to 420 <= current 480 → no rewind, clock stays at 480.
    expect(state.time.tickValue).toBe(480);
    expect(state.time.hourOfDay).toBe(8);
    // Morning pipeline ran (marks the day) + re-baselined the daily report.
    expect(state.morningRanDay).toBe(0);
    expect(state.daySnapshot).toEqual({});
    expect(state.daySettlementReport).toEqual([]);
    // The new-day narration is the last event and uses the custom name
    // (not a hardcoded "主人公") — this event bypasses the applyIntent
    // %CALLNAME% boundary, so day-cycle resolves the name itself.
    const last = events[events.length - 1]!;
    expect(last.kind).toBe("NARRATION");
    if (last.kind === "NARRATION") expect(last.text).toBe("阿求睁开眼睛，新的一天开始了。");
  });

  // Issues 3 & 4 (实玩反馈 2026-07-05): a date interrupted by sleep must not leave
  // CFLAG:约会中 / FLAG:约会道中 stuck (else 603 手を繋ぐ keeps showing off-date), and
  // the NEMUKE() wake stamp must be anchored on the [100] 睁开眼睛 path too (else the
  // 402/417 sleepiness gates drift).
  it("brings an unrewarded rescue back the next morning just once across a save", () => {
    const s = makeState();
    const opportunity = outingEventOpportunitySet(s, "outing-departure");
    s.acceptedEventRankings = [{ setId: opportunity.setId, contextHash: opportunity.contextHash,
      dayIndex: 0, channel: "outing-departure", candidateIds: [6], acceptedAtTick: 480 }];
    const paused = runOutingDepartureEvents(s, stubRng()).state;
    const helped = resolveOutingEventSession(paused, { eventId: 6, value: "rescue" });
    expect(helped.events.some(e => e.kind === "NARRATION" && e.text.includes("耗时 60"))).toBe(true);
    const loaded = migrateGameState(helped.state, makeState()).state;
    const item = loaded.animalVisit?.species === "狐狸" ? ITEM_ID.運動飲料 : FARM_ITEM.肥料;
    expect(loaded.animalVisit?.day).toBe(1);
    loaded.time.dayIndex = 1;
    expect(runMorning(loaded, { now: () => 1 }).some(e => e.kind === "NARRATION" && e.text.includes("迟来的谢礼"))).toBe(true);
    runMorning(loaded, { now: () => 1 });
    expect(loaded.animalVisit).toBeUndefined();
    expect(itemCount(loaded, item)).toBe(2);
  });

  it("preserves a return invitation when waking away from home and charges time only after acceptance", () => {
    const state = makeState();
    state.homeLocation = "神社:倉庫";
    state.master.location = "人間之里";
    state.outing = { startedAtTick: 420, mapId: 2 };
    const opportunity = outingEventOpportunitySet(state, "outing-return");
    state.acceptedEventRankings = [{
      setId: opportunity.setId,
      contextHash: opportunity.contextHash,
      channel: "outing-return",
      dayIndex: opportunity.dayIndex,
      candidateIds: [2],
      acceptedAtTick: state.time.tickValue,
    }];

    const events = openEyes(state, { now: () => 0, rng: stubRng() });

    expect(state.outing).toBeNull();
    expect(state.time.tickValue).toBe(480);
    expect(state.master.location).toBe(state.homeLocation);
    expect(state.acceptedEventRankings).toEqual([]);
    expect(state.outingEventSession).toMatchObject({ kind: "outing-choice", eventId: 2 });
    const refused = resolveOutingEventSession(state, { eventId: 2, value: "decline" });
    expect(refused.state.time.tickValue).toBe(480);
    const accepted = resolveOutingEventSession(state, { eventId: 2, value: "accept" });
    expect(accepted.state.time.tickValue).toBeGreaterThanOrEqual(510);
    expect(events.some((entry) => entry.kind === "NARRATION")).toBe(true);
  });

  it("openEyes ends an over-slept date and anchors the NEMUKE wake stamp", () => {
    const state = makeState();
    state.homeLocation = "神社:自室";
    state.master.location = "神社:寝床";
    state.masterWakeMinute = 420;
    state.time.tickValue = 480;
    state.sleepSession = { startedAtTick: 480, requestedWakeMinute: 420, forced: false };
    state.master.state.CFLAG[CFLAG_ID.约会中] = 2; // still "on a date" at bedtime
    setTflag(state, TFLAG_ID.约会道中, 30); // mid-stroll
    state.flagStore[FLAG_ID.デート相手] = 1;

    openEyes(state, { now: () => 0, rng: stubRng() });

    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(getTflag(state, TFLAG_ID.约会道中)).toBe(0);
    expect(state.flagStore[FLAG_ID.デート相手]).toBe(0);
    expect(getTflag(state, TFLAG_ID.あなた起床)).toBe(state.time.tickValue);
  });
});
