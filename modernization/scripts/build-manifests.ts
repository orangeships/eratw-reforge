#!/usr/bin/env node
/**
 * build-manifests.ts -- Phase 2.1 + 2.2 + 2.3 + 2.3-kojo.
 *
 * CLI entry point that runs the CSV / XML / ERB / KOJO importers against
 * an eraTW project root and writes ten JSON manifests to
 * modernization/out/.
 *
 * Usage:
 *   pnpm build-manifests -- --project-root "<eraTW root>"
 *   ERA_TW_PROJECT_ROOT="<eraTW root>" pnpm build-manifests
 *
 * Output:
 *   modernization/out/variable-sizes.json   (Phase 2.1)
 *   modernization/out/characters.json       (Phase 2.1)
 *   modernization/out/flags.json            (Phase 2.1)
 *   modernization/out/resources.json        (Phase 2.2)
 *   modernization/out/plugin-dicts.json     (Phase 2.2)
 *   modernization/out/functions.json        (Phase 2.3)
 *   modernization/out/commands.json         (Phase 2.3)
 *   modernization/out/kojos.json            (Phase 2.3-kojo)
 *   modernization/out/event-messages.json   (Phase 2.3-kojo)
 *
 * Exit codes:
 *   0  success
 *   1  unexpected failure (parser error, IO error, ...)
 *   2  missing --project-root / ERA_TW_PROJECT_ROOT
 *
 * Run via the pnpm script in web/package.json:
 *   "build-manifests": "tsx ../modernization/scripts/build-manifests.ts"
 */

import * as path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import Module from "node:module";
import {
  deriveCoreScopeFromErbPath,
  isModTierErbPath,
} from "../importer/boundary.js";

// --- module-resolution shim ------------------------------------------------
//
// `tsx` is invoked from /web/, but this script lives in /modernization/ and
// pulls in importers (xml/sprites.ts, …) that bare-import third-party deps
// like `fast-xml-parser`. Node's CJS resolver walks upward from each file's
// own location looking for `node_modules`, which for files under
// /modernization/ never reaches /web/node_modules where those deps actually
// live. Push /web/node_modules onto NODE_PATH and re-init Module._initPaths
// so transitive bare imports resolve. Without this, `pnpm build-manifests`
// fails with "Cannot find module 'fast-xml-parser'".
//
// The importers themselves (csv/xml/erb) are pulled in via dynamic `await
// import()` *after* the shim runs — static `import` statements are hoisted
// and would race the shim.
//
// Long-term fix: turn the repo into a pnpm workspace and add a real
// modernization/package.json. Deferred — this shim is one file's worth of
// behavior and avoids the cascade.
const __scriptDir = path.dirname(fileURLToPath(import.meta.url));
const __webNodeModules = path.resolve(__scriptDir, "../../web/node_modules");
process.env.NODE_PATH = [process.env.NODE_PATH, __webNodeModules]
  .filter(Boolean)
  .join(path.delimiter);
(Module as unknown as { _initPaths(): void })._initPaths();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT_FLAG = "--project-root";
const OUT_DIR_FLAG = "--out-dir";

interface Args {
  projectRoot: string | null;
  outDir: string | null;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  let projectRoot: string | null = null;
  let outDir: string | null = null;
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // pnpm forwards a literal `--` separator into the script argv when the
    // caller wrote `pnpm build-manifests -- --project-root …`. Drop it.
    if (a === "--") continue;
    if (a === PROJECT_ROOT_FLAG) {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error(`${PROJECT_ROOT_FLAG} requires a path argument`);
      }
      projectRoot = path.resolve(next);
      i++;
    } else if (a === OUT_DIR_FLAG) {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error(`${OUT_DIR_FLAG} requires a path argument`);
      }
      outDir = path.resolve(next);
      i++;
    } else if (a === "--help" || a === "-h") {
      help = true;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return { projectRoot, outDir, help };
}

function usage(): string {
  return [
    "Usage:",
    "  build-manifests [--project-root <path>] [--out-dir <path>]",
    "",
    "Options:",
    `  ${PROJECT_ROOT_FLAG} <path>  Path to the eraTW project root (containing CSV/).`,
    "                          Falls back to env ERA_TW_PROJECT_ROOT if unset.",
    `  ${OUT_DIR_FLAG} <path>     Where to write the 10 JSON manifests.`,
    "                          Default: modernization/out/ (relative to this script).",
    "  --help, -h               Show this message.",
    "",
    "Output (under the chosen out-dir):",
    "  variable-sizes.json",
    "  characters.json",
    "  flags.json",
    "  resources.json",
    "  plugin-dicts.json",
    "  functions.json",
    "  commands.json",
    "  kojos.json",
    "  event-messages.json",
  ].join("\n");
}

/**
 * Resolve a count-like summary from a payload. `countKey` may be:
 *   - `count` → `payload.count`
 *   - `files.length` → `payload.files.length`
 *   - `fileCount` → `payload.fileCount`
 *   - `dicts.length` → `payload.dicts.length`
 *   - `functionCount` → `payload.functionCount`
 *   - `commandCount` → `payload.commandCount`
 */
function readCount(payload: unknown, countKey: string): unknown {
  if (typeof payload !== "object" || payload == null) return "?";
  const obj = payload as Record<string, unknown>;
  if (countKey === "count") return obj.count ?? "?";
  if (countKey === "files.length") {
    return Array.isArray(obj.files) ? obj.files.length : "?";
  }
  if (countKey === "fileCount") return obj.fileCount ?? "?";
  if (countKey === "dicts.length") {
    return Array.isArray(obj.dicts) ? obj.dicts.length : "?";
  }
  if (countKey === "functionCount") return obj.functionCount ?? "?";
  if (countKey === "commandCount") return obj.commandCount ?? "?";
  return "?";
}

/**
 * Spread a top-level `coreScope: "core"` field onto every entry in the
 * named array. Used to mark manifests whose source is structurally a
 * known core subtree (CSV/, ERB/コマンド関連/, ERB/口上・メッセージ関連/).
 *
 * The `coreScope: "core"` value here is asserted by importer contract,
 * not by per-entry path check — these importers only ever read from
 * known core subtrees. For `functions.json`, which scans the entire
 * ERB/ tree and can include mod-tier paths, use
 * `filterAndTagFunctions` instead, which derives `coreScope` per file
 * from its ERB-relative path.
 *
 * No-op if the named key isn't an array (caller wired wrong; surfaces
 * loudly rather than silently dropping the tag).
 */
function tagAsCore<T extends object, K extends keyof T>(
  payload: T,
  entriesKey: K,
): T {
  const entries = payload[entriesKey];
  if (!Array.isArray(entries)) {
    throw new Error(
      `tagAsCore: payload.${String(entriesKey)} is not an array`,
    );
  }
  return {
    ...payload,
    [entriesKey]: entries.map((e) => ({ ...e, coreScope: "core" as const })),
  };
}

interface FileEntryWithFuncs {
  relPath: string;
  functions: unknown[];
}

/**
 * Build a filtered+tagged functions manifest:
 *   - drop every file whose ERB-relative `relPath` is mod-tier
 *   - tag every surviving file with `coreScope` derived from its path
 *
 * Audit (phase-1-3-claude-audit.md, finding P1) — Route A. Pre-audit,
 * `functions.json` contained 256 mod-tier files (DLC/×64, fromEN/×183,
 * CASINO/×9, plus 魔改内容/, 潜伏モード関連/, etc.) under a blanket
 * `coreScope: "core"` hardcode. After this filter, `functions.json` is
 * core-only and `coreScope` reflects actual source layer.
 */
function filterAndTagFunctions<
  T extends {
    files: FileEntryWithFuncs[];
    fileCount: number;
    functionCount: number;
  },
>(payload: T): T {
  const tagged = payload.files
    .filter((f) => !isModTierErbPath(f.relPath))
    .map((f) => ({
      ...f,
      coreScope: deriveCoreScopeFromErbPath(f.relPath),
    }));
  return {
    ...payload,
    fileCount: tagged.length,
    functionCount: tagged.reduce((sum, f) => sum + f.functions.length, 0),
    files: tagged,
  };
}

async function main(): Promise<void> {
  const { projectRoot: cliRoot, outDir: cliOutDir, help } = parseArgs(process.argv.slice(2));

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

  // Sanity-check the project root has a CSV/ directory.
  const csvDir = path.join(projectRoot, "CSV");
  await fs.access(csvDir).catch(() => {
    throw new Error(
      `${projectRoot} does not contain a CSV/ directory. ` +
        `Pass a path that points at an eraTW project root.`,
    );
  });

  console.log(`[build-manifests] reading from ${projectRoot}`);

  // Dynamic imports — see "module-resolution shim" comment up top. The
  // shim must already have run before these transitively pull in
  // fast-xml-parser, so static `import` would be too early.
  const { loadAll } = await import("../importer/csv/index.js");
  const { loadAllXml } = await import("../importer/xml/index.js");
  const { loadAllErb } = await import("../importer/erb/index.js");
  const { loadAllKojo } = await import("../importer/kojo/index.js");

  const bundle = await loadAll(projectRoot);
  const xmlBundle = await loadAllXml(projectRoot);
  const erbBundle = await loadAllErb(projectRoot);
  const kojoBundle = await loadAllKojo(projectRoot);

  // Output dir: modernization/out/ by default; override with --out-dir.
  // Resolve relative to this script so the CLI works regardless of cwd
  // when no flag is given.
  const studioCache = process.env.ERATW_DEV_MANIFEST_DIR;
  const outDir = cliOutDir ?? (studioCache ? path.resolve(studioCache) : path.resolve(__dirname, "../out"));
  await fs.mkdir(outDir, { recursive: true });

  const targets: Array<[string, unknown, string]> = [
    ["variable-sizes.json", bundle.variableSizes, "count"],
    ["characters.json", tagAsCore(bundle.characters, "entries"), "count"],
    ["flags.json", bundle.flags, "files.length"],
    ["resources.json", xmlBundle.resources, "fileCount"],
    ["plugin-dicts.json", xmlBundle.pluginDicts, "dicts.length"],
    ["functions.json", filterAndTagFunctions(erbBundle.functions), "functionCount"],
    ["commands.json", tagAsCore(erbBundle.commands, "commands"), "commandCount"],
    ["kojos.json", kojoBundle.kojos, "fileCount"],
    ["event-messages.json", tagAsCore(kojoBundle.eventMessages, "entries"), "fileCount"],
    ["chara-stats.json", tagAsCore(bundle.charaStats, "entries"), "count"],
    ["items.json", tagAsCore(bundle.items, "entries"), "count"],
  ];

  for (const [name, payload, countKey] of targets) {
    const outPath = path.join(outDir, name);
    await fs.writeFile(
      outPath,
      JSON.stringify(payload, null, 2) + "\n",
      "utf-8",
    );
    const summary = readCount(payload, countKey);
    console.log(`[build-manifests] wrote ${name} (${countKey}=${summary})`);
  }

  // Studio watcher only. A normal manifest build does not rebuild dialogue.
  if (studioCache) {
    const { buildDevKojoIndex } = await import("./build-kojo-index.js");
    await buildDevKojoIndex(projectRoot, outDir);
  }

  // Log the mod-tier drop so the manifest-build output is auditable.
  const dropped = erbBundle.functions.files.filter((f) =>
    isModTierErbPath(f.relPath),
  ).length;
  if (dropped > 0) {
    console.log(
      `[build-manifests] filtered ${dropped} mod-tier file(s) from functions.json (Route A: core-only).`,
    );
  }

  console.log(`[build-manifests] done. 10 manifests in ${outDir}`);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[build-manifests] failed: ${msg}`);
  process.exit(1);
});
