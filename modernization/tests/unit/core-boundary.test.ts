/**
 * Phase 3.4 — core/mod boundary enforcement.
 *
 * Four layers of invariant, all backed by the same `phase-3-mod-boundary.md`
 * contract:
 *
 *  1. Manifest layer: every commands.json entry has commandNo < 1000
 *     (reserved range 1000+ is for Phase 10 mods).
 *  2. Manifest layer: every characters.json entry has id < 1000
 *     (reserved range 1000+ is for Phase 10 mods).
 *  3. Source layer: no .ts file under modernization/importer or
 *     modernization/runtime references a mod-tier path.
 *  4. Manifest layer: functions.json contains no mod-tier files and
 *     every surviving file has coreScope === "core" (Route A: the
 *     build-manifests pipeline filters mod-tier at write time, so
 *     consumers don't have to).
 *
 * A future PR that violates any of these red-fails CI.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import { resolveProjectPaths } from "./_helpers/manifest-coverage.js";
import { MOD_TIER_PREFIXES, isModTierErbPath } from "../../importer/boundary.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { outDir } = resolveProjectPaths(__dirname);

// Note: `plugins/` is intentionally NOT in MOD_TIER_PREFIXES. It is a
// read-only data source that the Phase 2.2 importer walks to build
// `plugin-dicts.json` (one of the 9 frozen core manifests). The
// runtime does not depend on the XML files in `plugins/` directly
// — it consumes the manifest.

async function readJson<T>(fileName: string): Promise<T> {
  return JSON.parse(
    await fs.readFile(path.join(outDir, fileName), "utf-8"),
  ) as T;
}

/** Recursively walk `dir`, asserting no .ts file references a mod-tier path. */
async function assertNoModTierPath(dir: string): Promise<void> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      await assertNoModTierPath(full);
    } else if (e.isFile() && e.name.endsWith(".ts")) {
      // Skip the boundary module itself: it defines the prefix list
      // as data, so a literal text match is structural, not a
      // "consumer referenced a mod-tier path" violation.
      if (full.endsWith(`${path.sep}importer${path.sep}boundary.ts`)) {
        continue;
      }
      const text = await fs.readFile(full, "utf-8");
      // Strip comments first: the invariant is "core must not *depend* on mod
      // content", and a provenance citation in a header comment ("ported from
      // `ERB/DLC/神签/神签.ERB`") is documentation, not a dependency. Matching
      // raw text flagged three such headers and would have kept flagging new
      // ones, pointing at whichever file sorted first.
      const code = text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/.*$/gm, "$1");
      for (const forbidden of MOD_TIER_PREFIXES) {
        if (code.includes(forbidden)) {
          throw new Error(
            `mod-tier path '${forbidden}' referenced in ${full}`,
          );
        }
      }
    }
  }
}

describe("core/mod boundary (Phase 3.4)", () => {
  it("every commands.json entry has commandNo < 1000 (reserved range 1000+ is for Phase 10 mods)", async () => {
    const m = await readJson<{ commands: Array<{ commandNo: number }> }>(
      "commands.json",
    );
    expect(m.commands.length).toBeGreaterThan(0);
    for (const c of m.commands) {
      expect(c.commandNo).toBeLessThan(1000);
    }
  });

  it("every characters.json entry has id < 1000", async () => {
    const m = await readJson<{ entries: Array<{ id: number }> }>(
      "characters.json",
    );
    expect(m.entries.length).toBeGreaterThan(0);
    for (const c of m.entries) {
      expect(c.id).toBeLessThan(1000);
    }
  });

  it("no source file under modernization/importer or modernization/runtime references a mod-tier path", async () => {
    const repoRoot = path.resolve(__dirname, "..", "..", "..");
    const searchDirs = [
      path.join(repoRoot, "modernization", "importer"),
      path.join(repoRoot, "modernization", "runtime"),
    ];
    for (const dir of searchDirs) {
      await assertNoModTierPath(dir);
    }
  });

  it("functions.json contains no mod-tier files and every file has coreScope === 'core' (Route A)", async () => {
    type FnFile = { relPath: string; coreScope?: "core" | "mod" };
    const m = await readJson<{ files: FnFile[] }>("functions.json");
    expect(m.files.length).toBeGreaterThan(0);
    for (const f of m.files) {
      expect(isModTierErbPath(f.relPath)).toBe(false);
      expect(f.coreScope).toBe("core");
    }
  });
});
