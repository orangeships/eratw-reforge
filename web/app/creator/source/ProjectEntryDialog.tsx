import { useState } from "react";
import type { StoryDocument } from "../model.js";
import type { KojoPack } from "./model.js";

export function entryFunctionName(pack: KojoPack, category: string, key: string): string {
  const chara = pack.identity.characterNum;
  if (chara === null) throw new Error("无法确定当前包的角色号，请选择带有角色入口的口上包");
  if (!/^\d{1,6}$/.test(key)) throw new Error("入口编号需要一个非负整数");
  const prefix = `M_KOJO${pack.identity.signature ? `_${pack.identity.signature}` : ""}`;
  if (category === "command") return `${prefix}_MESSAGE_COM_K${chara}_${Number(key)}`;
  if (category === "encounter") return `${prefix}_ENCOUNTER_K${chara}`;
  if (category === "fragment") return `KOJO_STUDIO_FRAGMENT_K${chara}_${Number(key)}`;
  const mapped = { event: "EVENT", daily: "DAILY_EVENT", counter: "MESSAGE_COUNTER" }[category];
  if (!mapped) throw new Error("入口类别无效");
  return `${prefix}_${mapped}_K${chara}_${Number(key)}`;
}

export default function ProjectEntryDialog({ pack, currentName, draft, commands, onSubmit, onCancel }: {
  pack: KojoPack; currentName: string; draft?: StoryDocument; commands: Record<string, { label: string }>;
  onSubmit: (name: string, replace: boolean) => void; onCancel: () => void;
}) {
  const [category, setCategory] = useState<string>(draft?.trigger ?? "command");
  const [key, setKey] = useState(String(draft?.commandId ?? 300));
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState("");
  let name = "";
  try { name = entryFunctionName(pack, category, key); } catch { /* show form errors at submission */ }
  return <div className="ks-modal-backdrop"><section className="ks-modal" role="dialog" aria-modal="true" aria-label={draft ? "将草稿加入口上项目" : "新建口上入口"}>
    <form className="ks-graph-form" onSubmit={event => {
      event.preventDefault(); setError("");
      try {
        const next = replace ? currentName : entryFunctionName(pack, category, key);
        if (!replace && pack.entries.some(entry => entry.name === next)) throw new Error("这个入口已经存在，请选择其他编号；也可以在现有入口中继续创作。");
        onSubmit(next, replace);
      } catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
    }}>
      <h2>{draft ? "将草稿加入口上项目" : "新建口上入口"}</h2>
      {draft && <><p>「{draft.title}」· {draft.nodes.length} 个节点</p><label className="ks-field">放入方式<select value={replace ? "replace" : "new"} onChange={event => setReplace(event.target.value === "replace")}><option value="new">新增一个入口</option><option value="replace">替换当前入口的内容（可撤销）</option></select></label></>}
      {!replace && <>
        <label className="ks-field">入口类别<select value={category} onChange={event => setCategory(event.target.value)}><option value="command">使用游戏指令</option><option value="encounter">初次见面</option><option value="event">事件</option><option value="daily">日常</option><option value="counter">角色反制</option><option value="fragment">可调用的独立片段</option></select></label>
        {category !== "encounter" && <label className="ks-field">{category === "command" ? "对应指令编号" : "入口编号"}<input list={category === "command" ? "ks-entry-commands" : undefined} inputMode="numeric" value={key} onChange={event => setKey(event.target.value)} />{category === "command" && <><datalist id="ks-entry-commands">{Object.entries(commands).map(([id, value]) => <option key={id} value={id}>{value.label}</option>)}</datalist><small>{commands[key]?.label ?? "填写指令编号或从列表选择"}</small></>}</label>}
      </>}
      <p className="ks-source__hint">{replace ? `将替换：${currentName}` : `入口：${name || "请填写入口信息"}`}</p>
      {error && <p className="ks-source-error" role="alert">{error}</p>}
      <div className="ks-modal__actions"><button type="button" className="ks-secondary" onClick={onCancel}>取消</button><button type="submit" className="ks-primary">{draft ? "放入项目画布" : "创建入口"}</button></div>
    </form>
  </section></div>;
}
