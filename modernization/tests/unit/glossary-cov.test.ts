import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import { loadGlossary } from "../../importer/canonical/index.js";
import type { GlossaryKind } from "../../importer/canonical/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, "..", "..", "out");
const glossaryDir = path.resolve(__dirname, "..", "..", "glossary");

const VARIABLE_TYPES = [
  "CFLAG",
  "TALENT",
  "EXP",
  "PALAM",
  "BASE",
  "TCVAR",
  "EQUIP",
] as const;

interface FlagsManifest {
  files: Array<{ fileName: string; entries: Array<{ id: number }> }>;
}

interface CommandsManifest {
  commands: Array<{ kind: string; commandNo: number }>;
}

interface FunctionsManifest {
  files: Array<{ functions: Array<{ name: string }> }>;
}

async function readJson<T>(fileName: string): Promise<T> {
  return JSON.parse(await fs.readFile(path.join(outDir, fileName), "utf-8")) as T;
}

function flagKey(fileName: string, id: number): string {
  return `${path.parse(fileName).name}:${id}`;
}

describe("glossary coverage", () => {
  it("covers every Phase 2.6 legacy candidate from the frozen manifests", async () => {
    const glossary = await loadGlossary(glossaryDir);
    const [flags, commands, functions] = await Promise.all([
      readJson<FlagsManifest>("flags.json"),
      readJson<CommandsManifest>("commands.json"),
      readJson<FunctionsManifest>("functions.json"),
    ]);

    const expected = new Map<GlossaryKind, Set<string>>([
      ["variable-type", new Set<string>(VARIABLE_TYPES)],
      ["flag-name", new Set<string>()],
      ["command-name", new Set<string>()],
      ["function-name", new Set<string>()],
    ]);

    for (const file of flags.files) {
      for (const entry of file.entries) {
        expected.get("flag-name")!.add(flagKey(file.fileName, entry.id));
      }
    }
    for (const command of commands.commands) {
      expected.get("command-name")!.add(`${command.kind}:${command.commandNo}`);
    }
    for (const file of functions.files) {
      for (const fn of file.functions) {
        expected.get("function-name")!.add(fn.name);
      }
    }

    const missing: string[] = [];
    for (const [kind, keys] of expected) {
      const entries = glossary.byKind.get(kind) ?? [];
      expect(entries.length).toBe(keys.size);
      for (const key of keys) {
        if (!glossary.byLegacy.has(key)) missing.push(`${kind}:${key}`);
      }
    }

    if (missing.length > 0) {
      throw new Error(
        `${missing.length} glossary candidate(s) missing; first 20: ${missing.slice(0, 20).join(", ")}`,
      );
    }
    expect(missing).toEqual([]);
  });

  it("keeps every value-layer candidate unrenamed", async () => {
    const glossary = await loadGlossary(glossaryDir);
    for (const entry of glossary.byLegacy.values()) {
      if (entry.scope === "value-layer") {
        expect(entry.canonical).toBe("");
      }
    }
  });
});
