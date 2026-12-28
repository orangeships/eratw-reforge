import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";

const ERB_EXTENSIONS = new Set([".erb", ".erh", ".erhex"]);
const CALL_OPERATIONS = new Set([
  "CALL",
  "CALLF",
  "CALLFORM",
  "CALLFORMF",
  "TRYCALL",
  "TRYCALLFORM",
  "TRYCALLFORMF",
  "TRYCCALL",
  "TRYCCALLFORM",
  "TRYCJUMPFORM",
]);
const VARIABLE_NAMESPACES = new Set([
  "ARG",
  "ARGS",
  "LOCAL",
  "LOCALS",
  "RESULT",
  "RESULTS",
  "FLAG",
  "TFLAG",
  "CFLAG",
  "TCVAR",
  "TALENT",
  "MARK",
  "ABL",
  "BASE",
  "MAXBASE",
  "PALAM",
  "SOURCE",
  "EXP",
  "ITEM",
  "EQUIP",
  "TEQUIP",
  "STAIN",
  "DAY",
  "TIME",
]);

export interface ErbSourceLocation {
  file: string;
  line: number;
}

export interface ErbFunctionAudit {
  name: string;
  declaration: ErbSourceLocation;
  calls: ErbCallAudit[];
}

export interface ErbCallAudit {
  operation: string;
  target: string;
  dynamic: boolean;
  location: ErbSourceLocation;
  resolution: "project-function" | "external-or-missing" | "dynamic";
}

export interface ErbSymbolAudit {
  name: string;
  kind: "define" | "dim";
  location: ErbSourceLocation;
}

export interface ErbKojoVmAuditReport {
  schemaVersion: 1;
  generatedAt: string;
  sourceRoot: string;
  dialect: {
    sourceExtensions: string[];
    callOperations: string[];
    variableNamespaces: string[];
  };
  totals: {
    files: number;
    functions: number;
    calls: number;
    dynamicCalls: number;
    projectFunctionCalls: number;
    externalOrMissingCalls: number;
  };
  dispatcherEntrypoints: {
    KOJO_MESSAGE_SEND: ErbSourceLocation[];
  };
  operations: Record<string, number>;
  directives: Record<string, number>;
  variableNamespaces: Record<string, number>;
  hostCandidates: Record<string, number>;
  dynamicCallTargets: Record<string, number>;
  externalOrMissingCallTargets: Record<string, number>;
  symbols: ErbSymbolAudit[];
  /** String table used by the compact source-location indexes below. */
  sourceFiles: string[];
  /** `[sourceFiles index, 1-based line, function name]`. */
  functionIndex: Array<[number, number, string]>;
  callOperationTable: string[];
  callTargetTable: string[];
  /** `[functionIndex index, 1-based line, operation table index, target table index, dynamic, resolution code]`.
   * Resolution codes: 0=project-function, 1=external-or-missing, 2=dynamic. */
  callIndex: Array<[number, number, number, number, boolean, 0 | 1 | 2]>;
}

interface PendingCall {
  operation: string;
  target: string;
  dynamic: boolean;
  location: ErbSourceLocation;
}

interface ParsedFunction {
  name: string;
  declaration: ErbSourceLocation;
  directives: Set<string>;
  operations: Map<string, number>;
  calls: PendingCall[];
  variableNamespaces: Map<string, number>;
}

function increment(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function sortedRecord(map: Map<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...map.entries()].sort(([leftKey, left], [rightKey, right]) => leftKey.localeCompare(rightKey)),
  );
}

function stripComment(line: string): string {
  const comment = line.indexOf(";");
  return (comment >= 0 ? line.slice(0, comment) : line).trim();
}

function operationOf(line: string): string | null {
  const match = /^([A-Z_][A-Z0-9_]*)(?:\s+|$)/i.exec(line);
  if (!match) return null;
  const remainder = line.slice(match[0].length).trimStart();
  if (/^(?:=|\+=|-=|\*=|\/=|%=|\+\+|--|,)/.test(remainder)) return null;
  return match[1].toUpperCase();
}

function callOf(line: string, operation: string, location: ErbSourceLocation): PendingCall | null {
  if (!CALL_OPERATIONS.has(operation)) return null;
  const rest = line.slice(operation.length).trim();
  const target = /^([^\s(,]+)/.exec(rest)?.[1];
  if (!target) return null;
  return {
    operation,
    target,
    dynamic: /[{%]/.test(target),
    location,
  };
}

function collectVariableNamespaces(line: string, destination: Map<string, number>): void {
  for (const match of line.matchAll(/\b([A-Z][A-Z0-9_]*)\s*(?=[:\[])/gi)) {
    const namespace = match[1].toUpperCase();
    if (VARIABLE_NAMESPACES.has(namespace)) increment(destination, namespace);
  }
  for (const namespace of ["ARG", "ARGS", "LOCAL", "LOCALS", "RESULT", "RESULTS"]) {
    if (new RegExp(`\\b${namespace}\\b`, "i").test(line)) increment(destination, namespace);
  }
}

function symbolOf(line: string, location: ErbSourceLocation): ErbSymbolAudit | null {
  const define = /^#DEFINE\s+([^\s(;]+)/i.exec(line);
  if (define) return { name: define[1], kind: "define", location };
  const dim = /^#DIMS?(?:ARRAY)?\s+([^\s(,:]+)/i.exec(line);
  if (dim) return { name: dim[1], kind: "dim", location };
  return null;
}

function isHostCandidate(operation: string): boolean {
  return !CALL_OPERATIONS.has(operation) && !new Set([
    "IF", "ELSEIF", "ELSE", "ENDIF", "SIF", "SELECTCASE", "CASE", "CASEELSE", "ENDSELECT",
    "FOR", "NEXT", "REPEAT", "REND", "WHILE", "WEND", "BREAK", "CONTINUE", "GOTO", "RETURN", "RETURNF",
    "PRINT", "PRINTW", "PRINTL", "PRINTFORM", "PRINTFORMW", "PRINTFORML", "PRINTDATA", "DATALIST", "ENDDATA",
  ]).has(operation);
}

/** Parse enough project structure to freeze the observed ERB dialect. It does
 * not claim that any statement is executable; P1 owns compilation. */
export function analyzeErbText(relPath: string, text: string): {
  functions: ParsedFunction[];
  symbols: ErbSymbolAudit[];
  dispatcherEntrypoints: ErbSourceLocation[];
  operations: Map<string, number>;
  directives: Map<string, number>;
  variableNamespaces: Map<string, number>;
  hostCandidates: Map<string, number>;
} {
  const functions: ParsedFunction[] = [];
  const symbols: ErbSymbolAudit[] = [];
  const dispatcherEntrypoints: ErbSourceLocation[] = [];
  const operations = new Map<string, number>();
  const directives = new Map<string, number>();
  const variableNamespaces = new Map<string, number>();
  const hostCandidates = new Map<string, number>();
  let current: ParsedFunction | null = null;

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = stripComment(rawLine);
    if (!line) continue;
    const location = { file: relPath, line: index + 1 };
    const declaration = /^@([^\s(,;]+)/.exec(line);
    if (declaration) {
      current = {
        name: declaration[1],
        declaration: location,
        directives: new Set(),
        operations: new Map(),
        calls: [],
        variableNamespaces: new Map(),
      };
      functions.push(current);
      continue;
    }

    if (line.startsWith("#")) {
      const directive = /^#([A-Z_]+)/i.exec(line)?.[1]?.toUpperCase() ?? "UNKNOWN";
      increment(directives, directive);
      current?.directives.add(directive);
      const symbol = symbolOf(line, location);
      if (symbol) symbols.push(symbol);
      continue;
    }

    const operation = operationOf(line);
    if (!operation) continue;
    increment(operations, operation);
    collectVariableNamespaces(line, variableNamespaces);
    if (current) {
      increment(current.operations, operation);
      collectVariableNamespaces(line, current.variableNamespaces);
      const call = callOf(line, operation, location);
      if (call) current.calls.push(call);
    }
    if (isHostCandidate(operation)) increment(hostCandidates, operation);
    if (/\bKOJO_MESSAGE_SEND\s*\(/i.test(line)) dispatcherEntrypoints.push(location);
  }
  return { functions, symbols, dispatcherEntrypoints, operations, directives, variableNamespaces, hostCandidates };
}

async function listErbFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string): Promise<void> {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(fullPath);
      else if (entry.isFile() && ERB_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(fullPath);
    }
  }
  await visit(root);
  return files.sort((left, right) => left.localeCompare(right));
}

export async function auditErbKojoVm(erbRoot: string): Promise<ErbKojoVmAuditReport> {
  const functions: ParsedFunction[] = [];
  const symbols: ErbSymbolAudit[] = [];
  const dispatcherEntrypoints: ErbSourceLocation[] = [];
  const operations = new Map<string, number>();
  const directives = new Map<string, number>();
  const variableNamespaces = new Map<string, number>();
  const hostCandidates = new Map<string, number>();
  const files = await listErbFiles(erbRoot);
  for (const file of files) {
    const relPath = path.relative(erbRoot, file).split(path.sep).join("/");
    const audit = analyzeErbText(relPath, await readErbText(file));
    functions.push(...audit.functions);
    symbols.push(...audit.symbols);
    dispatcherEntrypoints.push(...audit.dispatcherEntrypoints);
    for (const [key, value] of audit.operations) operations.set(key, (operations.get(key) ?? 0) + value);
    for (const [key, value] of audit.directives) directives.set(key, (directives.get(key) ?? 0) + value);
    for (const [key, value] of audit.variableNamespaces) variableNamespaces.set(key, (variableNamespaces.get(key) ?? 0) + value);
    for (const [key, value] of audit.hostCandidates) hostCandidates.set(key, (hostCandidates.get(key) ?? 0) + value);
  }
  const names = new Set(functions.map((entry) => entry.name));
  let dynamicCalls = 0;
  let projectFunctionCalls = 0;
  let externalOrMissingCalls = 0;
  const dynamicCallTargets = new Map<string, number>();
  const externalOrMissingCallTargets = new Map<string, number>();
  const auditedFunctions: ErbFunctionAudit[] = functions.map((entry) => ({
    name: entry.name,
    declaration: entry.declaration,
    calls: entry.calls.map((call) => {
      const resolution = call.dynamic ? "dynamic" : names.has(call.target) ? "project-function" : "external-or-missing";
      if (resolution === "dynamic") {
        dynamicCalls++;
        increment(dynamicCallTargets, call.target);
      }
      else if (resolution === "project-function") projectFunctionCalls++;
      else {
        externalOrMissingCalls++;
        increment(externalOrMissingCallTargets, call.target);
      }
      return { ...call, resolution };
    }),
  }));
  const sourceFiles = files.map((file) => path.relative(erbRoot, file).split(path.sep).join("/"));
  const sourceFileIds = new Map(sourceFiles.map((file, index) => [file, index]));
  const functionIndex = auditedFunctions.map((entry) => [
    sourceFileIds.get(entry.declaration.file) ?? -1,
    entry.declaration.line,
    entry.name,
  ] as [number, number, string]);
  const callOperationTable = [...new Set(auditedFunctions.flatMap((entry) => entry.calls.map((call) => call.operation)))].sort();
  const callTargetTable = [...new Set(auditedFunctions.flatMap((entry) => entry.calls.map((call) => call.target)))].sort();
  const callOperationIds = new Map(callOperationTable.map((operation, index) => [operation, index]));
  const callTargetIds = new Map(callTargetTable.map((target, index) => [target, index]));
  const callIndex = auditedFunctions.flatMap((entry, functionId) => entry.calls.map((call) => [
    functionId,
    call.location.line,
    callOperationIds.get(call.operation) ?? -1,
    callTargetIds.get(call.target) ?? -1,
    call.dynamic,
    call.resolution === "project-function" ? 0 : call.resolution === "external-or-missing" ? 1 : 2,
  ] as [number, number, number, number, boolean, 0 | 1 | 2]));
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceRoot: erbRoot,
    dialect: {
      sourceExtensions: [...ERB_EXTENSIONS].sort(),
      callOperations: [...CALL_OPERATIONS].sort(),
      variableNamespaces: [...VARIABLE_NAMESPACES].sort(),
    },
    totals: {
      files: sourceFiles.length,
      functions: auditedFunctions.length,
      calls: dynamicCalls + projectFunctionCalls + externalOrMissingCalls,
      dynamicCalls,
      projectFunctionCalls,
      externalOrMissingCalls,
    },
    dispatcherEntrypoints: { KOJO_MESSAGE_SEND: dispatcherEntrypoints },
    operations: sortedRecord(operations),
    directives: sortedRecord(directives),
    variableNamespaces: sortedRecord(variableNamespaces),
    hostCandidates: sortedRecord(hostCandidates),
    dynamicCallTargets: sortedRecord(dynamicCallTargets),
    externalOrMissingCallTargets: sortedRecord(externalOrMissingCallTargets),
    symbols,
    sourceFiles,
    functionIndex,
    callOperationTable,
    callTargetTable,
    callIndex,
  };
}

function markdown(report: ErbKojoVmAuditReport): string {
  const topRows = (entries: Record<string, number>) => Object.entries(entries)
    .sort(([, left], [, right]) => right - left)
    .slice(0, 50)
    .map(([name, count]) => `| ${name} | ${count} |`)
    .join("\n");
  const operationRows = topRows(report.operations);
  const hostRows = topRows(report.hostCandidates);
  const dynamicRows = topRows(report.dynamicCallTargets);
  const externalRows = topRows(report.externalOrMissingCallTargets);
  return `# ERB KojoVM Dialect Audit

Generated by \`pnpm.cmd run audit-erb-kojo-vm\`. Source ERB files are read only.

This is a P0 structural inventory, not an execution-coverage claim. In particular,
dynamic calls and external calls remain work for the compiler/linker and host adapters.

## Totals

| Metric | Value |
|---|---:|
| Source files | ${report.totals.files} |
| Functions | ${report.totals.functions} |
| Calls | ${report.totals.calls} |
| Static calls linked to project functions | ${report.totals.projectFunctionCalls} |
| Dynamic calls | ${report.totals.dynamicCalls} |
| External or unresolved static calls | ${report.totals.externalOrMissingCalls} |
| KOJO_MESSAGE_SEND call sites | ${report.dispatcherEntrypoints.KOJO_MESSAGE_SEND.length} |

## Observed Operations

| Operation | Count |
|---|---:|
${operationRows}

## Candidate Host Operations

| Operation | Count |
|---|---:|
${hostRows || "| None | 0 |"}

## Dynamic Call Templates

| Target template | Count |
|---|---:|
${dynamicRows || "| None | 0 |"}

## External Or Missing Static Call Targets

| Target | Count |
|---|---:|
${externalRows || "| None | 0 |"}

The machine-readable report records every function declaration, direct-call source
location, declaration symbol, and namespace observation in compact source tables:
\`ERB-KOJO-VM-AUDIT.json\`.
`;
}

async function main(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const projectRoot = process.env.ERA_TW_PROJECT_ROOT
    ? path.resolve(process.env.ERA_TW_PROJECT_ROOT)
    : path.resolve(here, "../../eratw-sub-modding-main");
  const report = await auditErbKojoVm(path.join(projectRoot, "ERB"));
  const docsDir = path.resolve(here, "../docs");
  await fs.writeFile(path.join(docsDir, "ERB-KOJO-VM-AUDIT.json"), `${JSON.stringify(report)}\n`, "utf-8");
  await fs.writeFile(path.join(docsDir, "ERB-KOJO-VM-AUDIT.md"), markdown(report), "utf-8");
  console.log(`ERB KojoVM audit: ${report.totals.files} files, ${report.totals.functions} functions, ${report.totals.calls} calls`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  void main();
}
