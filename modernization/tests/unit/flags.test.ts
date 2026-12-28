import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAlsText, parseAlsDir } from "../../importer/csv/flags.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixtureDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/csv-project/CSV",
);

describe("csv/flags", () => {
  describe("parseAlsText", () => {
    it("parses an .als file with header comment and ID→name rows", () => {
      const text = [
        "﻿;感觉",
        "0,Ｃ感觉",
        "1,Ｖ感觉",
        "1,Ａ感觉",
      ].join("\n");
      const out = parseAlsText("Abl.als", text);
      expect(out.fileName).toBe("Abl.als");
      expect(out.headerComment).toBe("感觉");
      expect(out.entries).toEqual([
        { id: 0, names: ["Ｃ感觉"] },
        { id: 1, names: ["Ｖ感觉", "Ａ感觉"] },
      ]);
    });

    it("accumulates duplicate IDs across non-contiguous rows", () => {
      const text = [
        "1,既成事實",
        "2,好感度",
        "1,既成事实",
      ].join("\n");
      const out = parseAlsText("CFLAG.als", text);
      expect(out.entries).toEqual([
        { id: 1, names: ["既成事實", "既成事实"] },
        { id: 2, names: ["好感度"] },
      ]);
    });

    it("joins multi-line header comments with \\n", () => {
      const text = [
        ";line one",
        ";line two",
        "1,name",
      ].join("\n");
      const out = parseAlsText("X.als", text);
      expect(out.headerComment).toBe("line one\nline two");
    });

    it("skips malformed rows without crashing", () => {
      const text = [
        "1,good",
        "not_a_number,bad",
        "2",
        "3,also_good",
      ].join("\n");
      const out = parseAlsText("X.als", text);
      expect(out.entries).toEqual([
        { id: 1, names: ["good"] },
        { id: 3, names: ["also_good"] },
      ]);
    });

    it("returns an empty entries array for a file with only header comments", () => {
      const out = parseAlsText("X.als", ";just a header\n");
      expect(out.entries).toEqual([]);
      expect(out.headerComment).toBe("just a header");
    });
  });

  describe("parseAlsDir", () => {
    it("reads every *.als in the directory and wraps them in a Manifest", async () => {
      const m = await parseAlsDir(fixtureDir);
      expect(m.files.length).toBeGreaterThanOrEqual(1);
      const cflag = m.files.find((f) => f.fileName === "cflag.fixture.als");
      expect(cflag).toBeDefined();
      expect(cflag!.headerComment).toMatch(/CFLAG/);
      expect(cflag!.entries).toEqual([
        { id: 1, names: ["既成事實", "既成事实"] },
        { id: 2, names: ["好感度"] },
        { id: 3, names: ["信頼度"] },
      ]);
    });
  });
});