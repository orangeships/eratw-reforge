/**
 * Read-only probe of the MAINSTREAM semantic parser (`importer/kojo/parser.ts`
 * — the one behind `validate-kojo-coverage` / `validate-kojo-effects` and the
 * static-router bundles), measured on the same axis as the kojo-vm probe:
 * how much of a source file does a node actually own?
 *
 * The official coverage numbers answer "can the runtime execute it".
 * This probe answers the different, editor-relevant question:
 * "can we locate and rewrite it".
 *
 * Never writes to upstream. Output: modernization/out/kojo-semantic-coverage-*.json
 *
 * Run: cd web && npx tsx ../modernization/scripts/probe-kojo-semantic-coverage.ts [targetDir]
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { extractFuncs } from "../importer/kojo/extractor.js";
import { parseFile } from "../importer/kojo/parser.js";
import { readXmlText } from "../importer/encoding/read-text.js";

const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const DEFAULT_TARGET = path.join(REPO, "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上");
const ERB = /\.(erb|erh|erhex)$/i;

async function collect(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await collect(full, out);
    else if (ERB.test(entry.name)) out.push(full);
  }
  return out;
}

type Node = Record<string, unknown> & { type?: string };
interface Acc {
  types: Record<string, number>;
  linesOwned: Set<number>;
  /** Typed KojoNodes we can locate in the source. */
  anchoredNodes: number;
  unanchoredNodes: number;
  noLineTypes: Record<string, number>;
  /** Leaf `KojoLine` text entries (they live inside a `lines` node). */
  textLines: number;
  anchoredTextLines: number;
  unsupportedEffects: string[];
}

function visit(node: unknown, acc: Acc): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const item of node) visit(item, acc); return; }
  const n = node as Node;
  if (typeof n.type === "string") {
    acc.types[n.type] = (acc.types[n.type] ?? 0) + 1;
    if (typeof n.line === "number") { acc.linesOwned.add(n.line); acc.anchoredNodes++; }
    else { acc.unanchoredNodes++; acc.noLineTypes[n.type] = (acc.noLineTypes[n.type] ?? 0) + 1; }
    // The `effect` wrapper holds the line on the inner effect union member.
    const inner = n.effect as { line?: number } | undefined;
    if (inner && typeof inner.line === "number") acc.linesOwned.add(inner.line);
    if (n.type === "lines" && Array.isArray(n.lines)) {
      for (const line of n.lines as Array<{ line?: number }>) {
        acc.textLines++;
        if (typeof line?.line === "number") { acc.linesOwned.add(line.line); acc.anchoredTextLines++; }
      }
    }
    if (n.type === "unsupported-effect" && acc.unsupportedEffects.length < 10) {
      acc.unsupportedEffects.push(String(n.raw ?? "").slice(0, 120));
    }
  }
  // Block nodes carry their children under a small, fixed set of keys.
  for (const key of ["children", "cases", "defaultCase", "body", "then", "otherwise", "arms", "options"]) {
    const value = n[key];
    if (value && typeof value === "object") visit(value, acc);
  }
}

async function main(): Promise<void> {
  const target = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_TARGET;
  const files = (await collect(target)).sort();
  const total: Acc = { types: {}, linesOwned: new Set(), anchoredNodes: 0, unanchoredNodes: 0, noLineTypes: {}, textLines: 0, anchoredTextLines: 0, unsupportedEffects: [] };
  const perFile: Array<Record<string, unknown>> = [];
  let functions = 0; let unparseable = 0; let codeLinesTotal = 0;
  let comments = 0; let blanks = 0;
  const coverages: number[] = [];

  for (const file of files) {
    const text = await readXmlText(file);
    const { funcs, unparseable: bad } = parseFile(path.relative(REPO, file), extractFuncs(text));
    functions += funcs.length;
    unparseable += bad.length;

    const acc: Acc = { types: {}, linesOwned: new Set(), anchoredNodes: 0, unanchoredNodes: 0, noLineTypes: {}, textLines: 0, anchoredTextLines: 0, unsupportedEffects: [] };
    for (const fn of funcs) visit(fn.body, acc);

    const codeLines: number[] = [];
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
      const trim = raw.trim();
      if (!trim) { blanks++; continue; }
      if (trim.startsWith(";")) { comments++; continue; }
      if (/^\[SKIP(?:START|END)\]$/i.test(trim)) continue;
      codeLines.push(index + 1);
    }
    codeLinesTotal += codeLines.length;
    const covered = codeLines.filter(line => acc.linesOwned.has(line)).length;
    const coverage = codeLines.length ? +(covered / codeLines.length).toFixed(4) : 1;
    coverages.push(coverage);
    perFile.push({
      file: path.relative(REPO, file).replace(/\\/g, "/"),
      functions: funcs.length,
      unparseable: bad.length,
      codeLines: codeLines.length,
      coveredLines: covered,
      lineCoverage: coverage,
      anchoredNodes: acc.anchoredNodes,
      unanchoredNodes: acc.unanchoredNodes,
      textLines: acc.textLines,
      anchoredTextLines: acc.anchoredTextLines,
      types: acc.types,
    });

    for (const [k, v] of Object.entries(acc.types)) total.types[k] = (total.types[k] ?? 0) + v;
    for (const line of acc.linesOwned) total.linesOwned.add(line);
    total.anchoredNodes += acc.anchoredNodes;
    total.unanchoredNodes += acc.unanchoredNodes;
    total.textLines += acc.textLines;
    total.anchoredTextLines += acc.anchoredTextLines;
    for (const [k, v] of Object.entries(acc.noLineTypes)) total.noLineTypes[k] = (total.noLineTypes[k] ?? 0) + v;
    if (total.unsupportedEffects.length < 10) total.unsupportedEffects.push(...acc.unsupportedEffects.slice(0, 10 - total.unsupportedEffects.length));
  }

  const sorted = [...coverages].sort((a, b) => a - b);
  const pct = (p: number) => sorted.length ? +sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!.toFixed(4) : 1;
  const report = {
    generatedAt: new Date().toISOString(),
    parser: "importer/kojo/parser.ts (semantic; mainstream runtime path)",
    target: path.relative(REPO, target).replace(/\\/g, "/"),
    summary: {
      files: files.length,
      functions,
      unparseable,
      nodes: Object.values(total.types).reduce((a, b) => a + b, 0),
      nodesLocatable: total.anchoredNodes,
      nodesNotLocatable: total.unanchoredNodes,
      textLines: total.textLines,
      textLinesLocatable: total.anchoredTextLines,
      unsupportedEffects: total.types["unsupported-effect"] ?? 0,
      codeLines: codeLinesTotal,
      commentLines: comments,
      blankLines: blanks,
      lineCoverageP10: pct(0.1), lineCoverageMedian: pct(0.5), lineCoverageP90: pct(0.9),
      filesBelowHalfLineCoverage: coverages.filter(value => value < 0.5).length,
    },
    types: Object.fromEntries(Object.entries(total.types).sort((a, b) => b[1] - a[1])),
    nodeTypesWithoutLineNumber: Object.fromEntries(Object.entries(total.noLineTypes).sort((a, b) => b[1] - a[1])),
    unsupportedEffectSamples: total.unsupportedEffects,
    perFile,
  };

  const suffix = path.basename(target).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24);
  const outFile = path.join(REPO, `modernization/out/kojo-semantic-coverage${suffix ? `-${suffix}` : ""}.json`);
  await fs.writeFile(outFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  const s = report.summary;
  console.log(`target: ${report.target}`);
  console.log(`files=${s.files} functions=${s.functions} unparseable=${s.unparseable} nodes=${s.nodes}`);
  console.log(`unsupported-effect=${s.unsupportedEffects}`);
  console.log(`typed nodes: locatable=${s.nodesLocatable} not-locatable=${s.nodesNotLocatable}`);
  console.log(`text lines: locatable=${s.textLinesLocatable}/${s.textLines}`);
  console.log(`line coverage per file: p10=${s.lineCoverageP10} median=${s.lineCoverageMedian} p90=${s.lineCoverageP90}; files<50%=${s.filesBelowHalfLineCoverage}`);
  console.log(`comment lines=${s.commentLines} blank=${s.blankLines} code=${s.codeLines}`);
  console.log("\nnode types (top 20):");
  for (const [k, n] of Object.entries(report.types).slice(0, 20)) console.log(`  ${String(n).padStart(8)}  ${k}`);
  console.log("\nnode types WITHOUT a line number (top 12):");
  for (const [k, n] of Object.entries(report.nodeTypesWithoutLineNumber).slice(0, 12)) console.log(`  ${String(n).padStart(8)}  ${k}`);
  console.log(`\nwrote ${path.relative(REPO, outFile)}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
