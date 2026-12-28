/**
 * Phase 2.5 — sanity check #1.
 *
 * For every CSV file under `<projectRoot>/CSV/Chara/`, there must be
 * an entry in `modernization/out/characters.json` (entries + failures
 * combined). This catches the 2.1.1 silent-drop bug if it ever
 * regresses, and any future importer change that drops a file
 * without surfacing it as a `failures[]` entry.
 *
 * Expected: 168 Chara CSV files upstream, all accounted for.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import {
  findMissingFiles,
  listUpstreamFiles,
  resolveProjectPaths,
} from "./_helpers/manifest-coverage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { projectRoot, outDir } = resolveProjectPaths(__dirname);

interface CharactersManifest {
  count: number;
  entries: { fileName: string }[];
  failures: { fileName: string }[];
}

describe("manifest coverage — characters (CSV/Chara/*.csv)", () => {
  it("every Chara CSV is indexed in characters.json (entries or failures)", async () => {
    const upstream = await listUpstreamFiles(
      path.join(projectRoot, "CSV", "Chara"),
      { suffix: ".csv" },
    );
    const manifest: CharactersManifest = JSON.parse(
      await fs.readFile(path.join(outDir, "characters.json"), "utf8"),
    );
    const coverage = {
      indexedFileNames: new Set(manifest.entries.map((e) => e.fileName.toLowerCase())),
      failedFileNames: new Set(manifest.failures?.map((f) => f.fileName.toLowerCase()) ?? []),
    };
    const missing = findMissingFiles(upstream, coverage);
    if (missing.length > 0) {
      // Surface the first 10 so a CI failure is debuggable.
      const preview = missing.slice(0, 10).join(", ");
      const more = missing.length > 10 ? ` ... and ${missing.length - 10} more` : "";
      throw new Error(
        `${missing.length} Chara CSV file(s) missing from characters.json: ${preview}${more}`,
      );
    }
    // Belt-and-suspenders: the test passes iff `missing` is empty.
    expect(missing).toEqual([]);
    // Sanity: the count matches the known upstream count.
    expect(upstream.totalCount).toBe(168);
    // Sanity: entries + failures = upstream total (every Chara CSV is accounted for somewhere).
    expect(manifest.entries.length + (manifest.failures?.length ?? 0)).toBe(
      upstream.totalCount,
    );
  });
});
