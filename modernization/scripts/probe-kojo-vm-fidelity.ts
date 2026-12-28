/**
 * Read-only fidelity probe: how far is the kojo-vm IR from a lossless
 * structured superset of upstream ERA BASIC?
 *
 * It compiles upstream 個人口上 ERB with `compileKojoVmProgram` and measures:
 *   - structured vs `unsupported` instruction ratio (per file and per verb)
 *   - original line coverage (do we know which source lines each node owns?)
 *   - what the compiler drops entirely (comments, blank lines, [SKIPSTART])
 *   - ELSEIF-chain flattening (the IR stores IF/ELSEIF as a nested binary if)
 *
 * Never writes to upstream. Output: modernization/out/kojo-vm-fidelity.json
 *
 * Run: cd web && npx tsx ../modernization/scripts/probe-kojo-vm-fidelity.ts [targetDir]
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { compileKojoVmProgram } from "../importer/kojo-vm/compiler.js";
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

type AnyInstr = { kind: string; location?: { line: number }; [k: string]: unknown };

function childArrays(node: AnyInstr): AnyInstr[][] {
  const out: AnyInstr[][] = [];
  for (const key of ["then", "otherwise", "body", "defaultCase", "fallback"]) {
    const value = node[key];
    if (Array.isArray(value)) out.push(value as AnyInstr[]);
  }
  for (const key of ["cases", "arms"]) {
    const value = node[key];
    if (Array.isArray(value)) for (const item of value) {
      const body = (item as { body?: unknown; then?: unknown })?.body ?? (item as { then?: unknown })?.then;
      if (Array.isArray(body)) out.push(body as AnyInstr[]);
    }
  }
  return out;
}

interface Acc {
  kinds: Record<string, number>;
  unsupportedReasons: Record<string, number>;
  unsupportedVerbs: Record<string, number>;
  unsupportedSamples: string[];
  lines: Set<number>;
  maxDepth: number;
  ifNodes: number;
  ifElseifChains: number;
  ifArmDepths: number[];
}

function walk(list: AnyInstr[], acc: Acc, depth = 0): void {
  acc.maxDepth = Math.max(acc.maxDepth, depth);
  for (const node of list) {
    acc.kinds[node.kind] = (acc.kinds[node.kind] ?? 0) + 1;
    if (typeof node.location?.line === "number") acc.lines.add(node.location.line);
    if (node.kind === "unsupported") {
      const reason = String((node as { reason?: string }).reason ?? "unknown");
      acc.unsupportedReasons[reason] = (acc.unsupportedReasons[reason] ?? 0) + 1;
      const raw = String((node as { raw?: string }).raw ?? "");
      const verb = (raw.match(/^[A-Za-z_$#@]+/)?.[0] ?? raw.slice(0, 12) ?? "").toUpperCase() || "(空)";
      acc.unsupportedVerbs[verb] = (acc.unsupportedVerbs[verb] ?? 0) + 1;
      if (acc.unsupportedSamples.length < 12 && !acc.unsupportedSamples.some(s => s.startsWith(verb))) {
        acc.unsupportedSamples.push(raw.slice(0, 160));
      }
    }
    if (node.kind === "if") {
      acc.ifNodes++;
      const otherwise = node.otherwise as AnyInstr[] | undefined;
      if (otherwise?.length === 1 && otherwise[0]!.kind === "if") acc.ifElseifChains++;
      acc.ifArmDepths.push(depth);
    }
    for (const child of childArrays(node)) walk(child, acc, depth + 1);
  }
}

function countQuotedSemicolon(text: string): number {
  let hits = 0;
  for (const line of text.split(/\r?\n/)) {
    const stripped = line.includes(";") ? line.slice(0, line.indexOf(";")) : line;
    // A `;` that the compiler cuts while an odd number of `"` precedes it is
    // likely a semicolon inside a string literal, not a comment.
    if (!line.includes(";")) continue;
    if ((stripped.match(/"/g)?.length ?? 0) % 2 === 1) hits++;
  }
  return hits;
}

async function main(): Promise<void> {
  const target = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_TARGET;
  const files = (await collect(target)).sort();
  const perFile: Array<Record<string, unknown>> = [];
  const total: Acc = { kinds: {}, unsupportedReasons: {}, unsupportedVerbs: {}, unsupportedSamples: [], lines: new Set(), maxDepth: 0, ifNodes: 0, ifElseifChains: 0, ifArmDepths: [] };
  let totalLines = 0; let blankLines = 0; let commentLines = 0; let quotedSemicolon = 0; let skipBlocks = 0;
  let functions = 0; let labelBodies = 0; let labelLines = 0;

  for (const file of files) {
    const text = await readXmlText(file);
    const program = compileKojoVmProgram(text, path.relative(REPO, file).replace(/\\/g, "/"));
    const acc: Acc = { kinds: {}, unsupportedReasons: {}, unsupportedVerbs: {}, unsupportedSamples: [], lines: new Set(), maxDepth: 0, ifNodes: 0, ifElseifChains: 0, ifArmDepths: [] };
    const names = Object.keys(program.functions);
    functions += names.length;
    for (const name of names) {
      const fn = program.functions[name]!;
      walk(fn.instructions, acc);
      // GOTO label bodies live outside `instructions` (a `jump` marks the spot).
      for (const label of Object.keys(fn.labels)) {
        walk(fn.labels[label] as unknown as AnyInstr[], acc);
        labelBodies++;
        for (const node of fn.labels[label] as unknown as AnyInstr[]) if (typeof node.location?.line === "number") labelLines++;
      }
    }
    const lines = text.split(/\r?\n/);
    const codeLines: number[] = [];
    lines.forEach((line, index) => {
      const trim = line.trim();
      if (!trim) { blankLines++; return; }
      if (trim.startsWith(";")) { commentLines++; return; }
      if (/^\[SKIP(?:START|END)\]$/i.test(trim)) { skipBlocks++; return; }
      codeLines.push(index + 1);
    });
    totalLines += lines.length;
    quotedSemicolon += countQuotedSemicolon(text);

    const covered = codeLines.filter(line => acc.lines.has(line)).length;
    const structured = Object.entries(acc.kinds).filter(([kind]) => kind !== "unsupported" && kind !== "emit").reduce((sum, [, n]) => sum + n, 0);
    perFile.push({
      file: path.relative(REPO, file).replace(/\\/g, "/"),
      functions: names.length,
      codeLines: codeLines.length,
      coveredLines: covered,
      lineCoverage: codeLines.length ? +(covered / codeLines.length).toFixed(4) : 1,
      structuredNodes: structured,
      emitNodes: acc.kinds.emit ?? 0,
      unsupportedNodes: acc.kinds.unsupported ?? 0,
      maxDepth: acc.maxDepth,
      ifNodes: acc.ifNodes,
      ifElseifChains: acc.ifElseifChains,
      kinds: acc.kinds,
      unsupportedReasons: acc.unsupportedReasons,
      unsupportedVerbs: acc.unsupportedVerbs,
    });

    merge(total, acc);
  }

  const instructions = Object.values(total.kinds).reduce((a, b) => a + b, 0);
  const unsupported = total.kinds.unsupported ?? 0;
  // `DATAFORM`/`DATALIST` blocks are authored data tables, not executable
  // statements; count them separately so the executable gap stays legible.
  const DATA_VERBS = new Set(["DATAFORM", "ENDDATA", "DATALIST", "ENDLIST", "DATA", "DATAFORMF"]);
  const dataBlockUnsupported = Object.entries(total.unsupportedVerbs)
    .filter(([verb]) => DATA_VERBS.has(verb))
    .reduce((sum, [, n]) => sum + n, 0);
  const executableUnsupported = unsupported - dataBlockUnsupported;
  const coverages = perFile.map(row => row.lineCoverage as number).sort((a, b) => a - b);
  const percentile = (p: number) => coverages.length ? +coverages[Math.min(coverages.length - 1, Math.floor(p * coverages.length))]!.toFixed(4) : 1;
  const report = {
    generatedAt: new Date().toISOString(),
    target: path.relative(REPO, target).replace(/\\/g, "/"),
    summary: {
      files: files.length,
      functions,
      labelBodies,
      labelLines,
      instructions,
      unsupported,
      unsupportedRatio: instructions ? +(unsupported / instructions).toFixed(4) : 0,
      dataBlockUnsupported,
      executableUnsupported,
      executableUnsupportedRatio: instructions ? +(executableUnsupported / instructions).toFixed(4) : 0,
      maxNestingDepth: total.maxDepth,
      sourceLines: totalLines,
      blankLines,
      commentLines,
      skipBlockMarkers: skipBlocks,
      quotedSemicolonSuspects: quotedSemicolon,
      lineCoverageP10: percentile(0.1),
      lineCoverageMedian: percentile(0.5),
      lineCoverageP90: percentile(0.9),
      filesBelowHalfLineCoverage: coverages.filter(value => value < 0.5).length,
      ifNodes: total.ifNodes,
      ifElseifChains: total.ifElseifChains,
      ifElseifShare: total.ifNodes ? +(total.ifElseifChains / total.ifNodes).toFixed(4) : 0,
    },
    kinds: sortDesc(total.kinds),
    unsupportedReasons: sortDesc(total.unsupportedReasons),
    unsupportedVerbs: sortDesc(total.unsupportedVerbs),
    unsupportedSamples: total.unsupportedSamples,
    perFile,
  };

  const suffix = path.basename(target).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24);
  const outFile = path.join(REPO, `modernization/out/kojo-vm-fidelity${suffix ? `-${suffix}` : ""}.json`);
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  const s = report.summary;
  console.log(`target: ${report.target}`);
  console.log(`files=${s.files} functions=${s.functions} instructions=${s.instructions}`);
  console.log(`unsupported=${s.unsupported} (${(s.unsupportedRatio * 100).toFixed(2)}%)  maxNestingDepth=${s.maxNestingDepth}`);
  console.log(`  of which data blocks (DATAFORM/DATALIST)=${s.dataBlockUnsupported}`);
  console.log(`  executable unsupported=${s.executableUnsupported} (${(s.executableUnsupportedRatio * 100).toFixed(2)}%)`);
  console.log(`sourceLines=${s.sourceLines} blank=${s.blankLines} comment=${s.commentLines} [SKIP]markers=${s.skipBlockMarkers}`);
  console.log(`line coverage per file: p10=${s.lineCoverageP10} median=${s.lineCoverageMedian} p90=${s.lineCoverageP90}; files<50%=${s.filesBelowHalfLineCoverage}`);
  console.log(`if nodes=${s.ifNodes}  else-if chains (flattened)=${s.ifElseifChains} (${(s.ifElseifShare * 100).toFixed(1)}%)`);
  console.log(`quoted-semicolon suspects (comment strip risk)=${s.quotedSemicolonSuspects}`);
  console.log("\ntop instruction kinds:");
  for (const [k, n] of Object.entries(report.kinds).slice(0, 22)) console.log(`  ${String(n).padStart(7)}  ${k}`);
  console.log("\nunsupported by reason:");
  for (const [k, n] of Object.entries(report.unsupportedReasons)) console.log(`  ${String(n).padStart(7)}  ${k}`);
  console.log("\nunsupported by leading verb (top 25):");
  for (const [k, n] of Object.entries(report.unsupportedVerbs).slice(0, 25)) console.log(`  ${String(n).padStart(7)}  ${k}`);
  console.log(`\nwrote ${path.relative(REPO, outFile)}`);
}

function merge(into: Acc, from: Acc): void {
  for (const [k, n] of Object.entries(from.kinds)) into.kinds[k] = (into.kinds[k] ?? 0) + n;
  for (const [k, n] of Object.entries(from.unsupportedReasons)) into.unsupportedReasons[k] = (into.unsupportedReasons[k] ?? 0) + n;
  for (const [k, n] of Object.entries(from.unsupportedVerbs)) into.unsupportedVerbs[k] = (into.unsupportedVerbs[k] ?? 0) + n;
  for (const line of from.lines) into.lines.add(line);
  into.maxDepth = Math.max(into.maxDepth, from.maxDepth);
  into.ifNodes += from.ifNodes;
  into.ifElseifChains += from.ifElseifChains;
  if (into.unsupportedSamples.length < 12) into.unsupportedSamples.push(...from.unsupportedSamples.slice(0, 12 - into.unsupportedSamples.length));
}

function sortDesc(record: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(record).sort((a, b) => b[1] - a[1]));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
