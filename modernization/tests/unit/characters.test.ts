import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseCharacterText,
  parseCharactersDir,
} from "../../importer/csv/characters.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixtureDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/csv-project/CSV/Chara",
);

describe("csv/characters", () => {
  describe("parseCharacterText", () => {
    it("extracts id and fields from a 2-column chara file", () => {
      const text = [
        "﻿番号,0,",
        "名前,你,",
        "呼び名,你,",
        "性別,0,",
        "素質,1,",
      ].join("\n");
      const out = parseCharacterText("Chara0.csv", text);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.entry).toEqual({
        fileName: "Chara0.csv",
        id: 0,
        fields: {
          番号: "0",
          名前: "你",
          呼び名: "你",
          性別: "0",
          素質: "1",
        },
      });
    });

    it("returns no_id when 番号 field is missing", () => {
      const out = parseCharacterText("bad.csv", "名前,你,\n素質,1,\n");
      expect(out).toEqual({ ok: false, reason: "no_id" });
    });

    it("returns bad_id_format when 番号 is not a number", () => {
      const out = parseCharacterText("bad.csv", "番号,abc,\n名前,你,\n");
      expect(out).toEqual({ ok: false, reason: "bad_id_format", detail: "abc" });
    });

    it("tolerates missing trailing commas", () => {
      const out = parseCharacterText("x.csv", "﻿番号,0\n名前,你\n");
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.entry.fields).toEqual({ 番号: "0", 名前: "你" });
    });

    // --- 2.1.1: multi-column + comment handling ------------------------

    it("captures key+value from 3+ column lines, discarding extras", () => {
      // 番号,11,;0-1  →  番号=11  (3 cols, the ;0-1 is a comment)
      // 素質,応答,1;傲慢  →  素質=応答  (3 cols, the 1;傲慢 is dropped;
      //                                     we lose the 1 but the existing
      //                                     schema can't represent (name,value))
      const text = [
        "番号,11,;0-1",
        "名前,雾雨 魔理沙,",
        "素質,応答,1;傲慢",
      ].join("\n");
      const out = parseCharacterText("Chara11.csv", text);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.entry.id).toBe(11);
      expect(out.entry.fields).toEqual({
        番号: "11",
        名前: "雾雨 魔理沙",
        素質: "応答",
      });
    });

    it("skips full-line comments starting with `;`", () => {
      const text = [
        "番号,7,",
        ";フラグ,大家候補",
        "名前,Commented,",
      ].join("\n");
      const out = parseCharacterText("Chara7.csv", text);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      // The commented-out line must not appear as a field.
      expect(out.entry.fields).not.toHaveProperty(";フラグ");
      expect(out.entry.fields).toEqual({
        番号: "7",
        名前: "Commented",
      });
    });

    it("strips full-width `；` comments from the value", () => {
      const text = [
        "番号,2,",
        "フラグ,産休タイプ,2；60日目から休む",
      ].join("\n");
      const out = parseCharacterText("Chara2.CSV", text);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.entry.fields).toEqual({
        番号: "2",
        フラグ: "産休タイプ",
      });
    });

    it("handles a 4-column 相性 line without losing key+value", () => {
      const text = [
        "番号,12,",
        "相性,1,200,;灵梦",
      ].join("\n");
      const out = parseCharacterText("Chara12.csv", text);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.entry.fields).toEqual({
        番号: "12",
        相性: "1",
      });
    });
  });

  describe("parseCharactersDir", () => {
    it("reads the fixture directory, sorts by id, and aggregates failures", async () => {
      const m = await parseCharactersDir(fixtureDir);

      // Fixture contents:
      //   Chara0.csv            (id=0, success, 2-col)
      //   Chara1 灵梦.csv       (id=1, success, 3+ col + ; comment)
      //   Chara2 荷取.CSV       (id=2, success, full-width ；) — uppercase ext
      //   Chara99.csv           (failure: 番号=abc)
      //   Chara100.csv          (failure: no 番号)
      expect(m.count).toBe(3);
      expect(m.entries.map((e) => e.id)).toEqual([0, 1, 2]);
      expect(m.entries[0].fileName).toBe("Chara0.csv");
      expect(m.entries[0].fields["名前"]).toBe("Fixture");
      // Chara1 (multi-column) — the formerly-dropped format now parses.
      expect(m.entries[1].fileName).toBe("Chara1 灵梦.csv");
      expect(m.entries[1].fields["素質"]).toBe("応答");
      // Chara2 — uppercase .CSV is matched by case-insensitive filter.
      expect(m.entries[2].fileName).toBe("Chara2 荷取.CSV");
      // Failures aggregated, not silently dropped.
      expect(m.failures.map((f) => f.fileName).sort()).toEqual([
        "Chara100.csv",
        "Chara99.csv",
      ]);
      expect(m.failures.find((f) => f.fileName === "Chara99.csv")!.reason).toBe(
        "bad_id_format",
      );
      expect(m.failures.find((f) => f.fileName === "Chara100.csv")!.reason).toBe(
        "no_id",
      );
    });
  });
});
