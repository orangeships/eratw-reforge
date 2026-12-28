/**
 * H 指令显示名 (2026-10-02) — build-com-display.
 *
 * The upstream command grid renders each button through
 * `@QOL_SHOW_USERCOM` (`ERB/魔改内容/qol/QOL_USERCOM.ERB:13-118`), which picks a
 * name in this order:
 *
 *   1. the derived-command name (`QOL_SCOM_CHECK`) — not modelled here
 *   2. `GETMETHS(@"COM{n}_DISPLAY")`, translated by `NAME_TR`
 *   3. a `COM_NAME{n}` sub-menu label (already Chinese; not translated)
 *   4. `TRAINNAME_TR(n)` — the static `CSV/Train.csv` name
 *
 * The runtime resolves (1)/(2)/(3) in `runtime/command/display-name.ts`, which
 * returns the **Japanese literal** an upstream branch would return; this script
 * builds the JP→CN table that turns those literals into the Chinese a player
 * actually sees. Names are never hand-typed — they come from the upstream
 * `RETURNF` literals translated through `plugins/tw_csv_chs.xml`, exactly like
 * `NAME_TR` does at runtime.
 *
 * Outputs:
 *   - `modernization/runtime/command/com-display.generated.ts`
 *     (`COM_DISPLAY_CN`: JP literal → Chinese label)
 *   - `web/app/game/com-display.bundle.json` (audit: per-command variants and
 *     any branch whose name needs runtime state we do not model yet)
 *
 * `--check` recomputes and fails if the committed outputs differ.
 *
 * Run: `pnpm build-com-display` (or `pnpm validate-com-display`).
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundleOutFile = path.resolve(here, "../../web/app/game/com-display.bundle.json");
const tsOutFile = path.resolve(here, "../runtime/command/com-display.generated.ts");
const checkOnly = process.argv.includes("--check");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

/** `plugins/tw_csv_chs.xml` — the same dictionary the game loads into CSV_MAP
 *  and renders `TRAINNAME_TR`/`NAME_TR` through. */
async function loadTranslationMap(): Promise<Map<string, string>> {
  const xmlPath = path.join(resolveProjectRoot(), "plugins", "tw_csv_chs.xml");
  const map = new Map<string, string>();
  let text: string;
  try {
    text = await fs.readFile(xmlPath, "utf-8");
  } catch {
    // eslint-disable-next-line no-console
    console.warn(`build-com-display: translation dict not found at ${xmlPath}`);
    return map;
  }
  const re = /<k>([\s\S]*?)<\/k>\s*<v>([\s\S]*?)<\/v>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const jp = m[1]!.trim();
    const cn = m[2]!.trim();
    if (jp && cn) map.set(jp, cn);
  }
  return map;
}

/** `CSV/Train.csv` (`commandNo,name`) — the `TRAINNAME` table. Several
 *  `_DISPLAY` bodies build their name as `TRAINNAME:{n} + "解除"`, so the table
 *  has to be resolvable here rather than at runtime. */
async function loadTrainNames(): Promise<Map<number, string>> {
  const csvPath = path.join(resolveProjectRoot(), "CSV", "Train.csv");
  const names = new Map<number, string>();
  let text: string;
  try {
    const buf = await fs.readFile(csvPath);
    text =
      buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
        ? buf.toString("utf-8", 3)
        : buf.toString("utf-8");
  } catch {
    // eslint-disable-next-line no-console
    console.warn(`build-com-display: Train.csv not found at ${csvPath}`);
    return names;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(";")) continue;
    const comma = trimmed.indexOf(",");
    if (comma < 0) continue;
    const no = Number(trimmed.slice(0, comma));
    const name = trimmed.slice(comma + 1).trim();
    if (Number.isFinite(no) && name) names.set(no, name);
  }
  return names;
}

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

/** The three upstream surfaces that can name a command button. */
type DisplaySource = "DISPLAY" | "DEFINITION" | "COM_NAME";

interface FunctionBlock {
  readonly source: DisplaySource;
  readonly commandNo: number;
  readonly funcName: string;
  readonly file: string;
  readonly body: string;
}

const HEADER_RE = /^@(COM(\d+)_(DISPLAY|DEFINITION)|COM_NAME(\d+))\b/;

function collectFunctions(file: string, text: string): FunctionBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: FunctionBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = HEADER_RE.exec(lines[i]!.trim());
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j]!.startsWith("@")) j++;
    const source: DisplaySource = m[3] ? (m[3] as "DISPLAY" | "DEFINITION") : "COM_NAME";
    blocks.push({
      source,
      commandNo: Number(m[3] ? m[2] : m[4]),
      funcName: m[1]!,
      file,
      body: lines.slice(i + 1, j).join("\n"),
    });
    i = j;
  }
  return blocks;
}

/** `TRAINNAME:42 + "解除"` and the bare `TRAINNAME:42` form. */
const TRAINNAME_RE = /TRAINNAME:(\d+)/g;
/** Runtime helpers whose value this build cannot know statically. Includes the
 *  fork's Chinese-named helpers (`兒童ふれあい名称`) as well as ASCII ones. */
const DYNAMIC_HELPER_RE =
  /([A-Za-z_぀-ヿ一-鿿][A-Za-z0-9_぀-ヿ一-鿿]*)\s*\(|%[A-Z_:0-9]+%|CALLNAME:[A-Z_]+/g;
/** CALL/RETURN statements that carry a display name. */
const NAME_LINE_RE = /^\s*(?:RETURNF?|RESULTS|LOCALS|LOCAL|STR:0)\s*(?:'?=|\s)\s*(.+)$/;

/** Bare, unquoted words are string literals in ERA BASIC (`LOCALS = 猥亵`).
 *  Excludes anything that looks like an expression, and rejects the all-ASCII
 *  identifiers ERA BASIC uses for variables (`LOCALS`, `RESULTS`) so a
 *  concatenation like `RETURNF LOCALS + "と話す"` is not read as a literal. */
const BARE_LITERAL_RE = /^[^\s()"'%:+\-*/.&|!=<>]{1,40}$/;
const ERA_VARIABLE_RE = /^[A-Z][A-Z0-9_]*$/;
/** `RETURN 1` and friends — the function's status code, not a name. */
const NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * Pull every name a block can produce. Literal fragments are concatenated in
 * order (`"去" + OMANEKI_PLACE()` keeps `去`); a block containing a runtime
 * helper is recorded as dynamic so the resolver can defer rather than invent.
 */
function extractNames(block: FunctionBlock, trainNames: Map<number, string>): {
  literals: string[];
  dynamic: string[];
} {
  const literals = new Set<string>();
  const dynamic = new Set<string>();
  for (const rawLine of block.body.split(/\r?\n/)) {
    const line = rawLine.replace(/;.*$/, "");
    const m = NAME_LINE_RE.exec(line);
    if (!m) continue;
    const rhs = m[1]!.trim();
    if (!rhs) continue;
    // Concatenation of literals and TRAINNAME lookups only.
    const parts = rhs.split("+").map((p) => p.trim());
    let joined = "";
    let resolved = true;
    for (const part of parts) {
      const lit = /^"(.*)"$/.exec(part);
      if (lit) {
        joined += lit[1]!;
        continue;
      }
      const tn = /^TRAINNAME:(\d+)$/.exec(part);
      if (tn) {
        joined += trainNames.get(Number(tn[1])) ?? "";
        continue;
      }
      if (BARE_LITERAL_RE.test(part) && !ERA_VARIABLE_RE.test(part) && !NUMERIC_RE.test(part)) {
        joined += part;
        continue;
      }
      resolved = false;
    }
    for (const helper of rhs.matchAll(DYNAMIC_HELPER_RE)) dynamic.add(helper[0]!);
    for (const helper of rhs.matchAll(TRAINNAME_RE)) {
      const name = trainNames.get(Number(helper[1]));
      if (name) dynamic.add(`TRAINNAME:${helper[1]}=${name}`);
    }
    if (resolved && joined) literals.add(joined);
  }
  return { literals: [...literals], dynamic: [...dynamic] };
}

interface CommandDisplayEntry {
  readonly file: string;
  readonly sources: readonly string[];
  readonly returns: readonly { jp: string; cn: string }[];
  /** Branches whose name needs runtime state we do not model yet. */
  readonly dynamic: readonly string[];
}

function renderBundle(entries: Map<number, CommandDisplayEntry>): string {
  const ordered: Record<string, CommandDisplayEntry> = {};
  for (const no of [...entries.keys()].sort((a, b) => a - b)) ordered[String(no)] = entries.get(no)!;
  return JSON.stringify(ordered, null, 2) + "\n";
}

function renderTsTable(translation: Map<string, string>): string {
  const keys = [...translation.keys()].sort();
  const lines: string[] = [];
  lines.push("/**");
  lines.push(" * GENERATED by `scripts/build-com-display.ts` — do not edit by hand.");
  lines.push(" *");
  lines.push(" * The JP→CN table for `@COM{n}_DISPLAY` / `@COM{n}_DEFINITION` / `COM_NAME{n}`");
  lines.push(" * name literals, translated through `plugins/tw_csv_chs.xml` exactly like");
  lines.push(" * the game's runtime `NAME_TR`. `display-name.ts` returns an upstream");
  lines.push(" * Japanese literal; `comDisplayLabel` looks it up here. Re-run after ERB or");
  lines.push(" * dictionary changes.");
  lines.push(" */");
  lines.push("");
  lines.push("export const COM_DISPLAY_CN: Readonly<Record<string, string>> = {");
  for (const key of keys) lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(translation.get(key)!)} ,`);
  lines.push("};");
  lines.push("");
  lines.push("/** Translate an upstream display-name literal, mirroring `NAME_TR`'s");
  lines.push(" *  fallback: an unmapped literal is returned unchanged. */");
  lines.push("export function comDisplayLabel(jp: string): string {");
  lines.push("  return COM_DISPLAY_CN[jp] ?? jp;");
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const translation = await loadTranslationMap();
  const trainNames = await loadTrainNames();
  const files = await listErb(path.join(root, "ERB"));

  const entries = new Map<number, CommandDisplayEntry>();
  const literalsByCommand = new Map<number, { file: string; sources: Set<string>; literals: Set<string>; dynamic: Set<string> }>();

  for (const file of files) {
    const text = await readUtf8(file);
    if (!text.includes("_DISPLAY") && !text.includes("COM_NAME")) continue;
    for (const block of collectFunctions(file, text)) {
      const { literals, dynamic } = extractNames(block, trainNames);
      if (literals.length === 0 && dynamic.length === 0) continue;
      let slot = literalsByCommand.get(block.commandNo);
      if (!slot) {
        slot = { file: path.relative(root, file), sources: new Set(), literals: new Set(), dynamic: new Set() };
        literalsByCommand.set(block.commandNo, slot);
      }
      slot.sources.add(block.funcName);
      for (const l of literals) slot.literals.add(l);
      for (const d of dynamic) slot.dynamic.add(d);
    }
  }

  const flat = new Map<string, string>();
  for (const no of [...literalsByCommand.keys()].sort((a, b) => a - b)) {
    const slot = literalsByCommand.get(no)!;
    const returns = [...slot.literals].map((jp) => ({ jp, cn: translation.get(jp) ?? jp }));
    entries.set(no, {
      file: slot.file,
      sources: [...slot.sources].sort(),
      returns,
      dynamic: [...slot.dynamic].sort(),
    });
    for (const r of returns) flat.set(r.jp, r.cn);
  }

  const bundleText = renderBundle(entries);
  const tsText = renderTsTable(flat);

  if (checkOnly) {
    const problems: string[] = [];
    const committedBundle = await fs.readFile(bundleOutFile, "utf-8").catch(() => null);
    const committedTs = await fs.readFile(tsOutFile, "utf-8").catch(() => null);
    if (committedBundle !== bundleText) problems.push(path.relative(process.cwd(), bundleOutFile));
    if (committedTs !== tsText) problems.push(path.relative(process.cwd(), tsOutFile));
    if (problems.length > 0) {
      throw new Error(`build-com-display --check: stale output(s): ${problems.join(", ")}`);
    }
    // eslint-disable-next-line no-console
    console.log(`build-com-display --check: ${entries.size} commands up to date`);
    return;
  }

  await fs.writeFile(bundleOutFile, bundleText, "utf-8");
  await fs.writeFile(tsOutFile, tsText, "utf-8");
  const untranslated = [...flat].filter(([jp, cn]) => jp === cn).length;
  // eslint-disable-next-line no-console
  console.log(
    `build-com-display: ${files.length} ERB scanned, ${entries.size} commands with display names, ${flat.size} literals (${untranslated} untranslated) -> ${path.relative(process.cwd(), bundleOutFile)}, ${path.relative(process.cwd(), tsOutFile)}`,
  );
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
