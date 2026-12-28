import { describe, expect, it } from "vitest";
import { render, scanKojoSource } from "#kojo-source";
import { buildPack, loadFile } from "./model.js";
import { makeRef, parseLedger, previewRecord, replayEdits, resolveRef, type EditRecord } from "./edits.js";
import { buildCondition, parseCondition, readableExpression, validateConditionText } from "./conditions.js";
import { buildModPackage } from "./export.js";
import { encodeErb, joinBytes } from "./encoding.js";
import { createFileSetTransport, decodeErb } from "./transport.js";
import { editSourceGraph } from "./graph-operations.js";
import { parseSourceSyntax, syntaxLines } from "./graph.js";

function fixture(source = "@A\r\nIF 1\r\n\tPRINTFORML 原文 ; 保留注释\r\nELSE\r\n\tPRINTFORML 其他\r\nENDIF\r\n", encoding = "utf-8") {
  const bytes = encodeErb(source, encoding);
  const file = loadFile("001 Reimu [霊夢]/霊夢/a.ERB", source, encoding, bytes);
  const anchor = file.scanned.anchors.find(item => item.kind === "emit")!;
  const ref = makeRef(file.file, "A", file.scanned.functions[0]!.anchorIds.indexOf(anchor.id), anchor, file.scanned);
  const record: EditRecord = { id: "edit", kind: "replace-text", createdAt: "", label: "改文本", ref, text: "新文本" };
  return { file, record, bytes };
}
const options = { characterDir: "001 Reimu [霊夢]", editionName: "霊夢", origin: "test" };

/** Every surface that can write a condition must fail closed: an expression the
 *  vocabulary cannot express is never silently replaced by a default. */
describe("条件回退必须失败关闭", () => {
  const syntax = (source: string) => {
    const scanned = scanKojoSource("a.ERB", source);
    return parseSourceSyntax(scanned, "A");
  };
  const original = ["@A", "IF CFLAG:11:1099 && FLAG:1", "\tPRINTFORML 内容", "ENDIF", ""].join("\n");

  it("keeps an unexpressible condition when the node is re-saved", () => {
    const parsed = syntax(original);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    const next = editSourceGraph(parsed, { op: "set", id: node.id, template: { kind: "condition", rawWhen: "CFLAG:11:1099 && FLAG:1" } });
    expect(syntaxLines(next).map(line => line.text).join("\n")).toContain("IF CFLAG:11:1099 && FLAG:1");
  });

  it("refuses to add a condition branch without a condition", () => {
    const parsed = syntax(original);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    expect(() => editSourceGraph(parsed, { op: "add-arm", id: node.id })).toThrow("请选择一个条件");
  });

  it("keeps an existing arm's text when no new condition is given", () => {
    const source = ["@A", "IF CFLAG:11:1099 && FLAG:1", "\tPRINTFORML 甲", "ELSEIF TALENT:恋慕", "\tPRINTFORML 乙", "ENDIF", ""].join("\n");
    const parsed = syntax(source);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    const arm = node.arms!.find(item => /ELSEIF/.test(item.marker?.text ?? ""))!;
    const next = editSourceGraph(parsed, { op: "set-arm", id: arm.id });
    expect(syntaxLines(next).map(line => line.text).join("\n")).toContain("ELSEIF TALENT:恋慕");
  });

  it("still rewrites when the author explicitly chooses a condition", () => {
    const parsed = syntax(original);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    const next = editSourceGraph(parsed, { op: "set", id: node.id, template: { kind: "condition", when: { fieldId: "trust", operator: "gte", value: "100" } } });
    expect(syntaxLines(next).map(line => line.text).join("\n")).toContain("IF CFLAG:TARGET:4 >= 100");
  });

  it("lets the author write their own condition and writes it back verbatim", () => {
    // The vocabulary is a convenience, not a gate: a creator who understands
    // `CFLAG:11:1099 && FIRSTTIME(SELECTCOM)` must be able to write it.
    const parsed = syntax(original);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    const next = editSourceGraph(parsed, { op: "set", id: node.id, template: { kind: "condition", rawWhen: "CFLAG:11:1099 && FIRSTTIME(SELECTCOM)" } });
    expect(syntaxLines(next).map(line => line.text).join("\n")).toContain("IF CFLAG:11:1099 && FIRSTTIME(SELECTCOM)");
  });

  it("refuses only provably damaging condition text", () => {
    const parsed = syntax(original);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    for (const bad of ["CFLAG:1 ; 注释", "CFLAG:1\nFLAG:2", "(CFLAG:1", "CFLAG:1 && \"开放", ""]) {
      const before = syntaxLines(parsed).map(line => line.text).join("\n");
      const next = editSourceGraph(parsed, { op: "set", id: node.id, template: { kind: "condition", rawWhen: bad } });
      // Rejected text leaves the file exactly as it was.
      expect(syntaxLines(next).map(line => line.text).join("\n")).toBe(before);
    }
    expect(validateConditionText("CFLAG:11:1099 && FIRSTTIME(SELECTCOM)").ok).toBe(true);
    expect(validateConditionText("CFLAG:1 ; 注释")).toMatchObject({ ok: false });
    expect(validateConditionText("(CFLAG:1")).toMatchObject({ ok: false });
  });

  it("lets the author write a branch condition verbatim", () => {
    const source = ["@A", "IF FLAG:1", "\tPRINTFORML 甲", "ENDIF", ""].join("\n");
    const parsed = syntax(source);
    const node = parsed.children.find(unit => unit.kind === "condition")!;
    const next = editSourceGraph(parsed, { op: "add-arm", id: node.id, rawWhen: "!(LOCAL:3) && ARG == 2" });
    expect(syntaxLines(next).map(line => line.text).join("\n")).toContain("ELSEIF !(LOCAL:3) && ARG == 2");
  });
});

describe("锚点层的条件闸门", () => {
  it("keeps vocabulary edits strict but accepts an explicit raw edit", () => {
    const file = loadFile("a.ERB", ["@A", "IF FLAG:1", "\tPRINTFORML 内容", "ENDIF", ""].join("\n"), "utf-8");
    const anchor = file.scanned.anchors.find(item => item.kind === "if")!;
    const ref = makeRef(file.file, "A", file.scanned.functions[0]!.anchorIds.indexOf(anchor.id), anchor, file.scanned);
    const base = { id: "e", createdAt: "", label: "改条件", ref };

    // A hand-written condition is not vocabulary output, so the strict path
    // refuses to apply it and reports why instead of writing it.
    const strict = replayEdits(file, [{ ...base, kind: "set-condition", condition: "CFLAG:11:1099 && FLAG:1" }]);
    expect(strict.text).toContain("IF FLAG:1");
    expect(strict.stale).toHaveLength(1);
    expect(strict.stale[0]!.reason).toContain("白名单");

    // The explicit raw path accepts it and writes it verbatim.
    const raw = replayEdits(file, [{ ...base, kind: "set-condition", condition: "CFLAG:11:1099 && FLAG:1", raw: true }]);
    expect(raw.text).toContain("IF CFLAG:11:1099 && FLAG:1");
    expect(raw.stale).toEqual([]);

    // Raw mode still refuses text that would silently change the statement.
    const injected = replayEdits(file, [{ ...base, kind: "set-condition", condition: "FLAG:1 ; x", raw: true }]);
    expect(injected.text).toContain("IF FLAG:1");
    expect(injected.stale[0]!.reason).toContain("分号");
  });
});

describe("编辑、导出复查", () => {
  it.each(["新文\nFLAG:1=2", "新文\rRETURN 1", "%RAND:2%", "{state}"])("fails closed on unsafe manual/imported ledger text %s", text => {
    const { file, record } = fixture();
    const result = replayEdits(file, [{ ...record, text }]);
    expect(result.stale).toHaveLength(1);
    expect(result.text).toBe(render(file.scanned));
  });
  it("preserves trailing comments and exact untouched bytes", () => {
    const { file, record, bytes } = fixture();
    const result = replayEdits(file, [record]);
    expect(result.text).toContain("\tPRINTFORML 新文本 ; 保留注释\r\n");
    const before = new TextEncoder().encode("@A\r\nIF 1\r\n");
    expect(Array.from(result.bytes!.slice(0, before.length))).toEqual(Array.from(bytes.slice(0, before.length)));
    expect(new TextDecoder().decode(result.bytes)).toBe(result.text);
    expect(previewRecord(file.scanned, record).join("\n")).toContain("+ \tPRINTFORML 新文本 ; 保留注释");
  });
  it("keeps the last line unterminated on replacement and separates appended statements", () => {
    const { file, record } = fixture("@A\nPRINTFORML 原文");
    expect(replayEdits(file, [record]).text).toBe("@A\nPRINTFORML 新文本");
    const appended = replayEdits(file, [{ ...record, kind: "insert-after", text: "第一句\n第二句" }]);
    expect(appended.stale).toEqual([]);
    expect(appended.text).toBe("@A\nPRINTFORML 原文\nPRINTFORML 第一句\nPRINTFORML 第二句\n");
    expect(new TextDecoder().decode(appended.bytes)).toBe(appended.text);
  });
  it("does not reinterpret complex conditions as a single whitelisted comparison", () => {
    // Compound / injected expressions stay verbatim: decomposing them could
    // change precedence, so reading is conservative by design.
    for (const expression of ["CFLAG:TARGET:4 >= 100 && FLAG:1", "TALENT:恋人 || TALENT:恋慕", "CFLAG:TARGET:4 >= 100;注入", "!ARG:1"]) {
      expect(parseCondition(expression)).toBeNull();
      expect(readableExpression(expression)).toBe(expression);
    }
    // The prefix collision this originally guarded: `…:40` must never be read
    // as the `…:4` preset. It is now expressed as its own CFLAG clause instead.
    expect(parseCondition("CFLAG:TARGET:40 >= 100")).toMatchObject({ fieldId: "cflag", name: "40", subject: "TARGET", operator: "gte", value: "100" });
    expect(parseCondition("CFLAG:TARGET:4 >= 100")).toMatchObject({ fieldId: "trust" });
    for (const value of ["--1", "1-2", "", "1 || 1"]) expect(() => buildCondition({ fieldId: "trust", value })).toThrow();
    expect(() => buildCondition({ fieldId: "unknown" })).toThrow();
  });

  it("reads the name-addressed forms upstream actually uses", () => {
    // The Reimu corpus writes names, not numbers; the old table recognised
    // only 16 of its 5,964 conditions because of it.
    expect(parseCondition("TALENT:恋慕")).toMatchObject({ fieldId: "talent", name: "恋慕", operator: "truthy" });
    expect(parseCondition("MARK:不埒刻印 == 1")).toMatchObject({ fieldId: "mark", name: "不埒刻印", operator: "eq", value: "1" });
    expect(parseCondition("CFLAG:11:1099 == 1")).toMatchObject({ fieldId: "cflag", subject: "11", name: "1099", operator: "eq", value: "1" });
    expect(parseCondition("LOCAL")).toMatchObject({ fieldId: "local", operator: "truthy" });
    expect(parseCondition("LOCAL:3 == 0")).toMatchObject({ fieldId: "local", name: "3", operator: "eq", value: "0" });
    expect(readableExpression("TALENT:恋慕")).toBe("素质 恋慕");
    expect(parseCondition("K77_KNOW_WEIRDTEA()")).toBeNull();
  });
  it("rejects editing the wrong node type or a skipped statement", () => {
    for (const source of ["@A\nRETURN 1\n", "@A\n[SKIPSTART]\nPRINTFORML 不能改\n[SKIPEND]\n"]) {
      const file = loadFile("a.ERB", source, "utf-8");
      const anchor = file.scanned.anchors.find(item => ["return", "emit"].includes(item.kind))!;
      const record: EditRecord = { id: "a", kind: "replace-text", createdAt: "", label: "test", text: "新文本", ref: makeRef(file.file, "A", file.scanned.anchors.indexOf(anchor), anchor) };
      expect(replayEdits(file, [record]).stale).toHaveLength(1);
    }
  });
  it("does not mislocate duplicate prose after structural changes", () => {
    const { file } = fixture("@A\nPRINTFORML 同一句\nPRINTFORML 同一句\n");
    const anchor = file.scanned.anchors[2]!;
    const ref = makeRef(file.file, "A", 2, anchor, file.scanned);
    const changed = scanKojoSource(file.file, "@A\nPRINTFORML 同一句\nPRINTFORML 同一句\nPRINTFORML 同一句\n");
    expect(resolveRef(changed, ref).anchor).toBeNull();
  });
  it("blocks incomplete exports rather than downloading a partial edit batch", () => {
    const { file, record } = fixture();
    expect(() => buildModPackage(buildPack([file]), [{ ...record, ref: { ...record.ref, expect: "stale" } }], options)).toThrow(/导出已停止/);
    expect(() => buildModPackage(buildPack([file]), [{ ...record, ref: { ...record.ref, file: "outside.ERB" } }], options)).toThrow(/不在这个包/);
  });
  it("uses the actual game installation tree and rejects traversal", () => {
    const { file } = fixture();
    const mod = buildModPackage(buildPack([file]), [], options);
    expect(mod.files[0]!.path).toBe("ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/霊夢/a.ERB");
    const invalid = loadFile("../outside.ERB", "@A\n", "utf-8");
    expect(() => buildModPackage(buildPack([invalid]), [], options)).toThrow(/路径/);
  });
  it.each(["shift_jis", "gb18030"])("preserves legacy %s encoding in mirrors and edited lines", encoding => {
    const { file, record, bytes } = fixture("@A\r\nPRINTFORML 日本語\r\n; 保持\r\n", encoding);
    const mirror = buildModPackage(buildPack([file]), [], options);
    expect(mirror.files[0]!.content).toEqual(bytes);
    const result = replayEdits(file, [{ ...record, text: "歓迎" }]);
    expect(result.stale).toEqual([]);
    expect(new TextDecoder(encoding).decode(result.bytes)).toBe(result.text);
    expect(result.text).toContain("PRINTFORML 歓迎\r\n");
    expect(Array.from(result.bytes!.slice(-encodeErb("; 保持\r\n", encoding).length))).toEqual(Array.from(encodeErb("; 保持\r\n", encoding)));
  });
  it("fails closed on a character unavailable in CP932", () => {
    const { file, record } = fixture("@A\nPRINTFORML 日本語\n", "shift_jis");
    expect(replayEdits(file, [{ ...record, text: "🦊" }]).stale[0]!.reason).toContain("不能用");
  });
  it("encodes GB18030 supplementary and four-byte BMP characters", () => {
    const text = "🦊\u0080中文";
    expect(new TextDecoder("gb18030").decode(encodeErb(text, "gb18030"))).toBe(text);
  });
  it("keeps noncanonical CP932 aliases untouched beside an edited line", () => {
    const bytes = joinBytes([new TextEncoder().encode("@A\n; "), new Uint8Array([0xfa, 0x40]), new TextEncoder().encode("\nPRINTFORML text\n")]);
    const source = new TextDecoder("shift_jis", { fatal: true }).decode(bytes);
    const file = loadFile("a.ERB", source, "shift_jis", bytes);
    const anchor = file.scanned.anchors.at(-1)!;
    const result = replayEdits(file, [{ id: "1", createdAt: "", label: "test", kind: "replace-text", text: "new", ref: makeRef(file.file, "A", 1, anchor, file.scanned) }]);
    expect(result.stale).toEqual([]);
    expect(result.bytes!.slice(0, 10)).toEqual(bytes.slice(0, 10));
  });
  it("keeps a BOM and mixed newlines without touching neighbouring lines", () => {
    const { file, record, bytes } = fixture("\uFEFF@A\r\nPRINTFORML 原文\n; end\r\n");
    const result = replayEdits(file, [record]);
    expect(Array.from(result.bytes!.slice(0, 3))).toEqual(Array.from(bytes.slice(0, 3)));
    expect(result.text).toBe("\uFEFF@A\r\nPRINTFORML 新文本\n; end\r\n");
  });
  it("does not pair structural blocks across function boundaries", () => {
    const source = "@A\nIF 1\nPRINTFORML a\n@B\nPRINTFORML b\nENDIF\n";
    const scanned = scanKojoSource("a.ERB", source);
    expect(scanned.anchors.find(item => item.kind === "if")!.closer).toBeUndefined();
    expect(scanned.anchors.find(item => item.kind === "if")!.note).toBeTruthy();
    expect(render(scanned)).toBe(source);
  });
  it("folder import keeps the character directory in the exported path", async () => {
    const transport = createFileSetTransport([{ path: "霊夢/a.ERB", file: new File(["@A\n"], "a.ERB") }], "001 Reimu [霊夢]");
    const catalog = await transport.catalog();
    expect(catalog.characters[0]!.editions[0]!.files).toEqual(["001 Reimu [霊夢]/霊夢/a.ERB"]);
    expect(() => createFileSetTransport([{ path: "../a.ERB", file: new File([], "a.ERB") }], "x")).toThrow();
  });
  it("does not silently replace undecodable source bytes", () => {
    expect(() => decodeErb(new Uint8Array([0xff, 0xff]).buffer)).toThrow(/无法无损解码/);
  });
  it("can replay the exported JSONL and rejects malformed ledgers", () => {
    const { file, record } = fixture();
    const mod = buildModPackage(buildPack([file]), [record], options);
    const ledger = mod.files.find(item => item.path === "edits.jsonl")!.content as string;
    expect(parseLedger(ledger)).toEqual([record]);
    expect(parseLedger(JSON.stringify([record]))).toEqual([record]);
    expect(() => parseLedger('[{"bad":1}]')).toThrow();
  });
});
