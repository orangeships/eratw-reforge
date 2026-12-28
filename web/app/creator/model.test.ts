import { describe, expect, it } from "vitest";
import { arrangeDocument, connectDocument, createNode, exampleDocument, inspectDocument, parseDocument, removeNodes, visibleNodeIds } from "./model.js";

describe("口上工作台作品模型", () => {
  it("restores a complete draft without interpreting text as code", () => {
    const document = exampleDocument();
    expect(parseDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
    expect(inspectDocument(document)).toEqual([]);
  });
  it("rejects unsupported components before import", () => {
    const document = exampleDocument();
    expect(() => parseDocument({ ...document, nodes: [{ ...document.nodes[0], kind: "execute-code" }] })).toThrow("暂不支持");
  });
  it("rejects arbitrary condition expressions", () => {
    const document = exampleDocument();
    const node = document.nodes.find(item => item.kind === "condition")!;
    node.conditions = [{ field: "CALL arbitrary" as never, operator: "eq", value: "1" }];
    expect(() => parseDocument(document)).toThrow("判断条件");
  });
  it("rejects invalid condition values and non-boolean collapse state", () => {
    const document = exampleDocument();
    const node = document.nodes.find(item => item.kind === "condition")!;
    node.conditions = [{ field: "season", operator: "eq", value: "winter" }];
    expect(() => parseDocument(document)).toThrow("取值");
    expect(() => parseDocument({ ...exampleDocument(), baseText: "0" })).toThrow("入口设置");
  });
  it("rejects missing targets and removed output handles", () => {
    const document = exampleDocument();
    expect(() => parseDocument({ ...document, edges: [{ ...document.edges[0], target: "missing" }] })).toThrow("无效");
    expect(() => parseDocument({ ...document, edges: [{ ...document.edges[0], port: "missing" }] })).toThrow("无效");
  });
  it("rewires one output atomically and rejects cycles", () => {
    const document = exampleDocument();
    const entry = document.nodes[0]; const branch = document.nodes[2];
    const rewired = connectDocument(document, entry.id, branch.id, "next");
    expect(rewired.edges.filter(edge => edge.source === entry.id)).toHaveLength(1);
    expect(() => connectDocument(document, document.nodes[3].id, document.nodes[2].id, "next")).toThrow("循环");
    expect(document.edges[0].target).toBe(document.nodes[1].id);
  });
  it("collapses descendants without deleting authored content or changing positions", () => {
    const document = exampleDocument(); const branch = document.nodes[2];
    const original = JSON.stringify(document);
    const folded = { ...document, nodes: document.nodes.map(node => node.id === branch.id ? { ...node, collapsed: true } : node) };
    expect(visibleNodeIds(folded).size).toBe(3);
    expect(folded.nodes).toHaveLength(document.nodes.length);
    expect(folded.edges).toEqual(document.edges);
    expect(JSON.stringify(document)).toBe(original);
    expect(inspectDocument(folded)).toEqual([]);
  });
  it("keeps a shared merge visible when another path still reaches it", () => {
    const document = exampleDocument();
    const left = document.nodes[3]; const merge = document.nodes[5];
    left.kind = "random"; left.collapsed = true;
    document.edges = document.edges.map(edge => edge.source === left.id ? { ...edge, port: "a" } : edge);
    const unique = createNode("dialogue"); unique.text = "只有左路能到达。";
    document.nodes.push(unique);
    document.edges.push({ id: "unique-edge", source: left.id, target: unique.id, port: "b" });
    const visible = visibleNodeIds(document);
    expect(visible.has(merge.id)).toBe(true);
    expect(visible.has(unique.id)).toBe(false);
  });
  it("keeps free sketch cards visible and reports them before export", () => {
    const document = exampleDocument(); const sketch = createNode("dialogue");
    document.nodes.push(sketch);
    expect(visibleNodeIds(document).has(sketch.id)).toBe(true);
    expect(inspectDocument(document).some(issue => issue.nodeId === sketch.id && issue.message.includes("接入"))).toBe(true);
  });
  it("never treats a creative note as an executable destination", () => {
    const document = exampleDocument(); const note = createNode("note"); document.nodes.push(note);
    expect(() => connectDocument(document, document.nodes[0].id, note.id, "next")).toThrow("不能连接");
    document.edges[0].target = note.id;
    expect(() => parseDocument(document)).toThrow("无效");
  });
  it("detects cycles in imported graphs without recursive execution", () => {
    const document = exampleDocument();
    document.edges.push({ id: "cycle", source: document.nodes[5].id, target: document.nodes[2].id, port: "a" });
    expect(inspectDocument(document).some(issue => issue.message.includes("循环"))).toBe(true);
  });
  it("protects the only entry on deletion and removes incident edges", () => {
    const document = exampleDocument(); const node = document.nodes[3];
    const next = removeNodes(document, [document.nodes[0].id, node.id]);
    expect(next.nodes.some(item => item.kind === "entry")).toBe(true);
    expect(next.edges.some(edge => edge.source === node.id || edge.target === node.id)).toBe(false);
  });
  it("arranges all authored nodes while preserving the graph and original positions", () => {
    const document = exampleDocument(); document.nodes[0].position.x = -900;
    const next = arrangeDocument(document);
    expect(next.edges).toEqual(document.edges);
    expect(document.nodes[0].position.x).toBe(-900);
    expect(next.nodes[0].position.x).not.toBe(-900);
  });
});
