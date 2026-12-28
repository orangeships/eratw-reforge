import type { KojoNode } from "./types.js";

/** The historical migration gate measures nine categories. The full report
 * also visits secondary commands, commissions and other player hooks once
 * per real variant (the top-level default mirror is intentionally excluded). */
const originalMaps = ["byCommand", "byEventArm", "bySpEvent", "byDiaryText", "byDiaryHappens"] as const;
const originalSingles = ["byEncounter", "byDiaryExist", "byDiaryBeforeCheck", "byDiaryAfterCheck"] as const;
const otherMaps = ["byScom", "byDailyEvent", "byCounter", "byPalam", "byMinigame", "bySuccess"] as const;
const otherSingles = ["byDayEventCondition", "byIraiBlocked", "byUpdate", "byRoomDescription", "byMark", "byCatchAll"] as const;
export const KOJO_COVERAGE_KEYS = [
  ...originalMaps, ...originalSingles, ...otherMaps, ...otherSingles, "byIrai",
] as const;
type MapKey = typeof originalMaps[number] | typeof otherMaps[number];
type SingleKey = typeof originalSingles[number] | typeof otherSingles[number];
type Variant = Partial<Record<MapKey, Record<string, KojoNode>> & Record<SingleKey, KojoNode>> & {
  byIrai?: Record<string, Record<string, Record<string, KojoNode>>>;
};
export interface KojoBundleLike {
  byChara?: Record<string, { variants?: Record<string, Variant> }>;
  guestSpeakers?: Record<string, { variants?: Record<string, Variant> }>;
}

export type KojoCoverageScope = "historical" | "all";
export function collectKojoBundleRoots(bundle: KojoBundleLike, scope: KojoCoverageScope = "historical"): KojoNode[] {
  const out: KojoNode[] = [];
  const maps = scope === "all" ? [...originalMaps, ...otherMaps] : originalMaps;
  const singles = scope === "all" ? [...originalSingles, ...otherSingles] : originalSingles;
  for (const chara of Object.values(bundle.byChara ?? {})) {
    for (const variant of Object.values(chara.variants ?? {})) {
      for (const key of maps) {
        const group = variant[key];
        if (group) out.push(...Object.values(group));
      }
      for (const key of singles) {
        const node = variant[key];
        if (node) out.push(node);
      }
      if (scope === "all") {
        for (const roles of Object.values(variant.byIrai ?? {})) {
          for (const stages of Object.values(roles)) out.push(...Object.values(stages));
        }
      }
    }
  }
  if (scope === "all") {
    for (const guest of Object.values(bundle.guestSpeakers ?? {})) {
      for (const variant of Object.values(guest.variants ?? {})) {
        out.push(...Object.values(variant.byMinigame ?? {}));
        for (const roles of Object.values(variant.byIrai ?? {})) {
          for (const stages of Object.values(roles)) out.push(...Object.values(stages));
        }
      }
    }
  }
  return out;
}
