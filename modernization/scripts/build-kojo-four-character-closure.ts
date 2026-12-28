/**
 * Build the bounded acceptance report for the final four-character kojo
 * closure: Eiki, Hatate's largest/default variant, Yukari's 夜空的碎片 variant,
 * and the Chinese-authored Yorihime variant.
 *
 * This is deliberately an acceptance boundary, not a claim that arbitrary
 * ERB is now executable. It records what the structured bundle contains,
 * which shared read-only patterns were normalized, and which remaining
 * authored constructs are intentionally fail-closed.
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const bundlePath = path.join(repoRoot, "web/app/game/kojo.bundle.json");
const jsonPath = path.join(repoRoot, "modernization/docs/KOJO-FOUR-CHARACTER-CLOSURE.json");
const markdownPath = path.join(repoRoot, "modernization/docs/KOJO-FOUR-CHARACTER-CLOSURE.md");

const targets = [
  { charaNum: 30, variantId: "0", character: "四季映姬", variant: "默认/映姬様" },
  { charaNum: 42, variantId: "0", character: "姬海棠果", variant: "默认/内容量最大版" },
  { charaNum: 26, variantId: "1", character: "八云紫", variant: "夜空的碎片版" },
  { charaNum: 98, variantId: "0", character: "绵月依姬", variant: "国人自制版" },
] as const;

const nodeTypes = new Set([
  "lines", "seq", "if", "rand", "select", "choice", "for", "repeat", "while",
  "break", "continue", "local-set", "result-set", "return", "effect", "unsupported-effect",
]);

const sharedKinds = [
  "in_range",
  "youbi_match",
  "uwaki_history",
  "time",
  "state",
  "binary:%",
  "erect",
  "working",
  "location_test:bedroom",
  "festival_compare",
] as const;

type JsonObject = Record<string, unknown>;

interface BundleVariant extends JsonObject {
  variantId?: string;
  variantCode?: string;
  label?: string;
  byCommand?: Record<string, unknown>;
  byEventArm?: Record<string, unknown>;
  bySpEvent?: Record<string, unknown>;
  byEncounter?: unknown;
  byMark?: unknown;
  byCounter?: Record<string, unknown>;
  byPalam?: Record<string, unknown>;
  byIrai?: Record<string, Record<string, Record<string, unknown>>>;
  byDiaryExist?: unknown;
  byDiaryText?: Record<string, unknown>;
  byDiaryBeforeCheck?: Record<string, unknown>;
  byDiaryAfterCheck?: Record<string, unknown>;
}

interface BundleChara extends BundleVariant {
  variants?: Record<string, BundleVariant>;
}

interface ScanStats {
  nodeCounts: Record<string, number>;
  authoredLines: number;
  predicateNodes: number;
  unknownPredicates: Map<string, number>;
  unsupportedEffects: Map<string, number>;
  sharedPatterns: Record<string, number>;
}

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function increment(record: Record<string, number>, key: string, amount = 1): void {
  record[key] = (record[key] ?? 0) + amount;
}

function incrementMap(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function scanPredicate(value: unknown, stats: ScanStats): void {
  if (!isObject(value)) return;
  stats.predicateNodes++;
  if (value.kind === "unknown" && typeof value.raw === "string") {
    incrementMap(stats.unknownPredicates, value.raw);
  }
  if (value.kind === "not") scanPredicate(value.inner, stats);
  if ((value.kind === "and" || value.kind === "or") && Array.isArray(value.parts)) {
    for (const part of value.parts) scanPredicate(part, stats);
  }
}

function scan(value: unknown, stats: ScanStats, key?: string): void {
  if (Array.isArray(value)) {
    for (const child of value) scan(child, stats);
    return;
  }
  if (!isObject(value)) return;

  if (key === "predicate") scanPredicate(value, stats);

  if (typeof value.type === "string" && nodeTypes.has(value.type)) {
    increment(stats.nodeCounts, value.type);
    if (value.type === "lines" && Array.isArray(value.lines)) stats.authoredLines += value.lines.length;
    if (value.type === "unsupported-effect") {
      const raw = typeof value.raw === "string" ? value.raw : "(missing raw effect)";
      incrementMap(stats.unsupportedEffects, raw);
    }
  }

  if (typeof value.kind === "string") {
    if (sharedKinds.includes(value.kind as (typeof sharedKinds)[number])) {
      increment(stats.sharedPatterns, value.kind);
    }
    if (value.kind === "binary" && value.op === "%") increment(stats.sharedPatterns, "binary:%");
    if (value.kind === "location_test" && value.test === "bedroom") {
      increment(stats.sharedPatterns, "location_test:bedroom");
    }
  }

  for (const [childKey, child] of Object.entries(value)) scan(child, stats, childKey);
}

function countRecord(value: Record<string, unknown> | undefined): number {
  return value ? Object.keys(value).length : 0;
}

function countIrai(value: BundleVariant["byIrai"]): number {
  if (!value) return 0;
  return Object.values(value).reduce(
    (sum, byRole) => sum + Object.values(byRole).reduce(
      (roleSum, byScene) => roleSum + Object.keys(byScene).length,
      0,
    ),
    0,
  );
}

function routeCounts(variant: BundleVariant): Record<string, number> {
  return {
    COMMAND: countRecord(variant.byCommand),
    EVENT: countRecord(variant.byEventArm),
    SP_EVENT: countRecord(variant.bySpEvent),
    ENCOUNTER: Number(Boolean(variant.byEncounter)),
    MARK: Number(Boolean(variant.byMark)),
    COUNTER: countRecord(variant.byCounter),
    PALAM: countRecord(variant.byPalam),
    IRAI: countIrai(variant.byIrai),
    DIARY:
      Number(Boolean(variant.byDiaryExist)) +
      countRecord(variant.byDiaryText) +
      countRecord(variant.byDiaryBeforeCheck) +
      countRecord(variant.byDiaryAfterCheck),
  };
}

function topEntries(map: Map<string, number>, limit = 20): Array<{ raw: string; count: number; class: string }> {
  return [...map.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "ja"))
    .slice(0, limit)
    .map(([raw, count]) => ({ raw, count, class: classifyExcluded(raw) }));
}

function classifyExcluded(raw: string): string {
  if (/\b(?:STELLARIS_|K30_|K42_|K42C_|ANATA\b|ASATYUN\b)|一日一回|TEA_TIME/u.test(raw)) {
    return "private-character-mechanism";
  }
  if (/^(?:BASE|MAXBASE|SOURCE|PALAM|NOWEX|EX|TIME|MONEY|ITEM|JUEL|TEQUIP|EQUIP|STAIN)(?::|\b)/u.test(raw)) {
    return "authoritative-core-write";
  }
  if (/^(?:CALL|TRYCALL|SELECTCASE|INPUT|PRINTBUTTON|SETCOLOR|RESETCOLOR)\b/u.test(raw)) {
    return "dynamic-control-or-ui";
  }
  if (/\b[A-Z_][A-Z0-9_]*\s*\(/u.test(raw)) return "unported-helper-call";
  if (/["']|CSTR|STR:|RESULTS/u.test(raw)) return "dynamic-string-expression";
  return "unsupported-symbol-or-expression";
}

function sum(values: Record<string, number>): number {
  return Object.values(values).reduce((total, value) => total + value, 0);
}

function makeStats(): ScanStats {
  return {
    nodeCounts: {},
    authoredLines: 0,
    predicateNodes: 0,
    unknownPredicates: new Map(),
    unsupportedEffects: new Map(),
    sharedPatterns: Object.fromEntries(sharedKinds.map((kind) => [kind, 0])),
  };
}

function assertAcceptance(entries: Array<ReturnType<typeof buildEntry>>): void {
  if (entries.length !== targets.length) throw new Error(`Expected ${targets.length} target variants, got ${entries.length}`);
  for (const entry of entries) {
    if (entry.routeEntries === 0 || entry.authoredLines === 0) {
      throw new Error(`${entry.character} ${entry.variant} has no bundled routes/lines`);
    }
  }
  const byId = new Map(entries.map((entry) => [entry.charaNum, entry]));
  const required: Array<[number, string]> = [
    [30, "youbi_match"],
    [42, "erect"],
    [26, "in_range"],
    [98, "uwaki_history"],
  ];
  for (const [charaNum, kind] of required) {
    const count = byId.get(charaNum)?.sharedPatterns[kind] ?? 0;
    if (count === 0) throw new Error(`Target ${charaNum} is missing required normalized pattern ${kind}`);
  }
}

function buildEntry(target: (typeof targets)[number], variant: BundleVariant) {
  const stats = makeStats();
  scan(variant, stats);
  const routes = routeCounts(variant);
  const unknownOccurrences = [...stats.unknownPredicates.values()].reduce((total, count) => total + count, 0);
  const unsupportedEffectOccurrences = [...stats.unsupportedEffects.values()].reduce((total, count) => total + count, 0);
  return {
    ...target,
    bundleVariantCode: variant.variantCode ?? "",
    bundleLabel: variant.label ?? "",
    routes,
    routeEntries: sum(routes),
    authoredLines: stats.authoredLines,
    predicateNodes: stats.predicateNodes,
    unknownPredicateOccurrences: unknownOccurrences,
    unknownPredicateUnique: stats.unknownPredicates.size,
    unsupportedEffectOccurrences,
    unsupportedEffectUnique: stats.unsupportedEffects.size,
    nodeCounts: stats.nodeCounts,
    sharedPatterns: stats.sharedPatterns,
    topUnknownPredicates: topEntries(stats.unknownPredicates),
    topUnsupportedEffects: topEntries(stats.unsupportedEffects),
  };
}

function renderMarkdown(report: Awaited<ReturnType<typeof buildReport>>): string {
  const routeColumns = ["COMMAND", "EVENT", "SP_EVENT", "ENCOUNTER", "COUNTER", "PALAM", "MARK", "IRAI", "DIARY"];
  const routeHeader = routeColumns.join(" | ");
  const routeSeparator = routeColumns.map(() => "---:").join(" | ");
  const rows = report.targets.map((entry) =>
    `| ${entry.character} #${entry.charaNum} | ${entry.variant} | ${entry.routeEntries} | ${entry.authoredLines} | ${entry.predicateNodes} | ${entry.unknownPredicateOccurrences} | ${entry.unsupportedEffectOccurrences} |`,
  ).join("\n");
  const routeRows = report.targets.map((entry) =>
    `| ${entry.character} | ${routeColumns.map((key) => entry.routes[key] ?? 0).join(" | ")} |`,
  ).join("\n");
  const patternRows = report.targets.map((entry) =>
    `| ${entry.character} | ${sharedKinds.map((kind) => entry.sharedPatterns[kind] ?? 0).join(" | ")} |`,
  ).join("\n");
  const detail = report.targets.map((entry) => {
    const unknown = entry.topUnknownPredicates.map((item) =>
      `| ${item.count} | ${item.class} | \`${item.raw.replaceAll("|", "\\|")}\` |`,
    ).join("\n") || "| 0 | — | — |";
    const effects = entry.topUnsupportedEffects.map((item) =>
      `| ${item.count} | ${item.class} | \`${item.raw.replaceAll("|", "\\|")}\` |`,
    ).join("\n") || "| 0 | — | — |";
    return `## ${entry.character} #${entry.charaNum}（${entry.variant}）\n\n### 高频未支持条件\n\n| 次数 | 分类 | 原表达式 |\n| ---: | --- | --- |\n${unknown}\n\n### 高频未提交效果\n\n| 次数 | 分类 | 原语句 |\n| ---: | --- | --- |\n${effects}`;
  }).join("\n\n");

  return `# 四角色口上最终收口验收\n\n由 \`build-kojo-four-character-closure.ts\` 生成，请勿手改。数据源为当前 \`web/app/game/kojo.bundle.json\`（${report.bundleGeneratedAt}）。\n\n## 验收边界\n\n本报告只证明四个指定变体在当前九类结构化路由中的可解析范围、只读通用判断和失败关闭边界；不宣称兼容任意 ERB，也不把个人口上的结算语句升级为第二套游戏规则。\n\n纳入本轮的通用能力：\n\n- 标量 \`TIME\`、\`MONEY\`，整数取模 \`%\`；\n- \`INRANGE\`、\`YOUBI_MATCH\`、\`GET_UWAKI_HISTORY\`；\n- \`NO:*\` 角色编号、工作状态、卧室、固定节日比较和少量权威地点常量；\n- 果的 \`K42_BOKKI()\` 作为上游一行 \`IS_ERECT(MASTER)\` 包装器，在解析期归一到现有通用节点；\n- 已有的变量、关系、地点、天气、循环、选择和安全效果能力继续生效。\n\n明确排除并保持 fail-closed：\n\n- 映姬的周围人物/私有事件链、果的婚姻/浮气/商业等私有子系统、依姬的 Stellaris 深渊状态机，以及紫版本中的自定义时间推进和个人玩法；\n- 口上直接写 \`SOURCE/PALAM/BASE/MAXBASE/TIME/JUEL/EX/ITEM/TEQUIP\` 等权威结算字段；\n- 通用动态 \`CALL/TRYCALLFORM\`、字符串 VM、自定义输入/UI、尚未结构化的 31 类分发类别；\n- 上述路径不显示文本、不提交效果，并留在诊断/本报告中，不允许落入 AI fallback。\n\n## 总览\n\n| 角色 | 指定变体 | 路由条目 | 原作文本行 | 谓词节点 | 未支持条件次数 | 未提交效果次数 |\n| --- | --- | ---: | ---: | ---: | ---: | ---: |\n${rows}\n\n## 九类路由条目\n\n| 角色 | ${routeHeader} |\n| --- | ${routeSeparator} |\n${routeRows}\n\n## 本轮通用节点命中\n\n| 角色 | ${sharedKinds.join(" | ")} |\n| --- | ${sharedKinds.map(() => "---:").join(" | ")} |\n${patternRows}\n\n${detail}\n`;
}

async function buildReport() {
  const bundle = JSON.parse(await fs.readFile(bundlePath, "utf8")) as {
    generatedAt?: string;
    byChara?: Record<string, BundleChara>;
  };
  const entries = targets.map((target) => {
    const chara = bundle.byChara?.[String(target.charaNum)];
    const variant = chara?.variants?.[target.variantId];
    if (!variant) throw new Error(`Missing target variant ${target.charaNum}/${target.variantId}`);
    return buildEntry(target, variant);
  });
  assertAcceptance(entries);
  return {
    schemaVersion: 1,
    bundleGeneratedAt: bundle.generatedAt ?? "unknown",
    policy: {
      structuredCategories: ["COMMAND", "EVENT", "SP_EVENT", "ENCOUNTER", "COUNTER", "PALAM", "MARK", "IRAI", "DIARY"],
      unsupportedBehavior: "fail-closed: no displayed line and no committed effect",
      aiFallback: "only not-authored; never gated or unsupported authored content",
    },
    targets: entries,
  };
}

async function writeOrCheck(file: string, content: string, check: boolean): Promise<void> {
  if (check) {
    const current = await fs.readFile(file, "utf8").catch(() => "");
    if (current !== content) throw new Error(`${path.relative(repoRoot, file)} is stale; rebuild the four-character closure report`);
    return;
  }
  await fs.writeFile(file, content, "utf8");
}

async function main(): Promise<void> {
  const check = process.argv.includes("--check");
  const report = await buildReport();
  await writeOrCheck(jsonPath, `${JSON.stringify(report, null, 2)}\n`, check);
  await writeOrCheck(markdownPath, renderMarkdown(report), check);
  console.log(`${check ? "validated" : "built"} four-character kojo closure: ${report.targets.map((entry) => `${entry.charaNum}/${entry.variantId}`).join(", ")}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
