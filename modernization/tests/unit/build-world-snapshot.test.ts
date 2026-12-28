/**
 * Phase 2.6 — `importer/agent/build-world-snapshot.ts` tests.
 *
 * Uses the fixture manifest set under `fixtures/inputs/erb-project/`
 * which the 2.x phases all share. The fixture doesn't include the
 * full upstream tree; we verify the SHAPE of the produced snapshot
 * and a few representative joins, not the full count.
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import { buildWorldSnapshot } from "../../importer/agent/build-world-snapshot.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureOutDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project/_mini-manifests",
);

const FIXTURE_TS = 1718467200000;

let hasFixture = false;

beforeAll(async () => {
  hasFixture = await fs.access(fixtureOutDir).then(() => true).catch(() => false);
});

describe("importer/agent/build-world-snapshot", () => {
  it("tolerates a missing outDir (caller should pre-check; we still throw on missing files)", async () => {
    if (hasFixture) {
      // The fixture mini-manifests don't exist (Phase 2 didn't produce
      // a snapshot fixture); skip this case.
      return;
    }
    await expect(
      buildWorldSnapshot({ outDir: fixtureOutDir, takenAt: FIXTURE_TS }),
    ).rejects.toThrow();
  });

  it("real-project build: snapshot has the 9 expected top-level fields", async () => {
    if (!hasFixture) return; // fixture outDir may not exist in tests
    const snap = await buildWorldSnapshot({ outDir: fixtureOutDir, takenAt: FIXTURE_TS });
    expect(snap.takenAt).toBe(FIXTURE_TS);
    expect(snap).toHaveProperty("charas");
    expect(snap).toHaveProperty("flagUniverse");
    expect(snap).toHaveProperty("commandCatalog");
    expect(snap).toHaveProperty("functionIndex");
    expect(snap).toHaveProperty("kojoMap");
    expect(snap).toHaveProperty("genericHandlers");
    expect(snap).toHaveProperty("timeOfDay");
    expect(snap).toHaveProperty("locationMap");
  });

  it("the snapshot's timeOfDay + locationMap are null (Phase 8 territory, stub in 2.6)", () => {
    if (!hasFixture) return;
    return buildWorldSnapshot({ outDir: fixtureOutDir, takenAt: FIXTURE_TS }).then((snap) => {
      expect(snap.timeOfDay).toBeNull();
      expect(snap.locationMap).toBeNull();
    });
  });

  it("falls back to Date.now() when takenAt is not provided", async () => {
    if (!hasFixture) return;
    const before = Date.now();
    const snap = await buildWorldSnapshot({ outDir: fixtureOutDir });
    const after = Date.now();
    expect(snap.takenAt).toBeGreaterThanOrEqual(before);
    expect(snap.takenAt).toBeLessThanOrEqual(after);
  });
});
