/**
 * Node editor — the editing half of the right panel.
 *
 * Three operations, each of which previews the exact lines it will write
 * *before* it is accepted, so an author never applies a change blind:
 *   改文本   emit nodes        → replaces the prose, keeps keyword and indent
 *   改条件   IF / ELSEIF       → rebuilds the condition from the whitelist
 *   加分支   IF with a closer  → inserts an ELSEIF + body before ELSE/ENDIF
 *
 * Nothing here can produce free-form code: text is prose, conditions come from
 * `conditions.ts`, and the only structural edit is a branch insertion.
 * The parent renders this with `key={anchor.id}` so switching nodes resets the
 * draft state.
 */
import { useMemo, useState } from "react";
import { stripComment, type Anchor, type KojoSourceFile } from "#kojo-source";
import { branchInsertionPoint, canEditProse, previewRecord, type AnchorRef, type EditRecord } from "./edits.js";
import { buildCondition, CONDITION_TEXT_LIMIT, CONDITION_FIELDS, describeCondition, OPERATORS, parseCondition, readableExpression, SEASON_VALUES, TIME_VALUES, validateConditionText, type ConditionSpec } from "./conditions.js";
import { Icon } from "../icons.js";

type Operation = "replace-text" | "set-condition" | "insert-branch";

export interface EditorContext {
  file: string;
  functionName: string;
  ordinal: number;
  scanned: KojoSourceFile;
}

interface Props {
  anchor: Anchor;
  /** Must not be called `ref`: React reserves that prop name for DOM refs. */
  anchorRef: AnchorRef;
  context: EditorContext;
  onRecord: (record: Omit<EditRecord, "id" | "createdAt">) => void;
}

/** The prose of an `emit` anchor, without indent or print keyword. */
function emitProse(anchor: Anchor): string {
  return stripComment(anchor.raw.trimEnd()).trimEnd().replace(/^\s*(?:PRINT(?:FORMDW|FORMDL|FORMD|FORML|FORMW|FORMS|FORM|FORMC|DL|DW|D|L|W|S|C)?|PRINTL|HTML_PRINT|HPH_PRINT)\b\s?/i, "")
    .replaceAll("%CALLNAME:MASTER%", "{玩家}").replaceAll("%CALLNAME:TARGET%", "{角色}");
}

/** The boolean expression of an `IF` / `ELSEIF` anchor. */
function ifExpression(anchor: Anchor): string {
  return anchor.raw.replace(/^\s*(?:ELSE)?IF\s*/i, "").replace(/\r?\n$/, "").trim();
}

function ConditionPicker({ spec, onChange }: { spec: ConditionSpec; onChange: (next: ConditionSpec) => void }) {
  const field = CONDITION_FIELDS.find(item => item.id === spec.fieldId) ?? CONDITION_FIELDS[0]!;
  const values = field.id === "season" ? SEASON_VALUES : field.id === "time" ? TIME_VALUES : null;
  return (
    <div className="ks-cond">
      <select aria-label="条件字段" value={field.id} onChange={event => {
        const next = CONDITION_FIELDS.find(item => item.id === event.target.value)!;
        onChange({ fieldId: next.id, operator: next.defaultOperator, value: next.defaultValue });
      }}>
        {(["关系", "状态", "时间", "指令"] as const).map(group => (
          <optgroup key={group} label={group}>
            {CONDITION_FIELDS.filter(item => item.group === group).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </optgroup>
        ))}
      </select>
      {field.kind === "number" && <>
        <select aria-label="比较方式" value={spec.operator ?? field.defaultOperator} onChange={event => onChange({ ...spec, operator: event.target.value as ConditionSpec["operator"] })}>
          {OPERATORS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {values
          ? <select aria-label="取值" value={spec.value ?? field.defaultValue} onChange={event => onChange({ ...spec, value: event.target.value })}>
              {values.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          : <input aria-label="取值" type="text" inputMode="numeric" value={spec.value ?? field.defaultValue ?? ""} onChange={event => onChange({ ...spec, value: event.target.value.replace(/[^0-9-]/g, "") })} />}
      </>}
    </div>
  );
}

export default function SourceEditor({ anchor, anchorRef, context, onRecord }: Props) {
  const canReplaceText = canEditProse(anchor);
  const canSetCondition = (anchor.kind === "if" || anchor.kind === "elseif") && !anchor.opaque && !anchor.inert && !anchor.note;
  const branchPoint = anchor.kind === "if" ? branchInsertionPoint(context.scanned, anchor) : null;
  const canBranch = canSetCondition && Boolean(branchPoint?.anchor);

  const [operation, setOperation] = useState<Operation>(canReplaceText ? "replace-text" : canSetCondition ? "set-condition" : "insert-branch");
  const [text, setText] = useState(() => emitProse(anchor));
  /**
   * A condition the vocabulary cannot express is **not** replaced by a default.
   * `parsed` stays null, the form shows the author's real text, and `replaceRaw`
   * has to be set deliberately before anything is written back.
   */
  const parsed = useMemo<ConditionSpec | null>(() => parseCondition(ifExpression(anchor)), [anchor]);
  const rawExpression = useMemo(() => ifExpression(anchor), [anchor]);
  /**
   * The vocabulary is a convenience, not a gate: an author who knows what the
   * expression means can write it themselves. Raw mode is the default when the
   * vocabulary cannot express what is already there, and never rewrites the
   * author's text.
   */
  const [mode, setMode] = useState<"vocabulary" | "raw">(() => (parsed === null ? "raw" : "vocabulary"));
  const [rawText, setRawText] = useState(() => rawExpression);
  const [condition, setCondition] = useState<ConditionSpec>(() => parsed ?? { fieldId: "trust", operator: "gte", value: "100" });
  const [branchText, setBranchText] = useState("");

  const rawCheck = useMemo(() => validateConditionText(rawText), [rawText]);

  const draft = useMemo(() => {
    try {
      const allowed = operation === "replace-text" ? canReplaceText : operation === "set-condition" ? canSetCondition : canBranch;
      if (!allowed) return { record: null, preview: null, error: "" };
      const useRaw = operation === "set-condition" && mode === "raw";
      const conditionText = useRaw ? rawText.trim() : buildCondition(condition);
      const record: EditRecord = { id: "preview", createdAt: "", kind: operation, ref: anchorRef,
        text: operation === "replace-text" ? text : operation === "insert-branch" ? branchText : undefined,
        condition: operation === "replace-text" ? undefined : conditionText,
        raw: useRaw || undefined,
        label: operation === "replace-text" ? `改文本：${text.slice(0, 24) || "（清空）"}` : `${operation === "set-condition" ? "改条件" : "加分支"}：${useRaw ? conditionText : describeCondition(condition)}` };
      return { record, preview: previewRecord(context.scanned, record), error: "" };
    } catch (error) { return { record: null, preview: null, error: error instanceof Error ? error.message : String(error) }; }
  }, [anchorRef, context.scanned, operation, text, condition, branchText, canReplaceText, canSetCondition, canBranch, mode, rawText]);
  const preview = draft.preview;

  const commit = () => {
    if (draft.record) onRecord(draft.record);
  };

  const existing = canSetCondition ? readableExpression(ifExpression(anchor)) : null;
  const label = ({ function: "函数入口", emit: "文本", if: "条件分支", elseif: "条件分支", call: "调用口上", return: "返回", assignment: "数值操作" } as Record<string, string>)[anchor.kind] ?? "口上节点";

  return (
    <div className="ks-editor">
      <div className="ks-anchor-meta">
        <span className="ks-anchor-meta__kind">{label}</span>
        <span>嵌套 {anchor.depth} 层</span>
        {anchor.opaque && <span className="ks-tag">原样保留</span>}
        {anchor.inert && <span className="ks-tag">不生效区</span>}
      </div>
      <button type="button" className="ks-secondary ks-locate" onClick={() => void navigator.clipboard?.writeText(`${anchor.file}:${anchor.startLine}`)}>
        <Icon name="copy" size={14} />{anchor.file}:{anchor.startLine}
      </button>
      <details className="ks-source-code-details"><summary>查看原文</summary><pre className="ks-anchor-raw">{anchor.raw.trimEnd()}</pre></details>

      {anchor.opaque || anchor.inert || anchor.note || !canReplaceText && !canSetCondition && !canBranch
        ? <>
            <p className="ks-source__hint">在画布上选择「编辑组件」查看可调整的属性。</p>
          </>
        : <>
            <div className="ks-op-switch" role="tablist" aria-label="编辑方式">
              {canReplaceText && <button type="button" role="tab" aria-selected={operation === "replace-text"} onClick={() => setOperation("replace-text")}>改文本</button>}
              {canSetCondition && <button type="button" role="tab" aria-selected={operation === "set-condition"} onClick={() => setOperation("set-condition")}>改条件</button>}
              {canBranch && <button type="button" role="tab" aria-selected={operation === "insert-branch"} onClick={() => setOperation("insert-branch")}>加分支</button>}
            </div>

            {(operation === "set-condition" || operation === "insert-branch") && <>
              {existing && <p className="ks-source__hint">当前条件：{existing}</p>}
              {operation === "set-condition" && <>
                <div className="ks-op-switch" role="tablist" aria-label="条件编辑方式">
                  <button type="button" role="tab" aria-selected={mode === "vocabulary"} onClick={() => setMode("vocabulary")}>词汇表</button>
                  <button type="button" role="tab" aria-selected={mode === "raw"} onClick={() => setMode("raw")}>原文</button>
                </div>
                {mode === "raw"
                  ? <label className="ks-field">条件原文
                      <textarea className="ks-text-editor" aria-label="条件原文" rows={3} maxLength={CONDITION_TEXT_LIMIT} value={rawText} onChange={event => setRawText(event.target.value)} />
                    </label>
                  : <><p className="ks-field-label">条件</p><ConditionPicker spec={condition} onChange={setCondition} /></>}
                {mode === "raw" && !rawCheck.ok && <p className="ks-form-error" role="alert">{rawCheck.reason}</p>}
                {mode === "raw" && rawCheck.ok && <p className="ks-help">原样写入，工具不会替你改写。分号会被游戏当注释，所以不允许。</p>}
              </>}
              {operation === "insert-branch" && <><p className="ks-field-label">条件</p><ConditionPicker spec={condition} onChange={setCondition} /></>}
            </>}

            {operation === "replace-text" && (
              <label className="ks-field">文本
                <textarea className="ks-text-editor" value={text} rows={4} onChange={event => setText(event.target.value)} />
              </label>
            )}

            {operation === "insert-branch" && (
              <label className="ks-field">这条分支要说的话
                <textarea className="ks-text-editor" value={branchText} rows={3} onChange={event => setBranchText(event.target.value)} />
              </label>
            )}

            {preview
              ? <>
                  <p className="ks-field-label">将写入</p>
                  <pre className="ks-anchor-preview-block">{preview.join("\n")}</pre>
                </>
              : <p className="ks-source__hint">这个节点不能{cannotReason(operation)}。</p>}
            {draft.error && <p role="alert" className="ks-source-error">{draft.error}</p>}

            <div className="ks-editor__actions">
              <button type="button" className="ks-primary" onClick={commit} disabled={!preview?.length}><Icon name="check" size={14} />采用这条编辑</button>
            </div>
          </>}
    </div>
  );
}

function cannotReason(operation: Operation): string {
  if (operation === "replace-text") return "改文本（只有台词与旁白可以）";
  if (operation === "set-condition") return "改条件";
  return "加分支（需要配对的条件块）";
}
