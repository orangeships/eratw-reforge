/**
 * Condition vocabulary — what an `IF` / `ELSEIF` / `SIF` may test.
 *
 * Measured against upstream first (`scripts/probe-kojo-vocabulary.ts
 * --coverage`): of 5,964 conditions in the Reimu corpus the original 13-field
 * table recognised **16 (0.3%)**, because real kojo does three things that
 * table could not express:
 *
 *   1. it addresses names, not numbers — `TALENT:恋慕`, `MARK:不埒刻印`,
 *      `FLAG:時間停止` (the table emitted `TALENT:TARGET:3 != 0`)
 *   2. it writes truthiness bare — `LOCAL`, `FLAG:時間停止`, `TALENT:恋慕`
 *      (non-zero is true, so `!= 0` is usually redundant)
 *   3. it combines clauses — `LOCAL:3 && ARG == 1`, `TALENT:炮友 || TALENT:愛欲`
 *
 * Names come from upstream CSV through `scripts/build-state-catalog.ts`;
 * nothing here is invented. The 13 presets stay byte-compatible with what the
 * existing studio and AI already emit, and are recognised first when parsing.
 */
import catalog from "../../game/state-catalog.bundle.json";

export interface CatalogEntry { id: number; name: string }
type Catalog = Record<string, CatalogEntry[]>;
const STATE_CATALOG = catalog as Catalog;

export type Compare = "eq" | "ne" | "gte" | "lte" | "gt" | "lt" | "truthy";

export interface ConditionClause {
  /** A preset id (`trust`, `lover`…) or a namespace/frame id (`talent`, `flag`, `local`…). */
  fieldId: string;
  /** Number for numeric namespaces, name for name-based ones (`恋慕`, `不埒刻印`); slot index for frames. */
  name?: string;
  /** `TARGET` / `MASTER` / a character number; omitted when the namespace takes none. */
  subject?: string;
  operator?: Compare;
  value?: string;
}

export interface ConditionSpec extends ConditionClause {
  /** Extra clauses joined with `join`. */
  extra?: ConditionClause[];
  join?: "and" | "or";
}

// ---------------------------------------------------------------- 预设（输出保持既有形态）

export interface ConditionField {
  id: string;
  label: string;
  group: "关系" | "状态" | "时间" | "指令";
  /** Expression template. `{op}` is the comparison, `{value}` the number. */
  template: string;
  kind: "flag" | "number";
  defaultOperator?: Compare;
  defaultValue?: string;
}

export const CONDITION_FIELDS: readonly ConditionField[] = [
  { id: "lover", label: "恋人", group: "关系", template: "TALENT:TARGET:7 != 0", kind: "flag" },
  { id: "admiration", label: "恋慕", group: "关系", template: "TALENT:TARGET:3 != 0", kind: "flag" },
  { id: "fondness", label: "思慕", group: "关系", template: "TALENT:TARGET:8 != 0", kind: "flag" },
  { id: "favor", label: "好感度", group: "关系", template: "CFLAG:TARGET:2 {op} {value}", kind: "number", defaultOperator: "gte", defaultValue: "300" },
  { id: "trust", label: "信赖度", group: "关系", template: "CFLAG:TARGET:4 {op} {value}", kind: "number", defaultOperator: "gte", defaultValue: "100" },
  { id: "asleep", label: "睡着", group: "状态", template: "CFLAG:TARGET:313 != 0", kind: "flag" },
  { id: "angry", label: "生气", group: "状态", template: "CFLAG:TARGET:318 != 0", kind: "flag" },
  { id: "bathroom", label: "在浴室", group: "状态", template: "BATHROOM(CFLAG:TARGET:300) != 0", kind: "flag" },
  { id: "outdoors", label: "在室外", group: "状态", template: "OUTROOF(CFLAG:MASTER:300) != 0", kind: "flag" },
  { id: "timeStop", label: "时间停止中", group: "状态", template: "FLAG:時間停止 != 0", kind: "flag" },
  { id: "season", label: "季节", group: "时间", template: "DAY:2 {op} {value}", kind: "number", defaultOperator: "eq", defaultValue: "1" },
  { id: "time", label: "时段", group: "时间", template: "TIME:2 {op} {value}", kind: "number", defaultOperator: "eq", defaultValue: "3" },
  { id: "result", label: "指令结果", group: "指令", template: "TFLAG:193 {op} {value}", kind: "number", defaultOperator: "eq", defaultValue: "1" },
];

export const SEASON_VALUES: ReadonlyArray<readonly [string, string]> = [["1", "春"], ["2", "夏"], ["3", "秋"], ["4", "冬"]];
export const TIME_VALUES: ReadonlyArray<readonly [string, string]> = [["1", "早晨"], ["3", "白天"], ["5", "夜晚"]];

export const OPERATORS: ReadonlyArray<readonly [Compare, string]> = [
  ["eq", "等于"], ["ne", "不等于"], ["gte", "至少"], ["lte", "至多"], ["gt", "大于"], ["lt", "小于"], ["truthy", "有值即可"],
];

const SYMBOL: Record<Exclude<Compare, "truthy">, string> = { eq: "==", ne: "!=", gte: ">=", lte: "<=", gt: ">", lt: "<" };
const SYMBOL_TO_COMPARE: Record<string, Compare> = { "==": "eq", "!=": "ne", ">=": "gte", "<=": "lte", ">": "gt", "<": "lt" };

// ---------------------------------------------------------------- 名称表命名空间

export interface NamespaceField {
  id: string;
  label: string;
  /** Chinese-only label, used when a name is shown alongside it. */
  short: string;
  catalogKey: string;
  /** True when upstream addresses the entry by name (`TALENT:恋慕`) rather than number. */
  usesName: boolean;
  subject: boolean;
}

export const NAMESPACE_FIELDS: readonly NamespaceField[] = [
  { id: "talent", short: "素质", label: "素质 TALENT", catalogKey: "talent", usesName: true, subject: false },
  { id: "mark", short: "刻印", label: "刻印 MARK", catalogKey: "mark", usesName: true, subject: false },
  { id: "flag", short: "全局开关", label: "全局开关 FLAG", catalogKey: "flag", usesName: true, subject: false },
  { id: "tflag", short: "指令标记", label: "指令标记 TFLAG", catalogKey: "tflag", usesName: false, subject: false },
  { id: "cflag", short: "对象状态", label: "对象状态 CFLAG", catalogKey: "cflag", usesName: false, subject: true },
  { id: "tcvar", short: "角色变量", label: "角色变量 TCVAR", catalogKey: "tcvar", usesName: false, subject: true },
  { id: "exp", short: "经验", label: "经验 EXP", catalogKey: "exp", usesName: true, subject: true },
  { id: "palam", short: "快感", label: "快感 PALAM", catalogKey: "palam", usesName: true, subject: true },
  { id: "base", short: "基础值", label: "基础值 BASE", catalogKey: "base", usesName: true, subject: true },
  { id: "abl", short: "能力", label: "能力 ABL", catalogKey: "abl", usesName: true, subject: true },
];

export interface FrameField { id: string; label: string; indexed: boolean; word: string }

export const FRAME_FIELDS: readonly FrameField[] = [
  { id: "local", label: "本次调用的槽位 LOCAL", indexed: true, word: "LOCAL" },
  { id: "arg", label: "调用参数 ARG", indexed: true, word: "ARG" },
  { id: "result", label: "返回结果 RESULT", indexed: true, word: "RESULT" },
  { id: "results", label: "返回文本 RESULTS", indexed: true, word: "RESULTS" },
  { id: "selectcom", label: "当前指令 SELECTCOM", indexed: false, word: "SELECTCOM" },
  { id: "rand", label: "随机数 RAND:n", indexed: true, word: "RAND" },
];

export function namespaceField(id: string): NamespaceField | undefined {
  return NAMESPACE_FIELDS.find(item => item.id === id);
}

export function frameField(id: string): FrameField | undefined {
  return FRAME_FIELDS.find(item => item.id === id);
}

export function catalogEntries(catalogKey: string): CatalogEntry[] {
  return STATE_CATALOG[catalogKey] ?? [];
}

/** Name for a catalogue value, whichever way the expression wrote it. */
export function catalogName(catalogKey: string, value: string): string | null {
  return catalogEntries(catalogKey).find(item => String(item.id) === String(value) || item.name === value)?.name ?? null;
}

// ---------------------------------------------------------------- 生成

function preset(id: string): ConditionField | undefined {
  return CONDITION_FIELDS.find(item => item.id === id);
}

/** The left-hand side of one clause, or "" when the clause is incomplete. */
function buildLeft(clause: ConditionClause): string {
  const frame = frameField(clause.fieldId);
  if (frame) {
    const index = (clause.name ?? "").replace(/[^0-9]/g, "");
    return frame.indexed && index ? `${frame.word}:${index}` : frame.word;
  }
  const field = namespaceField(clause.fieldId);
  if (!field) return "";
  const name = (clause.name ?? "").trim();
  if (!name) return "";                       // never emit `CFLAG:TARGET:` with a hole
  const subject = field.subject && clause.subject ? `${clause.subject}:` : "";
  return `${clause.fieldId.toUpperCase()}:${subject}${name}`;
}

/** Values are strictly integers: anything else is rejected rather than
 *  sanitised, so a stray `1 || 1` can never reach the file. */
function integerValue(raw: string | undefined, label = "条件取值"): string {
  const value = raw ?? "";
  if (!/^-?\d{1,9}$/.test(value)) throw new Error(`${label}需要整数`);
  return value;
}

function buildClause(clause: ConditionClause): string {
  const known = preset(clause.fieldId);
  if (known && !clause.name) {
    if (known.kind === "flag") return known.template;
    const value = integerValue(clause.value ?? known.defaultValue ?? "0");
    const operator = (clause.operator && clause.operator !== "truthy" ? clause.operator : known.defaultOperator ?? "eq") as Exclude<Compare, "truthy">;
    return known.template.replace("{op}", SYMBOL[operator]).replace("{value}", value);
  }
  const left = buildLeft(clause);
  if (!left) return "";
  const operator = clause.operator ?? "truthy";
  if (operator === "truthy") return left;
  const symbol = SYMBOL[operator as Exclude<Compare, "truthy">];
  if (!symbol) return left;
  return `${left} ${symbol} ${integerValue(clause.value)}`;
}

/** Build the ERA expression. Values are digits-only, so nothing an author types
 *  can escape the expression. */
export function buildCondition(spec: ConditionSpec): string {
  const head = buildClause(spec);
  if (!head) throw new Error("请选择一个条件");
  const rest = (spec.extra ?? []).map(buildClause).filter(Boolean);
  if (!rest.length) return head;
  return [head, ...rest].join(spec.join === "or" ? " || " : " && ");
}

// ---------------------------------------------------------------- 解析

function parseLeft(left: string): ConditionClause | null {
  const frame = /^(LOCAL|ARG|RESULT|RESULTS|SELECTCOM|RAND)(?::(\d+))?$/i.exec(left);
  if (frame) {
    const field = frameField(frame[1]!.toLowerCase());
    if (field) return { fieldId: field.id, name: frame[2] ?? "" };
  }
  const namespaced = /^([A-Z]+):(.+)$/i.exec(left);
  if (!namespaced) return null;
  const field = namespaceField(namespaced[1]!.toLowerCase());
  if (!field) return null;
  const parts = namespaced[2]!.split(":");
  // Reject a contaminated left side instead of sanitising it: stripping
  // non-digits from `4 >= 100;注入` used to glue `4` and `100` into `4100`.
  if (parts.length > 1 && !/^(TARGET|MASTER|\d+)$/i.test(parts[0]!.trim())) return null;
  const subject = field.subject && parts.length > 1 ? parts[0]!.trim() : undefined;
  const raw = (parts.length > 1 ? parts.slice(1).join(":") : parts[0]!).trim();
  if (/^-?\d+$/.test(raw)) return { fieldId: field.id, name: raw, subject };
  // Name-based namespaces address entries by name upstream (`TALENT:恋慕`).
  if (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(raw)) return { fieldId: field.id, name: raw, subject };
  return null;
}

function parseClause(text: string): ConditionClause | null {
  const trimmed = text.trim().replace(/^\(+|\)+$/g, "").trim();
  if (!trimmed) return null;
  const known = parsePreset(trimmed);
  if (known) return known;
  const comparison = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*(-?\d+)$/.exec(trimmed);
  if (comparison) {
    const clause = parseLeft(comparison[1]!.trim());
    if (!clause) return null;
    return { ...clause, operator: SYMBOL_TO_COMPARE[comparison[2]!], value: comparison[3]! };
  }
  const bare = parseLeft(trimmed);
  return bare ? { ...bare, operator: "truthy" } : null;
}

/** Split on a top-level `&&` / `||`. A mixed expression returns null rather
 *  than being guessed, so the UI preserves it verbatim. */
export function splitCondition(text: string): { parts: string[]; join: "and" | "or" } | null {
  const parts: string[] = [];
  let depth = 0;
  let join: "and" | "or" | null = null;
  let current = "";
  for (let index = 0; index < text.length; index++) {
    const ch = text[index]!;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (depth === 0 && (text.startsWith("&&", index) || text.startsWith("||", index))) {
      const found = text.startsWith("&&", index) ? "and" : "or";
      if (join && join !== found) return null;
      join = found;
      parts.push(current);
      current = "";
      index++;
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return join ? { parts, join } : { parts: [text], join: "and" };
}

export function parseCondition(expression: string): ConditionSpec | null {
  // Reading is deliberately conservative: a compound expression is preserved
  // verbatim rather than decomposed, because re-emitting it could change
  // precedence (see the safety contract in tests/…/safety.test.ts). Authors can
  // still *build* compounds through `extra` + `join`; this only governs reading.
  if (splitCondition(expression)?.parts.length !== 1) return null;
  return parseClause(expression);
}

/** The 13 presets, matched on their exact historical templates. */
function parsePreset(expression: string): ConditionSpec | null {
  const trimmed = expression.trim();
  for (const field of CONDITION_FIELDS) {
    if (field.kind === "flag") {
      if (trimmed === field.template) return { fieldId: field.id };
      continue;
    }
    const head = field.template.split(" ")[0]!;
    // A word boundary, so `CFLAG:TARGET:4` never swallows `CFLAG:TARGET:40`.
    const numeric = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*(-?\d+)$/.exec(trimmed);
    if (!numeric) {
      if (trimmed === head) return { fieldId: field.id, operator: field.defaultOperator, value: field.defaultValue };
      continue;
    }
    if (numeric[1]!.trim() !== head) continue;
    return { fieldId: field.id, operator: SYMBOL_TO_COMPARE[numeric[2]!], value: numeric[3]! };
  }
  return null;
}

// ---------------------------------------------------------------- 显示

function describeClause(clause: ConditionClause): string {
  const known = preset(clause.fieldId);
  if (known && !clause.name) {
    if (known.kind === "flag") return known.label;
    const operator = OPERATORS.find(([id]) => id === (clause.operator ?? known.defaultOperator))?.[1] ?? "等于";
    return `${known.label} ${operator} ${clause.value ?? known.defaultValue ?? "0"}`;
  }
  const frame = frameField(clause.fieldId);
  if (frame) {
    const base = `${frame.label}${clause.name ? `:${clause.name}` : ""}`;
    if (!clause.operator || clause.operator === "truthy") return base;
    return `${base} ${OPERATORS.find(([id]) => id === clause.operator)?.[1] ?? ""} ${clause.value ?? "0"}`;
  }
  const field = namespaceField(clause.fieldId);
  if (!field) return buildClause(clause) || clause.fieldId;
  const name = clause.name ? (catalogName(field.catalogKey, clause.name) ?? clause.name) : "";
  const subject = field.subject && clause.subject
    ? `${clause.subject === "MASTER" ? "主角" : clause.subject === "TARGET" ? "对象" : clause.subject}的`
    : "";
  const base = name ? `${subject}${field.short} ${name}` : `${subject}${field.label}`;
  if (!clause.operator || clause.operator === "truthy") return base;
  return `${base} ${OPERATORS.find(([id]) => id === clause.operator)?.[1] ?? ""} ${clause.value ?? "0"}`;
}

export function describeCondition(spec: ConditionSpec): string {
  const head = describeClause(spec);
  const rest = (spec.extra ?? []).map(describeClause);
  return rest.length ? [head, ...rest].join(spec.join === "or" ? " 或 " : " 且 ") : head;
}

/** Pretty-print any expression. Unknown ones come back verbatim, so the UI can
 *  never show a *different* condition than the file contains. */
export function readableExpression(expression: string): string {
  const parsed = parseCondition(expression);
  return parsed ? describeCondition(parsed) : expression;
}

// ---------------------------------------------------------------- 原文模式

export const CONDITION_TEXT_LIMIT = 500;

/**
 * The vocabulary is a convenience, not a gate. An author who knows what
 * `CFLAG:11:1099 && FIRSTTIME(SELECTCOM)` means must be able to write it — so
 * raw editing is allowed, and only *provably* damaging text is refused:
 *
 *   - `;` starts a comment in Emuera and would silently swallow the rest of the
 *     condition, so it never belongs inside one
 *   - a newline would split the statement
 *   - unbalanced parentheses or quotes cannot be a valid expression
 *
 * Nothing here reinterprets the author's expression: whatever passes is written
 * back verbatim.
 */
export function validateConditionText(text: string): { ok: true } | { ok: false; reason: string } {
  const value = text.trim();
  if (!value) return { ok: false, reason: "条件不能为空" };
  if (value.length > CONDITION_TEXT_LIMIT) return { ok: false, reason: `条件太长（超过 ${CONDITION_TEXT_LIMIT} 字）` };
  if (/[\r\n]/.test(text)) return { ok: false, reason: "条件不能换行" };
  if (value.includes(";")) return { ok: false, reason: "条件里不能有分号（分号后面的内容会被游戏当注释吃掉）" };
  let depth = 0;
  let quotes = 0;
  for (const ch of value) {
    if (ch === "(") depth++;
    else if (ch === ")") { depth--; if (depth < 0) return { ok: false, reason: "括号不配对" }; }
    else if (ch === '"') quotes++;
  }
  if (depth !== 0) return { ok: false, reason: "括号不配对" };
  if (quotes % 2 !== 0) return { ok: false, reason: "引号不配对" };
  return { ok: true };
}
