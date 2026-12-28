import { eraFixture as fixture } from "./era-save-fixture.js";
import { describe, expect, it } from "vitest";
import { parseEraSave } from "../../../importer/save/era-save-parser.js";
import { legacyIntArrayValue } from "../../../importer/save/types.js";

describe("parseEraSave", () => {
  it("parses compressed 1808 saves, sparse arrays, characters and extensions", () => {
    const save = parseEraSave(fixture());
    expect(save.compressed).toBe(true);
    expect(save.uniqueCode).toBe(7153n);
    expect(save.comment).toBe("第8日 测试");
    expect(save.characters).toHaveLength(2);
    expect(save.characters[1]!.variables.NAME).toBe("灵梦");
    expect(legacyIntArrayValue(save.characters[1]!, "CFLAG", 2)).toBe(18_504n);
    expect(legacyIntArrayValue(save.characters[1]!, "CFLAG", 3)).toBe(0n);
    expect(legacyIntArrayValue(save.globals, "DAY", 0)).toBe(8n);
    expect(save.extensions).toEqual([
      { kind: "data-table", name: "DT_LOG", schemaLength: 10, dataLength: 8 },
    ]);
  });

  it("fails closed for unknown and truncated files", () => {
    expect(() => parseEraSave(Buffer.alloc(20))).toThrow("Not an Emuera");
    expect(() => parseEraSave(fixture().subarray(0, 30))).toThrow();
  });
});
