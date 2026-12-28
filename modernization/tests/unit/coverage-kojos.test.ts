/**
 * Phase 2.3-kojo — sanity check for the kojo manifest.
 *
 * Walks every `M_KOJO_*.{ERB,erb}` file under
 * `<projectRoot>/ERB/口上・メッセージ関連/個人口上/` and asserts each
 * appears in `kojos.json` `charas[].files[].relPath` OR in
 * `failures[]`. Mirrors the 2.5 `coverage-erb-functions.test.ts` shape.
 *
 * This is the "no upstream file was silently dropped" gate. Same
 * operator-side pattern as the other 5 sanity tests: a CI / pre-merge
 * run uses the fixture; a real-project run replaces `projectRoot`
 * with the eraTW path.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project",
);
const kojinDir = path.join(
  fixtureRoot,
  "ERB",
  "口上・メッセージ関連",
  "個人口上",
);

interface KojosManifestLite {
  charaCount: number;
  fileCount: number;
  charas: Array<{ files: Array<{ relPath: string; isCanonical: boolean }> }>;
  failures: Array<{ relPath: string; reason: string }>;
}

async function walkKojoFiles(): Promise<string[]> {
  const out: string[] = [];
  const { promises: fs } = await import("node:fs");
  async function walk(d: string): Promise<void> {
    const ents = await fs.readdir(d, { withFileTypes: true });
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (
        e.isFile() &&
        /^M_KOJO_/i.test(e.name) &&
        /\.(ERB|erb)$/i.test(e.name)
      ) {
        // relPath the importer would store (minus the "個人口上/" prefix
        // the test then re-adds on the indexed side).
        out.push(path.relative(kojinDir, p).split(path.sep).join("/"));
      }
    }
  }
  try {
    await walk(kojinDir);
  } catch {
    // missing dir → empty list, no upstream files to check
  }
  return out;
}

describe("manifest coverage — kojo (M_KOJO files in 個人口上/)", () => {
  it("every M_KOJO_* in 個人口上/ is indexed in charas[].files[] or in failures[]", async () => {
    const upstream = await walkKojoFiles();
    // Fixture has 5 M_KOJO files: 2 in 001 Reimu/霊夢 + 1 in 001 Reimu/霊夢無個性版
    // + 1 KX in 159 先代 + 1 regex-miss M_KOJO_K1[]_*.ERB (still indexed).
    expect(upstream.length).toBe(5);

    // Re-parse the fixture through the importer (the test is self-
    // contained — no need to read a pre-built manifest off disk).
    const { parseKojos } = await import("../../importer/kojo/kojos.js");
    const m: KojosManifestLite = await parseKojos(
      path.join(fixtureRoot, "ERB", "口上・メッセージ関連"),
    );

    const indexedRelPaths = new Set<string>();
    for (const c of m.charas) {
      for (const f of c.files) {
        // The importer prepends "個人口上/" to every file's relPath; the
        // upstream walker already strips it. Compare on equal footing.
        indexedRelPaths.add(f.relPath.replace(/^個人口上\//, ""));
      }
    }
    const failedRelPaths = new Set<string>(
      m.failures
        .map((f) => f.relPath.replace(/^個人口上\//, "").replace(/\/$/, ""))
        // failures from the "no files in chara dir" case have a trailing
        // slash (e.g. "159 先代/"); drop it before set-membership.
        .filter((s) => s.length > 0),
    );

    const missing = upstream.filter(
      (u) => !indexedRelPaths.has(u) && !failedRelPaths.has(u),
    );
    if (missing.length > 0) {
      throw new Error(
        `${missing.length} M_KOJO file(s) missing from kojos.json: ${missing.join(", ")}`,
      );
    }
    expect(missing).toEqual([]);
    expect(m.charas.length).toBeGreaterThanOrEqual(2); // Reimu + 159 先代
  });
});
