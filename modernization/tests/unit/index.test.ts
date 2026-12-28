import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAll } from "../../importer/csv/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Mirror of the eraTW CSV/ layout but using only the fixture files.
// Path: ../../fixtures/inputs/csv-project/CSV/{VariableSize.csv, Chara/, *.als}
const fixtureProjectRoot = path.resolve(
  __dirname,
  "../../fixtures/inputs/csv-project",
);

describe("csv/index::loadAll (integration)", () => {
  it("returns all three manifests from a fixture project root", async () => {
    const bundle = await loadAll(fixtureProjectRoot);

    expect(bundle.projectRoot).toBe(fixtureProjectRoot);
    expect(typeof bundle.generatedAt).toBe("string");

    // Variable sizes.
    expect(bundle.variableSizes.count).toBe(5);
    expect(bundle.variableSizes.entries.map((e) => e.name)).toEqual([
      "DAY",
      "MONEY",
      "ITEM",
      "FLAG",
      "TARGET",
    ]);

    // Characters.
    expect(bundle.characters.count).toBeGreaterThanOrEqual(1);
    const chara = bundle.characters.entries[0];
    expect(chara.fileName).toBe("Chara0.csv");
    expect(chara.fields["名前"]).toBe("Fixture");

    // Flags.
    expect(bundle.flags.files.length).toBeGreaterThanOrEqual(1);
    const cflag = bundle.flags.files.find(
      (f) => f.fileName === "cflag.fixture.als",
    );
    expect(cflag).toBeDefined();
    expect(cflag!.entries[0]).toEqual({
      id: 1,
      names: ["既成事實", "既成事实"],
    });
  });

  it("envelopes each manifest with generatedAt and source", async () => {
    const bundle = await loadAll(fixtureProjectRoot);

    expect(() => new Date(bundle.variableSizes.generatedAt).toISOString()).not.toThrow();
    expect(bundle.variableSizes.source).toMatch(/VariableSize\.csv$/);
    expect(bundle.characters.source).toMatch(/Chara$/);
    expect(bundle.flags.source).toMatch(/CSV$/);
  });
});