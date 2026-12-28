import { describe, expect, it } from "vitest";
import { buildInitialState } from "../../../../web/app/state/game-state-store.js";
import type { DialogueRouter, KojoLine } from "../../../runtime/kojo/types.js";
import { createRng } from "../../../runtime/command/rng.js";
import { finishPlayerSleep } from "../../../runtime/command/handlers/sleep.js";
import { CFLAG_ID, setMasterCflag } from "../../../runtime/state/settlement.js";
import { advanceClock } from "../../../runtime/world/clock.js";
import { openEyes } from "../../../runtime/world/day-cycle.js";
import { mapIdOfLocation } from "../../../runtime/world/location-predicates.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";

const NOW = () => 0;

const noLines: KojoLine[] = [];
const noopRouter: DialogueRouter = {
  collect: () => noLines,
  resolveEventKojo: () => noLines,
  resolveSpEventKojo: () => noLines,
  resolveEncounterKojo: () => noLines,
  resolveDiaryKojo: () => noLines,
  hasDiaryKojo: () => false,
  resolveDiaryHappen: () => ({
    fired: false,
    resultSlot1: 0,
    resultSlot2: 0,
  }),
  resolveIraiKojo: () => noLines,
};

function expectRosterInsideBuiltMaps(state: ReturnType<typeof buildInitialState>) {
  const charas = Object.values(state.charas);
  expect(charas).toHaveLength(146);

  for (const slot of charas) {
    expect(slot.homeLocation, `chara ${slot.charaNum} home`).toBeTruthy();
    const locMapId = mapIdOfLocation(slot.location);
    const homeMapId = mapIdOfLocation(slot.homeLocation ?? "");
    expect(locMapId, `chara ${slot.charaNum} location ${slot.location}`).not.toBeNull();
    expect(homeMapId, `chara ${slot.charaNum} home ${slot.homeLocation}`).not.toBeNull();
    expect(locMapId!, `chara ${slot.charaNum} location map`).toBeGreaterThanOrEqual(0);
    expect(locMapId!, `chara ${slot.charaNum} location map`).toBeLessThanOrEqual(10);
    expect(homeMapId!, `chara ${slot.charaNum} home map`).toBeGreaterThanOrEqual(0);
    expect(homeMapId!, `chara ${slot.charaNum} home map`).toBeLessThanOrEqual(10);
  }
}

describe("full day-cycle smoke", () => {
  it("runs configured roster through wake, daytime scheduling, sleep settlement, and next morning", () => {
    const state = buildInitialState(0);
    const rng = createRng(12345);

    expectRosterInsideBuiltMaps(state);
    expect(Object.keys(state.daySnapshot ?? {})).toHaveLength(146);

    const day0Events = openEyes(state, { now: NOW, router: noopRouter, rng });
    expect(day0Events.length).toBeGreaterThan(0);
    expect(state.sleepSession).toBeNull();
    expect(state.morningRanDay).toBe(0);
    expect(Object.keys(state.daySnapshot ?? {})).toHaveLength(146);

    const oldTick = state.time.tickValue;
    advanceClock(state, 720, NOW);
    reprojectSchedules(state, oldTick, state.time.tickValue, NOW, {
      dialogueRouter: noopRouter,
      rng,
    });
    expect(state.time.tickValue).toBe(1200);
    expectRosterInsideBuiltMaps(state);

    state.sleepSession = {
      startedAtTick: state.time.tickValue,
      requestedWakeMinute: state.masterWakeMinute ?? 420,
      forced: false,
    };
    setMasterCflag(state, CFLAG_ID.睡眠, 1);

    const wakeEvents = finishPlayerSleep(state, NOW, noopRouter, rng);

    expect(wakeEvents.length).toBeGreaterThan(0);
    expect(state.sleepSession).toBeNull();
    expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    expect(state.time.dayIndex).toBe(1);
    expect(state.time.tickValue).toBe(1860);
    expect(state.morningRanDay).toBe(1);
    expect(Object.keys(state.daySnapshot ?? {})).toHaveLength(146);
    expect(state.daySettlementReport).toEqual(expect.any(Array));
    expect(state.nightReport).toEqual(expect.any(Array));
    expectRosterInsideBuiltMaps(state);
  });
});
