/**
 * P0 — source-structure layer unit tests.
 *
 * These pin the invariants the editor depends on:
 *   I1  every code line belongs to exactly one anchor
 *   G4  render(scan(text)) reproduces text byte for byte
 *   G5  a patch changes only the edited anchor's line span
 *
 * Fixtures are written inline (not read from upstream) so the tests stay
 * independent of the read-only corpus.
 */
import { describe, expect, it } from "vitest";
import { applyEdits, describePatch, render, scanKojoSource, splitPhysicalLines, stripComment } from "../../../importer/kojo-source/index.js";

const CRLF_FIXTURE = [
  "; comment only",
  "@M_KOJO_K1_301",
  "LOCAL = 1 ; 表示判定",
  "IF LOCAL && !FLAG:時間停止",
  "\tIF TALENT:恋人",
  "\t\tPRINTFORMD  她因为%CALLNAME:MASTER%的话",
  "\tELSEIF CFLAG:TARGET:4 >= 100",
  "\t\tPRINTFORMDW 、紧紧地牵着手。",
  "\tELSE",
  "\t\tPRINTFORMDW 、露出了笑容。",
  "\tENDIF",
  "\tSELECTCASE RAND:3",
  "\t\tCASE 2",
  "\t\t\tPRINTFORML 「……」",
  "\t\tCASEELSE",
  "\t\t\tPRINTFORML 「——」",
  "\tENDSELECT",
  "\tRETURN 1",
  "ENDIF",
  "",
  "@M_KOJO_K1_301_1",
  "CALL M_KOJO_MESSAGE_COM_K1_300_1",
  "RETURN RESULT",
  "",
].join("\r\n");

describe("splitPhysicalLines", () => {
  it("keeps terminators so the file can be rebuilt exactly", () => {
    const text = "a\r\nb\nc";
    expect(splitPhysicalLines(text)).toEqual([
      { text: "a", eol: "\r\n" },
      { text: "b", eol: "\n" },
      { text: "c", eol: "" },
    ]);
  });
});

describe("stripComment", () => {
  it("ignores semicolons inside string literals", () => {
    // The legacy VM compiler cuts at the first `;` regardless of quoting and
    // mis-handles 205 lines in the upstream corpus because of it.
    expect(stripComment('PRINTFORML "a;b" ; real comment')).toBe('PRINTFORML "a;b" ');
    expect(stripComment("LOCAL = 1 ; 表示判定")).toBe("LOCAL = 1 ");
  });
});

describe("scanKojoSource", () => {
  const scanned = scanKojoSource("fixture.ERB", CRLF_FIXTURE);

  it("renders the source byte for byte (G4)", () => {
    expect(render(scanned)).toBe(CRLF_FIXTURE);
  });

  it("anchors every code line exactly once and nothing else (I1)", () => {
    const covered = new Set<number>();
    for (const anchor of scanned.anchors) {
      for (let no = anchor.startLine; no <= anchor.endLine; no++) {
        expect(covered.has(no)).toBe(false);
        covered.add(no);
      }
    }
    const codeLines = scanned.lines.filter(line => stripComment(line.text).trim().length > 0).map(line => line.no);
    expect([...covered].sort((a, b) => a - b)).toEqual(codeLines);
    expect(scanned.issues).toEqual([]);
  });

  it("leaves blank and comment-only lines unanchored", () => {
    expect(scanned.lines[0]!.anchorId).toBeNull(); // "; comment only"
    expect(scanned.lines[19]!.anchorId).toBeNull(); // blank line before the next @
  });

  it("pairs every structural block with its closer (G3)", () => {
    const pairs = scanned.anchors
      .filter(anchor => anchor.role === "block-open")
      .map(anchor => [anchor.kind, scanned.anchors.find(other => other.id === anchor.closer)?.kind ?? null]);
    expect(pairs).toEqual([
      ["if", "endif"],
      ["if", "endif"],
      ["selectcase", "endselect"],
    ]);
  });

  it("nests branches inside their owning block", () => {
    const branches = scanned.anchors.filter(anchor => anchor.role === "block-branch");
    expect(branches.map(anchor => anchor.kind)).toEqual(["elseif", "else", "case", "caseelse"]);
    for (const branch of branches) {
      const opener = scanned.anchors.find(anchor => anchor.id === branch.opener);
      expect(opener?.role).toBe("block-open");
      expect(opener!.startLine).toBeLessThan(branch.startLine);
      expect(branch.depth).toBe(opener!.depth + 1);
    }
  });

  it("groups anchors by function", () => {
    expect(scanned.functions.map(fn => [fn.name, fn.declLine])).toEqual([
      ["M_KOJO_K1_301", 2],
      ["M_KOJO_K1_301_1", 21],
    ]);
  });

  it("classifies statements without understanding them as opaque", () => {
    const call = scanned.anchors.find(anchor => anchor.kind === "call");
    expect(call?.opaque).toBe(false);
    const emit = scanned.anchors.find(anchor => anchor.kind === "emit");
    expect(emit?.raw.startsWith("\t\tPRINTFORMD")).toBe(true);
  });
});

describe("scanKojoSource on ambiguous upstream shapes", () => {
  it("treats a `DATAFORM <text>` row as a statement, not a block opener", () => {
    // Measured upstream: 469 rows with arguments vs 101 bare, against 52 ENDDATA.
    const text = ["DATALIST", "DATAFORM 「……」", "DATAFORM", "ENDLIST", "ENDDATA", "RETURN 1", ""].join("\n");
    const scanned = scanKojoSource("data.ERB", text);
    const kinds = scanned.anchors.map(anchor => anchor.kind);
    expect(kinds).toEqual(["datalist", "dataform", "dataform", "endlist", "enddata", "return"]);
    // The data-section terminator carries no story structure and is exempt from pairing.
    expect(scanned.issues).toEqual([]);
    expect(render(scanned)).toBe(text);
  });

  it("treats SIF as self-closing", () => {
    const text = ["SIF LOCAL == 0", "RETURN 0", ""].join("\n");
    const scanned = scanKojoSource("sif.ERB", text);
    const sif = scanned.anchors.find(anchor => anchor.kind === "sif")!;
    expect(sif.closer).toBe(sif.id);
    expect(scanned.issues).toEqual([]);
  });

  it("reports an unclosed block without throwing", () => {
    const text = ["IF LOCAL == 0", "RETURN 0", ""].join("\n");
    const scanned = scanKojoSource("open.ERB", text);
    expect(scanned.issues.map(issue => issue.code)).toEqual(["unmatched-open"]);
    expect(render(scanned)).toBe(text);
  });
});

describe("applyEdits", () => {
  const scanned = scanKojoSource("fixture.ERB", CRLF_FIXTURE);
  const emit = scanned.anchors.find(anchor => anchor.kind === "emit" && anchor.raw.includes("紧紧地"))!;

  it("treats a self-replacement as a no-op", () => {
    const result = applyEdits(scanned, [{ kind: "replace", anchorId: emit.id, text: emit.raw }]);
    expect(result.text).toBe(CRLF_FIXTURE);
    expect(result.verification.ok).toBe(true);
    expect(result.verification.changedLines).toEqual([]);
  });

  it("replaces one line and touches nothing else (G5)", () => {
    const result = applyEdits(scanned, [{ kind: "replace", anchorId: emit.id, text: "\t\tPRINTFORMDW 、把手收了回去。" }]);
    expect(result.verification.ok).toBe(true);
    expect(result.verification.strayLines).toEqual([]);
    expect(result.verification.changedLines).toEqual([8]);
    const before = CRLF_FIXTURE.split("\r\n");
    const after = result.text.split("\r\n");
    expect(after).toHaveLength(before.length);
    expect(after[7]).not.toBe(before[7]);
    expect(after.filter((line, index) => line !== before[index])).toHaveLength(1);
  });

  it("inserts a line after an anchor and reports the inserted position", () => {
    const result = applyEdits(scanned, [{ kind: "insert-after", anchorId: emit.id, lines: ["; marker"] }]);
    expect(result.verification.ok).toBe(true);
    expect(result.verification.changedLines).toEqual([9]);
    const after = result.text.split("\r\n");
    expect(after).toHaveLength(CRLF_FIXTURE.split("\r\n").length + 1);
    expect(after[8]).toBe("; marker");
    expect(describePatch(scanned, result)).toHaveLength(1);
  });

  it("keeps the block structure valid after a replacement", () => {
    const result = applyEdits(scanned, [{ kind: "replace", anchorId: emit.id, text: "\t\tPRINTFORMDW 换了一句话。" }]);
    const rescanned = scanKojoSource("fixture.ERB", result.text);
    expect(rescanned.issues).toEqual([]);
    expect(rescanned.anchors.filter(anchor => anchor.role === "block-open" && !anchor.closer)).toEqual([]);
  });

  it("rejects an edit whose anchor does not exist", () => {
    expect(() => applyEdits(scanned, [{ kind: "replace", anchorId: "nope", text: "x" }])).toThrow("unknown anchor");
  });
});
