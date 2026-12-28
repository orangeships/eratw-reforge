/**
 * Build the resource manifest used by the deterministic generated-mob portrait
 * renderer. The upstream CSV files contain packed-sheet crop coordinates and
 * the destination offset for each 180x180 character layer. This script copies
 * the referenced WebP sheets into the Web app and emits a name -> crop map.
 *
 * Upstream is read-only. Only `web/public/mob-portraits/` and the generated
 * `web/app/game/mob-portraits.bundle.json` are written.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(here, "../../web/public/mob-portraits");
const bundleFile = path.resolve(here, "../../web/app/game/mob-portraits.bundle.json");
const PARTS_DIR = path.join("resources", "MISC", "モブ子パーツ関連");
const SOURCE_FILES = ["kaoru_set.csv.txt", "MOB.csv.txt"] as const;

interface MobPortraitAsset {
  readonly src: string;
  readonly rect: readonly [number, number, number, number];
  readonly offset: readonly [number, number];
}

function resolveProjectRoot(): string {
  const flagIndex = process.argv.indexOf("--project-root");
  if (flagIndex >= 0 && process.argv[flagIndex + 1]) {
    return path.resolve(process.argv[flagIndex + 1]!);
  }
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

function parseLine(line: string): { name: string; src: string; asset: MobPortraitAsset } | null {
  const fields = line.split(",").map((field) => field.trim());
  if (fields.length < 8 || !fields[0] || fields[0].startsWith(";")) return null;
  const [name, src, x, y, width, height, offsetX, offsetY] = fields;
  const numbers = [x, y, width, height, offsetX, offsetY].map((value) => Number(value));
  if (!name || !src || numbers.some((value) => !Number.isFinite(value))) return null;
  const [cropX, cropY, cropWidth, cropHeight, targetX, targetY] = numbers;
  if (cropWidth! <= 0 || cropHeight! <= 0) return null;
  return {
    name,
    src,
    asset: {
      src: "",
      rect: [cropX!, cropY!, cropWidth!, cropHeight!],
      offset: [targetX!, targetY!],
    },
  };
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const partsDir = path.join(projectRoot, PARTS_DIR);
  const assets = new Map<string, { sourceFile: string; asset: MobPortraitAsset }>();
  const sourceOutputNames = new Map<string, string>();

  for (const sourceName of SOURCE_FILES) {
    const csvFile = path.join(partsDir, sourceName);
    const text = await fs.readFile(csvFile, "utf8");
    for (const line of text.split(/\r?\n/u)) {
      const parsed = parseLine(line);
      if (!parsed || assets.has(parsed.name)) continue;
      const sourceNameOnly = path.basename(parsed.src.replaceAll("/", path.sep));
      const sourceFile = path.join(partsDir, sourceNameOnly);
      if (!(await exists(sourceFile))) continue;
      const outputName = sourceOutputNames.get(sourceFile) ?? sourceNameOnly;
      sourceOutputNames.set(sourceFile, outputName);
      assets.set(parsed.name, {
        sourceFile,
        asset: { ...parsed.asset, src: `mob-portraits/${outputName}` },
      });
    }
  }

  await fs.mkdir(outputDir, { recursive: true });
  for (const [sourceFile, outputName] of sourceOutputNames) {
    await fs.copyFile(sourceFile, path.join(outputDir, outputName));
  }

  const bundle: Record<string, MobPortraitAsset> = {};
  for (const [name, entry] of [...assets.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    bundle[name] = entry.asset;
  }
  await fs.mkdir(path.dirname(bundleFile), { recursive: true });
  await fs.writeFile(bundleFile, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  console.log(`build-mob-portraits: ${Object.keys(bundle).length} layers, ${sourceOutputNames.size} sheets`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
