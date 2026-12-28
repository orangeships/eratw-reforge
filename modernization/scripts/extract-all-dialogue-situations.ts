#!/usr/bin/env tsx
/**
 * Batch extract dialogue situations for ALL characters from kojo.bundle.json.
 *
 * Reads the main kojo bundle (all 123 characters), walks each variant's
 * command/event/counter trees, and writes one JSON file per character-variant
 * to modernization/out/dialogue-situations/.
 *
 * Usage: npx tsx modernization/scripts/extract-all-dialogue-situations.ts
 */

import * as fs from "node:fs";
import * as path from "node:path";

// ── Re-use the extraction logic from extract-character-dialogue.ts ──

interface KojoNode {
  type: string;
  children?: KojoNode[];
  arms?: { predicate: unknown; body: KojoNode }[];
  lines?: { form: string; text: string; line: number }[];
  cases?: { values?: number[]; body: KojoNode; raw?: string }[];
  selector?: unknown;
  value?: unknown;
  ns?: string;
  op?: string;
  id?: number;
  scope?: string;
  target?: { kind: string; index?: number };
}

interface DialogueSituation {
  trigger: string;
  triggerKind: string;
  condition: string;
  spoken: string[];
  narration: string[];
  predicateKeys: string[];
}

interface CharaVariantMeta {
  callName?: string;
  variantId: string;
  label?: string;
  description?: string;
}

// ── Predicate decoder (same as extract-character-dialogue.ts) ──

const nsName: Record<string, string> = {
  FLAG: "FLAG", CFLAG: "CFLAG", TALENT: "TALENT", TCVAR: "TCVAR",
  MARK: "MARK", EXP: "EXP", ABL: "ABL", BASE: "BASE", PALAM: "PALAM",
  EQUIP: "EQUIP", TEQUIP: "TEQUIP", NOWEX: "NOWEX", STAIN: "STAIN",
  ITEM: "ITEM", JUEL: "JUEL", TFLAG: "TFLAG", CSTR: "CSTR",
};

const talentNames: Record<number, string> = {
  0: "恋慕", 1: "思慕", 3: "炮友", 5: "無知", 6: "苦手",
  13: "恋人不信", 19: "小柄", 23: "大柄", 28: "バストサイズ",
  32: "男性", 33: "女性", 84: "嫉妬", 105: "貧乳",
};

function decodePredicate(p: unknown): string {
  if (!p || typeof p !== "object") return "always";
  const o = p as Record<string, unknown>;

  const decoders: Record<string, (o: Record<string, unknown>) => string | null> = {
    always: () => "无条件",
    var_nonzero: (o) => {
      const ns = (o.ns as string) ?? "?";
      const id = o.id as number;
      if (ns === "TALENT" && talentNames[id]) return `TALENT:${talentNames[id]}`;
      return `${nsName[ns] ?? ns}:${id} != 0`;
    },
    var_zero: (o) => {
      const ns = (o.ns as string) ?? "?";
      const id = o.id as number;
      if (ns === "TALENT" && talentNames[id]) return `!TALENT:${talentNames[id]}`;
      return `${nsName[ns] ?? ns}:${id} == 0`;
    },
    var_eq: (o) => {
      const ns = (o.ns as string) ?? "?";
      const id = o.id as number;
      if (ns === "TALENT" && talentNames[id]) return `TALENT:${talentNames[id]} == ${o.value}`;
      return `${nsName[ns] ?? ns}:${id} == ${o.value}`;
    },
    compare: (o) => {
      const left = o.left as Record<string, unknown> | undefined;
      if (!left) return "?";
      const leftNs = left.ns as string ?? "?";
      const leftId = left.id as number | undefined;
      const op = o.op as string ?? "?";
      const right = o.right as Record<string, unknown> | undefined;
      const rightScope = right?.scope as string | undefined;
      const rightNs = right?.ns as string | undefined;
      const rightId = right?.id as number | undefined;
      const leftStr = leftId !== undefined
        ? `${nsName[leftNs] ?? leftNs}:${leftId}`
        : `${leftNs}:${left.id ?? "?"}`;
      let rightStr: string;
      if (rightScope) rightStr = rightScope;
      else if (rightNs && rightId !== undefined) rightStr = `${nsName[rightNs] ?? rightNs}:${rightId}`;
      else if (right?.kind === "number") rightStr = String(right.value ?? "?");
      else if (typeof o.right === "number") rightStr = String(o.right);
      else if (typeof o.right === "string") rightStr = o.right;
      else rightStr = JSON.stringify(o.right);
      if (leftNs === "TALENT" && talentNames[leftId!]) return `TALENT:${talentNames[leftId!]} ${op} ${rightStr}`;
      return `${leftStr} ${op} ${rightStr}`;
    },
    and: (o) => {
      const parts = (o.parts as unknown[]) ?? [];
      const decoded = parts.map(decodePredicate).filter(Boolean);
      if (decoded.length === 0) return "无条件";
      return decoded.join(" & ");
    },
    or: (o) => {
      const parts = (o.parts as unknown[]) ?? [];
      return parts.map(decodePredicate).filter(Boolean).join(" | ");
    },
    not: (o) => `非(${decodePredicate(o.part)})`,
    memory_first: () => "首次执行",
  };

  const kind = o.kind as string;
  const fn = decoders[kind];
  if (fn) {
    const result = fn(o);
    if (result) return result;
  }
  return `${kind ?? "?"}`;
}

function collectPredicateKeys(node: KojoNode | undefined | null): string[] {
  if (!node || typeof node !== "object") return [];
  const keys: string[] = [];
  if (node.arms) {
    for (const arm of node.arms) {
      if (!arm) continue;
      const k = decodePredicate(arm.predicate);
      if (k && k !== "always" && k !== "无条件") keys.push(k);
      keys.push(...collectPredicateKeys(arm.body));
    }
  }
  if (node.children) for (const c of node.children) keys.push(...collectPredicateKeys(c));
  if (node.cases) for (const c of node.cases) {
    if (!c) continue;
    keys.push(...collectPredicateKeys(c.body));
    if (c.raw) keys.push(`SELECTCASE=${c.raw}`);
  }
  return keys;
}

// ── Extract text lines ──

function extractLines(node: KojoNode | undefined | null): { spoken: string[]; narration: string[] } {
  const spoken: string[] = [];
  const narration: string[] = [];

  function walk(n: KojoNode | undefined | null) {
    if (!n || typeof n !== "object") return;
    if (n.lines) {
      for (const line of n.lines) {
        if (!line) continue;
        const form = line.form;
        if (form === "PRINTFORMW" || form === "PRINTFORML") spoken.push(line.text);
        else if (form === "PRINTFORMDW" || form === "PRINTFORMDL") narration.push(line.text);
      }
    }
    if (n.children) for (const c of n.children) walk(c);
    if (n.arms) for (const a of n.arms) if (a) walk(a.body);
    if (n.cases) for (const c of n.cases) if (c) walk(c.body);
  }

  walk(node);
  return { spoken, narration };
}

// ── Extract situations from a tree ──

function extractSituations(root: KojoNode | undefined | null, trigger: string, triggerKind: string): DialogueSituation[] {
  const results: DialogueSituation[] = [];

  function walk(node: KojoNode | undefined | null, parentCondition: string): void {
    if (!node || typeof node !== "object") return;
    if (node.arms) {
      for (const arm of node.arms) {
        if (!arm) continue;
        const cond = decodePredicate(arm.predicate);
        const combined = parentCondition ? `${parentCondition} → ${cond}` : cond;
        walk(arm.body, combined);
      }
      return;
    }

    const { spoken, narration } = extractLines(node);
    if (spoken.length > 0 || narration.length > 0) {
      const condition = parentCondition || "无条件";
      const predicateKeys = collectPredicateKeys(node);
      results.push({ trigger, triggerKind, condition, spoken, narration, predicateKeys });
    }

    if (node.children) for (const child of node.children) walk(child, parentCondition);
    if (node.cases) for (const c of node.cases) {
      if (!c) continue;
      const caseLabel = c.raw ? `CASE ${c.raw}` : `CASE ${(c.values ?? []).join(",")}`;
      walk(c.body, parentCondition ? `${parentCondition} → ${caseLabel}` : caseLabel);
    }
  }

  walk(root, "");
  return results;
}

// ── Dedup + sort ──

function dedupAndSort(situations: DialogueSituation[]): DialogueSituation[] {
  const seen = new Set<string>();
  const deduped = situations.filter((s) => {
    const key = s.spoken.join("|") + "||" + s.trigger;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const order: Record<string, number> = { COM: 0, SCOM: 1, EVENT: 2, SP_EVENT: 3, COUNTER: 4, PALAM: 5, ENCOUNTER: 6, MARK: 7 };
  deduped.sort((a, b) => (order[a.triggerKind] ?? 9) - (order[b.triggerKind] ?? 9) || a.trigger.localeCompare(b.trigger));
  return deduped;
}

// ── Main ──

interface BundleEntry {
  callName?: string;
  variantId: string;
  label?: string;
  description?: string;
  byCommand?: Record<string, KojoNode>;
  byScom?: Record<string, KojoNode>;
  byEventArm?: Record<string, KojoNode>;
  bySpEvent?: Record<string, KojoNode>;
  byEncounter?: KojoNode;
  byMark?: Record<string, KojoNode>;
  byCounter?: Record<string, KojoNode>;
}

function main() {
  const root = path.resolve("modernization");
  const bundlePath = path.join(root, "out", "kojo.bundle.json");
  if (!fs.existsSync(bundlePath)) {
    console.error(`Bundle not found: ${bundlePath}`);
    process.exit(1);
  }

  console.log("Reading kojo.bundle.json...");
  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf-8")) as { byChara: Record<string, BundleEntry> };
  const charaIds = Object.keys(bundle.byChara).sort((a, b) => Number(a) - Number(b));

  const outDir = path.join(root, "out", "dialogue-situations");
  fs.mkdirSync(outDir, { recursive: true });

  const summary: { id: string; name: string; variant: string; situations: number }[] = [];
  const categoryKeys: [string, string][] = [
    ["byCommand", "COM"],
    ["byScom", "SCOM"],
    ["byEventArm", "EVENT"],
    ["bySpEvent", "SP_EVENT"],
    ["byCounter", "COUNTER"],
  ];

  for (const charaId of charaIds) {
    const chara = bundle.byChara[charaId];
    if (!chara) continue;

    const callName = chara.callName ?? `角色${charaId}`;
    const variantId = chara.variantId ?? "0";
    const label = chara.label ? ` [${chara.label}]` : "";
    const key = `${charaId}_v${variantId}`;

    const allSituations: DialogueSituation[] = [];

    for (const [prop, kind] of categoryKeys) {
      const map = (chara as Record<string, unknown>)[prop] as Record<string, KojoNode> | undefined;
      if (!map) continue;
      for (const [trigger, tree] of Object.entries(map)) {
        allSituations.push(...extractSituations(tree, `${kind}_${trigger}`, kind));
      }
    }
    // encounter
    if (chara.byEncounter) {
      allSituations.push(...extractSituations(chara.byEncounter, "ENCOUNTER", "ENCOUNTER"));
    }
    // mark
    if (chara.byMark) {
      for (const [trigger, tree] of Object.entries(chara.byMark)) {
        allSituations.push(...extractSituations(tree, `MARK_${trigger}`, "MARK"));
      }
    }

    if (allSituations.length === 0) continue;

    const deduped = dedupAndSort(allSituations);
    const fileName = `${key}.dialogue-situations.json`;
    fs.writeFileSync(path.join(outDir, fileName), JSON.stringify(deduped, null, 2), "utf-8");

    const totalSpoken = deduped.reduce((sum, s) => sum + s.spoken.length, 0);
    const totalNarration = deduped.reduce((sum, s) => sum + s.narration.length, 0);
    summary.push({ id: charaId, name: callName, variant: variantId, situations: deduped.length });
    console.log(`  K${charaId} v${variantId} ${callName}${label}: ${deduped.length} situations (${totalSpoken} spoken, ${totalNarration} narration)`);
  }

  // Write summary
  fs.writeFileSync(
    path.join(outDir, "_summary.json"),
    JSON.stringify(summary, null, 2),
    "utf-8",
  );

  console.log(`\nDone. ${summary.length} variant(s) written to ${outDir}/`);
  console.log(`Summary: ${outDir}/_summary.json`);
}

main();
