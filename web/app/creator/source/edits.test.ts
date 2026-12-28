/**
 * Edit ledger tests — replay, re-location, undo, and export assembly.
 *
 * The invariant under test is the one the whole tool rests on: the original
 * text is never mutated, and replaying a ledger reproduces exactly the edits
 * that were accepted (nothing more).
 */
import { describe, expect, it } from "vitest";
import { crc32, createZip } from "./zip.js";
import { buildModPackage } from "./export.js";
import { describeCondition, buildCondition, parseCondition, readableExpression } from "./conditions.js";
import { branchInsertionPoint, fingerprint, makeRef, replayEdits, replaceCondition, replaceEmitText, resolveRef, type EditRecord } from "./edits.js";
import { buildPack, loadFile } from "./model.js";
import { scanKojoSource } from "#kojo-source";

const SOURCE = [
  "; 注释",
  "@M_KOJO_K1_2(ARG)",
  "\tRETURN 1",
  "",
  "@M_KOJO_MESSAGE_COM_K1_300",
  "\tIF FLAG:時間停止",
  "\t\tRETURN 0",
  "\tENDIF",
  "\tPRINTFORMD 她抬起头",
  "\tIF TALENT:恋人",
  "\t\tPRINTFORMDW 、笑了一下。",
  "\tELSE",
  "\t\tPRINTFORMDW 、点了点头。",
  "\tENDIF",
  "\tRETURN 1",
  "",
].join("\r\n");

function fixture() {
  const loaded = loadFile("霊夢/M_KOJO_K1_コマンド.ERB", SOURCE, "utf-8");
  const pack = buildPack([loaded]);
  return { loaded, pack };
}

function anchorOf(scanned: ReturnType<typeof scanKojoSource>, kind: string, contains = "") {
  const fn = scanned.functions.find(item => item.name === "M_KOJO_MESSAGE_COM_K1_300")!;
  const ids = new Set(fn.anchorIds);
  const anchors = scanned.anchors.filter(a => ids.has(a.id)).sort((a, b) => a.startLine - b.startLine);
  const anchor = anchors.find(a => a.kind === kind && a.raw.includes(contains));
  if (!anchor) throw new Error(`no ${kind} anchor containing ${contains}`);
  return { anchor, ordinal: anchors.indexOf(anchor) };
}

function record(kind: EditRecord["kind"], ref: EditRecord["ref"], payload: Partial<EditRecord>): EditRecord {
  return { id: ref.expect + kind, createdAt: "2026-10-14T00:00:00.000Z", kind, ref, label: kind, ...payload };
}

describe("行级改写", () => {
  it("keeps the print keyword and indentation when replacing prose", () => {
    const scanned = scanKojoSource("x.ERB", ["@A", "\t\tPRINTFORMDW 原文", ""].join("\n"));
    const anchor = scanned.anchors.find(a => a.kind === "emit")!;
    expect(replaceEmitText(anchor, "新文本")).toBe("\t\tPRINTFORMDW 新文本\n");
    expect(replaceEmitText(anchor, "")).toBe("\t\tPRINTFORMDW\n");
  });

  it("rewrites the condition of IF and ELSEIF while keeping the keyword", () => {
    const scanned = scanKojoSource("x.ERB", ["@A", "IF 1", "\tIF 2", "\tELSEIF 3", "\tENDIF", "ENDIF", ""].join("\n"));
    const first = scanned.anchors.find(a => a.kind === "if")!;
    const elseif = scanned.anchors.find(a => a.kind === "elseif")!;
    expect(replaceCondition(first, "X == 1")).toBe("IF X == 1\n");
    expect(replaceCondition(elseif, "Y == 2")).toBe("\tELSEIF Y == 2\n");
  });
});

describe("锚点引用", () => {
  it("is a fingerprint of the anchor text, not a line number", () => {
    const { loaded } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "emit", "她抬起头");
    const ref = makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor);
    expect(ref.expect).toBe(fingerprint(anchor.raw));
    expect(resolveRef(loaded.scanned, ref).anchor?.id).toBe(anchor.id);
  });

  it("falls back to a unique text match when insertions shift the ordinal", () => {
    const { loaded } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "emit", "点了点头");
    const ref = makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor);
    // Simulate an earlier insertion by pretending the record was made one slot later.
    const shifted = { ...ref, ordinal: ordinal + 2 };
    expect(resolveRef(loaded.scanned, shifted).anchor?.id).toBe(anchor.id);
  });

  it("refuses to guess when the text is gone", () => {
    const { loaded } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "emit", "她抬起头");
    const ref = { ...makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor), expect: "3-00000000" };
    const located = resolveRef(loaded.scanned, ref);
    expect(located.anchor).toBeNull();
    expect(located.reason).toContain("失效");
  });
});

describe("回放编辑台账", () => {
  it("returns the untouched original for an empty ledger", () => {
    const { loaded } = fixture();
    expect(replayEdits(loaded, []).text).toBe(SOURCE);
  });

  it("replaces prose while keeping the print keyword and indentation", () => {
    const { loaded } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "emit", "笑了一下");
    const ref = makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor);
    const result = replayEdits(loaded, [record("replace-text", ref, { text: "、转过身去。" })]);
    expect(result.text).toContain("\t\tPRINTFORMDW 、转过身去。\r\n");
    expect(result.text).not.toContain("笑了一下");
    expect(result.text.split("\r\n")).toHaveLength(SOURCE.split("\r\n").length);
    expect(result.stale).toEqual([]);
    // Everything else is byte-identical: only that one line moved.
    const before = SOURCE.split("\r\n");
    const after = result.text.split("\r\n");
    expect(after.filter((line, index) => line !== before[index])).toHaveLength(1);
  });

  it("rebuilds a condition line from the whitelist", () => {
    const { loaded } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "if", "TALENT:恋人");
    const ref = makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor);
    const result = replayEdits(loaded, [record("set-condition", ref, { condition: "CFLAG:TARGET:4 >= 200" })]);
    expect(result.text).toContain("\tIF CFLAG:TARGET:4 >= 200\r\n");
  });

  it("inserts a branch before ELSE so it stays reachable", () => {
    const { loaded } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "if", "TALENT:恋人");
    const ref = makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor);
    const result = replayEdits(loaded, [record("insert-branch", ref, { condition: "TALENT:TARGET:3 != 0", text: "、小声说了句什么。" })]);
    const lines = result.text.split("\r\n");
    const inserted = lines.findIndex(line => line.includes("ELSEIF TALENT:TARGET:3 != 0"));
    expect(inserted).toBeGreaterThan(0);
    expect(lines[inserted + 1]).toBe("\t\tPRINTFORMDW 、小声说了句什么。");
    expect(lines[inserted + 2]!.trim()).toBe("ELSE");
    // The new branch is a real block branch in the re-scan.
    const branch = result.scanned.anchors.find(a => a.kind === "elseif" && a.raw.includes("TALENT:TARGET:3"));
    expect(branch?.opener).toBeTruthy();
    expect(result.stale).toEqual([]);
  });

  it("replays several edits in order and keeps undo a pure re-replay", () => {
    const { loaded } = fixture();
    const files = anchorOf(loaded.scanned, "emit", "她抬起头");
    const wink = anchorOf(loaded.scanned, "emit", "笑了一下");
    const records = [
      record("replace-text", makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", files.ordinal, files.anchor), { text: "她抬起了头。" }),
      record("replace-text", makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", wink.ordinal, wink.anchor), { text: "、轻轻笑了。" }),
    ];
    const both = replayEdits(loaded, records);
    expect(both.text).toContain("她抬起了头。");
    expect(both.text).toContain("、轻轻笑了。");
    const undone = replayEdits(loaded, records.slice(0, 1));
    expect(undone.text).toContain("她抬起了头。");
    expect(undone.text).toContain("、笑了一下。");
  });

  it("reports a stale record instead of applying it in the wrong place", () => {
    const { loaded } = fixture();
    const lost = anchorOf(loaded.scanned, "emit", "她抬起头");
    const stale = record("replace-text", { ...makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", lost.ordinal, lost.anchor), expect: "1-deadbeef" }, { text: "x" });
    const result = replayEdits(loaded, [stale]);
    expect(result.text).toBe(SOURCE);
    expect(result.stale).toHaveLength(1);
  });
});

describe("条件词汇", () => {
  it("builds only whitelisted expressions and rejects invalid values", () => {
    expect(buildCondition({ fieldId: "lover" })).toBe("TALENT:TARGET:7 != 0");
    expect(buildCondition({ fieldId: "trust", operator: "gte", value: "200" })).toBe("CFLAG:TARGET:4 >= 200");
    // Non-numeric input cannot escape the expression.
    expect(() => buildCondition({ fieldId: "trust", operator: "gte", value: "2;DELALL" })).toThrow();
    expect(buildCondition({ fieldId: "season", value: "3" })).toBe("DAY:2 == 3");
  });

  it("round-trips existing expressions back into the picker", () => {
    expect(parseCondition("CFLAG:TARGET:4 >= 200")).toEqual({ fieldId: "trust", operator: "gte", value: "200" });
    expect(parseCondition("TALENT:TARGET:7 != 0")).toEqual({ fieldId: "lover" });
    expect(parseCondition("K77_KNOW_WEIRDTEA()")).toBeNull();
    expect(readableExpression("CFLAG:TARGET:4 >= 200")).toBe("信赖度 至少 200");
    expect(readableExpression("K77_KNOW_WEIRDTEA()")).toBe("K77_KNOW_WEIRDTEA()");
    expect(describeCondition({ fieldId: "lover" })).toBe("恋人");
  });

  it("finds the legal insertion point for a new branch", () => {
    const { loaded } = fixture();
    const { anchor } = anchorOf(loaded.scanned, "if", "TALENT:恋人");
    const point = branchInsertionPoint(loaded.scanned, anchor);
    expect(point.anchor?.kind).toBe("else");
    const noElse = scanKojoSource("x.ERB", ["@A", "IF 1", "\tPRINTFORML a", "ENDIF", ""].join("\n"));
    const first = noElse.anchors.find(a => a.kind === "if")!;
    expect(branchInsertionPoint(noElse, first).anchor?.kind).toBe("endif");
  });
});

describe("整包导出", () => {
  it("mirrors the whole pack and reports the edits", () => {
    const { loaded, pack } = fixture();
    const { anchor, ordinal } = anchorOf(loaded.scanned, "emit", "她抬起头");
    const ref = makeRef(loaded.file, "M_KOJO_MESSAGE_COM_K1_300", ordinal, anchor);
    const ledger = [record("replace-text", ref, { text: "她抬起了头。", label: "改文本：她抬起了头。" })];
    const mod = buildModPackage(pack, ledger, { characterDir: "001 Reimu [霊夢]", editionName: "霊夢", origin: "上游 個人口上" });

    const paths = mod.files.map(entry => entry.path);
    expect(paths).toContain("ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/霊夢/M_KOJO_K1_コマンド.ERB");
    expect(paths).toContain("mod.json");
    expect(paths).toContain("README.txt");
    expect(paths).toContain("edits.jsonl");
    const mirrored = mod.files.find(entry => entry.path.endsWith("コマンド.ERB"))!.content as string;
    expect(mirrored).toContain("她抬起了头。");
    expect(mirrored).not.toContain("她抬起头\r\n");
    expect(mirrored).toContain("; 注释");
    expect(mod.summary).toMatchObject({ fileCount: 1, editedFiles: 1, editCount: 1 });
    expect(mod.summary.stale).toEqual([]);
    expect(mod.slug).toBe("1-001-Reimu-霊夢/霊夢");
  });

  it("exports an untouched mirror when nothing was edited", () => {
    const { pack } = fixture();
    const mod = buildModPackage(pack, [], { characterDir: "001 Reimu [霊夢]", editionName: "霊夢", origin: "x" });
    const mirrored = mod.files.find(entry => entry.path.endsWith("コマンド.ERB"))!.content as string;
    expect(mirrored).toBe(SOURCE);
    expect(mod.summary.editedFiles).toBe(0);
    expect(mod.readme).toContain("未修改的镜像");
  });

  it("writes a zip that carries every entry", () => {
    const { pack } = fixture();
    const mod = buildModPackage(pack, [], { characterDir: "c", editionName: "e", origin: "x" });
    const archive = createZip(mod.files, new Date("2026-10-14T00:00:00Z"));
    expect(archive[0]).toBe(0x50); // "PK"
    expect(crc32(new TextEncoder().encode(""))).toBe(0);
    const names = new TextDecoder().decode(archive);
    for (const entry of mod.files) expect(names).toContain(entry.path);
  });
});
