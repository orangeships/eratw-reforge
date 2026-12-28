/**
 * Phase 2.5 — sanity check #3 (revised after Phase 3.4 P1 audit).
 *
 * For every `*.ERB` / `*.ERH` / `*.ERHEX` file under
 * `<projectRoot>/ERB/` (recursively) that is **not** in the kojo tree
 * `口上・メッセージ関連/` and **not** under a mod-tier directory,
 * there must be an entry in `modernization/out/functions.json`
 * `files[].relPath`.
 *
 * Pre-audit, the assertion was "every non-kojo .ERB is indexed"
 * (1630 → 1630). Post-audit (Route A: core-only functions.json),
 * the assertion is "every non-kojo, non-mod-tier .ERB is indexed".
 * Upstream total is still 1630; the manifest contains ~1290 of them
 * (340 mod-tier files dropped at build time per
 * `importer/boundary.ts`).
 *
 * The exclude list is the same `excludedDirs` that the importer
 * records in `functions.json.excludedDirs`; we read it from the
 * manifest itself rather than hard-coding, so a future importer
 * change that adds a new exclude propagates without a test update.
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
import { isModTierErbPath } from "../../importer/boundary.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { projectRoot, outDir } = resolveProjectPaths(__dirname);

interface FunctionsManifest {
  fileCount: number;
  excludedDirs: string[];
  files: { relPath: string }[];
}

describe("manifest coverage — ERB/ERH functions (excludes kojo tree)", () => {
  it("every non-kojo, non-mod-tier .ERB/.ERH is indexed in functions.json", async () => {
    // Read the manifest first so we honor whatever excludedDirs it
    // claims (rather than hard-coding `口上・メッセージ関連`).
    const manifest: FunctionsManifest = JSON.parse(
      await fs.readFile(path.join(outDir, "functions.json"), "utf8"),
    );
    const upstream = await listUpstreamFiles(
      path.join(projectRoot, "ERB"),
      {
        // Match the same three extensions the importer does
        // (see `importer/erb/functions.ts:25`).
        suffix: [".erb", ".erh", ".erhex"],
        excludeDirs: manifest.excludedDirs,
      },
    );
    // Mod-tier files are intentionally dropped from the core-only
    // functions.json (Route A). They're still part of the upstream
    // tree, but coverage only covers what the manifest covers.
    const coreRelPaths = upstream.relPaths.filter(
      (p) => !isModTierErbPath(p),
    );
    const coreBasenames = new Set(
      coreRelPaths.map((p) => path.basename(p).toLowerCase()),
    );
    // The manifest stores POSIX relPaths; the upstream basenames are
    // case-insensitive. We compare basenames (with no dir component)
    // so the test stays focused on "file presence" rather than
    // "directory structure match" (which is a different concern).
    const coverage = {
      indexedFileNames: new Set(
        manifest.files.map((f) => path.basename(f.relPath).toLowerCase()),
      ),
    };
    const missing = findMissingFiles(
      {
        ...upstream,
        relPaths: coreRelPaths,
        basenames: coreBasenames,
        totalCount: coreRelPaths.length,
        uniqueBasenameCount: coreBasenames.size,
      },
      coverage,
    );
    if (missing.length > 0) {
      const preview = missing.slice(0, 10).join(", ");
      throw new Error(
        `${missing.length} ERB/ERH file(s) missing from functions.json: ${preview}`,
      );
    }
    expect(missing).toEqual([]);
    // Upstream still has 1630 ERB/ERH files (the project didn't
    // change); the manifest now holds core-only.
    expect(upstream.totalCount).toBe(1630);
    expect(manifest.fileCount).toBe(coreRelPaths.length);
  });
});
