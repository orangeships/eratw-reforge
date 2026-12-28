#!/usr/bin/env node
/**
 * preview-manifests.ts -- static preview for all Phase 2.1 + 2.2 + 2.3 manifests.
 *
 * Prints the contents of every JSON in `modernization/out/` to stdout in a
 * layout that mirrors what the Data Browser / Resource Preview shows. Used
 * to eyeball the data when a GUI is unavailable (agent sandbox, CI logs).
 *
 * Usage:
 *   pnpm preview-manifests
 *
 * No args -- reads from the same `modernization/out/` directory that
 * build-manifests writes to. If any expected file is missing, the script
 * exits 1 with a "run pnpm build-manifests first" hint.
 */

import * as path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, "../out");

// ---------- typed shapes (mirror of importer types) -----------------------

interface VariableSizesManifest {
  generatedAt: string;
  source: string;
  count: number;
  entries: Array<{ name: string; size: number }>;
}
interface CharactersManifest {
  generatedAt: string;
  source: string;
  count: number;
  entries: Array<{
    fileName: string;
    id: number;
    fields: Record<string, string>;
  }>;
}
interface FlagsManifest {
  generatedAt: string;
  source: string;
  files: Array<{
    fileName: string;
    headerComment: string;
    entries: Array<{ id: number; names: string[] }>;
  }>;
}
interface ResourcesManifest {
  generatedAt: string;
  projectRoot: string;
  resourcesDir: string;
  fileCount: number;
  entryCount: number;
  files: Array<{
    fileName: string;
    folder: string;
    entries: Array<
      | { shape: "i"; name: string; src: string; param: number[] }
      | {
          shape: "a";
          name: string;
          width: number;
          height: number;
          frames: Array<{ src: string; param: number[] }>;
        }
    >;
  }>;
}
type PluginDictEntry =
  | { id: number; name?: string; fields: Record<string, string> }
  | { key: string; value: string };
interface PluginDictsManifest {
  generatedAt: string;
  projectRoot: string;
  pluginsDir: string;
  dicts: Array<{
    fileName: string;
    schema: "bbas_dataset" | "tw_taste_chs";
    entryCount: number;
    entries: PluginDictEntry[];
  }>;
}
interface FunctionsManifest {
  generatedAt: string;
  projectRoot: string;
  erbDir: string;
  excludedDirs: string[];
  fileCount: number;
  functionCount: number;
  files: Array<{
    relPath: string;
    dir: string;
    functions: Array<{ name: string; line: number; signature: string }>;
  }>;
}
interface CommandsManifest {
  generatedAt: string;
  projectRoot: string;
  commandDir: string;
  commandCount: number;
  helperCount: number;
  commands: Array<{
    commandNo: number;
    kind: "COMF" | "SCOMF" | "IRAI" | "IRAI_IPPAN" | "IRAI_KOYU";
    displayName: string;
    fileName: string;
    relPath: string;
    category: string;
  }>;
  helpers: Array<{
    relPath: string;
    kind: "USERCOM" | "COMORDER" | "COMABLE" | "OTHER";
  }>;
}

// ---------- formatting helpers --------------------------------------------

function bar(title: string, ch = "=") {
  return ch.repeat(78) + `\n  ${title}\n` + ch.repeat(78);
}

function fmtTimestamp(iso: string) {
  return iso.replace("T", " ").replace(/\..+$/, " UTC");
}

// ---------- per-manifest printers -----------------------------------------

function printVariableSizes(m: VariableSizesManifest) {
  console.log(`\n${bar(`变量尺寸  (${m.count} entries)`, "-")}`);
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  console.table(m.entries.map((e) => ({ NAME: e.name, SIZE: e.size })));
}

function printCharacters(m: CharactersManifest) {
  console.log(`\n${bar(`角色  (${m.count} entries)`, "-")}`);
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  const trimmed = [
    ...m.entries.slice(0, 25),
    ...(m.entries.length > 30
      ? [
          {
            fileName: `...(${m.entries.length - 30} more)...`,
            id: -1,
            fields: {},
          },
        ]
      : []),
    ...m.entries.slice(-5),
  ];
  console.table(
    trimmed.map((c) => ({
      ID: c.id,
      名前: c.fields["名前"] ?? "—",
      呼び名: c.fields["呼び名"] ?? "—",
      ファイル: c.fileName,
    })),
  );
}

function printFlags(m: FlagsManifest) {
  console.log(`\n${bar(`Flag 文件  (${m.files.length} files)`, "-")}`);
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  for (const f of m.files) {
    console.log(
      `\n  ${f.fileName}  (${f.entries.length} entries)` +
        (f.headerComment ? `  — ${f.headerComment.replace(/\n/g, " ")}` : ""),
    );
    const preview = f.entries.slice(0, 15);
    console.table(preview.map((e) => ({ ID: e.id, Names: e.names.join(" / ") })));
    if (f.entries.length > 15) {
      console.log(`    ...(${f.entries.length - 15} more entries truncated)`);
    }
  }
}

function printResources(m: ResourcesManifest) {
  console.log(
    `\n${bar(`资源  (${m.fileCount} files / ${m.entryCount} entries)`, "-")}`,
  );
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  console.log(`resourcesDir: ${m.resourcesDir}`);
  for (const f of m.files) {
    console.log(`\n  ${f.fileName}  (${f.entries.length} entries)`);
    const preview = f.entries.slice(0, 5);
    console.table(
      preview.map((e) =>
        e.shape === "i"
          ? {
              shape: "i",
              name: e.name,
              src: e.src,
              param: `[${e.param.join(",")}]`,
            }
          : {
              shape: "a",
              name: `${e.name} (${e.width}×${e.height})`,
              src: e.frames.map((fr) => fr.src).join(" | "),
              param: e.frames.map((fr) => `[${fr.param.join(",")}]`).join(" | "),
            },
      ),
    );
    if (f.entries.length > 5) {
      console.log(`    ...(${f.entries.length - 5} more entries truncated)`);
    }
  }
}

function printPluginDicts(m: PluginDictsManifest) {
  console.log(`\n${bar(`插件字典  (${m.dicts.length} files)`, "-")}`);
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  console.log(`pluginsDir: ${m.pluginsDir}`);
  for (const d of m.dicts) {
    console.log(
      `\n  ${d.fileName}  (schema=${d.schema}, ${d.entryCount} entries)`,
    );
    const preview = d.entries.slice(0, 5);
    if (d.schema === "bbas_dataset") {
      console.table(
        preview.map((e) => {
          if (!("id" in e)) return null;
          return {
            id: e.id,
            name: e.name ?? "—",
            ...e.fields,
          };
        }),
      );
    } else {
      console.table(
        preview.map((e) => ("key" in e ? { k: e.key, v: e.value } : null)),
      );
    }
    if (d.entryCount > 5) {
      console.log(`    ...(${d.entryCount - 5} more entries truncated)`);
    }
  }
}

function printFunctions(m: FunctionsManifest) {
  console.log(
    `\n${bar(`函数  (${m.fileCount} files / ${m.functionCount} functions)`, "-")}`,
  );
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  console.log(`erbDir: ${m.erbDir}`);
  console.log(`excludedDirs: ${m.excludedDirs.join(", ") || "(none)"}`);
  // Group by top-level subdir for a compact view.
  const byDir = new Map<string, { files: number; functions: number }>();
  for (const f of m.files) {
    const k = f.dir || "(root)";
    const slot = byDir.get(k) ?? { files: 0, functions: 0 };
    slot.files += 1;
    slot.functions += f.functions.length;
    byDir.set(k, slot);
  }
  console.table(
    [...byDir.entries()]
      .sort((a, b) => b[1].functions - a[1].functions)
      .map(([dir, s]) => ({ dir, files: s.files, functions: s.functions })),
  );
}

function printCommands(m: CommandsManifest) {
  console.log(
    `\n${bar(`命令  (${m.commandCount} commands / ${m.helperCount} helpers)`, "-")}`,
  );
  console.log(`generatedAt: ${fmtTimestamp(m.generatedAt)}`);
  console.log(`commandDir: ${m.commandDir}`);
  // Show the first 20 commands so the eyeball can confirm sort + category.
  const preview = m.commands.slice(0, 20);
  console.table(
    preview.map((c) => ({
      "#": c.commandNo,
      kind: c.kind,
      name: c.displayName,
      category: c.category || "—",
      file: c.relPath,
    })),
  );
  if (m.commands.length > 20) {
    console.log(`    ...(${m.commands.length - 20} more commands truncated)`);
  }
  console.log(`\n  helpers (${m.helpers.length}):`);
  console.table(m.helpers.map((h) => ({ kind: h.kind, file: h.relPath })));
}

// ---------- main ----------------------------------------------------------

async function main() {
  const allFiles = [
    "variable-sizes.json",
    "characters.json",
    "flags.json",
    "resources.json",
    "plugin-dicts.json",
    "functions.json",
    "commands.json",
  ];
  const paths = allFiles.map((f) => path.join(OUT_DIR, f));

  for (const p of paths) {
    try {
      await fs.access(p);
    } catch {
      console.error(
        `Missing ${p}.\n` +
          `Run \`pnpm build-manifests -- --project-root <eraTW root>\` first.`,
      );
      process.exit(1);
    }
  }

  const vs = JSON.parse(await fs.readFile(paths[0], "utf-8")) as VariableSizesManifest;
  const ch = JSON.parse(await fs.readFile(paths[1], "utf-8")) as CharactersManifest;
  const fl = JSON.parse(await fs.readFile(paths[2], "utf-8")) as FlagsManifest;
  const rs = JSON.parse(await fs.readFile(paths[3], "utf-8")) as ResourcesManifest;
  const pd = JSON.parse(await fs.readFile(paths[4], "utf-8")) as PluginDictsManifest;
  const fn = JSON.parse(await fs.readFile(paths[5], "utf-8")) as FunctionsManifest;
  const cm = JSON.parse(await fs.readFile(paths[6], "utf-8")) as CommandsManifest;

  console.log(
    `\n${bar("eraTW Mod Studio — manifest preview (Phase 2.1 + 2.2 + 2.3)", "=")}\n` +
      `Generated at: ${new Date().toISOString()}\n` +
      `Source: ${vs.source.replace(/\\[^\\]+$/, "\\...")}\n`,
  );

  printVariableSizes(vs);
  printCharacters(ch);
  printFlags(fl);
  printResources(rs);
  printPluginDicts(pd);
  printFunctions(fn);
  printCommands(cm);

  console.log(`\n${bar("end of preview", "=")}\n`);
}

main().catch((err) => {
  console.error(`[preview-manifests] failed: ${err}`);
  process.exit(1);
});
