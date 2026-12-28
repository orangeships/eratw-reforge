import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  findKojoCategoryRoute,
  isStructuredKojoCategory,
} from "../../../runtime/kojo/category-routes.js";
import { KOJO_CATEGORY_ROUTES } from "../../../runtime/kojo/category-routes.generated.js";
import { collectKojoCategoryRoutes } from "../../../scripts/build-kojo-category-routes.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");

describe("generated kojo category routes", () => {
  it("matches the current index and browser bundle", async () => {
    expect(await collectKojoCategoryRoutes(repoRoot)).toEqual(
      KOJO_CATEGORY_ROUTES,
    );
  }, 20_000);

  it("declares every audited message category exactly once", () => {
    expect(KOJO_CATEGORY_ROUTES.map((route) => route.category)).toEqual([
      "ENCOUNTER",
      "SP_EVENT",
      "CUSTOM_EVENT",
      "EVENT",
      "COMMAND",
      "COUNTER",
      "PALAM",
      "MARK",
      "DIRECT",
      "EXTRASOURCE",
      "FLAGSETTING",
      "ONABARE",
      "SUCCESS",
      "PERMISSION",
      "LOST_VIRGIN_STOP",
      "CHILD",
      "DANMAKU",
      "IRAI",
      "GIFT",
      "DAILY",
      "DIARY",
      "MUSHI_BATTLE",
      "GRAVITY",
      "SUIKA",
      "ODEKAKE",
      "SEX_FRIEND",
      "BEFORETRAIN",
      "PANCHIRA",
      "REV_PANCHIRA",
      "ENDING",
      "CUSTOM_TALENT",
      "SHOP_BUTTON_CONDITION",
      "SHOP_BUTTON",
      "KOJO_VERSION",
      "COM",
      "COMMAND_ASSISTANT",
      "CHECK",
      "IMAGE",
      "IMAGE_EX",
      "OVERRIDE_COMMAND",
    ]);
    expect(new Set(KOJO_CATEGORY_ROUTES.map((route) => route.category)).size)
      .toBe(KOJO_CATEGORY_ROUTES.length);
  });

  it("records IRAI as a role-and-scene indexed transition route", () => {
    expect(findKojoCategoryRoute(KOJO_CATEGORY_ROUTES, "IRAI")).toMatchObject({
      indexed: true,
      bundled: true,
      resolver: "structured",
      requires: ["role", "scene", "iraiId", "client-id", "local-id", "target", "variant", "state"],
      indexedEntries: 6391,
      bundledEntries: 5786,
    });
    expect(isStructuredKojoCategory(KOJO_CATEGORY_ROUTES, "IRAI")).toBe(true);
  });

  it("records MARK as a real indexed, bundled transition route", () => {
    expect(findKojoCategoryRoute(KOJO_CATEGORY_ROUTES, "MARK")).toMatchObject({
      indexed: true,
      bundled: true,
      resolver: "structured",
      indexedEntries: 119,
      bundledEntries: 113,
    });
  });

  it("records COUNTER as a TCVAR:20-indexed, bundled transition route", () => {
    expect(findKojoCategoryRoute(KOJO_CATEGORY_ROUTES, "COUNTER")).toMatchObject({
      indexed: true,
      bundled: true,
      resolver: "structured",
      requires: ["counter-action-id", "target", "variant", "state"],
      indexedEntries: 7491,
      bundledEntries: 7059,
    });
    expect(isStructuredKojoCategory(KOJO_CATEGORY_ROUTES, "COUNTER")).toBe(true);
  });

  it("records PALAM with exact phase/detail route keys", () => {
    expect(findKojoCategoryRoute(KOJO_CATEGORY_ROUTES, "PALAM")).toMatchObject({
      indexed: true,
      bundled: true,
      resolver: "structured",
      requires: ["palam-phase", "palam-detail", "target", "variant", "state"],
      indexedEntries: 3224,
      bundledEntries: 2981,
    });
    expect(isStructuredKojoCategory(KOJO_CATEGORY_ROUTES, "PALAM")).toBe(true);
  });

  it("keeps dispatcher-only categories visible and fail-closed", () => {
    expect(findKojoCategoryRoute(KOJO_CATEGORY_ROUTES, "COMMAND_ASSISTANT"))
      .toMatchObject({
        sourceDispatch: true,
        indexed: false,
        bundled: false,
        resolver: "not-supported",
        indexedEntries: 0,
        bundledEntries: 0,
      });
    expect(isStructuredKojoCategory(KOJO_CATEGORY_ROUTES, "COMMAND_ASSISTANT"))
      .toBe(false);
  });
});
