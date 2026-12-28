import { describe, expect, expectTypeOf, it } from "vitest";
import type { BrowserKojoVariant } from "../../../../web/app/game/kojo-router.js";
import { collectKojoBundleRoots, KOJO_COVERAGE_KEYS } from "../../../runtime/kojo/coverage-roots.js";
import { analyzeKojoEffectCoverage } from "../../../runtime/kojo/effect-coverage.js";
import type { KojoNode } from "../../../runtime/kojo/types.js";

describe("coverage scopes", () => {
  it("covers every production route group exactly once", () => {
    expectTypeOf<typeof KOJO_COVERAGE_KEYS[number]>().toEqualTypeOf<Extract<keyof BrowserKojoVariant, `by${string}`>>();
    expect(new Set(KOJO_COVERAGE_KEYS).size).toBe(KOJO_COVERAGE_KEYS.length);
  });

  it("counts personal checks as operations without corrupting totals", () => {
    const check: KojoNode = { type: "effect", effect: { kind: "personal-success", line: 1, helper: "mokou" } };
    const bundle = { byChara: { "61": { variants: { "0": { bySuccess: { "300": check } } } } } };
    expect(analyzeKojoEffectCoverage(bundle, "all")).toMatchObject({
      trees: 1, supportedEffects: 1, coverageRatio: 1, byOperation: { "personal-success": 1 },
    });
    expect(analyzeKojoEffectCoverage(bundle).trees).toBe(0);
  });

  it("counts each variant and its SUCCESS checks without inflating the historical gate", () => {
    const node: KojoNode = { type: "unsupported-effect", raw: "CSTR:UNKNOWN", line: 1, reason: "no subject" };
    const group = { "1": node };
    const variant = {
      byCommand: group, byEventArm: group, bySpEvent: group, byDiaryText: group, byDiaryHappens: group,
      byEncounter: node, byDiaryExist: node, byDiaryBeforeCheck: node, byDiaryAfterCheck: node,
      byScom: group, byDailyEvent: group, byCounter: group, byPalam: group, byMinigame: group, bySuccess: group,
      byDayEventCondition: node, byIraiBlocked: node, byUpdate: node, byRoomDescription: node, byMark: node, byCatchAll: node,
      byIrai: { "1001": { CLIENT: { before: node } } },
    };
    const bundle = { byChara: { "1": { ...variant, variants: { "0": variant, "1": variant } } } };
    const withGuest = { ...bundle, guestSpeakers: { "104": { variants: { "0": variant } } } };
    expect(collectKojoBundleRoots(withGuest)).toHaveLength(18);
    expect(collectKojoBundleRoots(withGuest, "all")).toHaveLength(46);
    expect(collectKojoBundleRoots(bundle)).toHaveLength(18);
    expect(collectKojoBundleRoots(bundle, "all")).toHaveLength(44);
    expect(analyzeKojoEffectCoverage(bundle)).toMatchObject({ trees: 18, unsupportedEffects: 18 });
    expect(analyzeKojoEffectCoverage(bundle, "all")).toMatchObject({ trees: 44, unsupportedEffects: 44 });
  });
});
