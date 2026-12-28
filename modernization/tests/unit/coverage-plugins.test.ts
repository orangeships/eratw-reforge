/**
 * Phase 2.5 — sanity check #6.
 *
 * For every `*.xml` file under `<projectRoot>/plugins/` (top-level
 * only), EXCEPT `schema.xml` (which the importer explicitly skips
 * as it's a schema definition, not data), there must be a
 * fileName in `modernization/out/plugin-dicts.json` `dicts[].fileName`.
 *
 * Expected: 3 XML data files upstream (bbas_dataset.xml,
 * tw_csv_chs.xml, tw_taste_chs.xml), all indexed.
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

interface PluginDictsManifest {
  dicts: { fileName: string }[];
}

describe("manifest coverage — plugins/*.xml (excluding schema.xml)", () => {
  it("every non-skipped .xml in plugins/ is indexed in plugin-dicts.json", async () => {
    const upstream = await listUpstreamFiles(
      path.join(projectRoot, "plugins"),
      { suffix: ".xml", recursive: false },
    );
    // Filter out the schema definition — the importer (and the
    // manifest) intentionally skips it.
    const SKIP = new Set(["schema.xml"]);
    const upstreamFiltered = {
      totalCount: 0,
      basenames: new Set<string>(),
      relPaths: upstream.relPaths.filter((p) => {
        const base = path.basename(p).toLowerCase();
        if (SKIP.has(base)) return false;
        return true;
      }),
    };
    for (const p of upstreamFiltered.relPaths) {
      upstreamFiltered.basenames.add(path.basename(p).toLowerCase());
    }
    upstreamFiltered.totalCount = upstreamFiltered.basenames.size;

    const manifest: PluginDictsManifest = JSON.parse(
      await fs.readFile(path.join(outDir, "plugin-dicts.json"), "utf8"),
    );
    const coverage = {
      indexedFileNames: new Set(manifest.dicts.map((d) => d.fileName.toLowerCase())),
    };
    const missing = findMissingFiles(upstreamFiltered, coverage);
    if (missing.length > 0) {
      const preview = missing.slice(0, 10).join(", ");
      throw new Error(
        `${missing.length} .xml file(s) missing from plugin-dicts.json: ${preview}`,
      );
    }
    expect(missing).toEqual([]);
    expect(upstreamFiltered.totalCount).toBe(3);
    expect(manifest.dicts.length).toBe(upstreamFiltered.totalCount);
  });
});
