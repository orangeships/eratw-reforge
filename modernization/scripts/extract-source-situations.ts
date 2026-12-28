#!/usr/bin/env tsx
/**
 * Extract dialogue situations for characters that exist in kojo-index.json
 * (full upstream registry with ERB FuncLocations) but are NOT instantiated in
 * the modern runtime bundle (kojo.bundle.json) — so the bundle-based extractor
 * (extract-all-dialogue-situations.ts) never produced their files.
 *
 * For each target character variant, walk the index FuncLocations (commands /
 * events / spEvents / encounter / counters / mark) and read the exact ERB
 * source slice each func points at, collecting PRINTFORM-series text lines.
 * Output uses the SAME `{_meta, situations[]}` shape as the bundle extractor:
 *   - trigger: "COM_300" / "EVENT_1" / "SP_EVENT_3" / "ENCOUNTER" / "COUNTER_*" / "MARK_*"
 *   - spoken:   PRINTFORMW / PRINTFORML text
 *   - narration: PRINTFORMDW / PRINTFORMDL text
 *   - predicateKeys: "未知" for source extraction (raw ERB predicates aren't
 *     parsed to a tree here; the text pool is what matters for briefs)
 *
 * Usage:
 *   npx tsx modernization/scripts/extract-source-situations.ts \
 *     [--chara 47,77,103]   (default: the 11 single-version chars)
 */

import * as fs from "node:fs";
import * as path from "node:path";

interface FuncLocation {
  filePath: string;
  funcName: string;
  lineStart: number;
  lineEnd: number;
  comType: string;
}

interface IndexVariant {
  variantCode?: string;
  label?: string;
  variantLabel?: string;
  commands?: Record<string, FuncLocation>;
  catchAll?: Record<string, FuncLocation>;
  events?: Record<string, FuncLocation>;
  spEvents?: Record<string, FuncLocation>;
  encounter?: FuncLocation;
  mark?: FuncLocation;
  counters?: Record<string, FuncLocation>;
  palams?: Record<string, FuncLocation>;
}

interface DialogueSituation {
  trigger: string;
  triggerKind: string;
  condition: string;
  spoken: string[];
  narration: string[];
  predicateKeys: string[];
}

const PROJECT_ROOT = path.resolve("eratw-sub-modding-main");
const KOJO_SUBDIR = ["ERB", "口上・メッセージ関連"];

// The 11 single-version characters never summarized (K5 sunny covered by sunny.character-brief.json).
const DEFAULT_TARGETS = ["47", "77", "103", "104", "105", "106", "122", "123", "124", "144", "151"];

const PRINT_SPOKEN = new Set(["PRINTFORMW", "PRINTFORML"]);
const PRINT_NARR = new Set(["PRINTFORMDW", "PRINTFORMDL"]);

const fileCache = new Map<string, string[]>();

function readSlice(loc: FuncLocation): string[] {
  const full = path.join(PROJECT_ROOT, ...KOJO_SUBDIR, ...loc.filePath.split(/[\\/]/));
  if (!fileCache.has(full)) {
    try {
      const raw = fs.readFileSync(full, "utf-8").replace(/^﻿/, "");
      fileCache.set(full, raw.split(/\r?\n/));
    } catch {
      fileCache.set(full, []);
    }
  }
  const lines = fileCache.get(full) ?? [];
  const start = Math.max(0, (loc.lineStart ?? 1) - 1);
  const end = Math.min(lines.length, loc.lineEnd ?? lines.length);
  return lines.slice(start, end);
}

/** Extract text after a PRINTFORM prefix. Keeps the quoted 「…」/“…”/『…』 run if present. */
function extractText(line: string): string {
  const m = /^\s*PRINTFORM(?:W|L|DW|DL|D)\s*(.*)$/.exec(line);
  if (!m) return "";
  let text = m[1].trim();
  // Strip trailing inline comment ( ; ... ) but keep 「」 quotes intact.
  const semi = text.indexOf(";");
  if (semi >= 0) text = text.slice(0, semi).trim();
  return text;
}

function situationFromFunc(
  trigger: string,
  triggerKind: string,
  loc: FuncLocation,
  condition: string,
): DialogueSituation | null {
  const lines = readSlice(loc);
  const spoken: string[] = [];
  const narration: string[] = [];
  for (const line of lines) {
    const m = /^\s*PRINTFORM(W|L|DW|DL|D)\b/.exec(line);
    if (!m) continue;
    const text = extractText(line);
    if (!text) continue;
    if (PRINT_SPOKEN.has(`PRINTFORM${m[1]}`)) spoken.push(text);
    else if (PRINT_NARR.has(`PRINTFORM${m[1]}`)) narration.push(text);
  }
  if (spoken.length === 0 && narration.length === 0) return null;
  return { trigger, triggerKind, condition, spoken, narration, predicateKeys: ["未知"] };
}

function extractVariantSituations(v: IndexVariant): DialogueSituation[] {
  const out: DialogueSituation[] = [];

  // Map-style groups: Record<"COM:90", FuncLocation> etc.
  const groups: Array<[Record<string, FuncLocation> | undefined, string, string]> = [
    [v.commands, "COM", "COM"],
    [v.events, "EVENT", "EVENT"],
    [v.spEvents, "SP_EVENT", "SP_EVENT"],
    [v.counters, "COUNTER", "COUNTER"],
    [v.palams, "PALAM", "PALAM"],
  ];
  for (const [map, kind, label] of groups) {
    if (!map) continue;
    for (const [key, loc] of Object.entries(map)) {
      if (!loc || typeof loc !== "object" || !("filePath" in loc)) continue;
      const num = key.split(":")[1] ?? key;
      out.push(situationFromFunc(`${label}_${num}`, kind, loc, "无条件"));
    }
  }
  // Single-FuncLocation groups (some index variants store these as one loc).
  const singles: Array<[Record<string, unknown> | FuncLocation | undefined, string, string]> = [
    [v.catchAll, "COM", "CATCHALL"],
    [v.encounter, "ENCOUNTER", "ENCOUNTER"],
    [v.mark, "MARK", "MARK"],
  ];
  for (const [value, kind, label] of singles) {
    if (!value) continue;
    if (typeof value === "object" && !Array.isArray(value) && "filePath" in value) {
      out.push(situationFromFunc(label, kind, value as FuncLocation, "无条件"));
    } else {
      // Fallback: a map of FuncLocations keyed like "MARK:1".
      const map = value as Record<string, FuncLocation>;
      for (const [key, loc] of Object.entries(map)) {
        if (!loc || typeof loc !== "object" || !("filePath" in loc)) continue;
        const num = key.split(":")[1] ?? key;
        out.push(situationFromFunc(`${label}_${num}`, kind, loc, "无条件"));
      }
    }
  }
  return out.filter((s): s is DialogueSituation => s !== null);
}

function dedupAndSort(situations: DialogueSituation[]): DialogueSituation[] {
  const seen = new Set<string>();
  const deduped = situations.filter((s) => {
    const key = s.spoken.join("|") + "||" + s.narration.join("|") + "||" + s.trigger;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const order: Record<string, number> = { COM: 0, SCOM: 1, EVENT: 2, SP_EVENT: 3, COUNTER: 4, PALAM: 5, ENCOUNTER: 6, MARK: 7 };
  deduped.sort((a, b) => (order[a.triggerKind] ?? 9) - (order[b.triggerKind] ?? 9) || a.trigger.localeCompare(b.trigger));
  return deduped;
}

function main() {
  const args = process.argv.slice(2);
  let targets = DEFAULT_TARGETS;
  const charaArgIdx = args.indexOf("--chara");
  if (charaArgIdx >= 0 && args[charaArgIdx + 1]) {
    targets = args[charaArgIdx + 1].split(",").map((s) => s.trim()).filter(Boolean);
  }

  const indexPath = path.resolve("modernization/out/kojo-index.json");
  const index = JSON.parse(fs.readFileSync(indexPath, "utf-8")) as { variants?: Record<string, IndexVariant[]> };
  const outDir = path.resolve("modernization/out/dialogue-situations");
  fs.mkdirSync(outDir, { recursive: true });

  let total = 0;
  for (const id of targets) {
    const variants = (index.variants ?? {})[id];
    if (!variants || variants.length === 0) {
      console.log(`K${id}: not in index, skipped`);
      continue;
    }
    // Single-version: take the default variant (variantCode "" / "0").
    const v = variants.find((x) => !x.variantCode || x.variantCode === "0") ?? variants[0];
    const code = (v.variantCode ?? "") === "" ? "0" : (v.variantCode ?? "0");
    const label = v.variantLabel ?? v.label ?? "";
    const situations = dedupAndSort(extractVariantSituations(v));
    if (situations.length === 0) {
      console.log(`K${id}: no printable lines in ERB source, skipped`);
      continue;
    }
    const fileName = `K${id}_v${code}.dialogue-situations.json`;
    const doc = {
      _meta: {
        charaId: Number(id),
        charaName: "",
        variantId: code,
        variantLabel: label,
        totalSituations: situations.length,
        source: "kojo-index.json → extract-source-situations.ts (ERB 源直接抽取)",
        fields: {
          trigger: "触发标识，如 COM_300",
          triggerKind: "类别：COM/SCOM/EVENT/SP_EVENT/COUNTER/PALAM/ENCOUNTER/MARK",
          condition: "人类可读的条件链",
          spoken: "角色台词（PRINTFORMW/PRINTFORML）",
          narration: "动作旁白（PRINTFORMDW/PRINTFORMDL）",
          predicateKeys: "机器可读的条件标签",
        },
      },
      situations,
    };
    fs.writeFileSync(path.join(outDir, fileName), JSON.stringify(doc, null, 2), "utf-8");
    const spokenTotal = situations.reduce((sum, s) => sum + s.spoken.length, 0);
    const narrTotal = situations.reduce((sum, s) => sum + s.narration.length, 0);
    console.log(`K${id} v${code} ${label}: ${situations.length} situations (${spokenTotal} spoken, ${narrTotal} narration) → ${fileName}`);
    total++;
  }
  console.log(`\nDone. ${total} variant(s) written to ${outDir}/`);
}

main();
