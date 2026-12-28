#!/usr/bin/env tsx
/**
 * Extract structured dialogue situations from a character's native-dialogue.json.
 *
 * Walks the AST tree for each kojo route, collecting:
 *   - The trigger (COM/Event/Palam/Counter/Scom/Encounter/Mark)
 *   - The condition chain (what state leads to this branch)
 *   - The actual spoken text (PRINTFORMW/PRINTFORML/PRINTFORMDW/PRINTFORMDL)
 *   - The narration text (non-spoken lines)
 *
 * Outputs a JSON array of dialogue situations, one per text-producing branch.
 *
 * Usage: npx tsx modernization/scripts/extract-character-dialogue.ts <chara-id>
 * Example: npx tsx modernization/scripts/extract-character-dialogue.ts sunny
 */

import * as fs from "node:fs";
import * as path from "node:path";

// ── Types ──

interface KojoNode {
  type: string;
  children?: KojoNode[];
  arms?: { predicate: unknown; body: KojoNode }[];
  lines?: { form: string; text: string; line: number }[];
  cases?: { values: number[]; body: KojoNode; raw?: string }[];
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
  /** Human-readable summary of the condition chain. */
  condition: string;
  /** Lines spoken by the character (PRINTFORMW/PRINTFORML). */
  spoken: string[];
  /** Narration/action lines (PRINTFORMDW/PRINTFORMDL). */
  narration: string[];
  /** Raw predicate key for dedup/sorting. */
  predicateKeys: string[];
}

// ── Predicate decoder ──

function decodePredicate(p: unknown): string {
  if (!p || typeof p !== "object") return "always";
  const o = p as Record<string, unknown>;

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

  const decoders: Record<string, (o: Record<string, unknown>) => string | null> = {
    always: () => "无条件",
    var_nonzero: (o) => {
      const ns = (o.ns as string) ?? "?";
      const id = o.id as number;
      if (ns === "TALENT" && talentNames[id]) return `TALENT:${talentNames[id]}`;
      if (ns === "TALENT") return `TALENT:${id}`;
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
        : (leftNs === "FLAG" && left.scope === "GLOBAL" ? `FLAG:${left.id ?? "?"}` : `${leftNs}:${left.id ?? "?"}`);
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
  // Fallback
  return `${kind ?? "?"}`;
}

// ── Collect predicate keys from a node ──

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
  if (node.children) {
    for (const child of node.children) {
      keys.push(...collectPredicateKeys(child));
    }
  }
  if (node.cases) {
    for (const c of node.cases) {
      if (!c) continue;
      keys.push(...collectPredicateKeys(c.body));
      if (c.raw) keys.push(`SELECTCASE=${c.raw}`);
    }
  }
  return keys;
}

// ── Extract text lines ──

function extractLines(node: KojoNode): { spoken: string[]; narration: string[] } {
  const spoken: string[] = [];
  const narration: string[] = [];

  function walk(n: KojoNode | undefined | null) {
    if (!n || typeof n !== "object") return;
    if (n.lines) {
      for (const line of n.lines) {
        if (!line) continue;
        const form = line.form;
        if (form === "PRINTFORMW" || form === "PRINTFORML") {
          spoken.push(line.text);
        } else if (form === "PRINTFORMDW" || form === "PRINTFORMDL") {
          narration.push(line.text);
        }
      }
    }
    if (n.children) for (const c of n.children) walk(c);
    if (n.arms) for (const a of n.arms) if (a) walk(a.body);
    if (n.cases) for (const c of n.cases) if (c) walk(c.body);
  }

  walk(node);
  return { spoken, narration };
}

// ── Main extraction ──

function extractSituations(root: KojoNode, trigger: string, triggerKind: string): DialogueSituation[] {
  const results: DialogueSituation[] = [];

  function walk(node: KojoNode | undefined | null, parentCondition: string): void {
    if (!node || typeof node !== "object") return;
    if (node.arms) {
      for (const arm of node.arms) {
        if (!arm) continue;
        const cond = decodePredicate(arm.predicate);
        const combined = parentCondition
          ? `${parentCondition} → ${cond}`
          : cond;
        walk(arm.body, combined);
      }
      return;
    }

    // Leaf: check for text
    const { spoken, narration } = extractLines(node);
    if (spoken.length > 0 || narration.length > 0) {
      const condition = parentCondition || "无条件";
      const predicateKeys = collectPredicateKeys(node);
      results.push({
        trigger,
        triggerKind,
        condition,
        spoken,
        narration,
        predicateKeys,
      });
    }

    if (node.children) {
      for (const child of node.children) {
        walk(child, parentCondition);
      }
    }
    if (node.cases) {
      for (const c of node.cases) {
        if (!c) continue;
        const caseLabel = c.raw ? `CASE ${c.raw}` : `CASE ${(c.values ?? []).join(",")}`;
        walk(c.body, parentCondition ? `${parentCondition} → ${caseLabel}` : caseLabel);
      }
    }
  }

  walk(root, "");
  return results;
}

// ── CLI ──

function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error("Usage: npx tsx extract-character-dialogue.ts <chara-id>");
    console.error("Example: npx tsx extract-character-dialogue.ts sunny");
    process.exit(1);
  }

  const charaId = args[0]!;
  const inputPath = path.resolve(`modernization/out/${charaId}.native-dialogue.json`);
  if (!fs.existsSync(inputPath)) {
    console.error(`File not found: ${inputPath}`);
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(inputPath, "utf-8")) as Record<string, unknown>;
  const allSituations: DialogueSituation[] = [];

  const categories: [string, string][] = [
    ["byCom", "COM"],
    ["byScom", "SCOM"],
    ["byEvent", "EVENT"],
    ["bySpEvent", "SP_EVENT"],
    ["byPalam", "PALAM"],
    ["byCounter", "COUNTER"],
  ];

  for (const [key, kind] of categories) {
    const map = data[key] as Record<string, KojoNode> | undefined;
    if (!map) continue;
    for (const [trigger, root] of Object.entries(map)) {
      allSituations.push(...extractSituations(root, `${kind}_${trigger}`, kind));
    }
  }

  // Also handle encounter (flat structure)
  const encounter = data.encounter as KojoNode | undefined;
  if (encounter) {
    allSituations.push(...extractSituations(encounter, "ENCOUNTER", "ENCOUNTER"));
  }

  // Also handle mark (flat structure)
  const mark = data.mark as KojoNode | undefined;
  if (mark) {
    allSituations.push(...extractSituations(mark, "MARK", "MARK"));
  }

  // Deduplicate by spoken text
  const seen = new Set<string>();
  const deduped = allSituations.filter((s) => {
    const key = s.spoken.join("|") + "||" + s.trigger;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Sort: daily commands first, then events, then H content
  const order: Record<string, number> = { COM: 0, SCOM: 1, EVENT: 2, SP_EVENT: 3, COUNTER: 4, PALAM: 5, ENCOUNTER: 6, MARK: 7 };
  deduped.sort((a, b) => {
    const oa = order[a.triggerKind] ?? 9;
    const ob = order[b.triggerKind] ?? 9;
    if (oa !== ob) return oa - ob;
    return a.trigger.localeCompare(b.trigger);
  });

  const outPath = path.resolve(`modernization/out/${charaId}.dialogue-situations.json`);
  fs.writeFileSync(outPath, JSON.stringify(deduped, null, 2), "utf-8");

  const totalSpoken = deduped.reduce((sum, s) => sum + s.spoken.length, 0);
  const totalNarration = deduped.reduce((sum, s) => sum + s.narration.length, 0);

  console.log(`Extracted ${deduped.length} unique dialogue situations from ${allSituations.length} total branches.`);
  console.log(`  Spoken lines: ${totalSpoken}`);
  console.log(`  Narration lines: ${totalNarration}`);
  console.log(`  Written to: ${outPath}`);
}

main();
