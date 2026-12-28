#!/usr/bin/env tsx
/**
 * Extract dialogue situations for ALL non-default character variants from
 * kojo.bundle.json.
 *
 * The main kojo bundle has 123 characters, each with 1..4 variants. The default
 * variant (variantId === defaultVariantId) is already extracted by
 * extract-all-dialogue-situations.ts as K{id}_v0.dialogue-situations.json.
 * This script walks every OTHER variant and writes:
 *
 *   modernization/out/dialogue-situations/K{id}_v{variantId}.dialogue-situations.json
 *
 * Usage: npx tsx modernization/scripts/extract-all-variants.ts
 */

import * as fs from "node:fs";
import * as path from "node:path";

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

// ── Predicate decoder (same as extract-all-dialogue-situations.ts) ──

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

interface BundleEntry {
  callName?: string;
  charaId?: number;
  variantId: string;
  defaultVariantId?: number | string;
  label?: string;
  description?: string;
  variants?: Record<string, {
    variantId?: string;
    variantCode?: string;
    label?: string;
    resultsSuffix?: string;
    description?: string;
    byCommand?: Record<string, KojoNode>;
    byScom?: Record<string, KojoNode>;
    byEventArm?: Record<string, KojoNode>;
    bySpEvent?: Record<string, KojoNode>;
    byEncounter?: KojoNode;
    byMark?: Record<string, KojoNode>;
    byCounter?: Record<string, KojoNode>;
  }>;
  byCommand?: Record<string, KojoNode>;
  byScom?: Record<string, KojoNode>;
  byEventArm?: Record<string, KojoNode>;
  bySpEvent?: Record<string, KojoNode>;
  byEncounter?: KojoNode;
  byMark?: Record<string, KojoNode>;
  byCounter?: Record<string, KojoNode>;
}

const CATEGORY_KEYS: [string, string][] = [
  ["byCommand", "COM"],
  ["byScom", "SCOM"],
  ["byEventArm", "EVENT"],
  ["bySpEvent", "SP_EVENT"],
  ["byCounter", "COUNTER"],
];

function extractAllForVariant(variant: {
  byCommand?: Record<string, KojoNode>;
  byScom?: Record<string, KojoNode>;
  byEventArm?: Record<string, KojoNode>;
  bySpEvent?: Record<string, KojoNode>;
  byEncounter?: KojoNode;
  byMark?: Record<string, KojoNode>;
  byCounter?: Record<string, KojoNode>;
}): DialogueSituation[] {
  const all: DialogueSituation[] = [];
  for (const [prop, kind] of CATEGORY_KEYS) {
    const map = (variant as Record<string, unknown>)[prop] as Record<string, KojoNode> | undefined;
    if (!map) continue;
    for (const [trigger, tree] of Object.entries(map)) {
      all.push(...extractSituations(tree, `${kind}_${trigger}`, kind));
    }
  }
  if (variant.byEncounter) {
    all.push(...extractSituations(variant.byEncounter, "ENCOUNTER", "ENCOUNTER"));
  }
  if (variant.byMark) {
    for (const [trigger, tree] of Object.entries(variant.byMark)) {
      all.push(...extractSituations(tree, `MARK_${trigger}`, "MARK"));
    }
  }
  return all;
}

const META_FIELDS = {
  trigger: "触发标识，如 COM_300",
  triggerKind: "类别：COM/SCOM/EVENT/SP_EVENT/COUNTER/ENCOUNTER/MARK",
  condition: "人类可读的条件链，如 TALENT:恋慕 → CASE 2",
  spoken: "角色台词（PRINTFORMW/PRINTFORML）",
  narration: "动作旁白（PRINTFORMDW/PRINTFORMDL）",
  predicateKeys: "机器可读的条件标签",
};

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

  const summary: { id: string; name: string; variant: string; label: string; situations: number }[] = [];
  let written = 0;
  let skippedEmpty = 0;

  for (const charaId of charaIds) {
    const chara = bundle.byChara[charaId];
    if (!chara) continue;

    const callName = chara.callName ?? `角色${charaId}`;
    const defId = String(chara.defaultVariantId ?? "0");
    const variants = chara.variants ?? {};

    for (const variantId of Object.keys(variants)) {
      if (variantId === defId) continue; // default already extracted as _v0

      const variant = variants[variantId];
      if (!variant) continue;

      const all = extractAllForVariant(variant);
      if (all.length === 0) {
        skippedEmpty++;
        console.log(`  [跳过] K${charaId}_v${variantId} ${callName} [${variant.label ?? ""}]: 0 situations`);
        continue;
      }

      const deduped = dedupAndSort(all);
      const fileName = `K${charaId}_v${variantId}.dialogue-situations.json`;
      const fullName = path.join(outDir, fileName);

      // Match extract-all output format: plain array + _meta (but bundle entries are objects;
      // write array with _meta like the existing K*_v0 files).
      const payload = deduped as unknown as Record<string, unknown>;
      const withMeta = {
        _meta: {
          charaId: Number(charaId),
          charaName: callName,
          variantId,
          variantLabel: variant.label ?? variantId,
          totalSituations: deduped.length,
          source: "kojo.bundle.json → extract-all-variants.ts",
          fields: META_FIELDS,
        },
        situations: deduped,
      };
      fs.writeFileSync(fullName, JSON.stringify(withMeta, null, 2), "utf-8");

      const totalSpoken = deduped.reduce((sum, s) => sum + s.spoken.length, 0);
      const totalNarration = deduped.reduce((sum, s) => sum + s.narration.length, 0);
      summary.push({ id: charaId, name: callName, variant: variantId, label: variant.label ?? "", situations: deduped.length });
      written++;
      console.log(`  K${charaId}_v${variantId} ${callName} [${variant.label ?? ""}]: ${deduped.length} situations (${totalSpoken} spoken, ${totalNarration} narration)`);
    }
  }

  fs.writeFileSync(path.join(outDir, "_summary-variants.json"), JSON.stringify(summary, null, 2), "utf-8");

  console.log(`\nDone. Wrote ${written} variant file(s), skipped ${skippedEmpty} empty.`);
  console.log(`Summary: ${outDir}/_summary-variants.json`);
}

main();
