import { describe, expect, it } from "vitest";
import { render } from "#kojo-source";
import { exampleDocument } from "../model.js";
import { compileDraftBody } from "../compiler.js";
import { makeGraphRecord, replayEdits } from "./edits.js";
import { encodeErb, joinBytes } from "./encoding.js";
import { allUnits, parseSourceSyntax, projectSourceGraph, renderSyntax, sourceGraphSlot, type SyntaxUnit } from "./graph.js";
import { copyFragment, editSourceGraph, printTemplate, type PaletteKind, type ProjectVisualAction } from "./graph-operations.js";
import { loadFile } from "./model.js";
import { entryFunctionName } from "./ProjectEntryDialog.js";
import { buildPack } from "./model.js";
import { layoutSourceGraph, visibleSourceGraph } from "./SourceCanvas.js";

function fixture(source = "@A\r\nPRINTFORML 开始\r\nIF TALENT:TARGET:7 != 0\r\n\tPRINTFORML 熟悉\r\nELSE\r\n\tPRINTFORML 初见\r\nENDIF\r\nPRINTFORML 结束\r\nRETURN 1\r\n\r\n@B\r\nPRINTFORML 不能改动另一个函数\r\n", encoding = "utf-8") {
  const file = loadFile("c/pack/a.ERB", source, encoding, encodeErb(source, encoding));
  const syntax = parseSourceSyntax(file.scanned, "A");
  const find = (kind: string, text = ""): SyntaxUnit => {
    const found = allUnits(syntax.children).find(unit => unit.kind === kind && unit.lines.some(line => line.text.includes(text)));
    if (!found) throw new Error(`Missing ${kind} ${text}`);
    return found;
  };
  const apply = (action: ProjectVisualAction) => {
    const record = makeGraphRecord(file.scanned, "A", action, "测试画布编辑");
    const result = replayEdits(file, [record]);
    if (result.stale.length) throw new Error(result.stale[0]!.reason);
    return result;
  };
  return { file, syntax, find, apply };
}

describe("原版口上与画布的无损投影", () => {
  it("creates entry names matching the upstream dispatcher for base and signed packs", () => {
    const base = buildPack([loadFile("base.ERB", "@M_KOJO_MESSAGE_COM_K1_300\nRETURN 1\n", "utf-8")]);
    const expected = { command: "MESSAGE_COM_K1_301", encounter: "ENCOUNTER_K1", event: "EVENT_K1_301", daily: "DAILY_EVENT_K1_301", counter: "MESSAGE_COUNTER_K1_301" };
    for (const [category, suffix] of Object.entries(expected)) {
      expect(entryFunctionName(base, category, "301")).toBe(`M_KOJO_${suffix}`);
      expect(entryFunctionName({ ...base, identity: { ...base.identity, signature: "少女之梦" } }, category, "301")).toBe(`M_KOJO_少女之梦_${suffix}`);
    }
  });
  it("keeps every comment, unknown statement and mixed EOL, including a BOM", () => {
    const source = "\uFEFF@A\r\n; 注释\n#DIM X\r\nIF 1\nUNKNOWN_TEXT arg\r\nELSE\n\tPRINTFORML 原文\r\nENDIF\n\n@B\r\nRETURN 0";
    const { file, syntax } = fixture(source);
    expect(renderSyntax(syntax)).toBe(source.slice(0, source.indexOf("@B")));
    expect(render(file.scanned)).toBe(source);
    expect(projectSourceGraph(syntax).nodes.some(node => node.kind === "raw" && node.text.includes("UNKNOWN_TEXT"))).toBe(true);
  });
  it("draws both IF outcomes and an explicit shared join", () => {
    const { syntax, find } = fixture();
    const graph = projectSourceGraph(syntax);
    const conditional = find("condition");
    expect(graph.edges.filter(edge => edge.source === conditional.id).map(edge => edge.port).sort()).toEqual(["body", "otherwise"]);
    expect(graph.nodes.some(node => node.kind === "join" && node.unitId === conditional.id)).toBe(true);
  });
  it.each([true, false])("exposes every outgoing handle through ELSEIF chains (ELSE: %s)", withElse => {
    const { syntax } = fixture(`@A\nIF LOCAL\nPRINTFORML a\nELSEIF RESULT\nPRINTFORML b\nELSEIF ARG\nPRINTFORML c\n${withElse ? "ELSE\nPRINTFORML d\n" : ""}ENDIF\nRETURN 1\n`);
    const graph = projectSourceGraph(syntax);
    const byId = new Map(graph.nodes.map(node => [node.id, node]));
    for (const edge of graph.edges) expect(byId.get(edge.source)!.ports.map(port => port.id), edge.id).toContain(edge.port);
    const branches = graph.nodes.filter(node => node.armId);
    for (const branch of branches) expect(graph.edges.some(edge => edge.target === branch.id)).toBe(true);
    for (const branch of branches.filter(node => node.text !== "否则")) expect(branch.ports.map(port => port.id)).toEqual(["body", "no"]);
    const reachable = new Set([syntax.declaration.id]);
    for (let size = -1; size !== reachable.size;) {
      size = reachable.size;
      for (const edge of graph.edges) if (reachable.has(edge.source)) reachable.add(edge.target);
    }
    expect(reachable.size).toBe(graph.nodes.length);
  });
  it("exposes unmatched selection, loop repeat and jump handles", () => {
    const { syntax } = fixture("@A\nSELECTCASE RESULT\nCASE 0\nPRINTFORML a\nENDSELECT\nREPEAT 2\nPRINTFORML b\nREND\n$AGAIN\nGOTO AGAIN\n");
    const graph = projectSourceGraph(syntax);
    const byId = new Map(graph.nodes.map(node => [node.id, node]));
    for (const edge of graph.edges) expect(byId.get(edge.source)!.ports.map(port => port.id), edge.id).toContain(edge.port);
  });
  it("does not insert false-path content into the ELSEIF true body", () => {
    const { syntax, apply } = fixture("@A\nIF LOCAL\nPRINTFORML a\nELSEIF RESULT\nPRINTFORML b\nELSE\nPRINTFORML c\nENDIF\n");
    const branch = projectSourceGraph(syntax).nodes.find(node => node.armId && node.text !== "否则")!;
    expect(sourceGraphSlot(branch, "body")).toEqual({ unitId: branch.armId, port: "body" });
    expect(sourceGraphSlot(branch, "no")).toEqual({ unitId: branch.armId, port: "no" });
    expect(() => apply({ op: "insert", at: sourceGraphSlot(branch, "no"), template: { kind: "dialogue", text: "new" } })).toThrow(/不满足连线/);
  });
  it("compacts folded blocks while retaining their continuation edges", () => {
    const { syntax, find } = fixture();
    const graph = projectSourceGraph(syntax);
    const visible = visibleSourceGraph(graph, new Set([find("condition").id]));
    expect(visible.nodes.some(node => node.text === "熟悉")).toBe(false);
    expect(visible.edges.some(edge => edge.source === find("condition").id && edge.target === find("dialogue", "结束").id)).toBe(true);
    const full = layoutSourceGraph(graph);
    const compact = layoutSourceGraph(visible);
    expect(compact[find("dialogue", "结束").id]!.y).toBeLessThan(full[find("dialogue", "结束").id]!.y);
  });
  it("represents random/choice arms, loop backs, labels, waits and effects", () => {
    const { syntax } = fixture("@A\nLOCAL += 1\nWAIT\nSELECTCASE RAND:2\nCASE 0\nPRINTFORML a\nCASE 1\nPRINTFORML b\nENDSELECT\nSELECTCASE RESULT\nCASE 0\nCALL OTHER\nENDSELECT\nREPEAT 3\nPRINTFORML c\nREND\n$TARGET\nGOTO TARGET\nRETURN 1\n");
    const graph = projectSourceGraph(syntax);
    for (const kind of ["random", "choice", "loop", "label", "jump", "wait", "effect", "call", "branch"]) expect(graph.nodes.some(node => node.kind === kind)).toBe(true);
    expect(graph.edges.filter(edge => edge.loop)).toHaveLength(2);
    const returned = graph.nodes.find(node => node.kind === "end")!;
    expect(graph.edges.some(edge => edge.source === returned.id)).toBe(false);
  });
  it("keeps all content beyond the legacy 80-node draft limit", () => {
    const { syntax } = fixture(`@A\n${Array.from({ length: 180 }, (_, index) => `PRINTFORML ${index}\n`).join("")}RETURN 1\n`);
    const graph = projectSourceGraph(syntax);
    expect(graph.nodes).toHaveLength(3);
    expect(graph.nodes.find(node => node.outputs)?.outputs).toHaveLength(180);
  });
  it("groups consecutive narration and dialogue, keeping comments and source order", () => {
    const { syntax, file } = fixture("@A\r\nPRINTFORMDL 她抬起头。\r\n; 原注释\r\nPRINTFORML 你好。\r\nPRINTFORMW 再见。\r\nPRINTFORML 等待之后\r\nRETURN 1\r\n");
    const cards = projectSourceGraph(syntax).nodes.filter(node => node.outputs);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.outputs!.map(row => [row.kind, row.text, row.wait])).toEqual([["narration", "她抬起头。", false], ["dialogue", "你好。", false], ["dialogue", "再见。", true], ["dialogue", "等待之后", false]]);
    const fragment = copyFragment(syntax, cards[0]!.unitIds!);
    expect(fragment).toContain("PRINTFORMDL 她抬起头。\r\n; 原注释\r\nPRINTFORML 你好。");
    expect(sourceGraphSlot(cards[0]!)).toEqual({ unitId: cards[0]!.outputs!.at(-1)!.id, port: "next" });
    expect(sourceGraphSlot(cards[0]!, "before").unitId).toBe(cards[0]!.outputs![0]!.id);
    expect(renderSyntax(syntax)).toBe(render(file.scanned));
  });
  it("never groups outputs across control flow, calls, waits or visible notes", () => {
    const { syntax } = fixture("@A\nPRINTFORML a\nCALL OTHER\nPRINTFORMDL b\nWAIT\nPRINTFORML c\nIF LOCAL\nPRINTFORML d\nELSE\nPRINTFORML e\nENDIF\nPRINTFORML f\n; 便签\nPRINTFORML g\n");
    const cards = projectSourceGraph(syntax).nodes.filter(node => node.outputs);
    expect(cards.map(node => node.outputs!.map(row => row.text).join(""))).toEqual(["a", "b", "c", "d", "e", "fg"]);
    expect(projectSourceGraph(syntax, true).nodes.filter(node => node.outputs)).toHaveLength(7);
  });
  it("shows malformed source without inventing editable structure", () => {
    const { syntax } = fixture("@A\nIF 1\nPRINTFORML 原文\n");
    expect(renderSyntax(syntax)).toContain("IF 1");
    expect(projectSourceGraph(syntax).nodes.length).toBeGreaterThan(1);
    expect(() => editSourceGraph(syntax, { op: "insert", at: { unitId: syntax.declaration.id, port: "next" }, template: { kind: "dialogue", text: "新内容" } })).toThrow(/结构问题/);
  });
});

describe("画布工具修改真实源码", () => {
  it("toggles per-row waiting without splitting cards or rewriting untouched join output", () => {
    const { syntax, apply } = fixture("@A\r\nPRINTFORM a\r\n; comment\r\nPRINTFORMDW b ; note\r\nPRINTFORML c\r\nRETURN 1\r\n");
    const rows = projectSourceGraph(syntax).nodes.find(node => node.outputs)!.outputs!;
    expect(apply({ op: "set-texts", rows }).text).toBe(renderSyntax(syntax));
    const changed = apply({ op: "set-texts", rows: rows.map((row, index) => ({ ...row, wait: index === 2 })) });
    expect(changed.text).toBe("@A\r\nPRINTFORM a\r\n; comment\r\nPRINTFORMDL b ; note\r\nPRINTFORMW c\r\nRETURN 1\r\n");
    const cards = projectSourceGraph(parseSourceSyntax(changed.scanned, "A")).nodes.filter(node => node.outputs);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.outputs!.map(row => row.wait)).toEqual([false, false, true]);
    expect(() => apply({ op: "set-texts", rows: [{ ...rows[0]!, wait: "yes" as unknown as boolean }] })).toThrow(/等待点击选项无效/);
  });
  it("edits all rows of a text card atomically, preserving command suffixes, comments and untouched bytes", () => {
    const { syntax, apply } = fixture("@A\r\nPRINTFORMDL 她看向%CALLNAME:MASTER%。 ; 说明\r\n; 段间注释\r\nPRINTFORMW 你好。\r\nRETURN 1\r\n");
    const card = projectSourceGraph(syntax).nodes.find(node => node.outputs)!;
    const rows = card.outputs!.map(row => ({ id: row.id, text: row.text, kind: row.kind }));
    const noChange = apply({ op: "set-texts", rows });
    expect(noChange.text).toBe(renderSyntax(syntax));
    rows[0]!.text = "她向{玩家}挥手。";
    rows[1]!.kind = "narration";
    const changed = apply({ op: "set-texts", rows });
    expect(changed.text).toContain("PRINTFORMDL 她向%CALLNAME:MASTER%挥手。 ; 说明\r\n; 段间注释\r\nPRINTFORMDW 你好。\r\n");
    rows[1]!.text = "%FLAG:99%";
    expect(() => apply({ op: "set-texts", rows })).toThrow(/代码符号/);
  });
  it("moves, copies, wraps and deletes a text card as one complete block", () => {
    const { syntax, apply, find } = fixture("@A\nPRINTFORMDL a\n; 原注释\nPRINTFORML b\nIF LOCAL\nPRINTFORML c\nENDIF\nRETURN 1\n");
    const card = projectSourceGraph(syntax).nodes.find(node => node.outputs?.length === 2)!;
    const moved = apply({ op: "move", ids: card.unitIds!, at: { unitId: find("condition").id, port: "body" } });
    expect(moved.text).toContain("IF LOCAL\n\tPRINTFORMDL a\n\t; 原注释\n\tPRINTFORML b\nPRINTFORML c");
    expect(apply({ op: "delete", ids: card.unitIds! }).text).not.toContain("PRINTFORML b");
    expect(apply({ op: "clone", ids: card.unitIds!, at: sourceGraphSlot(card) }).text.match(/PRINTFORML b/g)).toHaveLength(2);
    expect(apply({ op: "wrap", ids: card.unitIds!, template: { kind: "loop", count: 2 } }).text).toContain("REPEAT 2\n\tPRINTFORMDL a\n\t; 原注释\n\tPRINTFORML b\nREND");
  });
  it("inserts a new component inside the chosen IF arm without touching another function", () => {
    const { apply, find, file } = fixture();
    const result = apply({ op: "insert", at: { unitId: find("condition").id, port: "body" }, template: { kind: "dialogue", text: "新台词，{玩家}。" } });
    expect(result.text).toContain("IF TALENT:TARGET:7 != 0\r\n\tPRINTFORML 新台词，%CALLNAME:MASTER%。\r\n");
    const original = render(file.scanned).split("@B")[1]!;
    expect(result.text.split("@B")[1]).toBe(original);
    expect(new TextDecoder().decode(result.bytes)).toBe(result.text);
  });
  it("moves a whole block into another branch and refuses self-descendant cycles", () => {
    const { apply, find, file } = fixture();
    const conditional = find("condition");
    const result = apply({ op: "move", ids: [find("dialogue", "结束").id], at: { unitId: conditional.id, port: "body" } });
    expect(result.text.match(/PRINTFORML 结束/g)).toHaveLength(1);
    expect(result.text).toContain("IF TALENT:TARGET:7 != 0\r\n\tPRINTFORML 结束\r\n");
    expect(() => apply({ op: "move", ids: [conditional.id], at: { unitId: conditional.arms![0]!.id, port: "body" } })).toThrow(/自身/);
    expect(render(file.scanned)).toContain("ENDIF\r\nPRINTFORML 结束");
  });
  it("copies after itself and deletes complete paired blocks", () => {
    const { apply, find } = fixture();
    const conditional = find("condition");
    const copied = apply({ op: "clone", ids: [conditional.id], at: { unitId: conditional.id, port: "next" } });
    expect(copied.text.match(/IF TALENT/g)).toHaveLength(2);
    expect(copied.scanned.issues).toEqual([]);
    const deleted = apply({ op: "delete", ids: [conditional.id] });
    expect(deleted.text).not.toContain("ENDIF");
    expect(deleted.text).not.toContain("PRINTFORML 熟悉");
    expect(deleted.text).toContain("PRINTFORML 开始\r\nPRINTFORML 结束");
  });
  it("deletes overlapping parent, child and branch selections only once", () => {
    const { apply, find } = fixture();
    const conditional = find("condition");
    const result = apply({ op: "delete", ids: [conditional.id, conditional.arms![1]!.id, find("dialogue", "熟悉").id] });
    expect(result.text).toContain("PRINTFORML 开始\r\nPRINTFORML 结束");
    expect(result.text).not.toContain("ELSE");
    expect(result.scanned.issues).toEqual([]);
  });
  it("wraps contiguous selected content and preserves intervening comments", () => {
    const { apply, find } = fixture("@A\nPRINTFORML a\n; 保留便签\n\nPRINTFORML b\nRETURN 1\n");
    const result = apply({ op: "wrap", ids: [find("dialogue", "a").id, find("dialogue", "b").id], template: { kind: "loop", count: 2 } });
    expect(result.text).toContain("REPEAT 2\n\tPRINTFORML a\n\t; 保留便签\n\n\tPRINTFORML b\nREND");
    expect(result.scanned.issues).toEqual([]);
  });
  it("extends SIF to a complete IF when the guarded text becomes multiple statements", () => {
    const { apply, find } = fixture("@A\nSIF LOCAL\nPRINTFORML 原文\nPRINTFORML 外部\n");
    const result = apply({ op: "set-text", id: find("dialogue", "原文").id, text: "第一句\n第二句" });
    expect(result.text).toBe("@A\nIF LOCAL\nPRINTFORML 第一句\nPRINTFORML 第二句\nENDIF\nPRINTFORML 外部\n");
    const extended = apply({ op: "add-arm", id: find("condition").id, when: { fieldId: "lover" } });
    expect(extended.text).toContain("IF LOCAL\nPRINTFORML 原文\nELSEIF TALENT:TARGET:7 != 0\nENDIF\nPRINTFORML 外部");
  });
  it("retains authored format tokens and comments, but rejects new expressions", () => {
    const { apply, find } = fixture("@A\nPRINTFORML %CALLNAME:MASTER%于%DAY:0%来访 ; 注释\n");
    const target = find("dialogue").id;
    const result = apply({ op: "set-text", id: target, text: "{玩家}今天是%DAY:0%。" });
    expect(result.text).toContain("PRINTFORML %CALLNAME:MASTER%今天是%DAY:0%。 ; 注释");
    expect(() => apply({ op: "set-text", id: target, text: "%FLAG:99%" })).toThrow(/代码符号/);
  });
  it("adds ELSEIF/CASE before default arms and updates a simple random range", () => {
    const { apply, find } = fixture();
    const changed = apply({ op: "add-arm", id: find("condition").id, when: { fieldId: "trust", value: "200", operator: "gte" } });
    expect(changed.text).toContain("ELSEIF CFLAG:TARGET:4 >= 200\r\nELSE\r\n");
    const random = fixture("@A\nSELECTCASE RAND:2\nCASE 0\nPRINTFORML a\nCASE 1\nPRINTFORML b\nENDSELECT\n");
    const root = random.find("random");
    const added = random.apply({ op: "add-arm", id: root.id });
    expect(added.text).toContain("SELECTCASE RAND:3");
    expect(added.text).toContain("CASE 2\nENDSELECT");
    const removed = random.apply({ op: "delete", ids: [root.arms![1]!.id] });
    expect(removed.text).toContain("SELECTCASE RAND:1");
    expect(removed.text).not.toContain("PRINTFORML a");
    expect(removed.text).toContain("CASE 0\nPRINTFORML b");
  });
  it("keeps every unsupported data line while editing a selected data-form row", () => {
    const { apply, find } = fixture("@A\nPRINTDATAW\nDATAFORM 第一条\nDATALIST\nDATAFORM %DAY:0%\nENDLIST\nENDDATA\nRETURN 1\n");
    const data = find("data");
    const result = apply({ op: "set-data", id: data.id, rows: ["新的第一条", "%DAY:0%"] });
    expect(result.text).toContain("DATALIST\nDATAFORM %DAY:0%\nENDLIST");
    expect(result.text).toContain("DATAFORM 新的第一条");
    expect(result.scanned.issues).toEqual([]);
  });
  it("can copy a fragment between functions and renames internal labels", () => {
    const original = fixture("@A\n$LABEL\nPRINTFORML 文字\nGOTO LABEL\nRETURN 1\n@B\nRETURN 0\n");
    const ids = allUnits(original.syntax.children).filter(unit => unit.kind !== "end").map(unit => unit.id);
    const fragment = copyFragment(original.syntax, ids);
    const target = fixture("@A\n$LABEL\nPRINTFORML 另一份\nRETURN 1\n");
    const result = target.apply({ op: "paste", at: { unitId: target.find("dialogue").id, port: "next" }, fragment });
    expect(result.text).toContain("$LABEL_COPY_1");
    expect(result.text).toContain("GOTO LABEL_COPY_1");
    expect(result.text.match(/^\$LABEL$/gm)).toHaveLength(1);
  });
  it("will not replay a graph action against a changed source snapshot", () => {
    const { file, syntax } = fixture();
    const record = makeGraphRecord(file.scanned, "A", { op: "insert", at: { unitId: syntax.declaration.id, port: "next" }, template: { kind: "wait" } }, "添加等待");
    const changed = loadFile(file.file, render(file.scanned).replace("PRINTFORML 开始", "; 新注释\r\nPRINTFORML 开始"), "utf-8");
    const result = replayEdits(changed, [record]);
    expect(result.stale[0]!.reason).toContain("已改变");
    expect(result.text).not.toContain("WAIT");
  });
});

describe("组件库与两个画布的互通", () => {
  const templates: Array<[PaletteKind, object]> = [
    ["dialogue", { text: "你好" }], ["narration", { text: "风吹过" }], ["condition", { when: { fieldId: "lover" } }],
    ["choice", { text: "选哪边", options: ["左", "右"] }], ["random", { options: ["一", "二", "三"] }], ["loop", { count: 4 }],
    ["call", { functionName: "TEA_HELPER" }], ["image", { resource: "tea_scene", height: 300 }], ["effect", { variable: "trust", operator: "+=", value: "3" }],
    ["wait", {}], ["note", { text: "灵感\nFLAG:1 = 99" }], ["end", {}],
  ];
  it.each(templates)("creates a valid %s component through the source ledger", (kind, rest) => {
    const { apply, syntax } = fixture("@A\nRETURN 1\n");
    const result = apply({ op: "insert", at: { unitId: syntax.declaration.id, port: "next" }, template: { kind, ...rest } });
    expect(result.scanned.issues).toEqual([]);
    expect(new TextDecoder().decode(result.bytes)).toBe(result.text);
    if (kind === "note") expect(result.text).toContain("; FLAG:1 = 99");
  });
  it("rejects palette code injection and unknown numeric producers", () => {
    expect(() => printTemplate({ kind: "call", functionName: "A\nFLAG:1=2" })).toThrow();
    expect(() => printTemplate({ kind: "condition", when: { fieldId: "trust", value: "1 || 1" } })).toThrow();
    expect(() => printTemplate({ kind: "effect", variable: "inventory" as "local", value: "1" })).toThrow();
  });
  it("imports a free graph into the selected pack without duplicate registration functions", () => {
    const { apply, file } = fixture();
    const document = exampleDocument("tea");
    const body = compileDraftBody(document);
    expect(body).toContain("GOTO KS_");
    expect(body).not.toContain("FLAGSETTING");
    const result = apply({ op: "import-draft", document, mode: "new", functionName: "TEA_NEW_ENTRY" });
    expect(result.scanned.functions.map(fn => fn.name)).toEqual(["A", "TEA_NEW_ENTRY", "B"]);
    expect(result.text).not.toContain("@M_KOJO_K1_99");
    expect(result.text).toContain(document.nodes.find(node => node.kind === "dialogue")!.text.replaceAll("{玩家}", "%CALLNAME:MASTER%"));
    expect(result.text.split("@B")[1]).toBe(render(file.scanned).split("@B")[1]);
  });
  it("imports as replacement only when requested, and can create a blank real entry", () => {
    const { apply } = fixture();
    const replaced = apply({ op: "import-draft", document: exampleDocument("random"), mode: "replace" });
    expect(replaced.text).not.toContain("PRINTFORML 熟悉");
    expect(replaced.scanned.functions.map(fn => fn.name)).toEqual(["A", "B"]);
    const blank = apply({ op: "add-function", functionName: "NEW_REAL_ENTRY" });
    expect(blank.text).toContain("@NEW_REAL_ENTRY\r\n; 在画布中添加口上\r\nRETURN 1");
    expect(() => apply({ op: "add-function", functionName: "B" })).toThrow(/已经存在/);
  });
  it("preserves untouched noncanonical CP932 bytes inside a moved function", () => {
    const prefix = new TextEncoder().encode("@A\n; ");
    const bytes = joinBytes([prefix, new Uint8Array([0xfa, 0x40]), new TextEncoder().encode("\nPRINTFORML old\nRETURN 1\n@B\nRETURN 0\n")]);
    const text = new TextDecoder("shift_jis").decode(bytes);
    const file = loadFile("a.ERB", text, "shift_jis", bytes);
    const syntax = parseSourceSyntax(file.scanned, "A");
    const target = allUnits(syntax.children).find(unit => unit.kind === "dialogue")!;
    const record = makeGraphRecord(file.scanned, "A", { op: "set-text", id: target.id, text: "new" }, "改文本");
    const result = replayEdits(file, [record]);
    expect(result.stale).toEqual([]);
    expect(Array.from(result.bytes!.slice(0, prefix.length + 3))).toEqual(Array.from(bytes.slice(0, prefix.length + 3)));
    expect(result.text).toContain("PRINTFORML new");
  });
});
