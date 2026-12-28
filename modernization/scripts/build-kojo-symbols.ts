import { fileURLToPath } from "node:url";
import { portableKojoJson } from "./portable-kojo-json.js";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { loadNameTables } from "../importer/csv/name-table.js";
import { parseCharaStatsDir } from "../importer/csv/chara-stats.js";
import { readCsvText, readXmlText as readErbText } from "../importer/encoding/read-text.js";
import type {
  KojoSymbolArtifact,
  KojoNamedDeclarations,
  KojoSymbolNamespace,
  KojoSymbolTables,
} from "../runtime/kojo/symbol-table.js";
import { KOJO_SYMBOL_NAMESPACES } from "../runtime/kojo/symbol-table.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultOut = path.resolve(here, "../runtime/kojo/kojo-symbols.json");

const AUTO_CONST_FILES: Partial<Record<KojoSymbolNamespace, string>> = {
  TALENT: "AutoConst_Talent.ERH",
  CFLAG: "AutoConst_CFLAG.ERH",
  FLAG: "AutoConst_FLAG.ERH",
  TFLAG: "AutoConst_TFLAG.ERH",
  TCVAR: "AutoConst_TCVAR.ERH",
  ABL: "AutoConst_Abl.ERH",
  BASE: "AutoConst_Base.ERH",
  MAXBASE: "AutoConst_Base.ERH",
  EXP: "AutoConst_exp.ERH",
  PALAM: "AutoConst_Palam.ERH",
  SOURCE: "AutoConst_source.ERH",
  EQUIP: "AutoConst_Equip.ERH",
  STAIN: "AutoConst_Stain.ERH",
  TEQUIP: "AutoConst_Tequip.ERH",
  MARK: "AutoConst_Mark.ERH",
  EX: "AutoConst_ex.ERH",
  NOWEX: "AutoConst_ex.ERH",
};

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

function toRecord(map: ReadonlyMap<string, number>): Record<string, number> {
  return Object.fromEntries(
    [...map.entries()].sort(([nameA, idA], [nameB, idB]) => idA - idB || nameA.localeCompare(nameB)),
  );
}

function parseAutoConst(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*#DIM\s+CONST\s+[A-Za-z]+_(.+?)\s*=\s*(-?\d+)\s*(?:;.*)?$/u.exec(line);
    if (!match) continue;
    result[match[1]!.trim()] = Number(match[2]);
  }
  return result;
}

type ConstToken = { kind: "number"; value: number } | { kind: "op"; value: string };

function tokenizeConstExpression(
  raw: string,
  known: Readonly<Record<string, number>>,
): ConstToken[] | null {
  const tokens: ConstToken[] = [];
  let index = 0;
  while (index < raw.length) {
    const rest = raw.slice(index);
    const whitespace = /^\s+/.exec(rest);
    if (whitespace) { index += whitespace[0].length; continue; }
    const power = /^1[pP](\d+)/.exec(rest);
    if (power) {
      const bit = Number(power[1]);
      if (!Number.isSafeInteger(bit) || bit < 0 || bit > 52) return null;
      tokens.push({ kind: "number", value: 2 ** bit });
      index += power[0].length;
      continue;
    }
    const number = /^\d+/.exec(rest);
    if (number) {
      tokens.push({ kind: "number", value: Number(number[0]) });
      index += number[0].length;
      continue;
    }
    const name = /^[^\s()+\-*/%&|]+/u.exec(rest);
    if (name) {
      const value = known[name[0]];
      if (value === undefined) return null;
      tokens.push({ kind: "number", value });
      index += name[0].length;
      continue;
    }
    const op = /^(<<|>>|[()+\-*/%&|])/.exec(rest);
    if (!op) return null;
    tokens.push({ kind: "op", value: op[1]! });
    index += op[0].length;
  }
  return tokens;
}

/** Evaluate the integer-only constant subset used by private kojo headers. */
export function parseKojoConstExpression(
  raw: string,
  known: Readonly<Record<string, number>> = {},
): number | null {
  const tokens = tokenizeConstExpression(raw.trim(), known);
  if (!tokens || tokens.length === 0) return null;
  let cursor = 0;
  const peek = (): ConstToken | undefined => tokens[cursor];
  const takeOp = (op: string): boolean => {
    const token = peek();
    if (token?.kind !== "op" || token.value !== op) return false;
    cursor++;
    return true;
  };
  const primary = (): number | null => {
    if (takeOp("+")) return primary();
    if (takeOp("-")) { const value = primary(); return value === null ? null : -value; }
    if (takeOp("(")) {
      const value = bitOr();
      return value !== null && takeOp(")") ? value : null;
    }
    const token = peek();
    if (token?.kind !== "number") return null;
    cursor++;
    return token.value;
  };
  const fold = (next: () => number | null, ops: readonly string[]): number | null => {
    let left = next();
    if (left === null) return null;
    while (peek()?.kind === "op" && ops.includes((peek() as { value: string }).value)) {
      const op = (tokens[cursor++] as { value: string }).value;
      const right = next();
      if (right === null) return null;
      if (op === "*") left *= right;
      else if (op === "/") { if (right === 0) return null; left = Math.trunc(left / right); }
      else if (op === "%") { if (right === 0) return null; left %= right; }
      else if (op === "+") left += right;
      else if (op === "-") left -= right;
      else if (op === "<<") left *= 2 ** right;
      else if (op === ">>") left = Math.trunc(left / 2 ** right);
      else if (op === "&") left &= right;
      else if (op === "|") left |= right;
    }
    return Number.isSafeInteger(left) ? left : null;
  };
  const multiplicative = (): number | null => fold(primary, ["*", "/", "%"]);
  const additive = (): number | null => fold(multiplicative, ["+", "-"]);
  const shift = (): number | null => fold(additive, ["<<", ">>"]);
  const bitAnd = (): number | null => fold(shift, ["&"]);
  const bitOr = (): number | null => fold(bitAnd, ["|"]);
  const result = bitOr();
  return result !== null && cursor === tokens.length ? result : null;
}

async function walkSourceFiles(root: string): Promise<string[]> {
  const result: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (/\.(?:ERB|ERH)$/iu.test(entry.name)) result.push(full);
    }
  };
  await visit(root);
  return result;
}

async function loadKojoDeclarations(projectRoot: string): Promise<{
  declarations: KojoNamedDeclarations;
  scopedDeclarations: Record<string, KojoNamedDeclarations>;
}> {
  const erbRoot = path.join(projectRoot, "ERB");
  const global = { numeric: new Set<string>(), string: new Set<string>() };
  const scoped: Record<string, { numeric: Set<string>; string: Set<string> }> = {};
  for (const file of await walkSourceFiles(erbRoot)) {
    if (!file.toLowerCase().endsWith(".erh")) continue;
    const relative = path.relative(erbRoot, file);
    const owner = /(?:^|[\\/])(\d{3})(?:\s|[\\/])/.exec(relative)?.[1];
    const target = owner
      ? (scoped[String(Number(owner))] ??= { numeric: new Set(), string: new Set() })
      : global;
    let text: string;
    try { text = await readErbText(file); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const declaration = /^\s*#(DIMS?)\s+((?:(?:CONST|DYNAMIC|SAVEDATA|GLOBAL|LOCAL|REF|CHARADATA)\s+)*)([\p{L}_][\p{L}\p{N}_]*)/iu.exec(line);
      if (!declaration || /\bCONST\b/iu.test(declaration[2]!)) continue;
      (declaration[1]!.toUpperCase() === "DIMS" ? target.string : target.numeric)
        .add(declaration[3]!);
    }
  }
  const serialize = (value: { numeric: Set<string>; string: Set<string> }): KojoNamedDeclarations => ({
    numeric: [...value.numeric].sort(),
    string: [...value.string].sort(),
  });
  return {
    declarations: serialize(global),
    scopedDeclarations: Object.fromEntries(
      Object.entries(scoped).map(([owner, value]) => [owner, serialize(value)]),
    ),
  };
}

async function loadScopedKojoSymbols(projectRoot: string): Promise<Record<string, KojoSymbolTables>> {
  const personalRoot = path.join(projectRoot, "ERB", "口上・メッセージ関連", "個人口上");
  const result: Record<string, KojoSymbolTables> = {};
  let owners: import("node:fs").Dirent[];
  try { owners = await fs.readdir(personalRoot, { withFileTypes: true }); }
  catch { return result; }
  for (const owner of owners) {
    if (!owner.isDirectory()) continue;
    const charaMatch = /^(\d+)/.exec(owner.name);
    if (!charaMatch) continue;
    const files = await walkSourceFiles(path.join(personalRoot, owner.name));
    const texts = await Promise.all(files.map(async (file) => {
      try { return await readErbText(file); } catch { return ""; }
    }));
    const combined = texts.join("\n");
    const constants: Record<string, number> = {};
    const conflicts = new Set<string>();
    for (const text of texts) {
      for (const line of text.split(/\r?\n/)) {
        // A few authored ERH alias tables use initialized `#DIM NAME = ID`
        // rather than `#DIM CONST`. They are immutable module symbols in
        // every current personal-kojo source and must be folded the same way.
        const match = /^\s*#DIM(?:\s+CONST)?\s+([^\s=,]+)\s*=\s*([^;]+?)(?:\s*;.*)?$/u.exec(line);
        if (!match) continue;
        const name = match[1]!.trim();
        const value = parseKojoConstExpression(match[2]!, constants);
        if (value === null) continue;
        if (constants[name] !== undefined && constants[name] !== value) conflicts.add(name);
        else constants[name] = value;
      }
    }
    for (const conflict of conflicts) delete constants[conflict];
    const scoped: Partial<Record<KojoSymbolNamespace, Record<string, number>>> = {
      CONST: { ...constants },
    };
    for (const [name, value] of Object.entries(constants)) {
      for (const namespace of KOJO_SYMBOL_NAMESPACES) {
        if (namespace === "CONST" || namespace === "CHARA" || namespace === "DISH_ALIAS" || namespace === "STR") continue;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const use = new RegExp(`\\b${namespace}:(?:[^:\\s()]+:)?${escaped}(?=$|[\\s),+\\-*/%&|<>=])`, "u");
        if (!use.test(combined)) continue;
        (scoped[namespace] ??= {})[name] = value;
      }
    }
    if (Object.keys(constants).length > 0) result[String(Number(charaMatch[1]))] = scoped;
  }
  return result;
}

async function loadGlobalErhConstants(projectRoot: string): Promise<Record<string, number>> {
  const erbRoot = path.join(projectRoot, "ERB");
  const personalRoot = path.join(erbRoot, "口上・メッセージ関連", "個人口上");
  const files = (await walkSourceFiles(erbRoot)).filter((file) =>
    file.toLowerCase().endsWith(".erh") && !file.startsWith(personalRoot),
  );
  const constants: Record<string, number> = {};
  const conflicts = new Set<string>();
  for (const file of files) {
    let text: string;
    try { text = await readErbText(file); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*#DIM\s+CONST\s+([^\s=,]+)\s*=\s*([^;]+?)(?:\s*;.*)?$/u.exec(line);
      if (!match) continue;
      const name = match[1]!.trim();
      const value = parseKojoConstExpression(match[2]!, constants);
      if (value === null) continue;
      if (constants[name] !== undefined && constants[name] !== value) conflicts.add(name);
      else constants[name] = value;
    }
  }
  for (const conflict of conflicts) delete constants[conflict];
  return constants;
}

/** The character-function return value is the upstream authored alias used by
 * `[[角色]]` references. It can differ from the CSV call name (for example,
 * traditional `皮絲` versus simplified CSV `皮丝`). */
async function loadCharacterFunctionAliases(projectRoot: string): Promise<readonly [number, string][]> {
  const dir = path.join(projectRoot, "ERB", "キャラデータ", "FUNCTION");
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const aliases: [number, string][] = [];
  for (const file of files) {
    const match = /^FChara_data_(\d+)_.*\.ERB$/u.exec(file);
    if (!match) continue;
    try {
      const text = await readErbText(path.join(dir, file));
      const name = /^\s*RETURNF\s+"([^"]+)"/mu.exec(text)?.[1]?.trim();
      if (name) aliases.push([Number(match[1]), name]);
    } catch {
      // A missing optional character function must not make unrelated symbols fail.
    }
  }
  return aliases;
}

/** DISHDATA aliases in the corrected, 蛇版 and original dictionaries.
 * Stop before object ids, which reuse the same number space. */
async function loadDishRenameAliases(projectRoot: string): Promise<Record<string, number>> {
  let text: string;
  try {
    text = await readCsvText(path.join(projectRoot, "CSV", "_Rename.csv"));
  } catch {
    return {};
  }
  let reading = false;
  const names = new Map<string, number>();
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*;校正字典\s*$/.test(line)) reading = true;
    if (!reading) continue;
    if (/^\s*;OBJ\s*$/.test(line)) break;
    const match = /^\s*(\d+)\s*,\s*([^,;]+?)\s*$/.exec(line);
    if (!match) continue;
    const id = Number(match[1]);
    const label = match[2]!;
    if (names.has(label) && names.get(label) !== id) throw new Error("Conflicting dish alias " + label);
    names.set(label, id);
  }
  return toRecord(names);
}

/** The first three sections of the 4.980 rename table contain simplified
 * and traditional Chinese names plus Japanese names. Keep all three
 * in the generated CHARA namespace so authored `[[パルスィ]]`/`[[霊夢]]`
 * references resolve to the same canonical ids as their translated aliases.
 * The later sections of `_Rename.csv` describe items/dictionary entries and
 * are intentionally excluded. */
async function loadCharacterRenameAliases(projectRoot: string): Promise<readonly [number, string][]> {
  let text: string;
  try {
    text = await readCsvText(path.join(projectRoot, "CSV", "_Rename.csv"));
  } catch {
    return [];
  }
  const aliases: [number, string][] = [];
  let inCharacterSection = false;
  let readCharacterRows = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*;(?:角色番号|日语)\s*$/u.test(line)) {
      inCharacterSection = true;
      readCharacterRows = false;
      continue;
    }
    if (inCharacterSection && readCharacterRows && /^\s*;[-=]+\s*$/u.test(line)) inCharacterSection = false;
    if (!inCharacterSection) continue;
    const match = /^\s*(\d+)\s*,\s*(.*?)\s*$/u.exec(line);
    if (!match) continue;
    const id = Number(match[1]);
    const alias = match[2]!.trim();
    if (id >= 0 && id <= 199 && alias) {
      aliases.push([id, alias]);
      readCharacterRows = true;
    }
  }
  return aliases;
}

export async function loadKojoSymbolArtifact(projectRoot: string): Promise<KojoSymbolArtifact> {
  const tables = await loadNameTables(path.join(projectRoot, "CSV"));
  const namespaces: KojoSymbolTables = {};

  for (const [namespace, table] of Object.entries(tables)) {
    namespaces[namespace as KojoSymbolNamespace] = toRecord(table);
  }
  namespaces.MAXBASE = namespaces.BASE;
  // JUEL uses the same Palam.als id/name space as PALAM upstream.
  namespaces.JUEL = namespaces.PALAM;
  namespaces.CONST = await loadGlobalErhConstants(projectRoot);

  // `[[角色名]]` is an upstream numeric chara reference, not display text.
  // Keep only unambiguous name/call-name aliases so a collision remains
  // unsupported instead of silently targeting the wrong character.
  const characterAliases = new Map<string, number>();
  const ambiguousCharacterAliases = new Set<string>();
  const addCharacterAlias = (alias: string, charaNum: number): void => {
    const name = alias.trim();
    if (!name || ambiguousCharacterAliases.has(name)) return;
    const existing = characterAliases.get(name);
    if (existing === undefined || existing === charaNum) {
      characterAliases.set(name, charaNum);
    } else {
      characterAliases.delete(name);
      ambiguousCharacterAliases.add(name);
    }
  };
  const charas = await parseCharaStatsDir(path.join(projectRoot, "CSV"));
  for (const chara of charas.entries) {
    for (const alias of [chara.name, chara.callName]) addCharacterAlias(alias, chara.id);
  }
  for (const [charaNum, alias] of await loadCharacterFunctionAliases(projectRoot)) {
    addCharacterAlias(alias, charaNum);
  }
  for (const [charaNum, alias] of await loadCharacterRenameAliases(projectRoot)) {
    addCharacterAlias(alias, charaNum);
  }
  namespaces.CHARA = toRecord(characterAliases);
  namespaces.DISH_ALIAS = await loadDishRenameAliases(projectRoot);

  const headersDir = path.join(projectRoot, "ERB", "Headers");
  for (const [namespace, fileName] of Object.entries(AUTO_CONST_FILES)) {
    if (!fileName) continue;
    try {
      const aliases = parseAutoConst(await readErbText(path.join(headersDir, fileName)));
      namespaces[namespace as KojoSymbolNamespace] = {
        ...aliases,
        ...(namespaces[namespace as KojoSymbolNamespace] ?? {}),
      };
    } catch {
      // CSV/ALS remains sufficient when an optional generated header is absent.
    }
  }

  const declarations = await loadKojoDeclarations(projectRoot);
  return {
    generatedAt: new Date().toISOString(),
    source: path.relative(path.dirname(defaultOut), projectRoot).replaceAll("\\", "/"),
    namespaces,
    scopedNamespaces: await loadScopedKojoSymbols(projectRoot),
    ...declarations,
  };
}

export async function writeKojoSymbolArtifact(
  artifact: KojoSymbolArtifact,
  outFile = defaultOut,
): Promise<void> {
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, await portableKojoJson(outFile, artifact, 2), "utf-8");
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const artifact = await loadKojoSymbolArtifact(projectRoot);
  await writeKojoSymbolArtifact(artifact);
  console.log(
    `build-kojo-symbols: ${Object.keys(artifact.namespaces).length} namespaces -> ${path.relative(process.cwd(), defaultOut)}`,
  );
}

const invokedAsScript =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedAsScript) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
