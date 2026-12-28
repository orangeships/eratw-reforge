import { describe, expect, it } from "vitest";
import {
  AGENT_DAYTIME_PROMPT_VERSION,
  DAYTIME_SCHEMA_FAILURE_SUMMARY_LIMIT,
  DaytimeFailureGuard,
  daytimeFailureFingerprint,
} from "./daytime-guard.js";

describe("daytime failure guard", () => {
  it("keys a batch by prompt version, character, and order-independent evidence ids", () => {
    expect(daytimeFailureFingerprint({ charaNum: 7, observationIds: ["b", "a", "b"] }))
      .toBe(`${AGENT_DAYTIME_PROMPT_VERSION}:7:a,b`);
    expect(daytimeFailureFingerprint({ charaNum: 7, observationIds: ["a", "b"], promptVersion: "next" }))
      .not.toBe(daytimeFailureFingerprint({ charaNum: 7, observationIds: ["a", "b"] }));
  });

  it("suppresses the same schema-failed batch until evidence or prompt changes", () => {
    const guard = new DaytimeFailureGuard();
    const failed = daytimeFailureFingerprint({ charaNum: 1, observationIds: ["obs-1"] });
    const newEvidence = daytimeFailureFingerprint({ charaNum: 1, observationIds: ["obs-1", "obs-2"] });

    expect(guard.shouldSkip(failed, 100)).toBe(false);
    guard.recordFailure(failed, "schema", 100);
    // A repeat failure of the same fingerprint does not double-count.
    const repeat = guard.recordFailure(failed, "schema", 101);
    expect(repeat.distinctSchemaFailures).toBe(1);
    expect(repeat.summaryDue).toBe(false);
    expect(guard.shouldSkip(failed, 100 + 60 * 60 * 1000)).toBe(true);
    expect(guard.shouldSkip(newEvidence, 100)).toBe(false);
  });

  it("emits one summary per threshold of distinct schema failures without pausing other batches", () => {
    const guard = new DaytimeFailureGuard();
    for (let index = 0; index < DAYTIME_SCHEMA_FAILURE_SUMMARY_LIMIT; index += 1) {
      const result = guard.recordFailure(`batch-${index}`, "schema", index);
      expect(result.summaryDue).toBe(index === DAYTIME_SCHEMA_FAILURE_SUMMARY_LIMIT - 1);
      expect(result.distinctSchemaFailures).toBe(index + 1);
    }
    // Isolation: a failing batch never blocks an unrelated one.
    expect(guard.shouldSkip("another-batch")).toBe(false);

    // Crossing the next threshold (6) emits exactly one more summary.
    const fourth = guard.recordFailure("batch-3", "schema", 4);
    expect(fourth.summaryDue).toBe(false);
    const fifth = guard.recordFailure("batch-4", "schema", 5);
    expect(fifth.summaryDue).toBe(false);
    const sixth = guard.recordFailure("batch-5", "schema", 6);
    expect(sixth.summaryDue).toBe(true);

    guard.reset();
    expect(guard.distinctSchemaFailures).toBe(0);
    expect(guard.shouldSkip("batch-0")).toBe(false);
  });

  it("gives transient non-schema failures a short cooldown", () => {
    const guard = new DaytimeFailureGuard();
    guard.recordFailure("network", "other", 1_000);
    expect(guard.shouldSkip("network", 1_000 + 29_999)).toBe(true);
    expect(guard.shouldSkip("network", 1_000 + 30_000)).toBe(false);
  });
});
