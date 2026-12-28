/**
 * Entry classification for upstream kojo function names.
 *
 * Upstream convention: `@M_KOJO_{signature}_{CATEGORY}_{Knn}_{key}` where the
 * default signature is `MESSAGE`. The category set matches the project's
 * authoritative `runtime/kojo/category-routes.generated.ts`; this module only
 * *names* them for the UI and never invents new routing.
 */

export interface KojoEntry {
  /** Function name without the leading `@`. */
  name: string;
  category: string;
  /** Sub-key within the category (`300`, `6:2`, `23`…), empty when the category has none. */
  key: string;
  /** True for pack-level functions (`FLAGSETTING` / `COLOR` / the variant registration). */
  packMeta: boolean;
}

/** Categories present upstream, in dispatch order, with UI labels. */
export const CATEGORY_LABELS: Record<string, string> = {
  ENCOUNTER: "初次见面",
  SP_EVENT: "特殊事件",
  CUSTOM_EVENT: "自定义事件",
  EVENT: "事件",
  COMMAND: "指令",
  COUNTER: "角色反制",
  PALAM: "状态变化",
  MARK: "标记",
  DIRECT: "直接口上",
  EXTRASOURCE: "追加结算",
  FLAGSETTING: "标记设定",
  ONABARE: "暴露",
  SUCCESS: "成功",
  PERMISSION: "许可",
  LOST_VIRGIN_STOP: "初体验中断",
  CHILD: "孩子",
  DANMAKU: "弹幕",
  IRAI: "委托",
  GIFT: "礼物",
  DAILY: "日常",
  DIARY: "日记",
  MUSHI_BATTLE: "虫战",
  GRAVITY: "引力",
  SUIKA: "西瓜",
  ODEKAKE: "外出",
  SEX_FRIEND: "性友",
  BEFORETRAIN: "调教前",
  PANCHIRA: "走光",
  REV_PANCHIRA: "反向走光",
  ENDING: "结局",
  COLOR: "口上配色",
};

/**
 * Segments that never name a category: `MESSAGE` is the default signature,
 * `MESSAGECHECK`/`CHECK`/`IMAGE`/`JUMP` are sub-kinds. They are skipped when
 * resolving the category so `MESSAGE_COM_…` reads as COMMAND.
 */
const SKIPPED_SEGMENTS = new Set(["MESSAGE", "MESSAGECHECK", "CHECK", "IMAGE", "JUMP"]);

const CATEGORIES = new Set(Object.keys(CATEGORY_LABELS));
/**
 * Upstream writes the category in several spellings — `MESSAGE_COM_…`
 * (short form) vs `SUCCESS_COM_…`, `MESSAGE_PALAMCNG_A_…`, `SPEVENT_…`.
 * Aliases map those spellings onto the canonical category set.
 */
const CATEGORY_ALIASES: Record<string, string> = {
  COM: "COMMAND", CCOM: "COMMAND", SCOM: "SCOM",
  SPEVENT: "SP_EVENT", PALAMCNG: "PALAM", MARKCNG: "MARK",
  ONABARE: "ONABARE", EXTRASOURCE: "EXTRASOURCE", DIRECT: "DIRECT",
  COUNTER: "COUNTER", EVENT: "EVENT", ENCOUNTER: "ENCOUNTER",
  DAILY: "DAILY", DIARY: "DIARY", GIFT: "GIFT", IRAI: "IRAI",
  DANMAKU: "DANMAKU", SUCCESS: "SUCCESS", PERMISSION: "PERMISSION",
  FLAGSETTING: "FLAGSETTING", COLOR: "COLOR", ENDING: "ENDING",
  MUSHI_BATTLE: "MUSHI_BATTLE", GRAVITY: "GRAVITY", SUIKA: "SUIKA",
  ODEKAKE: "ODEKAKE", SEX_FRIEND: "SEX_FRIEND", BEFORETRAIN: "BEFORETRAIN",
  PANCHIRA: "PANCHIRA", REV_PANCHIRA: "REV_PANCHIRA", CHILD: "CHILD",
  LOST_VIRGIN_STOP: "LOST_VIRGIN_STOP",
};

/**
 * Derive the category and sub-key from a function name.
 * `M_KOJO_MESSAGE_COM_K1_300` → COMMAND/300, `M_KOJO_K1_2` → PACK-VARIANT/2.
 */
export function classifyEntry(name: string): KojoEntry {
  const segments = name.split("_");
  // Upstream prefixes every kojo function with `M_KOJO_` (two segments: M, KOJO).
  if (!/^M_KOJO_/i.test(name) || segments.length < 3) {
    return { name, category: "OTHER", key: "", packMeta: false };
  }
  // Locate the character marker (`K12`) — everything after it is the sub-key.
  const markerIndex = segments.findIndex(segment => /^K\d+$/i.test(segment));
  if (markerIndex <= 2) {
    // `M_KOJO_K1_2` — the pack's variant registration function; key is the variant.
    return { name, category: "PACK-VARIANT", key: segments[markerIndex + 1] ?? "", packMeta: true };
  }
  const middle = segments.slice(2, markerIndex).filter(segment => !SKIPPED_SEGMENTS.has(segment.toUpperCase()));
  const category = middle
    .map(segment => CATEGORY_ALIASES[segment.toUpperCase()] ?? (CATEGORIES.has(segment.toUpperCase()) ? segment.toUpperCase() : null))
    .find((found): found is string => Boolean(found))
    ?? middle.at(-1)?.toUpperCase()
    ?? "OTHER";
  return {
    name,
    category,
    key: segments.slice(markerIndex + 1).join(":"),
    packMeta: category === "FLAGSETTING" || category === "COLOR",
  };
}

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

/** Human label for one entry, using the command catalog when available. */
export function entryLabel(entry: KojoEntry, commandLabels: Record<string, { label: string } | string> = {}): string {
  if (entry.category === "COMMAND" && entry.key) {
    const [command, ...branch] = entry.key.split(":");
    const record = commandLabels[command!];
    const label = typeof record === "string" ? record : record?.label;
    if (label) return branch.length ? `${label} · 正文分支 ${branch.join(".")}（${entry.category} ${entry.key}）` : `${label}（${entry.category} ${entry.key}）`;
  }
  return entry.key ? `${categoryLabel(entry.category)} ${entry.key}` : categoryLabel(entry.category);
}
