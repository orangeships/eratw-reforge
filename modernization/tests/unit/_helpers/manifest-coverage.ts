/**
 * Phase 2.5 — manifest coverage sanity-test helper.
 *
 * The 6 sanity tests in `modernization/tests/unit/coverage-*.test.ts` share
 * the same shape:
 *
 *   1. Walk an upstream directory and collect the basenames of files
 *      that match a given suffix (and aren't in an excluded subdir).
 *   2. Load the corresponding JSON manifest from `modernization/out/`.
 *   3. Collect the manifest's "indexed" basenames (entries + failures).
 *   4. Assert that no upstream basename is missing from the manifest.
 *
 * This file is the single place that knows how to do (1) and (4).
 * It has **no test-framework dependency** so it can also be reused
 * later (e.g. a 2.7 audit runner or an operator one-liner) without
 * pulling in vitest.
 *
 * Conventions:
 *   - Basenames are compared **lowercase** so the upstream tree's
 *     case (`.ERB` vs `.erb` vs `.ErB`) doesn't matter.
 *   - Suffix matches are case-insensitive (same as the importers'
 *     `listErbFiles` / `listFilesBySuffix`).
 *   - `excludeDirs` is an exact-name match on the **directory**
 *     basenames, applied recursively. Same convention as
 *     `importer/erb/functions.ts:listErbFiles`.
 *   - Missing upstream directories are an error, not a silent pass.
 *     (A silent pass would mask wrong paths in CI.)
 */

import * as path from "node:path";
import { promises as fs } from "node:fs";

/** What `listUpstreamFiles` returns. */
export interface UpstreamFiles {
  /** Number of **files** that matched the walk (counts duplicates). */
  totalCount: number;
  /** Number of **distinct basenames** in the matched files (deduplicated).
   *  Different from `totalCount` when two files share a basename in
   *  different subdirs (e.g. `commands/X.ERB` and `subdirs/X.ERB`). */
  uniqueBasenameCount: number;
  /** Lowercase basenames of every matched file (deduplicated; used for
   *  "is this file present in the manifest" comparisons). */
  basenames: Set<string>;
  /** POSIX-style relPath of every matched file, relative to the walk root.
   *  Sorted lexicographically. Useful for error messages that show
   *  "where" the missing file lives. */
  relPaths: string[];
}

/** Options for `listUpstreamFiles`. */
export interface WalkUpstreamOptions {
  /** Directory basenames to skip recursively (exact name match). */
  excludeDirs?: string[];
  /**
   * One or more case-insensitive suffixes. A file matches if its
   * lowercase basename ends with ANY of them. Default = match all
   * files. Examples:
   *   ".csv"          — only CSV
   *   [".erb", ".erh", ".erhex"]  — all ERB-family (the importer
   *                                 convention, see `functions.ts:25`)
   */
  suffix?: string | string[];
  /** Recurse into subdirectories. Default = true. */
  recursive?: boolean;
}

/**
 * Walk `upstreamDir` and return the matching files. Throws on
 * ENOENT — a missing upstream dir is a path bug, not a test pass.
 */
export async function listUpstreamFiles(
  upstreamDir: string,
  options: WalkUpstreamOptions = {},
): Promise<UpstreamFiles> {
  const excludeDirs = new Set(options.excludeDirs ?? []);
  const suffixes = options.suffix === undefined
    ? null
    : (Array.isArray(options.suffix) ? options.suffix : [options.suffix])
        .map((s) => s.toLowerCase());
  const recursive = options.recursive ?? true;

  const basenames = new Set<string>();
  const relPaths: string[] = [];

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (excludeDirs.has(e.name)) continue;
        if (recursive) await walk(full);
        continue;
      }
      if (!e.isFile()) continue;
      if (suffixes) {
        const lower = e.name.toLowerCase();
        if (!suffixes.some((s) => lower.endsWith(s))) continue;
      }
      const rel = path.relative(upstreamDir, full).split(path.sep).join("/");
      relPaths.push(rel);
      basenames.add(e.name.toLowerCase());
    }
  }

  await walk(upstreamDir);
  relPaths.sort();
  return {
    totalCount: relPaths.length,
    uniqueBasenameCount: basenames.size,
    basenames,
    relPaths,
  };
}

/** What `findMissingFiles` needs from a manifest. */
export interface ManifestCoverage {
  /** Lowercase basenames of every "indexed" entry's fileName field. */
  indexedFileNames: Set<string>;
  /** Lowercase basenames of any "failed" entries (e.g. characters.json
   *  failures that didn't make it into entries). */
  failedFileNames?: Set<string>;
}

/**
 * Returns the **lowercase basenames** of files that are present
 * upstream but absent from the manifest's indexed + failed sets.
 * Sorted lexicographically for stable error messages.
 */
export function findMissingFiles(
  upstream: UpstreamFiles,
  coverage: ManifestCoverage,
): string[] {
  const known = new Set<string>(coverage.indexedFileNames);
  if (coverage.failedFileNames) {
    for (const f of coverage.failedFileNames) known.add(f);
  }
  const missing: string[] = [];
  for (const name of upstream.basenames) {
    if (!known.has(name)) missing.push(name);
  }
  missing.sort();
  return missing;
}

/**
 * Resolves the eraTW project root + the manifest out-dir, with the
 * same precedence the build-manifests script uses:
 *
 *   1. `ERA_TW_PROJECT_ROOT` env var, if set.
 *   2. `<repo>/eratw-sub-modding-main` (the path this repo ships
 *      with — confirmed by `find` invariants: 16157 files / 1337
 *      dirs / 3 spot mtimes all = 1775821264, see
 *      `eratw-upstream-invariants`).
 *
 * `outDir` is derived as `<projectRoot>/../modernization/out` — i.e.
 * `modernization/out/` is a sibling of the eraTW tree, not a child.
 */
export function resolveProjectPaths(testFileDir: string): {
  projectRoot: string;
  outDir: string;
} {
  // `<repo>/modernization/tests/unit/foo.test.ts`:
  //   testFileDir             = <repo>/modernization/tests/unit/
  //   3x ".."  (../ ../../../) = <repo>/
  //   + "eratw-sub-modding-main" → eraTW project root.
  const projectRoot =
    process.env.ERA_TW_PROJECT_ROOT ??
    path.resolve(testFileDir, "..", "..", "..", "eratw-sub-modding-main");
  // 2x ".." = <repo>/modernization/, + "out" → manifests dir.
  const outDir = path.resolve(testFileDir, "..", "..", "out");
  return { projectRoot, outDir };
}
