import { useEffect, useMemo, useState } from "react";
import { Icon } from "../icons.js";
import type { EntryContent } from "./entry-content.js";
import type { PackEntry } from "./model.js";

type Labels = Record<string, { label: string } | string>;
const entryKey = (entry: PackEntry) => `${entry.file}:${entry.name}`;
export interface CommandFamily { id: string; name: string; entries: PackEntry[]; root: PackEntry }

/** A numbered suffix identifies an implementation function, not another command.
 * Keep distinct signatures and dispatch families separate even when IDs match. */
export function commandFamilies(entries: readonly PackEntry[], labels: Labels): CommandFamily[] {
  const families = new Map<string, CommandFamily>();
  for (const entry of entries) {
    const [command, ...suffix] = entry.key.split(":");
    const tail = suffix.length ? `_${suffix.join("_")}` : "";
    const id = tail && entry.name.endsWith(tail) ? entry.name.slice(0, -tail.length) : entry.name;
    const record = labels[command!];
    const name = (typeof record === "string" ? record : record?.label) ?? `指令 ${command || "未编号"}`;
    const family = families.get(id);
    if (family) { family.entries.push(entry); if (!suffix.length) family.root = entry; }
    else families.set(id, { id, name, entries: [entry], root: entry });
  }
  return [...families.values()].map(family => ({ ...family, entries: [...family.entries].sort((a, b) => Number(a !== family.root) - Number(b !== family.root) || a.declLine - b.declLine) }));
}

function functionLabel(entry: PackEntry, info: EntryContent | undefined): string {
  const suffix = entry.key.split(":").slice(1).join(".");
  if (!suffix) return info?.calls && !info.directText ? "调用函数（入口）" : "执行函数（入口）";
  return `${info?.calls && !info.directText ? "调用函数" : "执行函数"} ${suffix}`;
}

export default function CommandNavigation({ entries, allEntries, labels, contents, selectedKey, onChoose }: {
  entries: PackEntry[]; allEntries: PackEntry[]; labels: Labels; contents: Map<string, EntryContent>;
  selectedKey: string | null; onChoose: (entry: PackEntry, openBody: boolean) => void;
}) {
  const families = useMemo(() => {
    const visible = new Set(entries.map(entryKey));
    return commandFamilies(allEntries, labels).map(family => ({ ...family, entries: family.entries.filter(entry => visible.has(entryKey(entry))) })).filter(family => family.entries.length);
  }, [entries, allEntries, labels]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const activeFamily = families.find(family => family.entries.some(entry => entryKey(entry) === selectedKey))?.id;
  useEffect(() => {
    if (activeFamily) setExpanded(previous => previous.has(activeFamily) ? previous : new Set([...previous, activeFamily]));
  }, [activeFamily, selectedKey]);
  return <div className="ks-entry-group">
    <h4>指令<span>{families.length}</span></h4>
    {families.map(family => {
      const open = expanded.has(family.id);
      const selected = family.entries.some(entry => entryKey(entry) === selectedKey);
      const preferred = family.entries.includes(family.root) ? family.root : family.entries[0]!;
      return <div className="ks-command-family" key={family.id}>
        <div className={`ks-command-family__head ${selected ? "is-selected" : ""}`}>
          <button type="button" className="ks-command-family__name" onClick={() => { setExpanded(previous => new Set([...previous, family.id])); onChoose(preferred, true); }}>{family.name}</button>
          <button type="button" className="ks-command-family__toggle" aria-label={`${open ? "收起" : "展开"}${family.name}的函数`} aria-expanded={open} onClick={() => setExpanded(previous => { const next = new Set(previous); if (open) next.delete(family.id); else next.add(family.id); return next; })}><Icon name="chevron" size={13} /></button>
        </div>
        {open && <div className="ks-command-family__functions" role="group" aria-label={`${family.name}的函数`}>
          {family.entries.map(entry => { const key = entryKey(entry); return <button type="button" className={`ks-entry ${key === selectedKey ? "is-selected" : ""}`} key={key} title={entry.name} onClick={() => onChoose(entry, false)}>
            <span>{functionLabel(entry, contents.get(key))}</span><small>{contents.get(key)?.label}</small>
          </button>; })}
        </div>}
      </div>;
    })}
  </div>;
}
