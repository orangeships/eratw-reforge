import { describe, expect, it } from "vitest";
import {
  DAYTIME_DAILY_BATCH_LIMIT,
  DAYTIME_GLOBAL_GAP_TICKS,
  DAYTIME_MIN_GAP_TICKS,
  DaytimeBatchPacer,
} from "./daytime-pacing.js";

const DAY = 1_440;
/** First tick of game day 6 (tick = dayIndex * 1440 + minute of day). */
const BASE = 6 * DAY;

describe("DaytimeBatchPacer", () => {
  it("admits a fresh character and then defers the same character within its gap", () => {
    const pacer = new DaytimeBatchPacer();
    expect(pacer.admit([3], 6, BASE, 1)).toEqual([3]);
    expect(pacer.admit([3], 6, BASE + DAYTIME_MIN_GAP_TICKS - 1, 1)).toEqual([]);
    expect(pacer.admit([3], 6, BASE + DAYTIME_MIN_GAP_TICKS, 1)).toEqual([3]);
  });

  it("enforces the per-character hard ceiling for the whole game day", () => {
    const pacer = new DaytimeBatchPacer();
    const admitted: number[] = [];
    for (let slot = 0; slot < DAYTIME_DAILY_BATCH_LIMIT; slot += 1) {
      admitted.push(...pacer.admit([7], 6, BASE + slot * DAYTIME_MIN_GAP_TICKS, 2));
    }
    expect(admitted).toEqual(Array(DAYTIME_DAILY_BATCH_LIMIT).fill(7));
    expect(pacer.remainingToday(7)).toBe(0);
    // Plenty of game time left in the day, and the ceiling still holds.
    expect(pacer.admit([7], 6, BASE + DAY - 1, 2)).toEqual([]);
  });

  it("spends the ceiling evenly instead of in one burst", () => {
    const pacer = new DaytimeBatchPacer();
    const firstHour = pacer.admit([7], 6, BASE, 2);
    expect(firstHour).toEqual([7]);
    // Every later tick inside the same gap is deferred, so the six daily
    // batches land on six separate slots rather than six calls in one minute.
    for (let offset = 1; offset < DAYTIME_MIN_GAP_TICKS; offset += 37) {
      expect(pacer.admit([7], 6, BASE + offset, 2)).toEqual([]);
    }
    expect(pacer.remainingToday(7)).toBe(DAYTIME_DAILY_BATCH_LIMIT - 1);
  });

  it("fans a crowd out with the global gap instead of firing on one tick", () => {
    const pacer = new DaytimeBatchPacer();
    expect(pacer.admit([1, 2], 6, BASE, 2)).toEqual([1]);
    expect(pacer.admit([1, 2], 6, BASE + DAYTIME_GLOBAL_GAP_TICKS - 1, 2)).toEqual([]);
    expect(pacer.admit([2], 6, BASE + DAYTIME_GLOBAL_GAP_TICKS, 2)).toEqual([2]);
  });

  it("serves the longest-waiting character first when only one slot is available", () => {
    const pacer = new DaytimeBatchPacer();
    expect(pacer.admit([5], 6, BASE, 1)).toEqual([5]);
    // Both are eligible once 5's gap has passed, but 6 has never run, so the
    // single slot this tick goes to 6 rather than to the character that just
    // went. Otherwise a busy character could starve a quiet one indefinitely.
    expect(pacer.admit([5, 6], 6, BASE + DAYTIME_MIN_GAP_TICKS, 2)).toEqual([6]);
  });

  it("gives a character a fresh ceiling on the next game day", () => {
    const pacer = new DaytimeBatchPacer();
    for (let slot = 0; slot < DAYTIME_DAILY_BATCH_LIMIT; slot += 1) {
      pacer.admit([7], 6, BASE + slot * DAYTIME_MIN_GAP_TICKS, 2);
    }
    expect(pacer.admit([7], 6, BASE + DAY - 1, 2)).toEqual([]);
    expect(pacer.admit([7], 7, BASE + DAY, 2)).toEqual([7]);
    expect(pacer.remainingToday(7)).toBe(DAYTIME_DAILY_BATCH_LIMIT - 1);
  });

  it("admits nothing without a free concurrency slot", () => {
    const pacer = new DaytimeBatchPacer();
    expect(pacer.admit([1, 2], 6, BASE, 0)).toEqual([]);
    expect(pacer.remainingToday(1)).toBe(DAYTIME_DAILY_BATCH_LIMIT);
  });

  it("de-duplicates candidates and reports its own state", () => {
    const pacer = new DaytimeBatchPacer();
    expect(pacer.admit([4, 4, 4], 6, BASE, 8)).toEqual([4]);
    expect(pacer.snapshot()).toEqual({
      dayIndex: 6,
      startedToday: { 4: 1 },
      remainingToday: { 4: DAYTIME_DAILY_BATCH_LIMIT - 1 },
    });
    pacer.reset();
    expect(pacer.snapshot()).toEqual({ dayIndex: null, startedToday: {}, remainingToday: {} });
    expect(pacer.admit([4], 6, BASE, 8)).toEqual([4]);
  });

  it("keeps the day budget honest across a backwards load (older save)", () => {
    const pacer = new DaytimeBatchPacer();
    for (let slot = 0; slot < DAYTIME_DAILY_BATCH_LIMIT; slot += 1) {
      pacer.admit([7], 8, BASE + slot * DAYTIME_MIN_GAP_TICKS, 2);
    }
    expect(pacer.remainingToday(7)).toBe(0);
    // Loading a save from the previous day is a different day index, so the
    // budget resets with the clock rather than carrying over.
    expect(pacer.admit([7], 7, BASE - DAY, 2)).toEqual([7]);
  });
});
