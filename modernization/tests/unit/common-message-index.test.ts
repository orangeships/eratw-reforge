import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildCommonMessageIndex, commonMessageCommandNo } from "../../importer/kojo/common-message-index.js";
import type { CommonMessageFile } from "../../importer/kojo/common-message-index.js";

describe("common COM prose namespace", () => {
  it("never lets an earlier SCOM60 ear-cleaning entry replace COM60", () => {
    const files: CommonMessageFile[] = [
      { relPath: "daily.ERB", atFuncs: [{ name: "MESSAGE_SCOM60", line: 1 }] },
      { relPath: "position.ERB", atFuncs: [
        { name: "MESSAGE_COM60", line: 4 },
        { name: "MESSAGE_COM60_1", line: 20 },
        { name: "MESSAGE_SCOM61", line: 30 },
      ] },
    ];
    expect(buildCommonMessageIndex(files)).toEqual({
      60: { filePath: "position.ERB", funcName: "@MESSAGE_COM60", lineStart: 4, lineEnd: 19 },
    });
    expect(buildCommonMessageIndex([...files].reverse())[60]?.funcName).toBe("@MESSAGE_COM60");
  });

  it("rejects derived commands and helper bodies as common COM identities", () => {
    expect(commonMessageCommandNo("@MESSAGE_COM60")).toBe(60);
    for (const name of ["@MESSAGE_SCOM60", "MESSAGE_SCOM80", "MESSAGE_COM60_1", "CUSTOM_COM60"]) {
      expect(commonMessageCommandNo(name)).toBeNull();
    }
  });

  it("checks all real manifest entries and the generated player index", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../out/event-messages.json", import.meta.url), "utf8")) as { entries: CommonMessageFile[] };
    const expected = buildCommonMessageIndex(manifest.entries);
    const player = JSON.parse(readFileSync(new URL("../../../web/app/game/kojo-index.json", import.meta.url), "utf8"));
    expect(player.eventMessages).toEqual(expected);
    expect(Object.keys(expected).length).toBeGreaterThan(100);
    for (const [commandNo, source] of Object.entries(expected)) {
      expect(source.funcName).toBe(`@MESSAGE_COM${commandNo}`);
    }
    expect(expected[60]?.funcName).toBe("@MESSAGE_COM60");
    expect(expected[60]?.filePath).toContain("正常位");
  });
});
