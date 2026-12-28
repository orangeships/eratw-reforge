import { describe, expect, it } from "vitest";
import baseline from "../../../runtime/kojo/kojo-predicate-coverage-baseline.json";
import report from "../../../docs/KOJO-PREDICATE-COVERAGE.json";
import { DEFAULT_KOJO_SYMBOLS } from "../../../runtime/kojo/symbol-table.js";

describe("kojo predicate coverage guard", () => {
  it("does not regress below the committed support floor", () => {
    expect(report.coverageRatio).toBeGreaterThanOrEqual(baseline.minimumCoverageRatio);
    expect(report.unsupportedByReason["unknown-symbol"]).toBeLessThanOrEqual(
      baseline.maximumUnknownSymbolCount,
    );
    expect(report.trees).toBeGreaterThanOrEqual(baseline.minimumTreeCount);
  });

  it("uses the upstream mark table instead of the old hand-written alias", () => {
    expect(DEFAULT_KOJO_SYMBOLS.MARK?.["快楽刻印"]).toBe(1);
    expect(DEFAULT_KOJO_SYMBOLS.MARK?.["不埒刻印"]).toBe(2);
  });
});
