import { useState } from "react";
import { CHARACTERS, COMMANDS, CONDITION_INFO, describeCondition, newId, NODE_INFO, type Compare, type ConditionField, type StoryDocument, type StoryNode } from "./model.js";
import { Icon } from "./icons.js";
import { KIND_ICON } from "./StoryCanvas.js";

interface Props { document: StoryDocument; node: StoryNode | null; onChange: (patch: Partial<StoryNode>) => void; onDocumentChange: (patch: Partial<StoryDocument>) => void; onDuplicate: () => void; onDelete: () => void; onClose: () => void }
export default function NodeInspector({ document, node, onChange, onDocumentChange, onDuplicate, onDelete, onClose }: Props) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const display = (text: string) => text.replaceAll("{玩家}", "你").replaceAll("{角色}", document.character);
  return <aside className="ks-inspector" aria-label="节点编辑面板">
    <div className="ks-panel-heading"><span>节点设置</span><button type="button" className="ks-icon-button ks-mobile-only" aria-label="关闭节点面板" onClick={onClose}><Icon name="close" /></button></div>
    <div className="ks-segmented" role="tablist" aria-label="节点面板"><button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>节点内容</button><button type="button" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>排版预览</button></div>
    {!node ? <div className="ks-inspector__empty"><Icon name="pointer" size={32} /><h3>未选中节点</h3><p>选择画布上的卡片，修改台词、条件或下一步的选项。</p></div>
      : tab === "preview" ? <div className="ks-preview"><div className="ks-preview__label"><span>静态预览</span></div><div className="ks-preview__screen"><div className="ks-preview__character">{document.character}</div><div className="ks-preview__rule" />
        {["dialogue", "narration"].includes(node.kind) ? <p style={{ color: node.kind === "narration" ? "#cec8bd" : node.color }}>{display(node.text) || "这句台词还没有写下。"}</p>
          : node.kind === "choice" ? <><p>{display(node.text || node.title)}</p>{node.options.map((option, index) => <div className="ks-preview__option" key={option.id}>[{index}] {display(option.label)}</div>)}</>
          : node.kind === "condition" ? <><p>当 {node.conditions.map(describeCondition).join(node.match === "all" ? "，并且" : "，或者")}：</p><span className="ks-preview__muted">后续文本由对应分支提供。</span></>
          : node.kind === "image" ? <div className="ks-preview__image"><Icon name="image" size={38} /><p>{node.resource || "尚未指定图片"}</p><span>高度 {node.imageHeight / 100} 行 · {{ left: "左对齐", center: "居中", right: "右对齐" }[node.alignment]}</span></div>
          : <p>{node.kind === "note" ? node.text : node.title}</p>}
        {node.continuation === "wait" && ["dialogue", "narration"].includes(node.kind) && <span className="ks-preview__continue">▼ 等待点击继续</span>}
      </div></div>
      : <div className="ks-inspector__scroll" key={node.id}>
        <div className="ks-inspector__type" style={{ color: NODE_INFO[node.kind].accent }}><Icon name={KIND_ICON[node.kind]} size={17} />{NODE_INFO[node.kind].label}</div>
        <label className="ks-field">节点名称<input value={node.title} maxLength={100} onChange={event => onChange({ title: event.target.value })} /></label>
        {node.kind === "entry" && <>
          <label className="ks-field">创作角色<select value={document.characterId} onChange={event => { const id = Number(event.target.value); onDocumentChange({ characterId: id, character: CHARACTERS.find(([num]) => num === id)?.[1] ?? document.character }); }}>{!CHARACTERS.some(([id]) => id === document.characterId) && <option value={document.characterId}>{document.character}</option>}{CHARACTERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label className="ks-field">什么时候触发<select value={document.trigger} onChange={event => onDocumentChange({ trigger: event.target.value as StoryDocument["trigger"] })}><option value="command">使用游戏指令时</option><option value="encounter">初次见面时</option></select></label>
          {document.trigger === "command" && <label className="ks-field">对应指令<select value={document.commandId} onChange={event => onDocumentChange({ commandId: Number(event.target.value) })}>{!COMMANDS.some(([id]) => id === document.commandId) && <option value={document.commandId}>指令 {document.commandId}</option>}{COMMANDS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
          <label className="ks-field">原有地文<select value={document.baseText} onChange={event => onDocumentChange({ baseText: Number(event.target.value) as 0 | 1 })}><option value={0}>保留系统的地文描述</option><option value={1}>只显示我的口上</option></select></label>
          <label className="ks-field">追加口上版本编号<input type="number" min={1} max={999} value={document.variant} onChange={event => onDocumentChange({ variant: Math.max(1, Math.min(999, Number(event.target.value))) })} /></label>
          <p className="ks-help">请选原项目尚未使用的版本编号。</p>
        </>}
        {["dialogue", "narration", "note"].includes(node.kind) && <>
          <label className="ks-field">{node.kind === "note" ? "备注" : node.kind === "dialogue" ? "台词" : "旁白"}<textarea className="ks-text-editor" value={node.text} maxLength={16000} onChange={event => onChange({ text: event.target.value })} /></label>
          {node.kind !== "note" && <><div className="ks-token-row"><span>插入称呼</span><button type="button" onClick={() => onChange({ text: `${node.text}{玩家}` })}>玩家</button><button type="button" onClick={() => onChange({ text: `${node.text}{角色}` })}>角色</button></div>
            <label className="ks-field">读完这段之后<select value={node.continuation} onChange={event => onChange({ continuation: event.target.value as StoryNode["continuation"] })}><option value="line">换行，继续下一段</option><option value="wait">等待玩家点击继续</option><option value="join">接在同一行后面</option></select></label>
            {node.kind === "dialogue" && <div className="ks-field"><span>台词颜色</span><div className="ks-colors">{["#a15d47", "#bd8772", "#768e7d", "#8195b2", "#a08aaf", "#d8cdbc"].map(color => <button type="button" key={color} aria-label={`使用${color}颜色`} aria-pressed={node.color === color} style={{ background: color }} onClick={() => onChange({ color })}>{node.color === color && <Icon name="check" size={14} />}</button>)}<input type="color" aria-label="自定义台词颜色" value={node.color} onChange={event => onChange({ color: event.target.value })} /></div></div>}
          </>}
        </>}
        {node.kind === "condition" && <>
          <label className="ks-field">满足怎样的条件<select value={node.match} onChange={event => onChange({ match: event.target.value as StoryNode["match"] })}><option value="all">以下条件全部满足</option><option value="any">以下条件任意一个满足</option></select></label>
          <div className="ks-condition-list">{node.conditions.map((condition, index) => {
            const info = CONDITION_INFO[condition.field];
            const update = (patch: Partial<typeof condition>) => onChange({ conditions: node.conditions.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) });
            return <div className="ks-condition" key={index}>
              <div><select aria-label={`条件${index + 1}类型`} value={condition.field} onChange={event => { const field = event.target.value as ConditionField; update({ field, operator: CONDITION_INFO[field].numeric ? "gte" : "eq", value: CONDITION_INFO[field].numeric ? "100" : CONDITION_INFO[field].values![0][0] }); }}>{Object.entries(CONDITION_INFO).map(([field, item]) => <option value={field} key={field}>{item.label}</option>)}</select><button type="button" aria-label={`删除条件${index + 1}`} onClick={() => onChange({ conditions: node.conditions.filter((_, itemIndex) => itemIndex !== index) })}><Icon name="close" size={14} /></button></div>
              <div><select aria-label={`条件${index + 1}比较方式`} value={condition.operator} onChange={event => update({ operator: event.target.value as Compare })}><option value="eq">为</option><option value="ne">不为</option>{info.numeric && <><option value="gte">至少</option><option value="lte">至多</option></>}</select>{info.numeric ? <input type="number" min={-9999999} max={9999999} aria-label={`条件${index + 1}数值`} value={condition.value} onChange={event => update({ value: event.target.value })} /> : <select aria-label={`条件${index + 1}取值`} value={condition.value} onChange={event => update({ value: event.target.value })}>{info.values!.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>}</div>
            </div>;
          })}</div>
          <button type="button" className="ks-add-row" disabled={node.conditions.length >= 8} onClick={() => onChange({ conditions: [...node.conditions, { field: "season", operator: "eq", value: "1" }] })}><Icon name="plus" size={14} />添加一个条件</button>
          <div className="ks-inspector__explainer"><Icon name="branch" size={17} /><p>满足时走左侧出口，其余情况走右侧出口。</p></div>
        </>}
        {["choice", "random"].includes(node.kind) && <>
          {node.kind === "choice" && <label className="ks-field">选项前的提示<textarea value={node.text} rows={3} maxLength={1000} onChange={event => onChange({ text: event.target.value })} /></label>}
          <div className="ks-field"><span>{node.kind === "random" ? "等概率差分" : "玩家可以选择"}</span><div className="ks-option-list">{node.options.map((option, index) => <div key={option.id}><span>{index + 1}</span><input aria-label={`分支${index + 1}名称`} maxLength={100} value={option.label} onChange={event => onChange({ options: node.options.map(item => item.id === option.id ? { ...item, label: event.target.value } : item) })} /><button type="button" aria-label={`删除分支${index + 1}`} disabled={node.options.length <= 2} onClick={() => onChange({ options: node.options.filter(item => item.id !== option.id) })}><Icon name="close" size={14} /></button></div>)}</div></div>
          <button type="button" className="ks-add-row" disabled={node.options.length >= 6} onClick={() => onChange({ options: [...node.options, { id: newId(), label: `新的${node.kind === "random" ? "差分" : "选项"}` }] })}><Icon name="plus" size={14} />添加{node.kind === "random" ? "差分" : "选项"}</button>
          <p className="ks-help">{node.kind === "random" ? "每个差分出现的概率相同。" : "每个选项都有独立的连接点。"}</p>
        </>}
        {node.kind === "image" && <>
          <label className="ks-field">游戏中的资源名称<input value={node.resource} placeholder="例如 tea_scene" maxLength={120} onChange={event => onChange({ resource: event.target.value })} /></label>
          <label className="ks-field">显示高度（行）<input type="number" min={0.2} max={16} step={0.1} value={node.imageHeight / 100} onChange={event => onChange({ imageHeight: Math.max(20, Math.min(1600, Math.round(Number(event.target.value) * 100))) })} /></label>
          <label className="ks-field">对齐方式<select value={node.alignment} onChange={event => onChange({ alignment: event.target.value as StoryNode["alignment"] })}><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select></label>
          <p className="ks-help">使用原项目中已经注册的图片。</p>
        </>}
        <div className="ks-node-actions">{node.kind !== "entry" && <><button type="button" onClick={onDuplicate}><Icon name="copy" size={14} />复制节点</button><button type="button" onClick={onDelete}><Icon name="trash" size={14} />删除</button></>}</div>
      </div>}
  </aside>;
}
