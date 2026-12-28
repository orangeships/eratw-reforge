import { stripComment } from "#kojo-source";
import type { PackEntry } from "./model.js";

export interface EntryContent {
  directText: number;
  textCount: number;
  calls: number;
  body: PackEntry | null;
  empty: boolean;
  label: string;
}

/** Source navigation only: following a wrapper never bypasses its runtime rules
 * or changes the exported entry. Dynamic/unresolved calls stay explicit. */
export function entryContentIndex(entries: readonly PackEntry[]): Map<string, EntryContent> {
  const key = (entry: PackEntry) => `${entry.file}:${entry.name}`;
  const byName = new Map<string, PackEntry[]>();
  for (const entry of entries) byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  const unique = (name: string) => { const found = byName.get(name); return found?.length === 1 && found[0]!.anchors.filter(anchor => anchor.role === "declaration").length === 1 ? found[0]! : null; };
  const details = new Map(entries.map(entry => {
    const anchors = entry.anchors.filter(anchor => anchor.role !== "declaration" && !anchor.inert);
    const codes = anchors.map(anchor => stripComment(anchor.raw).trim());
    const directText = anchors.filter(anchor => anchor.kind === "emit" || /^DATA(?:FORM\w*|L?)\b/i.test(stripComment(anchor.raw).trim())).length;
    const calls = codes.filter(code => /^(?:TRY)?(?:CALL|JUMP)(?:FORM)?\b/i.test(code));
    const targets = calls.map(code => /^(?:TRY)?(?:CALL|JUMP)\s+([^\s,(]+)(?:\s|$)/i.exec(code)?.[1]).filter((name): name is string => !!name).map(unique).filter((target): target is PackEntry => !!target);
    const wrapper = codes.length === 2 && /^CALL\s+[^\s,(]+\s*$/i.test(codes[0]!) && /^RETURN\s+(?:RESULT|[01])\s*$/i.test(codes[1]!) && !directText ? targets[0] ?? null : null;
    const empty = codes.every(code => /^RETURN(?:\s+[01])?\s*$/i.test(code));
    return [key(entry), { directText, calls: calls.length, targets, wrapper, empty }] as const;
  }));
  const result = new Map<string, EntryContent>();
  for (const entry of entries) {
    const detail = details.get(key(entry))!;
    const visited = new Set<string>();
    const count = (current: PackEntry): number => {
      const id = key(current);
      if (visited.has(id) || visited.size >= 500) return 0;
      visited.add(id);
      const found = details.get(id)!;
      return found.directText + found.targets.reduce((sum, target) => sum + count(target), 0);
    };
    let body = detail.wrapper;
    const seen = new Set([key(entry)]);
    while (body && !seen.has(key(body))) {
      seen.add(key(body));
      const next = details.get(key(body))!.wrapper;
      if (!next) break;
      body = next;
    }
    if (body && seen.has(key(body)) && details.get(key(body))!.wrapper) body = null;
    const textCount = count(entry);
    const label = detail.directText ? `正文 ${detail.directText} 处`
      : textCount ? `调用正文 ${textCount} 处`
      : detail.calls ? "调用其他函数" : detail.empty ? "空白模板" : "逻辑 / 设置";
    result.set(key(entry), { directText: detail.directText, textCount, calls: detail.calls, body, empty: detail.empty, label });
  }
  return result;
}
