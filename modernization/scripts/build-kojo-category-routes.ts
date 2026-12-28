import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import type {
  KojoCategory,
  KojoCategoryRoute,
} from "../runtime/kojo/category-routes.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(here, "../..");
const DEFAULT_OUTPUT = path.resolve(
  here,
  "../runtime/kojo/category-routes.generated.ts",
);

interface IndexedVariant {
  commands?: Record<string, unknown>;
  successes?: Record<string, unknown>;
  minigames?: Record<string, unknown>;
  events?: Record<string, unknown>;
  dailyEvents?: Record<string, unknown>;
  spEvents?: Record<string, unknown>;
  encounter?: unknown;
  mark?: unknown;
  counters?: Record<string, unknown>;
  palams?: Record<string, unknown>;
  irai?: Record<string, Record<string, Record<string, unknown>>>;
  diaryExist?: unknown;
  diaryText?: Record<string, unknown>;
  diaryHappens?: Record<string, unknown>;
}

interface KojoIndexArtifact {
  variants?: Record<string, IndexedVariant[]>;
}

interface BundledVariant {
  byCommand?: Record<string, unknown>;
  byEventArm?: Record<string, unknown>;
  byDailyEvent?: Record<string, unknown>;
  bySuccess?: Record<string, unknown>;
  byMinigame?: Record<string, unknown>;
  bySpEvent?: Record<string, unknown>;
  byEncounter?: unknown;
  byMark?: unknown;
  byCounter?: Record<string, unknown>;
  byPalam?: Record<string, unknown>;
  byIrai?: Record<string, Record<string, Record<string, unknown>>>;
  byDiaryExist?: unknown;
  byDiaryText?: Record<string, unknown>;
  byDiaryHappens?: Record<string, unknown>;
}

interface BundledChara extends BundledVariant {
  variants?: Record<string, BundledVariant>;
}

interface KojoBundleArtifact {
  byChara?: Record<string, BundledChara>;
}

const STRUCTURED_CATEGORIES: readonly KojoCategory[] = [
  "COMMAND",
  "SUCCESS",
  "EVENT",
  "DAILY",
  "SUIKA",
  "MUSHI_BATTLE",
  "SP_EVENT",
  "ENCOUNTER",
  "DIARY",
  "IRAI",
  "MARK",
  "PALAM",
  "COUNTER",
];

const REQUIREMENTS: Readonly<Partial<Record<KojoCategory, readonly string[]>>> = {
  SUCCESS: ["commandNo", "target", "variant", "state"],
  COMMAND: ["commandNo", "target", "variant", "state"],
  EVENT: ["arm", "target", "args", "variant", "state"],
  SUIKA: ["stage", "target", "args", "variant", "state"],
  MUSHI_BATTLE: ["stage", "target", "args", "variant", "state"],
  DAILY: ["daily-event-id", "target", "args", "variant", "state"],
  SP_EVENT: ["subid", "target", "args", "variant", "state"],
  ENCOUNTER: ["arrival-or-wake-transition", "target", "variant", "state"],
  DIARY: ["page", "target", "variant", "state", "result-slots"],
  IRAI: ["role", "scene", "iraiId", "client-id", "local-id", "target", "variant", "state"],
  MARK: ["rebellion-mark-transition", "level", "target", "variant", "state"],
  PALAM: ["palam-phase", "palam-detail", "target", "variant", "state"],
  COUNTER: ["counter-action-id", "target", "variant", "state"],
};

interface DispatchCategory {
  category: KojoCategory;
  sourceLine: number;
}

/**
 * Read only the top-level CASE arms of KOJO_MESSAGE_SEND. Nested SELECTCASE
 * arms are deliberately ignored: they are implementation details of another
 * dispatcher and must not be mistaken for public message categories.
 */
function parseDispatchCategories(text: string): DispatchCategory[] {
  const seen = new Set<KojoCategory>();
  const categories: DispatchCategory[] = [];
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const match = /^(\t)CASE\s+(.+)$/.exec(rawLine.trimEnd());
    if (!match) continue;
    for (const quoted of match[2]!.matchAll(/"([^"]+)"/g)) {
      const category = quoted[1] as KojoCategory;
      if (seen.has(category)) continue;
      seen.add(category);
      categories.push({ category, sourceLine: index + 1 });
    }
  }
  return categories;
}

function countRecord(value: Record<string, unknown> | undefined): number {
  return value ? Object.keys(value).length : 0;
}

function countIrai(
  value: Record<string, Record<string, Record<string, unknown>>> | undefined,
): number {
  if (!value) return 0;
  return Object.values(value).reduce(
    (total, byRole) =>
      total + Object.values(byRole).reduce(
        (roleTotal, byScene) => roleTotal + Object.keys(byScene).length,
        0,
      ),
    0,
  );
}

function indexedCounts(index: KojoIndexArtifact): Partial<Record<KojoCategory, number>> {
  const counts = Object.fromEntries(
    STRUCTURED_CATEGORIES.map((category) => [category, 0]),
  ) as Record<KojoCategory, number>;

  for (const variants of Object.values(index.variants ?? {})) {
    for (const variant of variants) {
      counts.COMMAND += countRecord(variant.commands);
      counts.SUCCESS += countRecord(variant.successes);
      counts.EVENT += countRecord(variant.events);
      counts.DAILY += countRecord(variant.dailyEvents);
      if (variant.minigames?.SUIKA) counts.SUIKA++;
      if (variant.minigames?.MUSHI_BATTLE) counts.MUSHI_BATTLE++;
      counts.SP_EVENT += countRecord(variant.spEvents);
      counts.ENCOUNTER += variant.encounter ? 1 : 0;
      counts.MARK += variant.mark ? 1 : 0;
      counts.COUNTER += countRecord(variant.counters);
      counts.PALAM += countRecord(variant.palams);
      counts.IRAI += countIrai(variant.irai);
      counts.DIARY +=
        (variant.diaryExist ? 1 : 0) +
        countRecord(variant.diaryText) +
        countRecord(variant.diaryHappens);
    }
  }
  return counts;
}

function bundledCounts(bundle: KojoBundleArtifact): Partial<Record<KojoCategory, number>> {
  const counts = Object.fromEntries(
    STRUCTURED_CATEGORIES.map((category) => [category, 0]),
  ) as Record<KojoCategory, number>;

  for (const chara of Object.values(bundle.byChara ?? {})) {
    const variants = chara.variants ? Object.values(chara.variants) : [chara];
    for (const variant of variants) {
      counts.COMMAND += countRecord(variant.byCommand);
      counts.SUCCESS += countRecord(variant.bySuccess);
      counts.EVENT += countRecord(variant.byEventArm);
      counts.DAILY += countRecord(variant.byDailyEvent);
      if (variant.byMinigame?.SUIKA) counts.SUIKA++;
      if (variant.byMinigame?.MUSHI_BATTLE) counts.MUSHI_BATTLE++;
      counts.SP_EVENT += countRecord(variant.bySpEvent);
      counts.ENCOUNTER += variant.byEncounter ? 1 : 0;
      counts.MARK += variant.byMark ? 1 : 0;
      counts.COUNTER += countRecord(variant.byCounter);
      counts.PALAM += countRecord(variant.byPalam);
      counts.IRAI += countIrai(variant.byIrai);
      counts.DIARY +=
        (variant.byDiaryExist ? 1 : 0) +
        countRecord(variant.byDiaryText) +
        countRecord(variant.byDiaryHappens);
    }
  }
  return counts;
}

export async function collectKojoCategoryRoutes(
  repoRoot = DEFAULT_REPO_ROOT,
): Promise<KojoCategoryRoute[]> {
  const indexPath = path.join(repoRoot, "web/app/game/kojo-index.json");
  const bundlePath = path.join(repoRoot, "web/app/game/kojo.bundle.json");
  const [index, bundle] = await Promise.all([
    fs.readFile(indexPath, "utf8").then((text) => JSON.parse(text) as KojoIndexArtifact),
    fs.readFile(bundlePath, "utf8").then((text) => JSON.parse(text) as KojoBundleArtifact),
  ]);
  const dispatcher = await readErbText(path.join(
    repoRoot,
    "eratw-sub-modding-main",
    "ERB",
    "口上・メッセージ関連",
    "KOJO_MESSAGE.ERB",
  ));
  const dispatchCategories = parseDispatchCategories(dispatcher);
  const indexed = indexedCounts(index);
  const bundled = bundledCounts(bundle);

  return dispatchCategories.map(({ category, sourceLine }) => {
    const structured = STRUCTURED_CATEGORIES.includes(category);
    return {
      category,
      sourceDispatch: true,
      sourceLine,
      indexed: (indexed[category] ?? 0) > 0,
      bundled: (bundled[category] ?? 0) > 0,
      resolver: structured ? "structured" : "not-supported",
      requires: REQUIREMENTS[category] ?? ["dispatcher-category", "target", "state"],
      indexedEntries: indexed[category] ?? 0,
      bundledEntries: bundled[category] ?? 0,
    };
  });
}

function render(routes: readonly KojoCategoryRoute[]): string {
  return [
    "/**",
    " * GENERATED by `scripts/build-kojo-category-routes.ts` - do not edit.",
    " */",
    'import type { KojoCategoryRoute } from "./category-routes.js";',
    "",
    "export const KOJO_CATEGORY_ROUTES: readonly KojoCategoryRoute[] = ",
    `${JSON.stringify(routes, null, 2)} as const;`,
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const routes = await collectKojoCategoryRoutes();
  const output = render(routes);
  if (process.argv.includes("--check")) {
    const current = await fs.readFile(DEFAULT_OUTPUT, "utf8");
    if (current !== output) {
      throw new Error("Kojo category route inventory is stale.");
    }
    console.log(`validate-kojo-category-routes: ${routes.length} categories`);
    return;
  }
  await fs.writeFile(DEFAULT_OUTPUT, output, "utf8");
  console.log(`build-kojo-category-routes: ${routes.length} categories`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
