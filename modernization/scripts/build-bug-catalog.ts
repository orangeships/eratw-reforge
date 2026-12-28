/**
 * Extract the insect catalog (catching + battle stats) from upstream MUSHI_DATA.ERB.
 *
 * RUN: pnpm.cmd exec tsx ../modernization/scripts/build-bug-catalog.ts
 * OUTPUT: modernization/runtime/state/bug-catalog.generated.ts
 *
 * Battle stats (MUSHI_TYPE / MUSHI_HP / MUSHI_ATK / MUSHI_SPD / MUSHI_SKL /
 * MUSHI_SIZE) were added for the 斗虫 port. Before that this script only emitted
 * the non-battle fields, so the 483 ムシバトル engine had no stats to read.
 *
 * PARSER FIX (2026-10-12): the old regex was `^\s*KEY\s*=\s*(.+?)\s*$` with the
 * `m` flag. `(.+?)` cannot match a newline, so for an *empty* upstream
 * assignment (`MUSHI_TRIBE =` with no value) the lazy group backtracked and
 * consumed the following line instead. 16 upstream CASE blocks leave MUSHI_TRIBE
 * empty, and 14 of them silently landed in the generated catalog with
 * `tribe: "MUSHI_TYPE = 緑"`-style garbage — which breaks tribe-gated skills
 * (水棲特効 / 飛行特効 / 軟体特効). `capture()` now matches only within one line
 * and strips `;trailing` ERB comments.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const source = path.join(repo, "eratw-sub-modding-main", "ERB", "コマンド関連", "COMF", "日常系", "MUSHI_DATA.ERB");
const itemsSource = path.join(repo, "eratw-sub-modding-main", "CSV", "Item.csv");
const output = path.join(repo, "modernization", "runtime", "state", "bug-catalog.generated.ts");

interface RawBug {
  num: number;
  name: string;
  rarity: number;
  tribe: string;
  /** 属性（色）. Upstream may stack several, e.g. `緑黒`. */
  type: string;
  field: string;
  area: string;
  conditions: string[];
  favorites: string;
  /** Base combat stats; `MUSHI_PALAM` derives max HP/ATK/SPD from these. */
  hp: number;
  atk: number;
  spd: number;
  size: number;
  /** Special abilities, e.g. `[睡眠粉][強攻撃]`. */
  skl: string;
  description?: string;
}

interface RawBait {
  itemId: number;
  name: string;
  types: string;
  quality: number;
}

/**
 * Read `KEY = value` strictly within a single line.
 *
 * `.*` never matches a newline, so an empty upstream assignment yields `""`
 * instead of bleeding into the following line. Any `; trailing` ERB comment is
 * stripped (`MUSHI_SIZE = 3900 ;custom code, added size` -> `3900`).
 */
function capture(block: string, name: string): string | undefined {
  const match = block.match(new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*(.*)$`, "m"));
  if (!match) return undefined;
  return (match[1] ?? "").split(";")[0]!.trim();
}

function quoted(source: string, name: string): string | undefined {
  return source.match(new RegExp(`${name}\\(\\"([^\\"]*)\\"\\)`))?.[1];
}

function build(): RawBug[] {
  const text = fs.readFileSync(source, "utf8");
  const dataEnd = text.indexOf("@ムシ出現条件");
  const data = dataEnd >= 0 ? text.slice(0, dataEnd) : text;
  const blocks = [...data.matchAll(/^\s*CASE\s+(\d+)\s*$([\s\S]*?)(?=^\s*CASE\s+\d+\s*$|(?![\s\S]))/gm)];
  const bugs: RawBug[] = [];
  for (const match of blocks) {
    const num = Number(match[1]);
    if (!Number.isFinite(num) || num <= 0 || num >= 999) continue;
    const block = match[2] ?? "";
    const name = capture(block, "MUSHI_NAME");
    // CASE 12 supplies every battle stat but never writes MUSHI_RARE.
    // Chara_data_118's guaranteed ace uses a fresh scratch value, not the
    // previous species' rarity. Do not infer a rarity for ordinary captures.
    const rawRarity = capture(block, "MUSHI_RARE");
    const aceOnly = num === 12 && rawRarity === undefined;
    const rarity = aceOnly ? 0 : Number(rawRarity);
    const tribe = capture(block, "MUSHI_TRIBE");
    const type = capture(block, "MUSHI_TYPE") ?? "";
    const field = quoted(block, "FIELD_SETBIT");
    const area = quoted(block, "AREA_SETBIT");
    const hp = Number(capture(block, "MUSHI_HP"));
    const atk = Number(capture(block, "MUSHI_ATK"));
    const spd = Number(capture(block, "MUSHI_SPD"));
    // Empty AREA_SETBIT is an upstream battle-only/non-spawn placeholder,
    // not a species that @DRAW_MUSHI can draw through ordinary capture.
    // An empty MUSHI_TRIBE is legitimate (16 upstream species are tribe-less)
    // and means "no tribe tag" — tribe-gated skills simply never proc on it.
    if (!name || !Number.isFinite(rarity) || tribe === undefined || field === undefined || area === undefined) continue;
    // The 斗虫 engine needs real numbers; a table variant without them is not a
    // battle-capable species and is skipped rather than fought with zero HP.
    if (!(hp > 0) || !(atk > 0) || !(spd > 0)) continue;
    const getable = capture(block, "GETABLE") ?? "";
    const conditions = [...getable.matchAll(/ムシ出現条件\("([^"]+)"\)/g)].map((condition) => condition[1]!);
    const description = block.match(/^[ \t]*解説文:1[ \t]*=[ \t]*(.*)$/m)?.[1]?.trim();
    bugs.push({
      num,
      name,
      rarity,
      tribe,
      type,
      field,
      area: aceOnly ? "" : area,
      conditions,
      favorites: capture(block, "FAVOS") ?? "",
      hp,
      atk,
      spd,
      size: Number(capture(block, "MUSHI_SIZE")) || 0,
      skl: capture(block, "MUSHI_SKL") ?? "",
      description,
    });
  }
  return bugs.sort((a, b) => a.num - b.num);
}

// Keep opponents' signature insects addressable for battle without
// putting them in catching, trap, collection or generic NPC draw pools.
const allBugs = build();
const bugs = allBugs.filter(bug => bug.area !== "");
const battleOnly = allBugs.filter(bug => bug.area === "");
function buildBaits(): RawBait[] {
  const itemIdByName = new Map<string, number>();
  for (const line of fs.readFileSync(itemsSource, "utf8").split(/\r?\n/)) {
    const [rawId, name] = line.split(",");
    const itemId = Number(rawId);
    if (Number.isFinite(itemId) && name) itemIdByName.set(name, itemId);
  }
  const text = fs.readFileSync(source, "utf8");
  const baitBody = text.slice(text.indexOf("@MUSHI_ESA_DATA"));
  const matches = [...baitBody.matchAll(/^CASE\s+"([^"]+)"[\s\S]*?RESULTS:10\s*=\s*(.+?)\s*\r?\n\s*RESULT\s*=\s*(\d+)/gm)];
  const baits: RawBait[] = [];
  for (const match of matches) {
    const name = match[1]!;
    const itemId = itemIdByName.get(name);
    if (itemId === undefined) continue;
    baits.push({ itemId, name, types: match[2]!.trim(), quality: Number(match[3]) });
  }
  return baits.sort((a, b) => a.itemId - b.itemId);
}
const baits = buildBaits();
const lines = [
  "/** Auto-generated from upstream MUSHI_DATA.ERB. Do not edit by hand. */",
  "export interface RawBugDefinition {",
  "  num: number; name: string; rarity: number; tribe: string; type: string; field: string; area: string; conditions: readonly string[]; favorites: string; hp: number; atk: number; spd: number; size: number; skl: string; description?: string;",
  "}",
  "",
  "export const RAW_BUG_CATALOG: readonly RawBugDefinition[] = [",
  ...bugs.map((bug) => `  ${JSON.stringify(bug)},`),
  "];",
  "",
  "export const RAW_BATTLE_ONLY_BUGS: readonly RawBugDefinition[] = [",
  ...battleOnly.map((bug) => `  ${JSON.stringify(bug)},`),
  "];",
  "",
  "export interface RawBugBait { itemId: number; name: string; types: string; quality: number; }",
  "export const RAW_BUG_BAITS: readonly RawBugBait[] = [",
  ...baits.map((bait) => `  ${JSON.stringify(bait)},`),
  "];",
  "",
];
fs.writeFileSync(output, lines.join("\n"), "utf8");
console.log(`Wrote ${bugs.length} insects and ${battleOnly.length} battle-only definitions to ${path.relative(repo, output)}`);
