#!/usr/bin/env tsx
/**
 * Backfill `有效输出行` (effective output line count) for every kojo variant in
 * the selection catalogs, using a single modern-computed metric.
 *
 * Background: the upstream dispatch funcs (`@M_KOJO_K{n}_{i}`) carry an
 * author-written `RESULTS:2` narrative description. Only ~63 of 211 variants
 * include a handwritten `（有效输出行：N）` number, and those numbers were
 * estimated by hand (they diverge from any reproducible count by up to 2.4k
 * lines). The player-facing KojoSelect detail panel shows that description, so
 * variants without a handwritten number render a fallback counts line instead.
 *
 * This script recomputes the number uniformly: the total number of PRINTFORM
 * series text lines (PRINTFORMW/L + narration PRINTFORMDW/DL, blank text
 * excluded) across every dialogue tree the modern runtime actually bakes for
 * that variant (command / SCOM / event-arm / sp-event / encounter / mark /
 * counter / palam). It then rewrites the variant's description:
 *
 *   - if the description already contains `（有效输出行：N）` → replace N.
 *   - otherwise → append a new line `有效输出行：N`.
 *
 * Both catalogs (out/ and web/app/game/ mirror) are updated to stay in sync.
 * The metric is computed from `out/kojo.bundle.json` (the baked tree product);
 * variants present in the catalog but not in the bundle (catalog covers the
 * full upstream registry, 155 charas, vs the bundle's instantiated 123) keep
 * their description with the handwritten number, or get `有效输出行：未知` if none.
 *
 * Usage: npx tsx modernization/scripts/backfill-effective-output-lines.ts
 */

import * as fs from "node:fs";
import * as path from "node:path";

interface KojoNode {
  type: string;
  children?: KojoNode[];
  arms?: { predicate: unknown; body: KojoNode }[];
  lines?: { form: string; text: string; line: number }[];
  cases?: { values?: number[]; body: KojoNode; raw?: string }[];
}

interface FuncLocation {
  filePath: string;
  funcName: string;
  lineStart: number;
  lineEnd: number;
  comType: string;
}

const KOJO_SUBDIR = ["ERB", "口上・メッセージ関連"];

const PRINT_FORMS = new Set(["PRINTFORMW", "PRINTFORML", "PRINTFORMDW", "PRINTFORMDL", "PRINTFORMD"]);

function countEffectiveLines(root: KojoNode | undefined | null): number {
  let n = 0;
  function walk(node: KojoNode | undefined | null): void {
    if (!node || typeof node !== "object") return;
    if (node.lines) {
      for (const line of node.lines) {
        if (!line) continue;
        if (!PRINT_FORMS.has(line.form)) continue;
        if (!(line.text ?? "").trim()) continue;
        n++;
      }
    }
    if (node.children) for (const c of node.children) walk(c);
    if (node.arms) for (const a of node.arms) if (a) walk(a.body);
    if (node.cases) for (const c of node.cases) if (c) walk(c.body);
  }
  walk(root);
  return n;
}

function countVariantLines(variant: Record<string, unknown>): number {
  let total = 0;
  const treeFields = [
    "byCommand",
    "byScom",
    "byEventArm",
    "bySpEvent",
    "byEncounter",
    "byMark",
    "byCounter",
    "byPalam",
  ] as const;
  for (const field of treeFields) {
    const value = variant[field];
    if (!value) continue;
    if (typeof value !== "object") continue;
    if (Array.isArray(value)) {
      for (const item of value) total += countEffectiveLines(item as KojoNode | null);
      continue;
    }
    // byCommand etc. are Record<number, tree>; byEncounter/byMark may be a single tree.
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 0) continue;
    // Heuristic: if the value looks like a KojoNode (has children/arms/lines/cases),
    // treat it as one tree, else treat as a map of trees.
    const looksLikeNode = "type" in obj || "children" in obj || "arms" in obj || "lines" in obj || "cases" in obj;
    if (looksLikeNode) {
      total += countEffectiveLines(obj as unknown as KojoNode);
    } else {
      for (const k of keys) total += countEffectiveLines(obj[k] as KojoNode | null);
    }
  }
  return total;
}

/**
 * Fallback for catalog variants the baked bundle does not contain (they exist
 * in the upstream index but their character isn't instantiated in the modern
 * runtime). Count PRINTFORM-series lines directly from the source ERB slices
 * located by the index, so these variants still get a real number instead of
 * "未知".
 */
function countFromErbSource(
  projectRoot: string,
  indexVariant: { commands?: Record<string, FuncLocation>; events?: Record<string, FuncLocation>; spEvents?: Record<string, FuncLocation>; encounter?: FuncLocation; counters?: Record<string, FuncLocation>; mark?: FuncLocation },
): number {
  const cache = new Map<string, string[]>();
  function readSlice(loc: FuncLocation): string[] {
    const full = path.join(projectRoot, ...KOJO_SUBDIR, ...loc.filePath.split(/[\\/]/));
    if (!cache.has(full)) {
      try {
        const raw = fs.readFileSync(full, "utf-8").replace(/^﻿/, "");
        cache.set(full, raw.split(/\r?\n/));
      } catch {
        cache.set(full, []);
      }
    }
    const lines = cache.get(full) ?? [];
    const start = Math.max(0, (loc.lineStart ?? 1) - 1);
    const end = Math.min(lines.length, loc.lineEnd ?? lines.length);
    return lines.slice(start, end);
  }
  const PRINT_RE = /^\s*(PRINTFORMW|PRINTFORML|PRINTFORMDW|PRINTFORMDL|PRINTFORMD)\b/;
  let total = 0;
  const groups = [indexVariant.commands, indexVariant.events, indexVariant.spEvents, indexVariant.counters] as const;
  for (const group of groups) {
    if (!group) continue;
    for (const loc of Object.values(group)) {
      for (const line of readSlice(loc)) {
        if (PRINT_RE.test(line)) total++;
      }
    }
  }
  for (const single of [indexVariant.encounter, indexVariant.mark]) {
    if (!single) continue;
    for (const line of readSlice(single)) {
      if (PRINT_RE.test(line)) total++;
    }
  }
  return total;
}

function rewriteDescription(original: string, lines: number): string {
  const trimmed = original.trim();
  const valueStr = lines > 0 ? String(lines) : "未知";
  // Replace an existing handwritten number OR an 未知 placeholder.
  if (/(有效输出行[:：]\s*)(\d+|未知)/.test(trimmed)) {
    return trimmed.replace(/(有效输出行[:：]\s*)(\d+|未知)/, `$1${valueStr}`);
  }
  // Append if missing entirely.
  if (/有效输出行/.test(trimmed)) return trimmed;
  if (!trimmed) return `有效输出行：${valueStr}`;
  return `${trimmed}\n有效输出行：${valueStr}`;
}

interface CatalogVariant {
  description: string;
}
interface CatalogChara {
  variants?: Record<string, CatalogVariant>;
}

function main() {
  const root = path.resolve("modernization");
  const bundlePath = path.join(root, "out", "kojo.bundle.json");
  const catalogOut = path.join(root, "out", "kojo.catalog.bundle.json");
  const catalogMirror = path.resolve("web/app/game/kojo.catalog.bundle.json");
  const indexPath = path.join(root, "out", "kojo-index.json");

  if (!fs.existsSync(bundlePath) || !fs.existsSync(catalogOut)) {
    console.error("Need out/kojo.bundle.json + out/kojo.catalog.bundle.json");
    process.exit(1);
  }
  const projectRoot = path.resolve("eratw-sub-modding-main");

  console.log("Reading out/kojo.bundle.json...");
  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf-8")) as {
    byChara: Record<string, { variants?: Record<string, Record<string, unknown>> }>;
  };
  const index = fs.existsSync(indexPath)
    ? (JSON.parse(fs.readFileSync(indexPath, "utf-8")) as {
        variants?: Record<string, Array<Record<string, unknown>>>;
      })
    : null;

  // Precompute per-chara per-variant effective line counts from the bundle trees.
  const counts = new Map<string, Map<string, number>>();
  for (const [charaId, chara] of Object.entries(bundle.byChara)) {
    const perVariant = new Map<string, number>();
    for (const [variantId, variant] of Object.entries(chara.variants ?? {})) {
      perVariant.set(variantId, countVariantLines(variant));
    }
    counts.set(charaId, perVariant);
  }

  // Also index-side variant maps (variantCode → variant) for the ERB-source fallback.
  const indexByCode = new Map<string, Map<string, { commands?: Record<string, FuncLocation>; events?: Record<string, FuncLocation>; spEvents?: Record<string, FuncLocation>; encounter?: FuncLocation; counters?: Record<string, FuncLocation>; mark?: FuncLocation }>>();
  if (index?.variants) {
    for (const [charaId, variants] of Object.entries(index.variants)) {
      const byCode = new Map<string, { commands?: Record<string, FuncLocation>; events?: Record<string, FuncLocation>; spEvents?: Record<string, FuncLocation>; encounter?: FuncLocation; counters?: Record<string, FuncLocation>; mark?: FuncLocation }>();
      for (const v of variants) {
        const code = String((v.variantCode as string) ?? "");
        const key = code === "" ? "0" : code;
        byCode.set(key, v as { commands?: Record<string, FuncLocation>; events?: Record<string, FuncLocation>; spEvents?: Record<string, FuncLocation>; encounter?: FuncLocation; counters?: Record<string, FuncLocation>; mark?: FuncLocation });
      }
      indexByCode.set(charaId, byCode);
    }
  }

  for (const [label, catalogPath] of [
    ["out", catalogOut],
    ["web mirror", catalogMirror],
  ] as const) {
    console.log(`\nUpdating ${label} catalog: ${catalogPath}`);
    const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf-8")) as {
      byChara: Record<string, CatalogChara>;
    };
    let updated = 0;
    let recomputed = 0;
    let noTree = 0;
    for (const [charaId, chara] of Object.entries(catalog.byChara)) {
      for (const [variantId, variant] of Object.entries(chara.variants ?? {})) {
        const perVariant = counts.get(charaId);
        const n = perVariant?.get(variantId);
        if (n !== undefined && n > 0) {
          const before = variant.description;
          variant.description = rewriteDescription(variant.description, n);
          if (variant.description !== before) {
            updated++;
            if (/（有效输出行[:：]\s*\d+）/.test(before)) recomputed++;
          }
        } else {
          // Bundle has no tree for this catalog variant. Try to count from the
          // upstream ERB source via the index (real characters whose personal
          // kojo isn't instantiated yet). Only mark 未知 when the source is
          // genuinely absent.
          const markedUnknown = /有效输出行[:：]\s*未知/.test(variant.description);
          if (markedUnknown || !/有效输出行/.test(variant.description)) {
            let real = 0;
            const idxByCode = indexByCode.get(charaId);
            const idxVariant = idxByCode?.get(variantId);
            if (idxVariant) {
              real = countFromErbSource(projectRoot, idxVariant);
            }
            if (real > 0) {
              const before = variant.description;
              variant.description = rewriteDescription(variant.description, real);
              if (variant.description !== before) {
                updated++;
                if (/（有效输出行[:：]\s*\d+）/.test(before)) recomputed++;
              }
            } else if (markedUnknown || !/有效输出行/.test(variant.description)) {
              variant.description = rewriteDescription(variant.description, 0);
              noTree++;
            }
          }
        }
      }
    }
    fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n", "utf-8");
    console.log(`  → ${updated} variants updated (${recomputed} recomputed from handwritten, ${noTree} marked 未知)`);
  }

  console.log("\nDone.");
}

main();
