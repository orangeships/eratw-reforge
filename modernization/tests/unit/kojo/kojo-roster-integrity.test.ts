import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import charaBundle from "../../../../web/app/game/charas.bundle.json";
import kojoIndex from "../../../../web/app/game/kojo-index.json";

interface IndexedVariant {
  files?: readonly string[];
  commands?: Record<string, unknown>;
  events?: Record<string, unknown>;
  spEvents?: Record<string, unknown>;
  encounter?: unknown;
  diaryExist?: unknown;
  diaryText?: Record<string, unknown>;
}

interface KojoIndexLike {
  charaNums: number[];
  variants: Record<string, IndexedVariant[]>;
}

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, "..", "..", "..", "..");

function sortedNumbers(values: Iterable<number>): number[] {
  return [...values].sort((a, b) => a - b);
}

function variantHasContent(variant: IndexedVariant): boolean {
  return (
    (variant.files?.length ?? 0) > 0 ||
    Object.keys(variant.commands ?? {}).length > 0 ||
    Object.keys(variant.events ?? {}).length > 0 ||
    Object.keys(variant.spEvents ?? {}).length > 0 ||
    Object.keys(variant.diaryText ?? {}).length > 0 ||
    variant.encounter !== undefined ||
    variant.diaryExist !== undefined
  );
}

function readTopLevelCharaNums(relativeFile: string): number[] {
  const text = fs.readFileSync(path.resolve(repoRoot, relativeFile), "utf8");
  const match = /"charaNums"\s*:\s*\[([\s\S]*?)\]/.exec(text);
  if (!match) throw new Error(`Missing top-level charaNums in ${relativeFile}`);
  return [...match[1]!.matchAll(/\b\d+\b/g)].map((m) => Number(m[0]));
}

describe("kojo roster integrity", () => {
  it("keeps catalog/runtime kojo coverage aligned with the configured roster", () => {
    const index = kojoIndex as KojoIndexLike;
    const runtimeCharaNums = readTopLevelCharaNums("web/app/game/kojo.bundle.json");
    const catalogCharaNums = readTopLevelCharaNums("web/app/game/kojo.catalog.bundle.json");
    const configuredIds = sortedNumbers(Object.keys(charaBundle).map(Number));
    const configuredIdSet = new Set(configuredIds);

    const indexedWithContent = configuredIds.filter((id) =>
      (index.variants[String(id)] ?? []).some(variantHasContent),
    );
    const indexedWithoutContent = configuredIds.filter((id) =>
      index.variants[String(id)] && !(index.variants[String(id)] ?? []).some(variantHasContent),
    );
    const noIndex = configuredIds.filter((id) => !index.variants[String(id)]);

    expect(catalogCharaNums).toEqual(index.charaNums);
    expect(index.charaNums).toHaveLength(155);
    expect(runtimeCharaNums).toEqual(indexedWithContent);
    expect(runtimeCharaNums.every((id) => configuredIdSet.has(id))).toBe(true);

    expect(indexedWithContent).toHaveLength(124);
    expect(indexedWithoutContent).toEqual([3, 8, 20, 21, 114, 115, 116, 136, 137, 138, 152]);
    expect(noIndex).toEqual([145, 155, 156, 157, 158, 161, 162, 163, 164, 165]);
  });

  it("keeps the Hakurei Shrine map roster aligned with upstream authored status", () => {
    const index = kojoIndex as KojoIndexLike;
    const runtimeCharaNums = readTopLevelCharaNums("web/app/game/kojo.bundle.json");
    const shrineAuthored = [1, 2, 4, 5, 6, 7, 9, 10, 57, 71, 120, 159];
    const shrineNoPersonalKojo = [3, 8, 158];

    expect(shrineAuthored.every((id) => runtimeCharaNums.includes(id))).toBe(true);
    expect(shrineNoPersonalKojo.some((id) => runtimeCharaNums.includes(id))).toBe(false);
    expect(index.variants["3"]?.some(variantHasContent)).toBe(false);
    expect(index.variants["8"]?.some(variantHasContent)).toBe(false);
    expect(index.variants["158"]).toBeUndefined();
  });
});
