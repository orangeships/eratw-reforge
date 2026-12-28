/**
 * Phase 3.2 — manifest coreScope surface.
 *
 * Pins that every entry in commands.json, characters.json, and
 * event-messages.json has `coreScope: "core"`. 3.4's boundary test
 * depends on this field existing on every entry.
 *
 * Mirrors the OUT_DIR resolution from manifest-integrity.test.ts.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import { resolveProjectPaths } from "./_helpers/manifest-coverage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { outDir } = resolveProjectPaths(__dirname);

async function readJson<T>(fileName: string): Promise<T> {
  return JSON.parse(
    await fs.readFile(path.join(outDir, fileName), "utf-8"),
  ) as T;
}

describe("manifest coreScope surface (Phase 3.2)", () => {
  it("every commands.json entry has coreScope: 'core'", async () => {
    const m = await readJson<{ commands: Array<{ coreScope?: string }> }>(
      "commands.json",
    );
    expect(m.commands.length).toBeGreaterThan(0);
    for (const c of m.commands) {
      expect(c.coreScope).toBe("core");
    }
  });

  it("every characters.json entry has coreScope: 'core'", async () => {
    const m = await readJson<{ entries: Array<{ coreScope?: string }> }>(
      "characters.json",
    );
    expect(m.entries.length).toBeGreaterThan(0);
    for (const c of m.entries) {
      expect(c.coreScope).toBe("core");
    }
  });

  it("every event-messages.json entry has coreScope: 'core'", async () => {
    const m = await readJson<{ entries: Array<{ coreScope?: string }> }>(
      "event-messages.json",
    );
    expect(m.entries.length).toBeGreaterThan(0);
    for (const c of m.entries) {
      expect(c.coreScope).toBe("core");
    }
  });
});
