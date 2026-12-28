/**
 * Read-only structural outline of one kojo function.
 *
 * This is the "branch structure at a glance" view: the anchor list rendered as
 * an indented outline, so `IF / ELSEIF / ELSE / ENDIF` and
 * `SELECTCASE / CASE / ENDSELECT` read the same way they do in the source —
 * except that opaque data blocks collapse to a single line.
 */
import { stripComment, type Anchor } from "#kojo-source";
import type { PackEntry } from "./model.js";
import { readableExpression } from "./conditions.js";

const KIND_LABELS: Record<string, string> = {
  if: "条件", elseif: "否则如果", else: "否则", endif: "条件结束",
  selectcase: "分歧", case: "分支", caseelse: "其他分支", endselect: "分歧结束",
  sif: "单行条件", datalist: "数据表", endlist: "数据表结束", enddata: "数据表结束",
  dataform: "数据行", emit: "文本", call: "调用", return: "返回",
  assignment: "赋值", setcolor: "颜色", setbit: "置位", clearbit: "清位",
  varset: "变量设置", wait: "等待", label: "标签", directive: "指令",
  declaration: "函数", raw: "未识别",
};

const ROLE_CLASS: Record<string, string> = {
  "block-open": "is-open",
  "block-branch": "is-branch",
  "block-close": "is-close",
};

/** Strip the print keyword so the outline shows prose, not code. */
export function previewText(anchor: Anchor): string {
  const firstLine = anchor.raw.split(/\r?\n/, 1)[0] ?? "";
  const withoutKeyword = firstLine
    .replace(/^\s*(?:PRINT(?:FORMDW|FORMDL|FORMD|FORML|FORMW|FORMS|FORM|FORMC|DL|DW|D|L|W|S|C)?|PRINTL|HTML_PRINT|HPH_PRINT)\b/i, "")
    .replace(/^\s*/, "");
  return withoutKeyword.length > 96 ? `${withoutKeyword.slice(0, 96)}…` : withoutKeyword;
}

function AnchorRow({ anchor, selected, onSelect }: { anchor: Anchor; selected: boolean; onSelect: (anchor: Anchor) => void }) {
  const label = KIND_LABELS[anchor.kind] ?? anchor.kind;
  const code = stripComment(anchor.raw).trim();
  const payload = code.replace(/^\S+\s*/, "");
  const body = anchor.kind === "emit" ? previewText(anchor)
    : ["if", "elseif", "sif"].includes(anchor.kind) ? readableExpression(payload)
    : ["else", "endif", "endselect", "endlist"].includes(anchor.kind) ? "" : payload || code;
  return (
    <button
      type="button"
      className={`ks-outline__row ${ROLE_CLASS[anchor.role] ?? "is-statement"} ${anchor.opaque ? "is-opaque" : ""} ${selected ? "is-selected" : ""}`}
      style={{ paddingLeft: `${10 + Math.min(anchor.depth, 12) * 14}px` }}
      onClick={() => onSelect(anchor)}
      title={`${anchor.file}:${anchor.startLine}`}
    >
      <span className="ks-outline__kind">{label}</span>
      <span className="ks-outline__text">{body || <i>—</i>}</span>
      <span className="ks-outline__line">{anchor.startLine}</span>
    </button>
  );
}

/** Build the render list, collapsing long runs of opaque data rows. */
function buildRows(anchors: readonly Anchor[]): Array<{ anchor: Anchor; run: number }> {
  const rows: Array<{ anchor: Anchor; run: number }> = [];
  let buffer: Anchor[] = [];
  const flush = () => {
    if (!buffer.length) return;
    if (buffer.length > 2) rows.push({ anchor: buffer[0]!, run: buffer.length });
    else for (const anchor of buffer) rows.push({ anchor, run: 1 });
    buffer = [];
  };
  for (const anchor of anchors) {
    if (anchor.opaque && anchor.kind === "dataform") { buffer.push(anchor); continue; }
    flush();
    rows.push({ anchor, run: 1 });
  }
  flush();
  return rows;
}

export default function StructureOutline({ entry, selectedAnchorId, onSelect }: {
  entry: PackEntry;
  selectedAnchorId: string | null;
  onSelect: (anchor: Anchor) => void;
}) {
  const rows = buildRows(entry.anchors);
  return (
    <div className="ks-outline">
      <div className="ks-outline__head">
        <code>{entry.file}:{entry.declLine}</code>
        <span>{entry.anchors.length} 个结构节点</span>
      </div>
      <div className="ks-outline__body">
        {rows.map(({ anchor, run }) => run > 1
          ? (
            <div key={anchor.id} className="ks-outline__row is-statement is-opaque" style={{ paddingLeft: `${10 + anchor.depth * 14}px` }}>
              <span className="ks-outline__kind">数据行</span>
              <span className="ks-outline__text"><i>连续 {run} 行数据（原样保留，不可编辑）</i></span>
              <span className="ks-outline__line">{anchor.startLine}</span>
            </div>
          )
          : <AnchorRow key={anchor.id} anchor={anchor} selected={anchor.id === selectedAnchorId} onSelect={onSelect} />)}
      </div>
    </div>
  );
}
