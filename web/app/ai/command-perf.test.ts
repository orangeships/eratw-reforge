import { beforeEach, describe, expect, it } from "vitest";
import {
  beginCommandTiming,
  commandTimingCounts,
  commandTimingRecords,
  resetCommandTimingsForTests,
} from "./command-perf.js";
import { recordKojoPerformance } from "../../../modernization/runtime/kojo/performance.js";

describe("command-perf", () => {
  beforeEach(() => resetCommandTimingsForTests());

  it("captures a Runtime window without changing or resetting existing kojo counters", () => {
    recordKojoPerformance("parse", 100);
    const timing = beginCommandTiming(300, 1);
    timing.markRuntimeStarted();
    recordKojoPerformance("read", 2);
    recordKojoPerformance("parse", 3);
    recordKojoPerformance("resolve", 8);
    recordKojoPerformance("clone", 4);
    timing.markRuntimeFinished();
    timing.finish("authored");
    expect(commandTimingRecords()[0]!.runtime?.kojo).toEqual({ read: 2, parse: 3, resolve: 8, clone: 4 });
  });

  it("records an authored command from begin to finish with settle=total and no AI segments", () => {
    const timing = beginCommandTiming(302, 1);
    timing.markSettled();
    timing.finish("authored");
    const [record] = commandTimingRecords();
    expect(record).toMatchObject({ commandNo: 302, target: 1, route: "authored", outcome: "success" });
    expect(record!.settleMs).toBeGreaterThan(0);
    expect(record!.prepareMs).toBe(0);
    expect(record!.totalMs).toBeGreaterThanOrEqual(record!.settleMs);
    expect(record!.ai).toBeNull();
  });

  it("records an AI command with segment timings and separates prepare from settle", () => {
    const timing = beginCommandTiming(300, 2);
    timing.markSettled();
    timing.markPrepared();
    timing.finish("ai", {
      preparationMs: 1, stateContextMs: 0.5, firstTokenMs: 100, providerMs: 150, parseMs: 0.5, providerCalls: 1,
    });
    const [record] = commandTimingRecords();
    expect(record!.route).toBe("ai");
    expect(record!.ai).toMatchObject({ firstTokenMs: 100, providerMs: 150, providerCalls: 1 });
    expect(record!.totalMs).toBeGreaterThanOrEqual(record!.settleMs);
  });

  it("marks abandoned handles as errors and drops unfinished ones", () => {
    beginCommandTiming(302).fail("ai");
    beginCommandTiming(303); // early-return path: never finished, never recorded
    const records = commandTimingRecords();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ commandNo: 302, outcome: "error" });
  });

  it("caps the ring at 40 records, newest first", () => {
    for (let index = 0; index < 45; index++) {
      const timing = beginCommandTiming(index);
      timing.markSettled();
      timing.finish("authored");
    }
    const records = commandTimingRecords();
    expect(records).toHaveLength(40);
    expect(records[0]!.commandNo).toBe(44);
    expect(records.at(-1)!.commandNo).toBe(5);
  });

  it("counts records by route and outcome without aggregating timings", () => {
    const ai = beginCommandTiming(302);
    ai.markSettled();
    ai.finish("ai", {
      preparationMs: 2, stateContextMs: 1, firstTokenMs: 100, providerMs: 150, parseMs: 1, providerCalls: 1,
    });
    const authored = beginCommandTiming(301);
    authored.finish("authored");
    beginCommandTiming(300).fail("ai");
    expect(commandTimingCounts()).toEqual({ total: 3, ai: 1, authored: 1, errors: 1 });
  });
});
