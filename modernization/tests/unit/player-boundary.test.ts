import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";

/**
 * Phase 4.5H — player/studio boundary guard (decision "A").
 *
 * The player surface lives under `web/app/game/**`. For the eventual
 * physical extraction to `apps/player` to be mechanical, that subtree
 * must NOT import any creator/debug ("studio") module. This test fails
 * if it does.
 *
 * The integration shell that DOES wire the two together
 * (`ScreenRouter.tsx`, `DeveloperTools.tsx`) lives one level up at
 * `web/app/`, deliberately outside `game/`, so this guard has no
 * exceptions.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const gameRoot = path.join(repoRoot, "web", "app", "game");

/** Studio-only modules the player subtree must never import. */
const FORBIDDEN_IMPORTS = ["DataBrowser", "ResourcePreview", "manifest-store"];
const sourceExts = new Set([".ts", ".tsx"]);

async function listSourceFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && sourceExts.has(path.extname(entry.name))) {
        out.push(full);
      }
    }
  }
  await walk(root);
  out.sort();
  return out;
}

const IMPORT_RE = /\bimport\b[^;]*?\bfrom\s*["']([^"']+)["']/g;

describe("Phase 4.5H — player subtree imports no studio module", () => {
  it("web/app/game/** never imports DataBrowser / ResourcePreview / manifest-store", async () => {
    const findings: string[] = [];
    for (const file of await listSourceFiles(gameRoot)) {
      const text = await fs.readFile(file, "utf-8");
      for (const match of text.matchAll(IMPORT_RE)) {
        const spec = match[1];
        if (FORBIDDEN_IMPORTS.some((bad) => spec.includes(bad))) {
          const rel = path.relative(repoRoot, file).split(path.sep).join("/");
          findings.push(`${rel} imports "${spec}"`);
        }
      }
    }
    if (findings.length > 0) {
      throw new Error(`player subtree leaked a studio import: ${findings.join("; ")}`);
    }
    expect(findings).toEqual([]);
  });

  it("the player subtree actually has files to guard (sanity)", async () => {
    const files = await listSourceFiles(gameRoot);
    expect(files.length).toBeGreaterThan(5);
  });
});
