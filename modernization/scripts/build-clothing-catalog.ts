/**
 * P3 — ERB clothing catalog → TypeScript catalog extractor.
 *
 * Parses the 19 CLOTHES object files in the upstream ERB tree and emits a
 * TypeScript `ClothingCatalog` object with all 450 pieces. The ERB format
 * is mechanically regular — each piece is a @-function with CASE blocks
 * for attributes — so a ~100-line regex parser handles it.
 *
 * RUN: npx tsx modernization/scripts/build-clothing-catalog.ts
 * OUTPUT: modernization/runtime/state/clothing-catalog.ts (overwritten)
 *
 * What it extracts:
 *   名前 (name)       — always, as string
 *   装備部位 (slot)   — always, as slot name string without 「」
 *   描写 (descriptor) — optional, underwear pieces
 *   半透明(前/後)     — optional, underwear translucency (int 0/1)
 *   布料厚度          — optional, bra thickness (int 1-3)
 *
 * What it does NOT extract (runtime game logic — stays in ERB):
 *   能穿, 関連内衣, 收藏表示可能, つける — these contain TALENT/RAND/CFLAG
 *   conditionals and macro-expansion cross-references. They'll be handled
 *   as TypeScript functions in a follow-up slice.
 *
 * Category name derivation:
 *   The per-file `@<类别>_ID` function gives the canonical category string.
 *   Fallback: derive from filename (CLOTHES_頭装備.ERB → "頭装備").
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..", "..");

// ---------------------------------------------------------------------------
// Slot name → numeric id mapping (see settlement-ids.ts EQUIP_SLOT)
// ---------------------------------------------------------------------------

/** Map upstream slot string (no 「」) to EQUIP_SLOT numeric value.
 *  Values are from Equip.csv: 1=飾品 2=帽子 3=靴 4=襪子 5=下半身内衣１ ...
 *  Keep the slot aliases in sync with EQUIP_SLOT in settlement-ids.ts. */
const SLOT_NAME_TO_ID: Record<string, number> = {
  飾品: 1, 帽子: 2, 靴: 3, 襪子: 4,
  下半身内衣１: 5, 下半身内衣２: 6,
  上半身内衣１: 7, 上半身内衣２: 8,
  レオタード: 9, ボディースーツ: 10,
  裤子: 11, 下身衣服: 12,
  連衣裙: 13, 和服: 14, 裙子: 15,
  上身衣服２: 16, 上身衣服１: 17,
  外搭: 18,
  // Fullwidth digits (used in ERB CASES) + halfwidth fallback
  "其他１": 19, "其他２": 20, "其他３": 21,
  其他1: 19, 其他2: 20, 其他3: 21,
  腕部装束: 22,
};
const CLOTHES_DIR = path.resolve(
  REPO,
  "eratw-sub-modding-main/ERB/OBJ/CLASS/CLOTHES",
);
const OUT_FILE = path.resolve(
  REPO,
  "modernization/runtime/state/clothing-catalog.ts",
);

/**
 * Categories whose pieces do NOT declare `装備部位` upstream, because the slot
 * is implied by the category name itself. `parsePiece` falls back to these
 * when the `装備部位` CASE is absent.
 *
 * `下半身内衣_ずらし可能` is the only such category today. It is the
 * "shiftable" lower-underwear set and its pieces are read back out of
 * `EQUIP:下半身下着２` — see `@CAN_收藏表示` (CHECK_CLO.ERB:44):
 *   `GETMETH_INT(ARG, "下半身内衣_ずらし可能", EQUIP:ARG:下半身下着２, ...)`
 * i.e. category == slot 6 (`下半身内衣２`). Its sibling
 * `下半身内衣_ずらし不可` declares `装備部位: [5]` explicitly and is unaffected.
 *
 * Before this fallback existed the whole 34-piece file was silently dropped
 * (19 CLOTHES files in, 18 categories out), which left `clothingName(6, …)`
 * permanently "" and made six upstream `衣装セット` refs unresolvable.
 */
const CATEGORY_SLOT_FALLBACK: Record<string, number[]> = {
  下半身内衣_ずらし可能: [6],
};

// ---------------------------------------------------------------------------
// Types for extracted data
// ---------------------------------------------------------------------------

interface PieceData {
  id: number;
  名前: string;
  装備部位?: string; // slot name without 「」
  描写?: string;
  半透明前?: number;
  半透明後?: number;
  布料厚度?: number;
}

interface CategoryData {
  name: string;      // canonical category name (e.g. "頭装備")
  pieces: PieceData[];
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Extract the canonical category name from a file's `@<name>_ID` function.
 *  Skips `@EXIST_<name>_ID` (the existence-check wrapper). */
function extractCategoryName(src: string): string | null {
  const m = src.match(/@(?!EXIST_)([^(]+?)_ID\s*\(/);
  if (!m) return null;
  return m[1]!;
}

/** Extract category name from filename as fallback. */
function categoryFromFilename(fileName: string): string {
  // CLOTHES_頭装備.ERB → "頭装備"
  // CLOTHES_下半身下着_ずらし可能.ERB → "下半身下着_ずらし可能"
  return fileName.replace(/^CLOTHES_/, "").replace(/\.ERB$/i, "");
}

/** Parse a single piece's CASE blocks. Returns null if the block has no 名前.
 *  `catName` is only used for the `装備部位` fallback (see
 *  `CATEGORY_SLOT_FALLBACK`). */
function parsePiece(src: string, pieceId: number, catName: string): PieceData | null {
  const data: PieceData = { id: pieceId, 名前: "" };

  // Extract string-valued cases: CASE "key" → CALLF MAKE_STR(V_NAME, "value")
  const strRe = /CASE\s+"([^"]+)"\s*\n\s*(?:;(?:[^\n]*)\n\s*)?CALLF\s+MAKE_STR\s*\(\s*V_NAME\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = strRe.exec(src)) !== null) {
    const key = m[1]!;
    const value = m[2]!;
    switch (key) {
      case "名前":
        data.名前 = value;
        break;
      case "装備部位":
        // Preserve brackets: catch-all garments may declare several valid
        // positions, e.g. 「其他１」「其他２」「其他３」.
        data.装備部位 = value;
        break;
      case "描写":
        data.描写 = value;
        break;
    }
  }

  // Extract int-valued cases: CASE "key" → CALLF MAKE_INT(V_NAME, number)
  const intRe = /CASE\s+"([^"]+)"\s*\n\s*(?:;(?:[^\n]*)\n\s*)?CALLF\s+MAKE_INT\s*\(\s*V_NAME\s*,\s*(-?\d+)\s*\)/g;
  while ((m = intRe.exec(src)) !== null) {
    const key = m[1]!;
    const value = Number(m[2]!);
    switch (key) {
      case "半透明(前)":
      case "半透明前":
        data.半透明前 = value;
        break;
      case "半透明(後)":
      case "半透明後":
        data.半透明後 = value;
        break;
      case "布料厚度":
        data.布料厚度 = value;
        break;
    }
  }

  if (!data.名前) return null;
  // Slot-implied categories omit `装備部位` upstream; recover it from the name.
  if (!data.装備部位) {
    const fallback = CATEGORY_SLOT_FALLBACK[catName];
    if (fallback) {
      data.装備部位 = fallback.map((id) => `「${slotNameForId(id)}」`).join("");
    }
  }
  return data;
}

/** Reverse of SLOT_NAME_TO_ID, used only to spell a `装備部位` fallback. */
function slotNameForId(id: number): string {
  for (const [name, value] of Object.entries(SLOT_NAME_TO_ID)) {
    if (value === id) return name;
  }
  return String(id);
}

/** Parse all pieces from a source string, keyed by piece id. */
function parseAllPieces(src: string, catName: string): PieceData[] {
  const pieces: PieceData[] = [];
  // Match each piece function: @<category><id>(ARG, O_DATA, V_NAME) ... ENDSELECT
  // Category names may include CJK/underscore characters.
  const pieceRe = /@([^(]+?)(\d+)\s*\(\s*ARG\s*,\s*O_DATA\s*,\s*V_NAME\s*\)[\s\S]*?ENDSELECT/g;
  let m: RegExpExecArray | null;
  while ((m = pieceRe.exec(src)) !== null) {
    const pieceId = Number(m[2]!);
    const block = m[0]!;
    const piece = parsePiece(block, pieceId, catName);
    if (piece && piece.装備部位) {
      pieces.push(piece);
    }
  }
  return pieces;
}

// ---------------------------------------------------------------------------
// Code generation
// ---------------------------------------------------------------------------

/** Escape a string for safe inclusion in a TypeScript string literal. */
function tsStr(s: string): string {
  return JSON.stringify(s);
}

/** Map upstream slot notation to EQUIP slots.  Other garments can be worn in
 * any of `其他１`/`其他２`/`其他３`; retaining all positions is essential when a
 * character's default outfit uses a non-first slot. */
function slotIds(slotName: string): number[] {
  const names = [...slotName.matchAll(/「([^」]+)」/g)].map((match) => match[1]!);
  const candidates = names.length > 0 ? names : [slotName];
  return [...new Set(candidates.map((name) => SLOT_NAME_TO_ID[name] ?? 0).filter((id) => id > 0))];
}

/** Generate the TypeScript catalog file. */
function generate(categories: CategoryData[]): string {
  const lines: string[] = [
    `/**`,
    ` * P3 — Full clothing catalog auto-generated from upstream ERB objects.`,
    ` *`,
    ` * ${categories.length} categories, ${categories.reduce((s, c) => s + c.pieces.length, 0)} pieces total.`,
    ` * Generated by: npx tsx modernization/scripts/build-clothing-catalog.ts`,
    ` * Source: eratw-sub-modding-main/ERB/OBJ/CLASS/CLOTHES/*.ERB`,
    ` *`,
    ` * Each piece carries its upstream name + equip slot (+ optional underwear`,
    ` * metadata: descriptor, translucency, fabric thickness). Conditional`,
    ` * fields (能穿, 関連内衣, 收藏) are handled by runtime functions in`,
    ` * clothing-check.ts — they are NOT duplicated here.`,
    ` *`,
    ` * DO NOT EDIT BY HAND — regenerate with the build script.`,
    ` */`,
    ``,
    `import { EQUIP_SLOT } from "./settlement-ids.js";`,
    ``,
    `/** A slot id — the CSV/Equip.csv row id (= value of EQUIP_SLOT[name]). */`,
    `export type EquipPart = (typeof EQUIP_SLOT)[keyof typeof EQUIP_SLOT];`,
    ``,
    `export interface ClothingPiece {`,
    `  readonly 名前: string;`,
    `  /** EQUIP slot ids accepted by this piece (Equip.csv rows). */`,
    `  readonly 装備部位: readonly number[];`,
    `  /** Underwear descriptor adjective (optional). */`,
    `  readonly 描写?: string;`,
    `  /** Front translucency flag (0/1, underwear pieces). */`,
    `  readonly 半透明前?: number;`,
    `  /** Back translucency flag (0/1, underwear pieces). */`,
    `  readonly 半透明後?: number;`,
    `  /** Fabric thickness 1-3 (bra pieces). */`,
    `  readonly 布料厚度?: number;`,
    `}`,
    ``,
    `export type ClothingCatalog = Readonly<Record<string, Readonly<Record<number, ClothingPiece>>>>;`,
    ``,
    `export const CLOTHING_CATALOG: ClothingCatalog = {`,
  ];

  for (const cat of categories) {
    lines.push(`  ${tsStr(cat.name)}: {`);
    for (const p of cat.pieces) {
      const fields: string[] = [];
      fields.push(`名前: ${tsStr(p.名前)}`);
      const slots = slotIds(p.装備部位!);
      if (slots.length > 0) {
        fields.push(`装備部位: [${slots.join(", ")}]`);
      } else {
        // Skip pieces whose slot name doesn't map to a known EQUIP_SLOT id
        continue;
      }
      if (p.描写) fields.push(`描写: ${tsStr(p.描写)}`);
      if (p.半透明前 !== undefined) fields.push(`半透明前: ${p.半透明前}`);
      if (p.半透明後 !== undefined) fields.push(`半透明後: ${p.半透明後}`);
      if (p.布料厚度 !== undefined) fields.push(`布料厚度: ${p.布料厚度}`);
      lines.push(`    ${p.id}: { ${fields.join(", ")} },`);
    }
    lines.push(`  },`);
  }

  lines.push(`};`);
  lines.push(``);
  lines.push(`// ---------------------------------------------------------------------------`);
  lines.push(`// Lookup helpers`);
  lines.push(`// ---------------------------------------------------------------------------`);
  lines.push(``);
  lines.push(`/**`);
  lines.push(` * Look up a piece's display name by slot id + piece id.`);
  lines.push(` * Linear search through all categories.`);
  lines.push(` */`);
  lines.push(`export function clothingName(part: EquipPart, pieceId: number): string {`);
  lines.push(`  if (pieceId === 0) return "";`);
  lines.push(`  for (const [, byId] of Object.entries(CLOTHING_CATALOG)) {`);
  lines.push(`    const piece = byId[pieceId];`);
  lines.push(`    if (piece && piece.装備部位.includes(part)) return piece.名前;`);
  lines.push(`  }`);
  lines.push(`  return "";`);
  lines.push(`}`);
  lines.push(``);
  lines.push(`/**`);
  lines.push(` * Reverse-lookup: find a piece's id by slot id + display name.`);
  lines.push(` */`);
  lines.push(`export function clothingIdByName(`);
  lines.push(`  part: EquipPart,`);
  lines.push(`  pieceName: string,`);
  lines.push(`): number | undefined {`);
  lines.push(`  for (const [, byId] of Object.entries(CLOTHING_CATALOG)) {`);
  lines.push(`    for (const [idStr, piece] of Object.entries(byId)) {`);
  lines.push(`      if (piece.装備部位.includes(part) && piece.名前 === pieceName) return Number(idStr);`);
  lines.push(`    }`);
  lines.push(`  }`);
  lines.push(`  return undefined;`);
  lines.push(`}`);
  lines.push(``);
  lines.push(`/**`);
  lines.push(` * (P3) Look up a piece by category name (ERB descriptor).`);
  lines.push(` */`);
  lines.push(`export function clothingPieceByCategory(`);
  lines.push(`  category: string,`);
  lines.push(`  pieceId: number,`);
  lines.push(`): ClothingPiece | undefined {`);
  lines.push(`  return CLOTHING_CATALOG[category]?.[pieceId];`);
  lines.push(`}`);

  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const files = fs
    .readdirSync(CLOTHES_DIR)
    .filter((f) => f.endsWith(".ERB") && !f.includes("ERH"))
    .sort();

  const categories: CategoryData[] = [];

  for (const file of files) {
    const src = fs.readFileSync(path.join(CLOTHES_DIR, file), "utf-8");
    const catName = extractCategoryName(src) ?? categoryFromFilename(file);
    const pieces = parseAllPieces(src, catName);
    if (pieces.length > 0) {
      categories.push({ name: catName, pieces });
      console.log(`  ${file}: ${pieces.length} pieces → category "${catName}"`);
    }
  }

  const totalPieces = categories.reduce((s, c) => s + c.pieces.length, 0);
  console.log(`\nTotal: ${categories.length} categories, ${totalPieces} pieces`);

  const out = generate(categories);
  fs.writeFileSync(OUT_FILE, out, "utf-8");
  console.log(`Wrote: ${OUT_FILE} (${out.length.toLocaleString()} bytes)`);
}

main();
