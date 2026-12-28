/**
 * UI review (2026-06-20) — build-command-tags.
 *
 * Faithfully extracts each command's COM_TAGS bitfield from the upstream
 * COMF/SCOMF ERBs (the per-command `@COM{N}_TAGS` / `@SCOM{N}_TAGS` methods,
 * a series of `SETBIT LOCAL, BIT_xxx` lines — see DIM.ERH for the constants),
 * and writes the **filter-class category** each command belongs to. This is
 * the data behind the original Act_COM filter row (`OPTION_COM_FILTER.ERB
 * @过滤器表示`): Ｖ / Ａ / ＳＭ / 侍奉 / 性骚扰 / 家务 / 剧本(kojo).
 *
 * Why a faithful extractor (not commandNo ranges): the upstream taxonomy is
 * per-command data, not a numeric range — e.g. 314/316 (指挿入/アナル愛撫) are
 * セクハラ on the everyday page but V/A acts in うふふ. Ranges mis-bucket the
 * boundary commands; the COM_TAGS bits are the source of truth.
 *
 * Output: `web/app/game/command-tags.bundle.json`
 *   { "<commandNo>": { tags: ["V","A","SM","HOUSI","SEKUHARA","KAJI"], category: "v" } }
 * where `category` is the single primary filter class the UI groups by.
 *
 * Run: `pnpm build-command-tags`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

const outFile = path.resolve(here, "../../web/app/game/command-tags.bundle.json");

/** The BIT_ constants we care about → our category code. From DIM.ERH:811-817. */
const BIT_TO_TAG: Record<string, string> = {
  V使用コマンド: "V",
  A使用コマンド: "A",
  奉仕コマンド: "HOUSI",
  SMコマンド: "SM",
  セクハラコマンド: "SEKUHARA",
  家事コマンド: "KAJI",
};

/** Recursively list .ERB files under a dir. */
async function listErb(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listErb(full)));
    else if (e.isFile() && e.name.toUpperCase().endsWith(".ERB")) out.push(full);
  }
  return out;
}

async function readUtf8(file: string): Promise<string> {
  const buf = await fs.readFile(file);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    return buf.toString("utf-8", 3);
  return buf.toString("utf-8");
}

/**
 * Scan one ERB's text for every `@COM{N}_TAGS` (and `@SCOM{N}_TAGS`) function
 * body, collecting the BIT_ names it SETBITs until the next `@function`.
 * Returns a map commandNo → set of tag codes.
 */
function extractTags(text: string): Map<number, Set<string>> {
  const result = new Map<number, Set<string>>();
  const lines = text.split(/\r?\n/);
  let curNo: number | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    const fnMatch = /^@(S?COM)(\d+)_TAGS\b/.exec(line);
    if (fnMatch) {
      curNo = Number(fnMatch[2]);
      if (!result.has(curNo)) result.set(curNo, new Set());
      continue;
    }
    // A new @function ends the current TAGS body.
    if (line.startsWith("@")) {
      curNo = null;
      continue;
    }
    if (curNo === null) continue;
    const bit = /^SETBIT\s+LOCAL\s*,\s*BIT_(\S+)/.exec(line);
    if (bit) {
      const tag = BIT_TO_TAG[bit[1]!];
      if (tag) result.get(curNo)!.add(tag);
    }
  }
  return result;
}

/** Pick the single primary category code the UI groups by, from the tag set.
 *  Priority mirrors the filter row order; V/A win over SM/侍奉 for dual-tagged
 *  intercourse commands (they're listed under V/A in the upstream filter). */
function primaryCategory(tags: Set<string>): string | null {
  if (tags.has("V")) return "v";
  if (tags.has("A")) return "a";
  if (tags.has("SM")) return "sm";
  if (tags.has("HOUSI")) return "service";
  if (tags.has("SEKUHARA")) return "sekuhara";
  if (tags.has("KAJI")) return "kaji";
  return null;
}

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const comfDir = path.join(root, "ERB", "コマンド関連");
  const files = await listErb(comfDir);

  const merged = new Map<number, Set<string>>();
  for (const f of files) {
    const text = await readUtf8(f);
    if (!text.includes("_TAGS")) continue;
    for (const [no, tags] of extractTags(text)) {
      const existing = merged.get(no) ?? new Set<string>();
      for (const t of tags) existing.add(t);
      merged.set(no, existing);
    }
  }

  const bundle: Record<string, { tags: string[]; category: string }> = {};
  for (const [no, tags] of [...merged.entries()].sort((a, b) => a[0] - b[0])) {
    const cat = primaryCategory(tags);
    if (!cat) continue; // commands with only non-filter tags (乳首吸い解除 etc.) → uncategorized
    bundle[String(no)] = { tags: [...tags].sort(), category: cat };
  }

  await fs.writeFile(outFile, JSON.stringify(bundle, null, 2) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `build-command-tags: ${files.length} ERB scanned, ${Object.keys(bundle).length} categorized commands -> ${path.relative(process.cwd(), outFile)}`,
  );
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
