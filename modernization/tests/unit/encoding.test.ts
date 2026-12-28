import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  readCsvText,
  listFilesBySuffix,
  listNamesBySuffix,
  splitLines,
} from "../../importer/encoding/read-text.js";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixtureDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/csv",
);

describe("csv/encoding", () => {
  describe("readCsvText", () => {
    it("strips a UTF-8 BOM and returns the rest as UTF-8 text", async () => {
      const text = await readCsvText(
        path.join(fixtureDir, "variable-sizes.fixture.csv"),
      );
      // No leading BOM character.
      expect(text.charCodeAt(0)).not.toBe(0xfeff);
      // First non-comment data row is present.
      expect(text).toMatch(/^DAY,100/m);
    });

    it("rejects a UTF-16 LE BOM explicitly", async () => {
      const tmp = path.join(tmpdir(), `bom-test-${Date.now()}.csv`);
      await fs.writeFile(tmp, Buffer.from([0xff, 0xfe, 0x68, 0x00]));
      try {
        await expect(readCsvText(tmp)).rejects.toThrow(/UTF-16 BOM/);
      } finally {
        await fs.unlink(tmp).catch(() => {});
      }
    });

    it("rejects a UTF-16 BE BOM explicitly", async () => {
      const tmp = path.join(tmpdir(), `bom-test-${Date.now()}.csv`);
      await fs.writeFile(tmp, Buffer.from([0xfe, 0xff, 0x00, 0x68]));
      try {
        await expect(readCsvText(tmp)).rejects.toThrow(/UTF-16 BOM/);
      } finally {
        await fs.unlink(tmp).catch(() => {});
      }
    });

    it("reads BOM-less UTF-8 content unchanged", async () => {
      const tmp = path.join(tmpdir(), `nobom-${Date.now()}.csv`);
      await fs.writeFile(tmp, "DAY,100\nMONEY,500\n", "utf-8");
      try {
        const text = await readCsvText(tmp);
        expect(text).toBe("DAY,100\nMONEY,500\n");
      } finally {
        await fs.unlink(tmp).catch(() => {});
      }
    });
  });

  describe("splitLines", () => {
    it("drops empty lines and trims whitespace", () => {
      const lines = splitLines("\n  DAY,100  \n\nMONEY,500\n\n");
      expect(lines).toEqual(["DAY,100", "MONEY,500"]);
    });

    it("handles CRLF line endings", () => {
      const lines = splitLines("DAY,100\r\nMONEY,500\r\n");
      expect(lines).toEqual(["DAY,100", "MONEY,500"]);
    });
  });

  describe("listFilesBySuffix / listNamesBySuffix", () => {
    it("returns sorted absolute paths for *.csv", async () => {
      const files = await listFilesBySuffix(fixtureDir, ".csv");
      expect(files.length).toBeGreaterThanOrEqual(2);
      // Sorted alphabetically.
      const sorted = [...files].sort();
      expect(files).toEqual(sorted);
      // Every path is absolute.
      expect(files.every((f) => path.isAbsolute(f))).toBe(true);
    });

    it("returns sorted basenames for *.als", async () => {
      const names = await listNamesBySuffix(fixtureDir, ".als");
      expect(names).toContain("cflag.fixture.als");
      expect(names).toEqual([...names].sort());
    });

    it("matches suffix case-insensitively", async () => {
      const names = await listNamesBySuffix(fixtureDir, ".ALS");
      expect(names).toContain("cflag.fixture.als");
    });
  });
});