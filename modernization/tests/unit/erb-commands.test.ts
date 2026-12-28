import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCommands } from "../../importer/erb/commands.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const commandDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project/ERB/コマンド関連",
);

describe("erb/commands (F2)", () => {
  it("counts commands and helpers from the fixture", async () => {
    const m = await parseCommands(commandDir);
    // 8 numbered (COMF×3 + SCOMF×2 + IRAI + 一般 + 固有) + 3 new COMF variants
    // (no-separator CJK, number-only, and a digit-range that stays a helper)
    // = 10 commands + 9 helpers. 2.3.1 added DEBUG_STYLE.ERB which is not
    // numbered, so helperCount goes from 9 → 10.
    expect(m.commandCount).toBe(10);
    expect(m.helperCount).toBe(10);
    expect(m.commandDir).toBe(commandDir);
    expect(m.projectRoot).toBe("");
  });

  it("extracts COMF<num> <name>.ERB pattern with category", async () => {
    const m = await parseCommands(commandDir);
    const comf400 = m.commands.find((c) => c.commandNo === 400);
    expect(comf400).toEqual({
      commandNo: 400,
      kind: "COMF",
      displayName: "食事",
      fileName: "COMF400 食事.ERB",
      relPath: "COMF/日常系/COMF400 食事.ERB",
      category: "日常系",
    });
    const comf300 = m.commands.find((c) => c.commandNo === 300);
    expect(comf300!.category).toBe("");
  });

  it("extracts SCOMF<num> <name>.ERB pattern", async () => {
    const m = await parseCommands(commandDir);
    const scomf1 = m.commands.find(
      (c) => c.commandNo === 1 && c.kind === "SCOMF",
    );
    expect(scomf1).toEqual({
      commandNo: 1,
      kind: "SCOMF",
      displayName: "シックスナイン",
      fileName: "SCOMF1 シックスナイン.ERB",
      relPath: "SCOMF/SCOMF1 シックスナイン.ERB",
      category: "",
    });
  });

  it("extracts IRAI_<num> <name>.ERB pattern with 依頼 category", async () => {
    const m = await parseCommands(commandDir);
    const irai5 = m.commands.find((c) => c.kind === "IRAI");
    expect(irai5).toEqual({
      commandNo: 5,
      kind: "IRAI",
      displayName: "宴会用の酒",
      fileName: "IRAI_5 宴会用の酒.ERB",
      relPath: "COMF/依頼/IRAI_5 宴会用の酒.ERB",
      category: "依頼",
    });
  });

  it("extracts 一般依頼<num>_<name>.ERB pattern (kind=IRAI_IPPAN)", async () => {
    const m = await parseCommands(commandDir);
    const ippan = m.commands.find((c) => c.kind === "IRAI_IPPAN");
    expect(ippan).toEqual({
      commandNo: 3,
      kind: "IRAI_IPPAN",
      displayName: "いっしょにあそぼ",
      fileName: "一般依頼03_いっしょにあそぼ.ERB",
      relPath: "COMF/依頼/一般依頼03_いっしょにあそぼ.ERB",
      category: "依頼",
    });
  });

  it("extracts 固有依頼<num>_<name>.ERB pattern (kind=IRAI_KOYU)", async () => {
    const m = await parseCommands(commandDir);
    const koyu = m.commands.find((c) => c.kind === "IRAI_KOYU");
    expect(koyu).toEqual({
      commandNo: 23,
      kind: "IRAI_KOYU",
      displayName: "妖夢",
      fileName: "固有依頼023_妖夢.ERB",
      relPath: "COMF/依頼/固有依頼023_妖夢.ERB",
      category: "依頼",
    });
  });

  it("extracts COMF<num><cjk-name>.ERB (no separator)", async () => {
    const m = await parseCommands(commandDir);
    const comf800 = m.commands.find((c) => c.commandNo === 800);
    expect(comf800).toEqual({
      commandNo: 800,
      kind: "COMF",
      displayName: "妄想",
      fileName: "COMF800妄想.ERB",
      relPath: "COMF/COMF800妄想.ERB",
      category: "",
    });
  });

  it("extracts COMF<num>.ERB (number-only, empty displayName)", async () => {
    const m = await parseCommands(commandDir);
    const comf999 = m.commands.find((c) => c.commandNo === 999);
    expect(comf999).toEqual({
      commandNo: 999,
      kind: "COMF",
      displayName: "",
      fileName: "COMF999.ERB",
      relPath: "COMF/COMF999.ERB",
      category: "",
    });
  });

  it("keeps digit-range COMF<num>-<num>... as a helper (not a malformed command)", async () => {
    const m = await parseCommands(commandDir);
    // COMF270-299KOJO.ERB must NOT show up as #270 with name "-299KOJO".
    const malformed = m.commands.find((c) => c.fileName.startsWith("COMF270-"));
    expect(malformed).toBeUndefined();
    const helper = m.helpers.find((h) => h.relPath === "COMF/COMF270-299KOJO.ERB");
    expect(helper).toBeDefined();
    expect(helper!.kind).toBe("OTHER");
  });

  it("sorts commands by commandNo (numeric, not lexicographic)", async () => {
    const m = await parseCommands(commandDir);
    const nos = m.commands.map((c) => c.commandNo);
    // Fixture: SCOMF1, IRAI_5, 一般依頼03 (≡3), 固有依頼023 (≡23),
    // SCOMF60, COMF300, COMF301, COMF400, COMF800, COMF999.
    expect(nos).toEqual([1, 3, 5, 23, 60, 300, 301, 400, 800, 999]);
  });

  it("buckets non-numbered files into helpers with inferred kind", async () => {
    const m = await parseCommands(commandDir);
    const kindByPath: Record<string, string> = {};
    for (const h of m.helpers) kindByPath[h.relPath] = h.kind;

    // USERCOM-prefixed basename → USERCOM
    expect(kindByPath["USERCOM.ERB"]).toBe("USERCOM");
    expect(kindByPath["USERCOM_テスト.ERB"]).toBe("USERCOM");
    // COMORDER-prefixed basename → COMORDER
    expect(kindByPath["COMORDER.ERB"]).toBe("COMORDER");
    // Any file under COMABLE/ subdir → COMABLE (regardless of basename)
    expect(kindByPath["COMABLE/COMABLE.ERB"]).toBe("COMABLE");
    expect(kindByPath["COMABLE/COMABLE2.ERB"]).toBe("COMABLE");
    expect(kindByPath["COMABLE/COMABLE_300.ERB"]).toBe("COMABLE");
    // Helpers nested under COMF/依頼/ that don't match a numbered pattern → OTHER
    expect(kindByPath["COMF/依頼/CTRL_IRAI.ERB"]).toBe("OTHER");
    // CJK-named root helper that matches no prefix → OTHER
    expect(kindByPath["願掛けパッチ.ERB"]).toBe("OTHER");
  });

  it("returns an empty manifest for a non-existent commandDir", async () => {
    const m = await parseCommands(path.join(commandDir, "no-such-dir"));
    expect(m.commandCount).toBe(0);
    expect(m.helperCount).toBe(0);
    expect(m.commands).toEqual([]);
    expect(m.helpers).toEqual([]);
  });

  it("uses POSIX-style relPath (no backslashes on Windows)", async () => {
    const m = await parseCommands(commandDir);
    for (const c of m.commands) {
      expect(c.relPath.includes("\\")).toBe(false);
    }
    for (const h of m.helpers) {
      expect(h.relPath.includes("\\")).toBe(false);
    }
  });
});
