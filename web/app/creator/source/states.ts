/**
 * Statement vocabulary for the graph editor: 返回 / 数值写入 / 帧槽位 / 分档选择 / 等待.
 *
 * Grounded, not invented:
 *   - the *shape* comes from measuring upstream
 *     (`modernization/scripts/probe-kojo-vocabulary.ts`, Reimu corpus):
 *       RETURN      5,358 处，4 种写法 → `RETURN 1` 83% / `RETURN RESULT` 17% / 其余 0.1%
 *       赋值        2,624 处，62 种   → `LOCAL`+`LOCAL:n` 75% / `RESULT(S)` 8.8% / 状态 ~9%
 *       SELECTCASE    571 处，31 种   → `RAND:#` 70%（已有随机差分）/ RESULT 55 / TFLAG 28 / SCENE 17 / ARG 11
 *       WAIT           32 处
 *   - the *names* come from upstream `CSV/{CFLAG,TFLAG,FLAG,TCVAR}.csv` through
 *     `scripts/build-state-catalog.ts`, copied verbatim (the corpus mixes
 *     Japanese and Chinese, and renaming would break the link to the game).
 *
 * CALL is deliberately absent from the creation vocabulary: 90% of upstream
 * CALLs are mechanical dispatch (`CALL TRAIN_MESSAGE`,
 * `CALL M_KOJO_*_MESSAGE_COM_*`), so it stays a read-only statement.
 */
import catalog from "../../game/state-catalog.bundle.json";

export interface CatalogEntry { id: number; name: string }
type Catalog = Record<string, CatalogEntry[]>;
const STATE_CATALOG = catalog as Catalog;

// ---------------------------------------------------------------- 返回

export const RETURN_VALUES: ReadonlyArray<readonly [string, string]> = [
  ["1", "已处理（1）"],
  ["0", "未处理（0）"],
  ["RESULT", "返回调用结果（RESULT）"],
  ["-1", "失败（-1）"],
  ["-2", "大失败（-2）"],
];

/** `RETURN <value>`; only the forms measured upstream are allowed. */
export function buildReturn(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (normalized === "RESULT") return "RETURN RESULT";
  const numeric = Number(normalized);
  if (!Number.isInteger(numeric) || numeric < -2 || numeric > 1) throw new Error("返回结果只能是 1 / 0 / -1 / -2 / RESULT");
  return `RETURN ${numeric}`;
}

// ---------------------------------------------------------------- 数值写入目标

export type StateNamespace = "LOCAL" | "RESULT" | "RESULTS" | "LOCALS" | "CFLAG" | "TFLAG" | "FLAG" | "TCVAR";

export interface StateNamespaceInfo {
  id: StateNamespace;
  label: string;
  group: "帧槽位" | "对象状态" | "指令标记" | "全局开关" | "角色变量";
  /** `null` for frame slots, which take an index instead of a catalogue name. */
  catalogKey: string | null;
  hasSubject: boolean;
  /** True when the value is text rather than a number. */
  stringValue?: boolean;
  hint: string;
}

export const STATE_NAMESPACES: readonly StateNamespaceInfo[] = [
  { id: "LOCAL", label: "本次调用的数字槽位 LOCAL", group: "帧槽位", catalogKey: null, hasSubject: false, hint: "不带编号就是“是否显示这段口上”（上游 75% 的赋值）；带编号是本次调用的临时数字" },
  { id: "RESULT", label: "返回给调用方的数字 RESULT", group: "帧槽位", catalogKey: null, hasSubject: false, hint: "回传给调用方的数字" },
  { id: "RESULTS", label: "返回给调用方的文本 RESULTS", group: "帧槽位", catalogKey: null, hasSubject: false, stringValue: true, hint: "回传给调用方的文本" },
  { id: "LOCALS", label: "本次调用的文本槽位 LOCALS", group: "帧槽位", catalogKey: null, hasSubject: false, stringValue: true, hint: "本次调用内的临时文本" },
  { id: "CFLAG", label: "对象状态 CFLAG", group: "对象状态", catalogKey: "cflag", hasSubject: true, hint: "某个角色身上的持久状态（好感度、信赖度…）" },
  { id: "TFLAG", label: "指令标记 TFLAG", group: "指令标记", catalogKey: "tflag", hasSubject: false, hint: "本次指令/回合内的标记" },
  { id: "FLAG", label: "全局开关 FLAG", group: "全局开关", catalogKey: "flag", hasSubject: false, hint: "整个存档级别的开关" },
  { id: "TCVAR", label: "角色变量 TCVAR", group: "角色变量", catalogKey: "tcvar", hasSubject: true, hint: "某个角色身上的临时数值" },
];

export const STATE_OPERATORS: ReadonlyArray<readonly [string, string]> = [
  ["=", "设为"], ["+=", "增加"], ["-=", "减少"],
];

export interface StateSpec {
  namespace: StateNamespace;
  /** Catalogue id, or the slot index for frame slots. */
  entryId: string;
  subject?: "TARGET" | "MASTER";
  operator?: string;
  value?: string;
}

export function namespaceInfo(id: StateSpec["namespace"]): StateNamespaceInfo {
  return STATE_NAMESPACES.find(item => item.id === id) ?? STATE_NAMESPACES[0]!;
}

export function stateEntries(id: StateSpec["namespace"]): CatalogEntry[] {
  const key = namespaceInfo(id).catalogKey;
  return key ? (STATE_CATALOG[key] ?? []) : [];
}

export function stateEntryName(id: StateSpec["namespace"], entryId: string): string | null {
  return stateEntries(id).find(item => String(item.id) === String(entryId))?.name ?? null;
}

const FRAME: ReadonlySet<string> = new Set(["LOCAL", "RESULT", "RESULTS", "LOCALS"]);

/** The left-hand side of the assignment, e.g. `CFLAG:TARGET:2`, `LOCAL`, `RESULTS:0`. */
export function buildStateTarget(spec: StateSpec): string {
  const info = namespaceInfo(spec.namespace);
  const index = spec.entryId.replace(/[^0-9-]/g, "");
  // Frame slots may be written with or without an index: upstream uses both
  // bare `LOCAL` (the display flag) and `LOCAL:3` (a numbered slot).
  if (FRAME.has(spec.namespace)) return index ? `${spec.namespace}:${index}` : spec.namespace;
  const id = index || "0";
  // `CFLAG:2` (no subject) also appears upstream, so the subject stays optional.
  return info.hasSubject && spec.subject ? `${spec.namespace}:${spec.subject}:${id}` : `${spec.namespace}:${id}`;
}

/** True when the target is one the vocabulary actually covers. */
export function isKnownState(spec: StateSpec): boolean {
  const info = STATE_NAMESPACES.find(item => item.id === spec.namespace);
  if (!info) return false;
  if (FRAME.has(spec.namespace)) return !spec.entryId || /^\d+$/.test(spec.entryId);
  if (info.hasSubject && spec.subject !== undefined && spec.subject !== "TARGET" && spec.subject !== "MASTER") return false;
  return stateEntries(spec.namespace).some(item => String(item.id) === String(spec.entryId));
}

/** The full assignment line. */
export function buildStateLine(spec: StateSpec): string {
  if (!isKnownState(spec)) throw new Error("这个写入目标不在名称表里");
  const info = namespaceInfo(spec.namespace);
  const operator = spec.operator ?? "=";
  if (!["=", "+=", "-="].includes(operator)) throw new Error("操作只能是设为 / 增加 / 减少");
  if (info.stringValue) {
    const raw = (spec.value ?? "").replace(/^"|"$/g, "");
    if (/[\r\n"]/.test(raw)) throw new Error("文本里不能有引号或换行");
    return `${buildStateTarget(spec)} ${operator} "${raw}"`;
  }
  const value = (spec.value ?? "1").replace(/[^0-9-]/g, "") || "0";
  return `${buildStateTarget(spec)} ${operator} ${value}`;
}

export function describeState(spec: StateSpec): string {
  const info = namespaceInfo(spec.namespace);
  const name = info.catalogKey ? (stateEntryName(spec.namespace, spec.entryId) ?? `#${spec.entryId}`) : info.label;
  const operator = STATE_OPERATORS.find(([id]) => id === (spec.operator ?? "="))?.[1] ?? "设为";
  const subject = info.hasSubject ? `${spec.subject === "MASTER" ? "主角的" : "对象的"}` : "";
  return `${subject}${name} ${operator} ${spec.value ?? "1"}`;
}

/** Recognise an existing assignment so the form opens on it. */
export function parseState(line: string): StateSpec | null {
  const text = line.replace(/^(?:SIF|IF)\s+/i, "").trim();
  const frame = /^(LOCAL|RESULT|RESULTS|LOCALS)(?::(\d+))?\s*('?=|\+=|-=)\s*(.*)$/i.exec(text);
  if (frame) {
    return {
      namespace: frame[1]!.toUpperCase() as StateSpec["namespace"],
      entryId: frame[2] ?? "",
      operator: frame[3] === "'=" ? "=" : frame[3]!,
      value: frame[4]!.replace(/^"|"$/g, "").trim(),
    };
  }
  const state = /^([A-Z]+)(?::([A-Z]+))?:([^:=\s]+)\s*(\+=|-=|=)\s*(-?\d+)/i.exec(text);
  if (!state) return null;
  const namespace = state[1]!.toUpperCase() as StateNamespace;
  const info = STATE_NAMESPACES.find(item => item.id === namespace);
  if (!info || !info.catalogKey) return null;
  return {
    namespace,
    subject: info.hasSubject ? (((state[2]?.toUpperCase() as "TARGET" | "MASTER") ?? "TARGET")) : undefined,
    entryId: state[3]!,
    operator: state[4]!,
    value: state[5]!,
  };
}

// ---------------------------------------------------------------- 分档选择

/** SELECTCASE selectors measured upstream, most frequent first. */
export const SELECTOR_PRESETS: ReadonlyArray<readonly [string, string]> = [
  ["RESULT", "玩家选择的结果（RESULT）"],
  ["ARG", "调用参数（ARG）"],
  ["ARG:1", "调用参数第 1 个（ARG:1）"],
  ["TFLAG:3", "刚刚使用的指令（TFLAG:3）"],
  ["SCENE", "当前场景（SCENE）"],
  ["RESULTS", "调用返回的文本（RESULTS）"],
];

export function buildSelector(preset: string): string {
  const found = SELECTOR_PRESETS.find(([id]) => id === preset);
  if (!found) throw new Error("这个分档目标不在白名单中");
  return found[0];
}
