/**
 * Phase 2.5 — sanity check #4.
 *
 * For every `*.ERB` file under
 * `<projectRoot>/ERB/コマンド関連/`, there must be a relPath in
 * `modernization/out/commands.json` `commands[].relPath` OR
 * `helpers[].relPath` (combined, 340 + 44 = 384 entries).
 *
 * Expected: 384 ERB files in the command tree, all indexed.
 *
 * The 11 ERB files that appear in `functions.json` but NOT in
 * `commands.json` (commands ∪ helpers) are a known anomaly
 * surfaced by Phase 1 exploration — they're tracked but not gated
 * on this sanity test. The cross-ref anomaly check itself is
 * deferred to Phase 2.7 audit.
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

interface CommandsManifest {
  commandCount: number;
  helperCount: number;
  commands: { relPath: string }[];
  helpers: { relPath: string }[];
}

describe("manifest coverage — コマンド関連 (commands + helpers)", () => {
  it("every .ERB in コマンド関連/ is in commands.json (commands or helpers)", async () => {
    const upstream = await listUpstreamFiles(
      path.join(projectRoot, "ERB", "コマンド関連"),
      { suffix: ".erb" },
    );
    const manifest: CommandsManifest = JSON.parse(
      await fs.readFile(path.join(outDir, "commands.json"), "utf8"),
    );
    // Combine commands and helpers — both "index" a file in the command
    // tree from the manifest's point of view.
    const indexed = new Set<string>();
    for (const c of manifest.commands) {
      indexed.add(path.basename(c.relPath).toLowerCase());
    }
    for (const h of manifest.helpers) {
      indexed.add(path.basename(h.relPath).toLowerCase());
    }
    const coverage = { indexedFileNames: indexed };
    const missing = findMissingFiles(upstream, coverage);
    if (missing.length > 0) {
      const preview = missing.slice(0, 10).join(", ");
      throw new Error(
        `${missing.length} ERB file(s) in コマンド関連/ missing from commands.json: ${preview}`,
      );
    }
    expect(missing).toEqual([]);
    expect(upstream.totalCount).toBe(384);
    expect(manifest.commandCount + manifest.helperCount).toBe(upstream.totalCount);
  });
});
