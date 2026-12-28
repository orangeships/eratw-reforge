/**
 * Phase 2.5 — sanity check #2.
 *
 * For every `*.als` file under `<projectRoot>/CSV/` (top-level only —
 * ALS files don't nest), there must be a file in
 * `modernization/out/flags.json` `files[].fileName`.
 *
 * Expected: 19 ALS files upstream, all indexed.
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

interface FlagsManifest {
  files: { fileName: string }[];
}

describe("manifest coverage — ALS (CSV/*.als)", () => {
  it("every top-level .als is indexed in flags.json", async () => {
    const upstream = await listUpstreamFiles(
      path.join(projectRoot, "CSV"),
      { suffix: ".als", recursive: false },
    );
    const manifest: FlagsManifest = JSON.parse(
      await fs.readFile(path.join(outDir, "flags.json"), "utf8"),
    );
    const coverage = {
      indexedFileNames: new Set(manifest.files.map((f) => f.fileName.toLowerCase())),
    };
    const missing = findMissingFiles(upstream, coverage);
    if (missing.length > 0) {
      const preview = missing.slice(0, 10).join(", ");
      throw new Error(
        `${missing.length} .als file(s) missing from flags.json: ${preview}`,
      );
    }
    expect(missing).toEqual([]);
    expect(upstream.totalCount).toBe(19);
    expect(manifest.files.length).toBe(upstream.totalCount);
  });
});
