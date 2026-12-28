/**
 * Phase 2.5 — sanity check #5.
 *
 * For every `*.xml` file under `<projectRoot>/resources/` (recursively),
 * there must be a fileName in `modernization/out/resources.json`
 * `files[].fileName`.
 *
 * Expected: 94 XML files upstream, all indexed. (The 3328 image
 * files in `resources/` are intentionally NOT indexed — they have
 * a different role and a different parser. That's by design.)
 *
 * Note: `resources.json` `files[].fileName` is a **folder-prefixed
 * relPath** (e.g. `"AI arts/kagerou.xml"`), unlike `characters.json`
 * or `flags.json` which store the bare basename. We extract the
 * basename here so the test stays comparable to the other coverage
 * checks. (Folder structure is checked separately by the importer
 * itself, not by this sanity test.)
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

interface ResourcesManifest {
  fileCount: number;
  files: { fileName: string }[];
}

describe("manifest coverage — resources/*.xml", () => {
  it("every .xml under resources/ is indexed in resources.json", async () => {
    const upstream = await listUpstreamFiles(
      path.join(projectRoot, "resources"),
      { suffix: ".xml" },
    );
    const manifest: ResourcesManifest = JSON.parse(
      await fs.readFile(path.join(outDir, "resources.json"), "utf8"),
    );
    // resources.json stores folder/file.xml, not the bare basename —
    // strip the folder prefix so the comparison is consistent with
    // the other coverage checks.
    const coverage = {
      indexedFileNames: new Set(
        manifest.files.map((f) => path.basename(f.fileName).toLowerCase()),
      ),
    };
    const missing = findMissingFiles(upstream, coverage);
    if (missing.length > 0) {
      const preview = missing.slice(0, 10).join(", ");
      throw new Error(
        `${missing.length} .xml file(s) missing from resources.json: ${preview}`,
      );
    }
    expect(missing).toEqual([]);
    expect(upstream.totalCount).toBe(94);
    expect(manifest.fileCount).toBe(upstream.totalCount);
  });
});
