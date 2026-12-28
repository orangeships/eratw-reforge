/**
 * rebuild-dryrun.test.mjs — Phase 2.4 end-to-end smoke test.
 *
 * Spawns `node modernization/scripts/build-manifests.mjs` against a small
 * fixture (csv-project) and asserts:
 *   1. Exit code is 0
 *   2. The wrapper's stdout mentions all 10 manifest filenames
 *   3. Each of the 10 JSON files lands in the (tmp) out dir and is valid JSON
 *   4. The character count is exactly 3 (csv-project ships Chara0/1/2)
 *
 * Note: the wrapper's only job is to forward to `node tsx build-manifests.ts`.
 * The actual importer logic is covered by the 78 unit tests in *.test.ts.
 * This test exists so that if someone refactors the .mjs wrapper and
 * breaks the forwarding (e.g. wrong tsx path, wrong exit code propagation,
 * or `--out-dir` not flowing through), it fails immediately.
 *
 * The test uses `--out-dir <tmp>` so it never touches the real
 * `modernization/out/` (which the user's pnpm tauri dev session reads from).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import * as os from "node:os";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const projectRoot = path.resolve(__dirname, "../../..");
const wrapperPath = path.resolve(
  projectRoot,
  "modernization/scripts/build-manifests.mjs",
);
const fixtureRoot = path.resolve(
  projectRoot,
  "modernization/fixtures/inputs/csv-project",
);

const expectedFiles = [
  "variable-sizes.json",
  "characters.json",
  "flags.json",
  "resources.json",
  "plugin-dicts.json",
  "functions.json",
  "commands.json",
  "kojos.json",
  "event-messages.json",
  "items.json",
];

// Use a unique tmp dir per test run. We don't want to read or write the
// real `modernization/out/` — that's owned by the dev session.
const tmpOutDir = await fs.mkdtemp(
  path.join(os.tmpdir(), "eratw-rebuild-dryrun-"),
);

beforeAll(async () => {
  const result = spawnSync(
    process.execPath,
    [
      wrapperPath,
      "--project-root", fixtureRoot,
      "--out-dir", tmpOutDir,
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf-8",
      env: process.env,
    },
  );
  globalThis.__dryrunResult = result;
  globalThis.__dryrunTmpOutDir = tmpOutDir;
});

afterAll(async () => {
  // Best-effort cleanup of the tmp out dir.
  await fs.rm(tmpOutDir, { recursive: true, force: true }).catch(() => undefined);
});

describe("build-manifests.mjs (2.4 wrapper)", () => {
  it("exits with code 0 and forwards stdout from tsx", () => {
    const result = globalThis.__dryrunResult;
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    // The .ts prints "[build-manifests] done. 10 manifests in ...".
    // If the wrapper failed to find tsx or the script, this line is missing.
    expect(result.stdout).toContain("[build-manifests] done.");
  });

  it("stdout mentions all 10 manifest filenames", () => {
    const result = globalThis.__dryrunResult;
    for (const f of expectedFiles) {
      expect(result.stdout).toContain(`wrote ${f}`);
    }
  });

  it("writes 10 valid JSON files to --out-dir", async () => {
    const outDir = globalThis.__dryrunTmpOutDir;
    for (const f of expectedFiles) {
      const fp = path.join(outDir, f);
      const text = await fs.readFile(fp, "utf-8");
      let parsed;
      expect(() => {
        parsed = JSON.parse(text);
      }).not.toThrow();
      expect(parsed).toBeTypeOf("object");
    }
  });

  it("produces the expected character count (csv-project has 3 Chara files)", async () => {
    const outDir = globalThis.__dryrunTmpOutDir;
    const text = await fs.readFile(path.join(outDir, "characters.json"), "utf-8");
    const parsed = JSON.parse(text);
    expect(parsed.count).toBe(3);
  });
});
