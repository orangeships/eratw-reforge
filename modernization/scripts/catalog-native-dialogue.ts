import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import {
  catalogNativeDialogueRoutes,
  type NativeDialogueRouteSource,
} from "../importer/kojo/native-catalog.js";

interface FuncLocation {
  readonly filePath: string;
  readonly funcName: string;
}

interface IndexedVariant {
  readonly variantCode?: string;
  readonly label?: string;
  readonly commands?: Record<string, FuncLocation>;
  readonly events?: Record<string, FuncLocation>;
  readonly spEvents?: Record<string, FuncLocation>;
  readonly encounter?: FuncLocation;
  readonly mark?: FuncLocation;
  readonly counters?: Record<string, FuncLocation>;
  readonly palams?: Record<string, FuncLocation>;
}

interface KojoIndex {
  readonly projectRoot: string;
  readonly variants: Record<string, IndexedVariant[]>;
}

interface CatalogCharacter {
  readonly charaNum: number;
  readonly variantCode: string;
  readonly variantLabel: string;
  readonly routes: readonly ReturnType<typeof catalogNativeDialogueRoutes>[number][];
  readonly missingIndexedFunctions: readonly string[];
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

function sourceRoutes(variant: IndexedVariant): Array<NativeDialogueRouteSource & FuncLocation> {
  const routes: Array<NativeDialogueRouteSource & FuncLocation> = [];
  const add = (family: string, entries: Record<string, FuncLocation> | undefined) => {
    for (const [key, location] of Object.entries(entries ?? {})) {
      routes.push({ family, key, functionName: location.funcName, filePath: location.filePath });
    }
  };
  add("COMMAND", variant.commands);
  add("EVENT", variant.events);
  add("SP_EVENT", variant.spEvents);
  add("COUNTER", variant.counters);
  add("PALAM", variant.palams);
  if (variant.encounter) routes.push({ family: "ENCOUNTER", key: "ENCOUNTER", functionName: variant.encounter.funcName, filePath: variant.encounter.filePath });
  if (variant.mark) routes.push({ family: "MARK", key: "MARK", functionName: variant.mark.funcName, filePath: variant.mark.filePath });
  return routes;
}

async function catalogCharacter(index: KojoIndex, charaNum: number, variantCode: string): Promise<CatalogCharacter> {
  const variant = index.variants[String(charaNum)]?.find((candidate) =>
    (candidate.variantCode ?? "") === variantCode,
  );
  if (!variant) throw new Error(`No index variant ${charaNum}/${variantCode || "default"}`);
  const routes = sourceRoutes(variant);
  const byFile = new Map<string, typeof routes>();
  for (const route of routes) {
    const grouped = byFile.get(route.filePath) ?? [];
    grouped.push(route);
    byFile.set(route.filePath, grouped);
  }
  const cataloged = [] as ReturnType<typeof catalogNativeDialogueRoutes>;
  const found = new Set<string>();
  for (const [filePath, fileRoutes] of byFile) {
    const text = await readErbText(path.join(index.projectRoot, "ERB", "口上・メッセージ関連", filePath));
    const entries = catalogNativeDialogueRoutes(text, fileRoutes);
    for (const entry of entries) found.add(`${entry.family}:${entry.key}`);
    cataloged.push(...entries);
  }
  return {
    charaNum,
    variantCode,
    variantLabel: variant.label ?? "初始",
    routes: cataloged.sort((left, right) =>
      left.family.localeCompare(right.family) || left.key.localeCompare(right.key)),
    missingIndexedFunctions: routes
      .filter((route) => !found.has(`${route.family}:${route.key}`))
      .map((route) => `${route.family}:${route.key}:${route.functionName}`)
      .sort(),
  };
}

async function main(): Promise<void> {
  const index = JSON.parse(await readFile(path.join(repoRoot, "modernization/out/kojo-index.json"), "utf8")) as KojoIndex;
  const catalog = await Promise.all([
    catalogCharacter(index, 5, ""),
    catalogCharacter(index, 120, "1"),
  ]);
  console.log(JSON.stringify(catalog, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
