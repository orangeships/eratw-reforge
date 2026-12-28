import { describe, expect, it } from "vitest";
import baseline from "../../../runtime/kojo/kojo-effect-coverage-baseline.json";
import report from "../../../docs/KOJO-EFFECT-COVERAGE.json";

describe("kojo effect coverage guard", () => {
  it("does not regress below the committed safe-effect baseline", () => {
    expect(report.coverageRatio).toBeGreaterThanOrEqual(baseline.minimumCoverageRatio);
    expect(report.unsupportedEffects).toBeLessThanOrEqual(baseline.maximumUnsupportedEffects);
    expect(report.trees).toBeGreaterThanOrEqual(baseline.minimumTreeCount);
  });

  it("covers every approved direct operation family in the current bundle", () => {
    expect(report.byOperation.set).toBeGreaterThan(0);
    expect(report.byOperation.add).toBeGreaterThan(0);
    expect(report.byOperation["set-bit"]).toBeGreaterThan(0);
    expect(report.byOperation["clear-bit"]).toBeGreaterThan(0);
    expect(report.byOperation["display-name"]).toBeGreaterThan(0);
    expect(report.byOperation["fish-ledger"]).toBeGreaterThan(0);
  });

  it("classifies every unsupported occurrence into an actionable bucket", () => {
    const classified = report.unsupportedByCategory.reduce((sum, entry) => sum + entry.count, 0);
    expect(classified).toBe(report.unsupportedEffects);
    // The only remaining syntax bucket is the eight authored CHECK_PHOTO
    // selectors. They are outside the deterministic dialogue slice and stay
    // explicitly fail-closed until the photo string host is modelled.
    expect(report.nonDirectEffectCount).toBe(8);
    expect(report.unsupportedByCategory).toEqual(expect.arrayContaining([
      expect.objectContaining({
        category: "selector-structure",
        count: 8,
        scope: "syntax",
      }),
    ]));
    expect(report.deferredCallCount).toBeGreaterThan(0);
    expect(report.unsupportedByCategory).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "helper-call" }),
      expect.objectContaining({ category: "local-variable" }),
      expect.objectContaining({ category: "string-state" }),
      expect.objectContaining({ category: "result-state" }),
      expect.objectContaining({ category: "state-assignment-expression" }),
    ]));
    expect(report.unsupportedByCategory.some((entry) => entry.category === "dynamic-target")).toBe(false);
    expect(report.unsupportedByCategory.some((entry) => entry.category === "compound-assignment")).toBe(false);
  });
});
