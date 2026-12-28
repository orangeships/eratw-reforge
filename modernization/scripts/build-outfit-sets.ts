/**
 * 衣装セット (outfit set) → TypeScript table extractor.
 *
 * Parses `eratw-sub-modding-main/ERB/OBJ/CLASS/衣装セット.ERB` and emits the
 * numbered `@衣装セットNN` objects that `@OKIGAE` (衣服/CLOTHES.ERB:870-880)
 * dispatches on via `CASE 1 TO 套装范围` (`套装范围 = 200`, declared in
 * `ERB/魔改内容/MODDING_VALUE.ERH:40`).
 *
 * RUN: npx tsx modernization/scripts/build-outfit-sets.ts
 * OUTPUT: modernization/runtime/state/outfit-sets.generated.ts (overwritten)
 *
 * Why this exists: `@EX_COSTUME` (CLOTHES.ERB:833-847) resolves a character's
 * `デート衣装` data field to a set id and calls `@OKIGAE`, which then asks
 * `CTRL_CLOTHES_SET` to write the set's pieces into `EQUIP`. Until the set
 * table existed, the date-outfit lifecycle could only record a set id that
 * nothing could expand — a documented no-op.
 *
 * ERB shape (mechanically regular, so a small regex parser suffices):
 *
 *   @衣装セット69(ARG, O_DATA, V_NAME)
 *   SELECTCASE O_DATA
 *   CASE "名前"          → CALLF MAKE_STR(V_NAME, "白无垢")
 *   CASE "cosplay服装"   → CALLF MAKE_INT(V_NAME, 1)
 *   CASE "和服"          → CALLF MAKE_INT(V_NAME, [[和服_白装束]])
 *   CASE "靴"            → CALLF MAKE_INT(V_NAME, [[靴_雪駄]])
 *   ENDSELECT
 *
 * `[[X_Y]]` is a `{类别}_{部件名}` reference; both halves are resolved against
 * the already-generated `clothing-catalog.ts` (same convention as
 * `build-clothing-catalog.ts`, which produced that catalog from
 * `ERB/OBJ/CLASS/CLOTHES/*.ERB`). The `[[…]]` wrapper is not ERB syntax — it
 * is this modpack's macro notation for "expand to the id of this piece".
 *
 * Omitted CASE keys (handled upstream by `CTRL_CLOTHES_SET`, not here):
 *   OVERRIDE_UNDERWEAR_TOP / _BOTTOM, SWIMWEAR — they drive underwear override
 *   and swimwear-selection state, not a piece assignment. They are recorded
 *   in `flags` so the deferral is visible instead of silent.
 *
 * DO NOT EDIT BY HAND — regenerate with the build script.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CLOTHING_CATALOG } from "../runtime/state/clothing-catalog.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..", "..");
const SRC = path.resolve(REPO, "eratw-sub-modding-main/ERB/OBJ/CLASS/衣装セット.ERB");
const OUT_FILE = path.resolve(REPO, "modernization/runtime/state/outfit-sets.generated.ts");

/** `@OKIGAE` slot CASE key → EQUIP_SLOT numeric id.
 *  Values mirror `build-clothing-catalog.ts::SLOT_NAME_TO_ID` (from
 *  `CSV/Equip.csv`: 1=飾品 2=帽子 3=靴 4=襪子 5=下半身内衣１ …). */
const SLOT_NAME_TO_ID: Record<string, number> = {
  飾品: 1, 帽子: 2, 靴: 3, 襪子: 4,
  下半身内衣１: 5, 下半身内衣２: 6,
  上半身内衣１: 7, 上半身内衣２: 8,
  レオタード: 9, ボディースーツ: 10,
  裤子: 11, 下身衣服: 12,
  連衣裙: 13, 和服: 14, 裙子: 15,
  上身衣服２: 16, 上身衣服１: 17,
  外搭: 18,
  其他１: 19, 其他２: 20, 其他３: 21,
  腕部装束: 22,
};

/** CASE keys that are metadata, not equipment slots. */
const FLAG_KEYS = [
  "cosplay服装",
  "基本套装",
  "角色特殊服装集",
  "キャラ特殊衣装セット",
  "睡衣セット",
  "換装属性",
] as const;

/** CASE keys consumed by CTRL_CLOTHES_SET at runtime, not by the date path. */
const CONTROL_KEYS = [
  "OVERRIDE_UNDERWEAR_TOP",
  "OVERRIDE_UNDERWEAR_BOTTOM",
  "SWIMWEAR",
] as const;

/** `名前` is handled by the MAKE_STR pass, not the slot/flag passes. */
const NAME_KEY = "名前";

const NON_SLOT = new Set<string>([...FLAG_KEYS, ...CONTROL_KEYS, NAME_KEY]);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SetData {
  id: number;
  名前: string;
  flags: Record<string, number>;
  /** EQUIP slot id → piece id. */
  pieces: Record<number, number>;
  /** Unresolvable `[[…]]` refs, reported rather than silently dropped. */
  unresolved: string[];
  /** Bare numeric slot values kept verbatim (no `[[…]]` macro upstream). */
  rawIds: string[];
}

// ---------------------------------------------------------------------------
// [[category_piece]] resolution
// ---------------------------------------------------------------------------

/** Resolve `[[类别_部件名]]` to a clothing-catalog piece id.
 *
 *  Category names themselves contain `_` (e.g. `上半身内衣_はだけ不可`), so the
 *  split is "longest catalog category that prefixes the ref", not a naive
 *  `split("_")[0]`. */
function resolvePiece(ref: string): number | undefined {
  for (const [cat, byId] of Object.entries(CLOTHING_CATALOG)) {
    if (!ref.startsWith(`${cat}_`)) continue;
    const pieceName = ref.slice(cat.length + 1);
    for (const [idStr, piece] of Object.entries(byId)) {
      if (piece.名前 === pieceName) return Number(idStr);
    }
    return undefined; // category matched but no such piece in it
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const SET_RE = /@衣装セット(\d+)\s*\(\s*ARG\s*,\s*O_DATA\s*,\s*V_NAME\s*\)[\s\S]*?ENDSELECT/g;
/** `CASE "key"` optionally followed by a comment line, then MAKE_STR/MAKE_INT. */
const CASE_STR_RE =
  /CASE\s+"([^"]+)"\s*\r?\n\s*(?:;[^\r\n]*\r?\n\s*)?CALLF\s+MAKE_STR\s*\(\s*V_NAME\s*,\s*"([^"]*)"\s*\)/g;
const CASE_INT_RE =
  /CASE\s+"([^"]+)"\s*\r?\n\s*(?:;[^\r\n]*\r?\n\s*)?CALLF\s+MAKE_INT\s*\(\s*V_NAME\s*,\s*([^\r\n]+?)\s*\)/g;

function parseSet(id: number, block: string): SetData {
  const data: SetData = { id, 名前: "", flags: {}, pieces: {}, unresolved: [], rawIds: [] };

  CASE_STR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CASE_STR_RE.exec(block)) !== null) {
    if (m[1] === NAME_KEY) data.名前 = m[2]!;
  }

  CASE_INT_RE.lastIndex = 0;
  while ((m = CASE_INT_RE.exec(block)) !== null) {
    const key = m[1]!;
    const raw = m[2]!.trim();
    if (NON_SLOT.has(key)) {
      if (/^-?\d+$/.test(raw)) data.flags[key] = Number(raw);
      continue;
    }
    const slot = SLOT_NAME_TO_ID[key];
    if (slot === undefined) continue; // unknown slot key: reported below
    const ref = /^\[\[(.+)\]\]$/.exec(raw);
    if (ref) {
      const pieceId = resolvePiece(ref[1]!);
      if (pieceId === undefined) {
        data.unresolved.push(`${key} ← [[${ref[1]}]]`);
        continue;
      }
      data.pieces[slot] = pieceId;
      continue;
    }
    // Bare numeric literal: an already-resolved id. `0` means "leave empty";
    // any other value is kept verbatim and reported, because the modpack has
    // one such case (set 93 上半身内衣１ = 13, echoed by `@F衣装セット93`)
    // whose id no catalog piece accepts for that slot.
    if (/^\d+$/.test(raw)) {
      const pieceId = Number(raw);
      if (pieceId > 0) {
        data.pieces[slot] = pieceId;
        data.rawIds.push(`${key}(${SLOT_NAME_TO_ID[key]}) = ${pieceId}`);
      }
    }
  }
  return data;
}

// ---------------------------------------------------------------------------
// Code generation
// ---------------------------------------------------------------------------

const tsStr = (s: string): string => JSON.stringify(s);

function generate(sets: SetData[]): string {
  const totalPieces = sets.reduce((s, x) => s + Object.keys(x.pieces).length, 0);
  const L: string[] = [
    "/**",
    " * 衣装セット (outfit set) table auto-generated from upstream ERB objects.",
    " *",
    ` * ${sets.length} sets, ${totalPieces} piece assignments.`,
    " * Generated by: npx tsx modernization/scripts/build-outfit-sets.ts",
    " * Source: eratw-sub-modding-main/ERB/OBJ/CLASS/衣装セット.ERB",
    " *",
    " * Consumed by `@OKIGAE` (衣服/CLOTHES.ERB:870-880) `CASE 1 TO 套装范围`,",
    " * where `套装范围 = 200` (ERB/魔改内容/MODDING_VALUE.ERH:40). Ids above that",
    " * range are per-character 角色衣装 built from キャラデータ `便装：` fields and",
    " * are NOT modelled here.",
    " *",
    " * `pieces` maps an EQUIP slot id (CSV/Equip.csv row id) to a clothing-catalog",
    " * piece id. `cosplay服装` / `基本套装` / `睡衣セット` … are the set-type flags",
    " * `CTRL_CLOTHES_SET` branches on; they are recorded but not otherwise modelled.",
    " *",
    " * OVERRIDE_UNDERWEAR_TOP / _BOTTOM and SWIMWEAR are intentionally absent: they",
    " * drive underwear-override and swimwear-selection state rather than a piece",
    " * assignment.",
    " *",
    " * Two upstream shapes survive as data, and both are load-bearing:",
    " *   - An empty `名前` is upstream's own \"this id is unused\" marker",
    " *     (UPDATE_MAIN.ERB:587 tests `GETMETH_STR(...) == \"\"`). Set 47 is the",
    " *     only such object and carries no pieces.",
    " *   - One slot value is a bare number rather than a `[[…]]` macro: set 93",
    " *     `上半身内衣１ = 13`, echoed verbatim by `@F衣装セット93`. No catalog",
    " *     piece 13 accepts slot 7, so `clothingName(7, 13)` is `\"\"`. It belongs",
    " *     to a *pajama* set, unreachable from the date flow, and",
    " *     `tests/unit/world/date-outfit.test.ts` pins it as the one allowed",
    " *     exception.",
    " *",
    " * DO NOT EDIT BY HAND — regenerate with the build script.",
    " */",
    "",
    "export interface OutfitSet {",
    "  /** Upstream set name — what `[[…]]` refs in キャラデータ resolve to. */",
    "  readonly 名前: string;",
    "  /** 1 for cosplay sets, 0 otherwise. */",
    "  readonly cosplay服装?: number;",
    "  readonly 基本套装?: number;",
    "  readonly 睡衣セット?: number;",
    "  /** EQUIP slot id → clothing-catalog piece id. */",
    "  readonly pieces: Readonly<Record<number, number>>;",
    "}",
    "",
    "export const OUTFIT_SETS: Readonly<Record<number, OutfitSet>> = {",
  ];

  for (const s of sets) {
    const parts: string[] = [`名前: ${tsStr(s.名前)}`];
    if (s.flags.cosplay服装 !== undefined) parts.push(`cosplay服装: ${s.flags.cosplay服装}`);
    if (s.flags.基本套装 !== undefined) parts.push(`基本套装: ${s.flags.基本套装}`);
    if (s.flags.睡衣セット !== undefined) parts.push(`睡衣セット: ${s.flags.睡衣セット}`);
    const entries = Object.entries(s.pieces)
      .map(([slot, piece]) => `${slot}: ${piece}`)
      .sort((a, b) => Number(a.split(":")[0]) - Number(b.split(":")[0]));
    parts.push(`pieces: { ${entries.join(", ")} }`);
    L.push(`  ${s.id}: { ${parts.join(", ")} },`);
  }

  L.push(
    "};",
    "",
    "/** Display name of a set, or `\"\"` for an unknown id. */",
    "export function outfitSetName(setId: number): string {",
    "  return OUTFIT_SETS[setId]?.名前 ?? \"\";",
    "}",
    "",
    "/**",
    " * Reverse lookup by name — the `[[…]]` → id step of `@EX_COSTUME`",
    " * (`GETMETH_INT(C_ID, \"キャラデータ\", …, @\"%TYPE%衣装\")` then",
    " * `@衣装セット_ID` / `FINDELEMENT`).",
    " */",
    "export function outfitSetIdByName(name: string): number | undefined {",
    "  for (const [idStr, set] of Object.entries(OUTFIT_SETS)) {",
    "    if (set.名前 === name) return Number(idStr);",
    "  }",
    "  return undefined;",
    "}",
    "",
  );
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const src = fs.readFileSync(SRC, "utf-8");
  const sets: SetData[] = [];
  const unknownSlotKeys = new Set<string>();
  let m: RegExpExecArray | null;
  SET_RE.lastIndex = 0;
  while ((m = SET_RE.exec(src)) !== null) {
    sets.push(parseSet(Number(m[1]!), m[0]!));
  }
  sets.sort((a, b) => a.id - b.id);

  // Surface any CASE key we could not classify — a silent drop here would
  // quietly produce an incomplete outfit.
  for (const key of src.match(/CASE\s+"([^"]+)"/g) ?? []) {
    const k = /^CASE\s+"(.+)"$/.exec(key)?.[1] ?? "";
    if (k && !NON_SLOT.has(k) && SLOT_NAME_TO_ID[k] === undefined) unknownSlotKeys.add(k);
  }

  const unresolved = sets.filter((s) => s.unresolved.length > 0);
  const rawIds = sets.flatMap((s) => s.rawIds.map((r) => `set ${s.id} ${r}`));
  const totalPieces = sets.reduce((s, x) => s + Object.keys(x.pieces).length, 0);

  console.log(`sets: ${sets.length}, piece assignments: ${totalPieces}`);
  console.log(`unknown CASE keys: ${[...unknownSlotKeys].join(", ") || "(none)"}`);
  if (unresolved.length > 0) {
    console.log(`\n⚠ ${unresolved.length} set(s) have unresolvable [[refs]]:`);
    for (const s of unresolved) console.log(`  ${s.id}/${s.名前}: ${s.unresolved.join("; ")}`);
  } else {
    console.log("all [[refs]] resolved against CLOTHING_CATALOG");
  }
  if (rawIds.length > 0) {
    console.log(`\nbare numeric slot ids kept verbatim (${rawIds.length}):`);
    for (const r of rawIds) console.log(`  ${r}`);
  }

  const out = generate(sets);
  fs.writeFileSync(OUT_FILE, out, "utf-8");
  console.log(`\nWrote: ${OUT_FILE} (${out.length.toLocaleString()} bytes)`);
  if (unresolved.length > 0 || unknownSlotKeys.size > 0) process.exitCode = 1;
}

main();
