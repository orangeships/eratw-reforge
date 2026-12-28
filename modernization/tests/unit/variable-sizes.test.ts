import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseVariableSizesText,
  parseVariableSizesFile,
} from "../../importer/csv/variable-sizes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixtureFile = path.resolve(
  __dirname,
  "../../fixtures/inputs/csv/variable-sizes.fixture.csv",
);

describe("csv/variable-sizes", () => {
  describe("parseVariableSizesText", () => {
    it("parses 5 entries from the fixture, skipping comment lines", () => {
      const text = [
        ";header",
        ";more header",
        "DAY,100",
        "MONEY,500",
        "ITEM,1000",
        "FLAG,10000",
        "TARGET,200",
        "",
      ].join("\n");
      const out = parseVariableSizesText(text);
      expect(out).toEqual([
        { name: "DAY", size: 100 },
        { name: "MONEY", size: 500 },
        { name: "ITEM", size: 1000 },
        { name: "FLAG", size: 10000 },
        { name: "TARGET", size: 200 },
      ]);
    });

    it("returns an empty array for an empty input", () => {
      expect(parseVariableSizesText("")).toEqual([]);
      expect(parseVariableSizesText(";;\n; only comments\n")).toEqual([]);
    });

    it("throws when a row has no size", () => {
      expect(() => parseVariableSizesText("DAY")).toThrow(/missing size/);
    });

    it("throws when size is non-numeric", () => {
      expect(() => parseVariableSizesText("DAY,abc")).toThrow(/invalid size/);
    });

    it("throws when size is negative", () => {
      expect(() => parseVariableSizesText("DAY,-1")).toThrow(/invalid size/);
    });

    it("throws when name contains invalid characters", () => {
      expect(() => parseVariableSizesText("1DAY,100")).toThrow(/invalid name/);
      expect(() => parseVariableSizesText("DAY-VAR,100")).toThrow(/invalid name/);
    });
  });

  describe("parseVariableSizesFile", () => {
    it("reads the fixture file and wraps it in a Manifest envelope", async () => {
      const m = await parseVariableSizesFile(fixtureFile);
      expect(m.count).toBe(5);
      expect(m.entries.map((e) => e.name)).toEqual([
        "DAY",
        "MONEY",
        "ITEM",
        "FLAG",
        "TARGET",
      ]);
      expect(m.source).toBe(fixtureFile);
      expect(typeof m.generatedAt).toBe("string");
      // ISO timestamp.
      expect(() => new Date(m.generatedAt).toISOString()).not.toThrow();
    });
  });
});