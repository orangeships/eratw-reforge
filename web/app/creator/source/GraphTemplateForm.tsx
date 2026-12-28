import { useState, type FormEvent } from "react";
import { CONDITION_FIELDS, OPERATORS, SEASON_VALUES, TIME_VALUES, type ConditionSpec } from "./conditions.js";
import { PALETTE, printTemplate, type VisualTemplate } from "./graph-operations.js";
import { namespaceInfo, RETURN_VALUES, SELECTOR_PRESETS, STATE_NAMESPACES, STATE_OPERATORS, stateEntries, type StateSpec } from "./states.js";
import { CONDITION_TEXT_LIMIT, validateConditionText } from "./conditions.js";

/** Pick where a write (or a `switch` selector) points, from the generated
 *  name catalogue — an author chooses a name, never types a namespace
 *  expression. */
export function VisualStateFields({ value, onChange, withOperator }: {
  value: StateSpec;
  onChange: (next: StateSpec) => void;
  withOperator: boolean;
}) {
  const info = namespaceInfo(value.namespace);
  const entries = stateEntries(value.namespace);
  return <>
    <label className="ks-field">写到哪里
      <select value={value.namespace} onChange={event => {
        const next = STATE_NAMESPACES.find(item => item.id === event.target.value)!;
        const first = next.catalogKey ? stateEntries(next.id)[0]?.id : 0;
        onChange({ namespace: next.id, entryId: String(first ?? 0), subject: next.hasSubject ? "TARGET" : undefined, operator: value.operator ?? "=", value: value.value ?? "1" });
      }}>
        {(["帧槽位", "对象状态", "指令标记", "全局开关", "角色变量"] as const).map(group => (
          <optgroup key={group} label={group}>
            {STATE_NAMESPACES.filter(item => item.group === group).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
    {info.hasSubject && <label className="ks-field">谁的状态
      <select value={value.subject ?? "TARGET"} onChange={event => onChange({ ...value, subject: event.target.value as "TARGET" | "MASTER" })}>
        <option value="TARGET">对象（她）</option><option value="MASTER">主角</option>
      </select>
    </label>}
    {info.catalogKey === null
      ? (value.namespace === "LOCAL" ? null : <label className="ks-field">编号<input inputMode="numeric" value={value.entryId} onChange={event => onChange({ ...value, entryId: event.target.value.replace(/[^0-9]/g, "") })} /></label>)
      : <label className="ks-field">名称
          <select value={value.entryId} onChange={event => onChange({ ...value, entryId: event.target.value })}>
            {entries.map(item => <option key={item.id} value={String(item.id)}>{item.name}（#{item.id}）</option>)}
          </select>
        </label>}
    {withOperator && <>
      <label className="ks-field">操作
        <select value={value.operator ?? "="} onChange={event => onChange({ ...value, operator: event.target.value })}>
          {STATE_OPERATORS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="ks-field">{info.stringValue ? "文本" : "数值"}
        <input value={value.value ?? "1"} inputMode={info.stringValue ? undefined : "numeric"} onChange={event => onChange({ ...value, value: event.target.value })} />
      </label>
    </>}
    <p className="ks-help">{info.hint}。名称表来自上游 CSV，共 {stateEntries("CFLAG").length + stateEntries("TFLAG").length + stateEntries("FLAG").length + stateEntries("TCVAR").length} 条。</p>
  </>;
}

export function VisualConditionFields({ value, onChange }: { value: ConditionSpec; onChange: (value: ConditionSpec) => void }) {
  const field = CONDITION_FIELDS.find(item => item.id === value.fieldId) ?? CONDITION_FIELDS[0]!;
  const values = field.id === "season" ? SEASON_VALUES : field.id === "time" ? TIME_VALUES : null;
  return <div className="ks-visual-condition">
    <label>条件字段<select value={field.id} onChange={event => { const next = CONDITION_FIELDS.find(item => item.id === event.target.value)!; onChange({ fieldId: next.id, value: next.defaultValue, operator: next.defaultOperator }); }}>{CONDITION_FIELDS.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
    {field.kind === "number" && <>
      <label>比较方式<select value={value.operator ?? field.defaultOperator} onChange={event => onChange({ ...value, operator: event.target.value as ConditionSpec["operator"] })}>{OPERATORS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>取值{values ? <select value={value.value ?? field.defaultValue} onChange={event => onChange({ ...value, value: event.target.value })}>{values.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select> : <input inputMode="numeric" value={value.value ?? field.defaultValue ?? ""} onChange={event => onChange({ ...value, value: event.target.value })} />}</label>
    </>}
  </div>;
}

export default function GraphTemplateForm({ initial, functions, onSubmit, onCancel, label = "添加到画布" }: {
  initial: VisualTemplate; functions: string[]; onSubmit: (template: VisualTemplate) => void; onCancel: () => void; label?: string;
}) {
  const [value, setValue] = useState<VisualTemplate>(initial);
  const [error, setError] = useState("");
  const patch = (next: Partial<VisualTemplate>) => { setValue(previous => ({ ...previous, ...next })); setError(""); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      // Raw editing is allowed, but only provably-damaging text is refused.
      if (value.kind === "condition" && value.rawWhen !== undefined) {
        const checked = validateConditionText(value.rawWhen);
        if (!checked.ok) { setError(checked.reason); return; }
      }
      printTemplate(value);
      onSubmit(value);
    }
    catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
  };
  return <form className="ks-graph-form" onSubmit={submit}>
    <h2>{PALETTE.find(item => item.kind === value.kind)?.label}</h2>
    {["dialogue", "narration", "choice", "note"].includes(value.kind) && <label className="ks-field">{value.kind === "note" ? "便签内容" : "内容"}<textarea autoFocus rows={4} maxLength={4000} value={value.text ?? ""} onChange={event => patch({ text: event.target.value })} /></label>}
    {["dialogue", "narration"].includes(value.kind) && <>
      <div className="ks-token-row"><span>插入称呼</span><button type="button" onClick={() => patch({ text: `${value.text ?? ""}{玩家}` })}>玩家</button><button type="button" onClick={() => patch({ text: `${value.text ?? ""}{角色}` })}>角色</button></div>
      <label className="ks-field">继续方式<select value={value.continuation ?? "line"} onChange={event => patch({ continuation: event.target.value as VisualTemplate["continuation"] })}><option value="line">换行后继续</option><option value="wait">等待玩家点击</option><option value="join">接在同一行</option></select></label>
    </>}
    {value.kind === "condition" && (value.rawWhen !== undefined
      ? <div className="ks-visual-condition">
          <p className="ks-help">这个条件不在词汇表里（比如复合条件、函数调用）。你可以直接改它——原样写入，工具不会替你改写：</p>
          <textarea className="ks-text-editor" aria-label="条件原文" rows={3} maxLength={CONDITION_TEXT_LIMIT} value={value.rawWhen} onChange={event => patch({ rawWhen: event.target.value })} />
          <button type="button" className="ks-secondary" onClick={() => patch({ rawWhen: undefined, when: { fieldId: "trust", operator: "gte", value: "100" } })}>改用词汇表里的条件</button>
        </div>
      : <VisualConditionFields value={value.when ?? { fieldId: "trust", operator: "gte", value: "100" }} onChange={when => patch({ when, rawWhen: undefined })} />)}
    {["choice", "random"].includes(value.kind) && <>
      {(value.options ?? ["选项一", "选项二"]).map((option, index, all) => <label className="ks-field" key={index}>分支 {index + 1}<div className="ks-graph-option"><input value={option} onChange={event => patch({ options: all.map((item, at) => at === index ? event.target.value : item) })} /><button type="button" aria-label={`删除选项 ${index + 1}`} disabled={all.length <= 2} onClick={() => patch({ options: all.filter((_, at) => at !== index) })}>×</button></div></label>)}
      <button type="button" className="ks-secondary" disabled={(value.options?.length ?? 2) >= 12} onClick={() => patch({ options: [...(value.options ?? ["选项一", "选项二"]), `选项 ${(value.options?.length ?? 2) + 1}`] })}>添加选项</button>
    </>}
    {value.kind === "loop" && <label className="ks-field">重复次数<input type="number" min={1} max={9999} value={value.count ?? 3} onChange={event => patch({ count: Number(event.target.value) })} /></label>}
    {value.kind === "call" && <label className="ks-field">调用函数<input list="ks-graph-functions" autoFocus value={value.functionName ?? ""} onChange={event => patch({ functionName: event.target.value })} /><datalist id="ks-graph-functions">{functions.map(name => <option key={name} value={name} />)}</datalist></label>}
    {value.kind === "effect" && <VisualStateFields withOperator value={value.state ?? { namespace: "CFLAG", entryId: "2", subject: "TARGET", operator: "+=", value: "1" }} onChange={state => patch({ state })} />}
    {value.kind === "switch" && <>
      <label className="ks-field">按什么分档
        <select value={value.selectorState ? "__state" : (value.selectorPreset ?? "RESULT")} onChange={event => {
          if (event.target.value === "__state") patch({ selectorPreset: undefined, selectorState: { namespace: "CFLAG", entryId: "2", subject: "TARGET" } });
          else patch({ selectorPreset: event.target.value, selectorState: undefined });
        }}>
          {SELECTOR_PRESETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          <option value="__state">用名称表里的状态…</option>
        </select>
      </label>
      {value.selectorState && <VisualStateFields withOperator={false} value={value.selectorState} onChange={selectorState => patch({ selectorState })} />}
    </>}
    {value.kind === "image" && <>
      <label className="ks-field">图片资源名<input value={value.resource ?? ""} onChange={event => patch({ resource: event.target.value })} /></label>
      <label className="ks-field">显示高度（行）<input type="number" min={0.2} max={16} step={0.1} value={(value.height ?? 600) / 100} onChange={event => patch({ height: Math.round(Number(event.target.value) * 100) })} /></label>
      <label className="ks-field">对齐<select value={value.alignment ?? "center"} onChange={event => patch({ alignment: event.target.value as VisualTemplate["alignment"] })}><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select></label>
    </>}
    {value.kind === "end" && <label className="ks-field">返回结果<select value={value.value ?? "1"} onChange={event => patch({ value: event.target.value })}>{RETURN_VALUES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
    {value.kind === "wait" && <p>在此等待玩家点击后继续。</p>}
    {error && <p className="ks-source-error" role="alert">{error}</p>}
    <div className="ks-modal__actions"><button className="ks-secondary" type="button" onClick={onCancel}>取消</button><button className="ks-primary" type="submit">{label}</button></div>
  </form>;
}
