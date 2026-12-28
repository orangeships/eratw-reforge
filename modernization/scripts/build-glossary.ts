#!/usr/bin/env node
/**
 * build-glossary.ts - Phase 2.6 PR 2.
 *
 * Last step of 2.6: read the frozen manifest set under
 * `modernization/out/`, derive the canonical-name glossary, and write
 * the 4 committed JSONL sidecar files under `modernization/glossary/`.
 *
 * Zero LLM. Pure TypeScript. No settlement code. No writes to the
 * upstream eraTW project.
 */

import * as path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import type { GlossaryEntry, GlossaryKind } from "../importer/canonical/types.js";
import { validateGlossaryEntry } from "../importer/canonical/glossary-loader.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT_FLAG = "--project-root";
const HELP_FLAG = "--help";
const REQUIRED_MANIFESTS = [
  "variable-sizes.json",
  "characters.json",
  "flags.json",
  "resources.json",
  "plugin-dicts.json",
  "functions.json",
  "commands.json",
  "kojos.json",
  "event-messages.json",
] as const;

const VARIABLE_TYPES = [
  "CFLAG",
  "TALENT",
  "EXP",
  "PALAM",
  "BASE",
  "TCVAR",
  "EQUIP",
] as const;

interface Args {
  projectRoot: string | null;
  help: boolean;
}

interface FlagsManifest {
  files: Array<{ fileName: string; entries: Array<{ id: number; names: string[] }> }>;
}

interface CommandsManifest {
  commandCount: number;
  commands: Array<{
    commandNo: number;
    kind: string;
    displayName: string;
    relPath: string;
  }>;
}

interface FunctionsManifest {
  functionCount: number;
  files: Array<{
    relPath: string;
    functions: Array<{ name: string; line: number }>;
  }>;
}

function parseArgs(argv: string[]): Args {
  let projectRoot: string | null = null;
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    if (a === PROJECT_ROOT_FLAG) {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error(`${PROJECT_ROOT_FLAG} requires a path argument`);
      }
      projectRoot = path.resolve(next);
      i++;
    } else if (a === HELP_FLAG || a === "-h") {
      help = true;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return { projectRoot, help };
}

function usage(): string {
  return [
    "Usage:",
    "  build-glossary [--project-root <path>]",
    "",
    "Options:",
    `  ${PROJECT_ROOT_FLAG} <path>  Path to the eraTW project root.`,
    "                          Reads manifests from <root>/../modernization/out/.",
    "                          Falls back to env ERA_TW_PROJECT_ROOT if unset.",
    "  --help, -h               Show this message.",
    "",
    "Output (under modernization/glossary/):",
    "  variable-types.jsonl",
    "  flag-names.jsonl",
    "  command-names.jsonl",
    "  function-names.jsonl",
  ].join("\n");
}

async function readJson<T>(p: string): Promise<T> {
  return JSON.parse(await fs.readFile(p, "utf-8")) as T;
}

async function ensureManifestSet(outDir: string): Promise<void> {
  const missing: string[] = [];
  for (const name of REQUIRED_MANIFESTS) {
    try {
      await fs.access(path.join(outDir, name));
    } catch {
      missing.push(name);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `missing required manifest(s) in ${outDir}: ${missing.join(", ")}`,
    );
  }
}

function typeDoc(legacy: string): string {
  const docs: Record<string, string> = {
    CFLAG: "Per-character flag attached to a chara via the CFLAG namespace.",
    TALENT: "Trait namespace used by character conditions and gates.",
    EXP: "Experience-counter namespace accumulated through gameplay.",
    PALAM: "Parameter namespace used by settlement effects.",
    BASE: "Base-stat namespace used by derived calculations.",
    TCVAR: "Transient per-scene variable namespace.",
    EQUIP: "Equipment-slot namespace.",
  };
  return docs[legacy] ?? `Namespace container ${legacy}.`;
}

function canonicalTypeName(legacy: string): string {
  const map: Record<string, string> = {
    CFLAG: "CharacterFlag",
    TALENT: "Talent",
    EXP: "Experience",
    PALAM: "Parameter",
    BASE: "BaseStat",
    TCVAR: "TransientVar",
    EQUIP: "Equipment",
  };
  return map[legacy] ?? legacy;
}

function buildVariableTypeEntries(): GlossaryEntry[] {
  return VARIABLE_TYPES.map((legacy) => ({
    legacy,
    canonical: canonicalTypeName(legacy),
    display: "",
    kind: "variable-type",
    scope: "type-layer",
    doc: typeDoc(legacy),
    since: "2.6",
    evidence: {
      source: "schemas/types.ts - StateDelta.namespace enum",
      count: 1,
    },
    modScope: "core",
  }));
}

function flagLegacyKey(fileName: string, id: number): string {
  return `${path.parse(fileName).name}:${id}`;
}

function buildFlagEntries(flags: FlagsManifest): GlossaryEntry[] {
  const entries: GlossaryEntry[] = [];
  for (const f of [...flags.files].sort((a, b) => a.fileName.localeCompare(b.fileName))) {
    for (const e of [...f.entries].sort((a, b) => a.id - b.id)) {
      const legacy = flagLegacyKey(f.fileName, e.id);
      const names = [...new Set(e.names)];
      entries.push({
        legacy,
        canonical: "",
        display: "",
        kind: "flag-name",
        scope: "value-layer",
        doc: `${legacy} - ${names.join(" / ") || "(unnamed)"}. Value-layer ID; do NOT rename.`,
        since: "2.6",
        evidence: {
          source: "flags.json - ALS namespace:id entries",
          count: Math.max(1, names.length),
          firstSeen: `flags.json: ${f.fileName} id=${e.id}`,
        },
        modScope: "core",
      });
    }
  }
  return entries;
}

function buildCommandEntries(commands: CommandsManifest): GlossaryEntry[] {
  const byKey = new Map<
    string,
    {
      commandNo: number;
      kind: string;
      displayNames: Set<string>;
      firstSeen: string;
      count: number;
    }
  >();

  for (const c of commands.commands) {
    const key = `${c.kind}:${c.commandNo}`;
    const slot = byKey.get(key) ?? {
      commandNo: c.commandNo,
      kind: c.kind,
      displayNames: new Set<string>(),
      firstSeen: c.relPath,
      count: 0,
    };
    if (c.displayName.length > 0) slot.displayNames.add(c.displayName);
    slot.count++;
    byKey.set(key, slot);
  }

  return [...byKey.entries()]
    .sort(([, a], [, b]) => a.commandNo - b.commandNo || a.kind.localeCompare(b.kind))
    .map(([legacy, slot]) => {
      const displays = [...slot.displayNames];
      return {
        legacy,
        canonical: "",
        display: displays[0] ?? "",
        kind: "command-name" as const,
        scope: "value-layer" as const,
        doc: `${legacy} - ${displays.join(" / ") || "(unnamed)"}. Value-layer command ID; do NOT rename.`,
        since: "2.6",
        evidence: {
          source: "commands.json - kind:commandNo entries",
          count: slot.count,
          firstSeen: slot.firstSeen,
        },
        modScope: "core",
      };
    });
}

function buildFunctionEntries(functions: FunctionsManifest): GlossaryEntry[] {
  const counts = new Map<string, { count: number; firstSeen: string }>();
  for (const f of functions.files) {
    for (const fn of f.functions) {
      const slot = counts.get(fn.name) ?? { count: 0, firstSeen: "" };
      slot.count++;
      if (!slot.firstSeen) slot.firstSeen = `${f.relPath}:${fn.line}`;
      counts.set(fn.name, slot);
    }
  }

  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(
    ([legacy, evidence]) => ({
      legacy,
      canonical: "",
      display: "",
      kind: "function-name",
      scope: "value-layer",
      doc: `@${legacy} - declared in ${evidence.count} file(s). Value-layer identifier; do NOT rename.`,
      since: "2.6",
      evidence: {
        source: "functions.json - function name dedup",
        count: evidence.count,
        firstSeen: evidence.firstSeen,
      },
      modScope: "core",
    }),
  );
}

async function writeJsonl(
  p: string,
  kind: GlossaryKind,
  entries: GlossaryEntry[],
): Promise<void> {
  const fileName = path.basename(p);
  const lines = entries.map((entry, i) =>
    JSON.stringify(validateGlossaryEntry(entry, kind, `${fileName}:${i + 1}`)),
  );
  await fs.writeFile(p, `${lines.join("\n")}\n`, "utf-8");
}

async function main(): Promise<void> {
  const { projectRoot: cliRoot, help } = parseArgs(process.argv.slice(2));
  if (help) {
    console.log(usage());
    return;
  }

  const projectRoot = cliRoot ?? process.env.ERA_TW_PROJECT_ROOT ?? null;
  if (!projectRoot) {
    console.error(usage());
    console.error(
      "\nError: no --project-root provided and ERA_TW_PROJECT_ROOT is not set.",
    );
    process.exit(2);
  }

  const outDir = path.resolve(projectRoot, "..", "modernization", "out");
  const glossaryDir = path.resolve(__dirname, "..", "glossary");
  await fs.mkdir(glossaryDir, { recursive: true });
  await ensureManifestSet(outDir);

  console.log(`[build-glossary] reading from ${outDir}`);

  const [flags, commands, functions] = await Promise.all([
    readJson<FlagsManifest>(path.join(outDir, "flags.json")),
    readJson<CommandsManifest>(path.join(outDir, "commands.json")),
    readJson<FunctionsManifest>(path.join(outDir, "functions.json")),
  ]);

  const variableTypes = buildVariableTypeEntries();
  const flagNames = buildFlagEntries(flags);
  const commandNames = buildCommandEntries(commands);
  const functionNames = buildFunctionEntries(functions);

  await writeJsonl(path.join(glossaryDir, "variable-types.jsonl"), "variable-type", variableTypes);
  await writeJsonl(path.join(glossaryDir, "flag-names.jsonl"), "flag-name", flagNames);
  await writeJsonl(path.join(glossaryDir, "command-names.jsonl"), "command-name", commandNames);
  await writeJsonl(path.join(glossaryDir, "function-names.jsonl"), "function-name", functionNames);

  console.log(`[build-glossary] wrote variable-types.jsonl  (${variableTypes.length} entries)`);
  console.log(`[build-glossary] wrote flag-names.jsonl      (${flagNames.length} entries)`);
  console.log(`[build-glossary] wrote command-names.jsonl   (${commandNames.length} entries)`);
  console.log(`[build-glossary] wrote function-names.jsonl  (${functionNames.length} entries)`);
  console.log(`[build-glossary] done. 4 JSONL files in ${glossaryDir}`);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[build-glossary] failed: ${msg}`);
  process.exit(1);
});
