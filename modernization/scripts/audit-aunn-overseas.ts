import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { extractFuncs } from "../importer/kojo/extractor.js";
import { parseFunc } from "../importer/kojo/parser.js";
import type { KojoNode, KojoPredicate } from "../importer/kojo/parser-types.js";
import { createRng } from "../runtime/command/rng.js";
import type { KojoResolution, PalamKojoKind } from "../runtime/kojo/types.js";
import { buildInitialState } from "../../web/app/state/game-state-store.js";
import { createBrowserKojoRouter, type BrowserKojoBundle } from "../../web/app/game/kojo-router.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = path.resolve(
  here,
  "../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/120 Aunn [あうん]/阿吽海外版",
);
const jsonOut = path.resolve(here, "../docs/KOJO-AUNN-OVERSEAS-AUDIT.json");
const markdownOut = path.resolve(here, "../docs/KOJO-AUNN-OVERSEAS-AUDIT.md");
const browserBundlePath = path.resolve(here, "../../web/app/game/kojo.bundle.json");
const TARGET = 120;
const VARIANT = "1";
const SAMPLE_SEEDS = 16;

interface FileAudit {
  file: string;
  bytes: number;
  functions: number;
  bodyLines: number;
  functionsWithUnsupportedNodes: number;
  functionsWithUnknownPredicates: number;
  functionsWithParserRisk: number;
  parserThrows: number;
}

interface DynamicEntryAudit {
  kind: string;
  id: string;
  samples: number;
  statuses: Record<string, number>;
  samplesWithLines: number;
  diagnostics: Record<string, number>;
}

interface DynamicAudit {
  samplesPerEntrypoint: number;
  entrypoints: number;
  entriesWithAnyLines: number;
  entriesWithUnsupportedSamples: number;
  statusSamples: Record<string, number>;
  diagnosticDetails: Record<string, number>;
  entries: DynamicEntryAudit[];
}

interface AuditReport {
  generatedAt: string;
  sourceDir: string;
  files: number;
  functions: number;
  meaningfulBodyLines: number;
  functionsWithUnsupportedNodes: number;
  functionsWithUnknownPredicates: number;
  functionsWithParserRisk: number;
  parserThrows: number;
  byFile: FileAudit[];
  parserNodeTypes: Record<string, number>;
  unsupportedReasons: Record<string, number>;
  unknownPredicates: Record<string, number>;
  rawOperations: Record<string, number>;
  callTargets: Record<string, number>;
  directCalls: number;
  callsToPackageFunctions: number;
  callsToExternalFunctions: number;
  externalCallTargets: Record<string, number>;
  dynamic: DynamicAudit;
}

function increment(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function sortedRecord(map: Map<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...map.entries()].sort(([leftKey, left], [rightKey, right]) => right - left || leftKey.localeCompare(rightKey)),
  );
}

function walkNode(node: KojoNode, reasons: Map<string, number>, nodeTypes: Map<string, number>): boolean {
  increment(nodeTypes, node.type);
  switch (node.type) {
    case "lines":
    case "break":
    case "goto":
    case "continue":
    case "local-set":
    case "result-set":
    case "return":
    case "effect":
      return false;
    case "unsupported-effect":
      increment(reasons, node.reason);
      return true;
    case "seq": {
      let hasUnsupported = false;
      for (const child of node.children) hasUnsupported = walkNode(child, reasons, nodeTypes) || hasUnsupported;
      return hasUnsupported;
    }
    case "if": {
      let hasUnsupported = false;
      for (const arm of node.arms) hasUnsupported = walkNode(arm.body, reasons, nodeTypes) || hasUnsupported;
      return hasUnsupported;
    }
    case "rand": {
      let hasUnsupported = false;
      for (const child of node.cases) hasUnsupported = walkNode(child, reasons, nodeTypes) || hasUnsupported;
      return hasUnsupported;
    }
    case "select": {
      let hasUnsupported = false;
      for (const entry of node.cases) hasUnsupported = walkNode(entry.body, reasons, nodeTypes) || hasUnsupported;
      return (node.defaultCase ? walkNode(node.defaultCase, reasons, nodeTypes) : false) || hasUnsupported;
    }
    case "choice": {
      let hasUnsupported = false;
      for (const option of node.options) hasUnsupported = walkNode(option.body, reasons, nodeTypes) || hasUnsupported;
      return hasUnsupported;
    }
    case "input": {
      let hasUnsupported = false;
      for (const option of node.options) hasUnsupported = walkNode(option.body, reasons, nodeTypes) || hasUnsupported;
      return hasUnsupported;
    }
    case "call":
    case "for":
    case "repeat":
    case "while":
      return walkNode(node.body, reasons, nodeTypes);
  }
}

function walkUnknownPredicates(node: KojoNode, unknownPredicates: Map<string, number>): boolean {
  const visitPredicate = (predicate: KojoPredicate): boolean => {
    if (predicate.kind === "unknown") {
      increment(unknownPredicates, predicate.raw);
      return true;
    }
    if (predicate.kind === "not") return visitPredicate(predicate.inner);
    if (predicate.kind === "and" || predicate.kind === "or") {
      return predicate.parts.some((part) => visitPredicate(part));
    }
    return false;
  };
  switch (node.type) {
    case "seq": {
      let hasUnknown = false;
      for (const child of node.children) hasUnknown = walkUnknownPredicates(child, unknownPredicates) || hasUnknown;
      return hasUnknown;
    }
    case "if": {
      let hasUnknown = false;
      for (const arm of node.arms) {
        hasUnknown = visitPredicate(arm.predicate) || hasUnknown;
        hasUnknown = walkUnknownPredicates(arm.body, unknownPredicates) || hasUnknown;
      }
      return hasUnknown;
    }
    case "rand": {
      let hasUnknown = false;
      for (const child of node.cases) hasUnknown = walkUnknownPredicates(child, unknownPredicates) || hasUnknown;
      return hasUnknown;
    }
    case "select": {
      let hasUnknown = false;
      for (const entry of node.cases) hasUnknown = walkUnknownPredicates(entry.body, unknownPredicates) || hasUnknown;
      return (node.defaultCase ? walkUnknownPredicates(node.defaultCase, unknownPredicates) : false) || hasUnknown;
    }
    case "choice": {
      let hasUnknown = false;
      for (const option of node.options) hasUnknown = walkUnknownPredicates(option.body, unknownPredicates) || hasUnknown;
      return hasUnknown;
    }
    case "input": {
      let hasUnknown = false;
      for (const option of node.options) hasUnknown = walkUnknownPredicates(option.body, unknownPredicates) || hasUnknown;
      return hasUnknown;
    }
    case "while": {
      const predicateUnknown = visitPredicate(node.predicate);
      return walkUnknownPredicates(node.body, unknownPredicates) || predicateUnknown;
    }
    case "call":
    case "for":
    case "repeat":
      return walkUnknownPredicates(node.body, unknownPredicates);
    default:
      return false;
  }
}

function rawOperation(line: string): string {
  return line.match(/^([A-Z_]+)(?::|\s|=|\+)/)?.[1] ?? "OTHER";
}

function callTarget(line: string): string | null {
  return line.match(/^CALL(?:FORM)?\s+([^\s(]+)/i)?.[1] ?? null;
}

function markdown(report: AuditReport): string {
  const reasonRows = Object.entries(report.unsupportedReasons)
    .map(([reason, count]) => `| ${reason.replaceAll("|", "\\|")} | ${count} |`)
    .join("\n");
  const operationRows = Object.entries(report.rawOperations)
    .slice(0, 30)
    .map(([operation, count]) => `| ${operation} | ${count} |`)
    .join("\n");
  const callRows = Object.entries(report.callTargets)
    .slice(0, 50)
    .map(([target, count]) => `| ${target.replaceAll("|", "\\|")} | ${count} |`)
    .join("\n");
  const fileRows = report.byFile
    .map((file) => `| ${file.file} | ${file.functions} | ${file.bodyLines} | ${file.functionsWithUnsupportedNodes} | ${file.parserThrows} |`)
    .join("\n");
  return `# Aunn Overseas Kojo Audit

Generated by \`pnpm.cmd exec tsx ../modernization/scripts/audit-aunn-overseas.ts\`.
The source ERB files are read only.

## Totals

| Metric | Value |
|---|---:|
| ERB files | ${report.files} |
| Extracted functions | ${report.functions} |
| Meaningful function-body lines | ${report.meaningfulBodyLines} |
| Functions containing unsupported effect nodes | ${report.functionsWithUnsupportedNodes} |
| Functions containing unknown predicates | ${report.functionsWithUnknownPredicates} |
| Functions containing either parser risk | ${report.functionsWithParserRisk} |
| Parser throws | ${report.parserThrows} |
| Direct CALL instructions | ${report.directCalls} |
| Calls to functions defined in this package | ${report.callsToPackageFunctions} |
| Calls to external/global functions | ${report.callsToExternalFunctions} |

## Files

| File | Functions | Body lines | Unsupported effects | Unknown predicates | Any risk | Parser throws |
|---|---:|---:|---:|---:|---:|---:|
${report.byFile.map((file) => `| ${file.file} | ${file.functions} | ${file.bodyLines} | ${file.functionsWithUnsupportedNodes} | ${file.functionsWithUnknownPredicates} | ${file.functionsWithParserRisk} | ${file.parserThrows} |`).join("\n")}

## Unsupported Parser Nodes

| Reason | Count |
|---|---:|
${reasonRows || "| None | 0 |"}

## Unknown Predicates

| Predicate | Count |
|---|---:|
${Object.entries(report.unknownPredicates).map(([predicate, count]) => `| ${predicate.replaceAll("|", "\\|")} | ${count} |`).join("\n") || "| None | 0 |"}

## Raw Operations

| Operation | Count |
|---|---:|
${operationRows}

## Direct CALL Targets

| Target | Count |
|---|---:|
${callRows || "| None | 0 |"}

## External CALL Targets

Targets not declared by any of the 473 functions in this package. They require a game/runtime host implementation or an external function library.

| Target | Count |
|---|---:|
${Object.entries(report.externalCallTargets).slice(0, 50).map(([target, count]) => `| ${target.replaceAll("|", "\\|")} | ${count} |`).join("\n") || "| None | 0 |"}

## Dynamic Browser-Bundle Sample

The sample evaluates every indexed overseas-variant entrypoint against the fresh configured state over ${report.dynamic.samplesPerEntrypoint} deterministic seeds. It is not an exhaustive state-space proof.

| Metric | Value |
|---|---:|
| Entrypoints sampled | ${report.dynamic.entrypoints} |
| Entrypoints producing at least one line | ${report.dynamic.entriesWithAnyLines} |
| Entrypoints with at least one unsupported sample | ${report.dynamic.entriesWithUnsupportedSamples} |

| Resolution status | Samples |
|---|---:|
${Object.entries(report.dynamic.statusSamples).map(([status, count]) => `| ${status} | ${count} |`).join("\n")}

| Diagnostic | Samples |
|---|---:|
${Object.entries(report.dynamic.diagnosticDetails).map(([detail, count]) => `| ${detail.replaceAll("|", "\\|")} | ${count} |`).join("\n") || "| None | 0 |"}
`;
}

function recordDynamicEntry(
  kind: string,
  id: string,
  resolve: (seed: number) => KojoResolution,
  statusSamples: Map<string, number>,
  diagnosticDetails: Map<string, number>,
): DynamicEntryAudit {
  const statuses = new Map<string, number>();
  const diagnostics = new Map<string, number>();
  let samplesWithLines = 0;
  for (let seed = 1; seed <= SAMPLE_SEEDS; seed += 1) {
    const resolution = resolve(seed);
    increment(statuses, resolution.status);
    increment(statusSamples, resolution.status);
    if (resolution.lines.length > 0) samplesWithLines += 1;
    for (const diagnostic of resolution.diagnostics) {
      const detail = `${diagnostic.code}: ${diagnostic.detail}`;
      increment(diagnostics, detail);
      increment(diagnosticDetails, detail);
    }
  }
  return {
    kind,
    id,
    samples: SAMPLE_SEEDS,
    statuses: sortedRecord(statuses),
    samplesWithLines,
    diagnostics: sortedRecord(diagnostics),
  };
}

async function auditBrowserBundle(): Promise<DynamicAudit> {
  const bundle = JSON.parse(await fs.readFile(browserBundlePath, "utf-8")) as BrowserKojoBundle;
  const variant = bundle.byChara[String(TARGET)]?.variants?.[VARIANT];
  if (!variant) throw new Error(`missing Aunn overseas variant ${VARIANT} in browser bundle`);
  const state = buildInitialState(1);
  state.selectedKojoVariants = { [TARGET]: VARIANT };
  const router = createBrowserKojoRouter(bundle);
  const statusSamples = new Map<string, number>();
  const diagnosticDetails = new Map<string, number>();
  const entries: DynamicEntryAudit[] = [];
  const rng = (seed: number) => createRng(seed);

  for (const command of Object.keys(variant.byCommand).sort((left, right) => Number(left) - Number(right))) {
    entries.push(recordDynamicEntry("command", command, (seed) =>
      router.collectDetailed!(TARGET, Number(command), state, rng(seed)), statusSamples, diagnosticDetails));
  }
  for (const arm of Object.keys(variant.byEventArm ?? {}).sort((left, right) => Number(left) - Number(right))) {
    entries.push(recordDynamicEntry("event", arm, (seed) =>
      router.resolveEventKojoDetailed!(TARGET, Number(arm), state, rng(seed)), statusSamples, diagnosticDetails));
  }
  for (const subid of Object.keys(variant.bySpEvent ?? {}).sort((left, right) => Number(left) - Number(right))) {
    entries.push(recordDynamicEntry("sp-event", subid, (seed) =>
      router.resolveSpEventKojoDetailed!(TARGET, Number(subid), state, rng(seed)), statusSamples, diagnosticDetails));
  }
  for (const action of Object.keys(variant.byCounter ?? {}).sort((left, right) => Number(left) - Number(right))) {
    entries.push(recordDynamicEntry("counter", action, (seed) =>
      router.resolveCounterKojoDetailed!(TARGET, Number(action), state, rng(seed)), statusSamples, diagnosticDetails));
  }
  for (const key of Object.keys(variant.byPalam ?? {}).sort()) {
    const separator = key.indexOf(":");
    const kind = key.slice(0, separator) as PalamKojoKind;
    const detail = key.slice(separator + 1) || undefined;
    entries.push(recordDynamicEntry("palam", key, (seed) =>
      router.resolvePalamKojoDetailed!(TARGET, kind, detail, state, rng(seed)), statusSamples, diagnosticDetails));
  }
  if (variant.byEncounter) {
    entries.push(recordDynamicEntry("encounter", "default", (seed) =>
      router.resolveEncounterKojoDetailed!(TARGET, state, rng(seed)), statusSamples, diagnosticDetails));
  }
  if (variant.byMark) {
    for (const level of [1, 2, 3] as const) {
      entries.push(recordDynamicEntry("mark", String(level), (seed) =>
        router.resolveMarkKojoDetailed!(TARGET, level, state, rng(seed)), statusSamples, diagnosticDetails));
    }
  }
  return {
    samplesPerEntrypoint: SAMPLE_SEEDS,
    entrypoints: entries.length,
    entriesWithAnyLines: entries.filter((entry) => entry.samplesWithLines > 0).length,
    entriesWithUnsupportedSamples: entries.filter((entry) => (entry.statuses.unsupported ?? 0) > 0).length,
    statusSamples: sortedRecord(statusSamples),
    diagnosticDetails: sortedRecord(diagnosticDetails),
    entries,
  };
}

async function main(): Promise<void> {
  const names = (await fs.readdir(sourceDir)).filter((name) => name.toLowerCase().endsWith(".erb")).sort();
  const sources = await Promise.all(names.map(async (name) => {
    const sourcePath = path.join(sourceDir, name);
    const [text, stat] = await Promise.all([fs.readFile(sourcePath, "utf-8"), fs.stat(sourcePath)]);
    return { name, stat, funcs: extractFuncs(text) };
  }));
  const packageFunctionNames = new Set(sources.flatMap((source) => source.funcs.map((func) => func.name.slice(1))));
  const reasons = new Map<string, number>();
  const nodeTypes = new Map<string, number>();
  const unknownPredicates = new Map<string, number>();
  const operations = new Map<string, number>();
  const calls = new Map<string, number>();
  const externalCalls = new Map<string, number>();
  const byFile: FileAudit[] = [];
  let functions = 0;
  let bodyLines = 0;
  let unsupportedFunctions = 0;
  let unknownPredicateFunctions = 0;
  let parserRiskFunctions = 0;
  let parserThrows = 0;
  let directCalls = 0;
  let callsToPackageFunctions = 0;
  let callsToExternalFunctions = 0;

  for (const source of sources) {
    let fileBodyLines = 0;
    let fileUnsupported = 0;
    let fileUnknownPredicates = 0;
    let fileParserRisk = 0;
    let fileThrows = 0;
    for (const func of source.funcs) {
      functions += 1;
      bodyLines += func.body.length;
      fileBodyLines += func.body.length;
      for (const line of func.body) {
        increment(operations, rawOperation(line));
        const target = callTarget(line);
        if (target) {
          directCalls += 1;
          increment(calls, target);
          if (packageFunctionNames.has(target)) {
            callsToPackageFunctions += 1;
          } else {
            callsToExternalFunctions += 1;
            increment(externalCalls, target);
          }
        }
      }
      try {
        const parsed = parseFunc(func).body;
        const hasUnsupportedEffect = walkNode(parsed, reasons, nodeTypes);
        const hasUnknownPredicate = walkUnknownPredicates(parsed, unknownPredicates);
        if (hasUnsupportedEffect) {
          unsupportedFunctions += 1;
          fileUnsupported += 1;
        }
        if (hasUnknownPredicate) {
          unknownPredicateFunctions += 1;
          fileUnknownPredicates += 1;
        }
        if (hasUnsupportedEffect || hasUnknownPredicate) {
          parserRiskFunctions += 1;
          fileParserRisk += 1;
        }
      } catch {
        parserThrows += 1;
        fileThrows += 1;
        unsupportedFunctions += 1;
        fileUnsupported += 1;
        parserRiskFunctions += 1;
        fileParserRisk += 1;
        increment(reasons, "parser-threw");
      }
    }
    byFile.push({
      file: source.name,
      bytes: source.stat.size,
      functions: source.funcs.length,
      bodyLines: fileBodyLines,
      functionsWithUnsupportedNodes: fileUnsupported,
      functionsWithUnknownPredicates: fileUnknownPredicates,
      functionsWithParserRisk: fileParserRisk,
      parserThrows: fileThrows,
    });
  }

  const report: AuditReport = {
    generatedAt: new Date().toISOString(),
    sourceDir,
    files: names.length,
    functions,
    meaningfulBodyLines: bodyLines,
    functionsWithUnsupportedNodes: unsupportedFunctions,
    functionsWithUnknownPredicates: unknownPredicateFunctions,
    functionsWithParserRisk: parserRiskFunctions,
    parserThrows,
    byFile,
    parserNodeTypes: sortedRecord(nodeTypes),
    unsupportedReasons: sortedRecord(reasons),
    unknownPredicates: sortedRecord(unknownPredicates),
    rawOperations: sortedRecord(operations),
    callTargets: sortedRecord(calls),
    directCalls,
    callsToPackageFunctions,
    callsToExternalFunctions,
    externalCallTargets: sortedRecord(externalCalls),
    dynamic: await auditBrowserBundle(),
  };
  await fs.writeFile(jsonOut, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  await fs.writeFile(markdownOut, `${markdown(report)}\n`, "utf-8");
  console.log(`audit-aunn-overseas: ${report.functions} functions, ${report.functionsWithUnsupportedNodes} with unsupported nodes`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
