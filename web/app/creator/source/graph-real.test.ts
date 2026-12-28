// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadFile } from "./model.js";
import { decodeErb } from "./transport.js";
import { makeGraphRecord, replayEdits } from "./edits.js";
import { allUnits, parseSourceSyntax, projectSourceGraph, renderSyntax } from "./graph.js";

const edition = fileURLToPath(new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/霊夢/", import.meta.url));
const files = existsSync(edition) ? readdirSync(edition).filter(name => name.endsWith(".ERB")).map(name => {
  const bytes = new Uint8Array(readFileSync(`${edition}/${name}`));
  const { text, encoding } = decodeErb(bytes.buffer);
  return loadFile(name, text, encoding, bytes);
}) : [];

describe.skipIf(!files.length)("real upstream kojo canvas", () => {
  it("projects every base Reimu function without losing a single physical line", () => {
    let count = 0;
    for (const file of files) for (const fn of file.scanned.functions) {
      const syntax = parseSourceSyntax(file.scanned, fn.name);
      const expected = file.scanned.lines.slice(fn.declLine - 1, syntax.endLine).map(line => line.text + line.eol).join("");
      expect(renderSyntax(syntax), fn.name).toBe(expected);
      const graph = projectSourceGraph(syntax);
      const ids = new Set(graph.nodes.map(node => node.id));
      expect(ids.size, fn.name).toBe(graph.nodes.length);
      expect(graph.edges.every(edge => ids.has(edge.source) && ids.has(edge.target)), fn.name).toBe(true);
      const byId = new Map(graph.nodes.map(node => [node.id, node]));
      for (const edge of graph.edges) expect(byId.get(edge.source)!.ports.some(port => port.id === edge.port), `${fn.name}: ${edge.id}`).toBe(true);
      count++;
    }
    expect(count).toBeGreaterThan(500);
  });
  it("edits and exports a real conditional helper while keeping every other byte", () => {
    const name = "M_KOJO_MESSAGE_COM_K1_300_1";
    const file = files.find(item => item.scanned.functions.some(fn => fn.name === name))!;
    const syntax = parseSourceSyntax(file.scanned, name);
    const branch = allUnits(syntax.children).find(unit => unit.kind === "condition" && !unit.protected)!;
    const result = replayEdits(file, [makeGraphRecord(file.scanned, name, { op: "insert", at: { unitId: branch.id, port: "body" }, template: { kind: "dialogue", text: "画布回归验证" } }, "insert")]);
    expect(result.stale).toEqual([]);
    const changed = parseSourceSyntax(result.scanned, name);
    expect(renderSyntax(changed)).toContain("PRINTFORML 画布回归验证");
    const originalText = file.scanned.lines.map(line => line.text + line.eol).join("");
    const start = originalText.indexOf(renderSyntax(syntax));
    const expected = originalText.slice(0, start) + renderSyntax(changed) + originalText.slice(start + renderSyntax(syntax).length);
    expect(result.text).toBe(expected);
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(result.bytes)).toBe(expected);
    expect(new Uint8Array(readFileSync(`${edition}/${file.file}`))).toEqual(file.originalBytes);
  });
});

it("renders both Suika COMMAND415 ELSE branches with their incoming handles", () => {
  const path = fileURLToPath(new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/010 Suika [萃香]/萃香 自制别人/M_KOJO_K10_日常系コマンド.ERB", import.meta.url));
  const bytes = new Uint8Array(readFileSync(path));
  const { text, encoding } = decodeErb(bytes.buffer);
  const file = loadFile(path, text, encoding, bytes);
  const syntax = parseSourceSyntax(file.scanned, "M_KOJO_MOMO_MESSAGE_COM_K10_415_1");
  const graph = projectSourceGraph(syntax);
  const branches = graph.nodes.filter(node => node.text === "否则");
  expect(branches.map(node => node.line)).toEqual([3032, 3046]);
  for (const branch of branches) {
    const incoming = graph.edges.find(edge => edge.target === branch.id)!;
    expect(incoming.port).toBe("no");
    expect(graph.nodes.find(node => node.id === incoming.source)!.ports.map(port => port.id)).toContain("no");
  }
  expect(renderSyntax(syntax)).toBe(file.scanned.lines.slice(3008, 3055).map(line => line.text + line.eol).join(""));
});
