import { describe, expect, it } from "vitest";
import { collectKojoRosterMatrix } from "../../../scripts/build-kojo-roster-matrix.js";
import {
  KOJO_ROSTER_MATRIX,
  KOJO_ROSTER_MATRIX_SUMMARY,
} from "../../../runtime/kojo/roster-matrix.generated.js";
import { CONFIGURED_ROSTER_IDS } from "../../../runtime/world/configured-roster.js";
import { isKojoAiFallbackEligible } from "../../../runtime/kojo/ai-fallback.js";

describe("generated KOJO roster matrix", () => {
  it("matches the current configured roster, index, and browser bundle", async () => {
    const current = await collectKojoRosterMatrix();
    expect(current.entries).toEqual(KOJO_ROSTER_MATRIX);
    expect(current.summary).toEqual(KOJO_ROSTER_MATRIX_SUMMARY);
  }, 30_000);

  it("classifies every configured character without treating no content as a gate failure", () => {
    expect(KOJO_ROSTER_MATRIX.map((entry) => entry.charaNum)).toEqual([
      ...CONFIGURED_ROSTER_IDS,
    ]);
    // Content totals evolve with authored imports. Freshness is checked against
    // the generator above; classification must still partition the roster.
    expect(KOJO_ROSTER_MATRIX_SUMMARY.configuredCharacters).toBe(CONFIGURED_ROSTER_IDS.length);
    expect(
      KOJO_ROSTER_MATRIX_SUMMARY.routable
      + KOJO_ROSTER_MATRIX_SUMMARY.indexedNoContent
      + KOJO_ROSTER_MATRIX_SUMMARY.notAuthored,
    ).toBe(CONFIGURED_ROSTER_IDS.length);
    expect(
      KOJO_ROSTER_MATRIX
        .filter((entry) => entry.availability === "indexed-no-content")
        .map((entry) => entry.charaNum),
    ).toEqual([3, 8, 20, 21, 114, 115, 116, 136, 137, 138, 152]);
    expect(
      KOJO_ROSTER_MATRIX
        .filter((entry) => entry.availability === "not-authored")
        .map((entry) => entry.charaNum),
    ).toEqual([145, 155, 156, 157, 158, 161, 162, 163, 164, 165]);
  });

  it("gives every routable character a deterministic sample route", () => {
    for (const entry of KOJO_ROSTER_MATRIX) {
      if (entry.availability === "routable") {
        expect(entry.sample).toBeDefined();
        expect(entry.indexedEntries).toBeGreaterThan(0);
        expect(entry.bundledEntries).toBeGreaterThan(0);
      } else {
        expect(entry.sample).toBeUndefined();
        expect(entry.bundledEntries).toBe(0);
      }
    }
  });

  it("indexes every bundled variant, category sample, and authored choice route", () => {
    const variants = KOJO_ROSTER_MATRIX.flatMap((entry) => entry.variants);
    const routableVariants = variants.filter(
      (variant) => variant.availability === "routable",
    );
    expect(routableVariants).toHaveLength(KOJO_ROSTER_MATRIX_SUMMARY.routableVariants);
    expect(
      routableVariants.reduce(
        (total, variant) => total + variant.samples.length,
        0,
      ),
    ).toBe(KOJO_ROSTER_MATRIX_SUMMARY.routeSamples);

    const categories = new Set(
      routableVariants.flatMap((variant) =>
        variant.samples.map((sample) => sample.category),
      ),
    );
    expect([...categories].sort()).toEqual([
      "COMMAND",
      "COUNTER",
      "DIARY",
      "ENCOUNTER",
      "EVENT",
      "IRAI",
      "MARK",
      "PALAM",
      "SP_EVENT",
    ]);

    const choiceRoutes = KOJO_ROSTER_MATRIX.flatMap((entry) =>
      entry.variants.flatMap((variant) =>
        variant.choiceRoutes.map((route) => ({
          charaNum: entry.charaNum,
          variantCode: variant.variantCode,
          route,
        })),
      ),
    );
    expect(choiceRoutes).toHaveLength(KOJO_ROSTER_MATRIX_SUMMARY.choiceRoutes);
    expect(
      choiceRoutes.reduce(
        (total, entry) => total + (entry.route.choiceNodes ?? 0),
        0,
      ),
    ).toBe(KOJO_ROSTER_MATRIX_SUMMARY.choiceNodes);
  });

  it("permits AI fallback only for a genuinely unauthored route", () => {
    expect(isKojoAiFallbackEligible("not-authored")).toBe(true);
    expect(isKojoAiFallbackEligible("gated")).toBe(false);
    expect(isKojoAiFallbackEligible("unsupported")).toBe(false);
    expect(isKojoAiFallbackEligible("resolved")).toBe(false);
  });
});
