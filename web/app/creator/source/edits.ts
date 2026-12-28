/**
 * Edit ledger.
 *
 * Anchor ids embed a line number, which drifts as soon as anything above them
 * changes. So a recorded edit is stored as a *re-locatable* reference —
 * (file, function, ordinal, fingerprint) — and the ledger is **replayed** from
 * the untouched original every time instead of being applied incrementally.
 *
 * That gives three properties the tool needs: undo is dropping the last record,
 * a stale reference is detected rather than silently mis-applied, and the
 * original file is never mutated.
 */
import { applyEdits, describePatch, render, scanKojoSource, stripComment, type Anchor, type KojoSourceFile, type SourceEdit } from "#kojo-source";
import { buildCondition, parseCondition, validateConditionText } from "./conditions.js";
import { byteLines, encodeErb, joinBytes } from "./encoding.js";
import type { LoadedFile } from "./model.js";
import { validateProse } from "./text.js";
export { validateProse } from "./text.js";
import { editSourceGraph, type ProjectVisualAction } from "./graph-operations.js";
import { parseSourceSyntax, renderSyntax, syntaxLines } from "./graph.js";

export interface AnchorRef {
  file: string;
  functionName: string;
  /** Position among the function's anchors at record time. */
  ordinal: number;
  /** `length-hash` fingerprint of the anchor's original text. */
  expect: string;
  scope?: string;
}

export type EditKind = "replace-text" | "set-condition" | "insert-branch" | "insert-after" | "graph";

export interface EditRecord {
  id: string;
  kind: EditKind;
  ref: AnchorRef;
  /** New prose for `replace-text` (without the print keyword). */
  text?: string;
  /** Condition expression for `set-condition` / `insert-branch`. */
  condition?: string;
  /** True when `condition` is the author's own text, not vocabulary output.
   *  Vocabulary edits stay strictly gated; raw edits are the author's call and
   *  only have to pass `validateConditionText`. */
  raw?: boolean;
  graph?: { snapshot: string; action: ProjectVisualAction };
  /** Label shown in the ledger. */
  label: string;
  createdAt: string;
}

export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}-${hash.toString(16).padStart(8, "0")}`;
}

export function makeRef(file: string, functionName: string, ordinal: number, anchor: Anchor, scanned?: KojoSourceFile): AnchorRef {
  return { file, functionName, ordinal, expect: fingerprint(anchor.raw), scope: scanned ? fingerprint(anchorsOf(scanned, functionName).map(item => item.raw).join("")) : undefined };
}

function anchorsOf(file: KojoSourceFile, functionName: string): Anchor[] {
  const fn = file.functions.find(item => item.name === functionName);
  if (!fn) return [];
  const wanted = new Set(fn.anchorIds);
  return file.anchors.filter(anchor => wanted.has(anchor.id)).sort((a, b) => a.startLine - b.startLine);
}

/** Re-locate a recorded anchor, preferring the ordinal and falling back to a
 *  unique text match (insertions can shift ordinals inside the same function). */
export function resolveRef(file: KojoSourceFile, ref: AnchorRef): { anchor: Anchor | null; reason?: string } {
  if (file.file !== ref.file) return { anchor: null, reason: "文件引用不匹配" };
  const anchors = anchorsOf(file, ref.functionName);
  if (!anchors.length) return { anchor: null, reason: `找不到函数 ${ref.functionName}` };
  const atOrdinal = anchors[ref.ordinal];
  const matches = anchors.filter(anchor => fingerprint(anchor.raw) === ref.expect);
  if (ref.scope && matches.length > 1 && ref.scope !== fingerprint(anchors.map(item => item.raw).join(""))) return { anchor: null, reason: "函数结构已改变且有重复原文，无法确定位置" };
  if (atOrdinal && fingerprint(atOrdinal.raw) === ref.expect) return { anchor: atOrdinal };
  if (matches.length === 1) return { anchor: matches[0]! };
  if (matches.length > 1) return { anchor: null, reason: "原文有多处相同，无法确定位置" };
  return { anchor: null, reason: "节点原文已改变，这条编辑已失效" };
}

const PRINT = /^(\s*)(PRINT(?:FORMDW|FORMDL|FORMD|FORML|FORMW|FORMS|FORM|FORMC|DL|DW|D|L|W|S|C)?|PRINTL|HTML_PRINT|HPH_PRINT)\b\s?/i;

export function canEditProse(anchor: Anchor): boolean {
  return anchor.kind === "emit" && !anchor.opaque && !anchor.inert && !anchor.note
    && /^\s*PRINT(?:FORM(?:D[WL]?|[WL]?)|[DWL]?)?(?:\s|$)/i.test(anchor.raw.trimEnd());
}

/** Rebuild an `emit` line with new prose, keeping indent and print keyword. */
export function replaceEmitText(anchor: Anchor, text: string): string {
  const first = anchor.raw.split(/\r?\n/, 1)[0] ?? "";
  const match = PRINT.exec(first);
  const eol = anchor.raw.includes("\r\n") ? "\r\n" : "\n";
  if (!match) throw new Error("无法保留原有打印形式");
  const [, indent, keyword] = match;
  if (/\{玩家\}|\{角色\}/.test(text) && !keyword!.toUpperCase().includes("FORM")) throw new Error("该打印形式不支持称呼占位符");
  const prose = text.replaceAll("{玩家}", "%CALLNAME:MASTER%").replaceAll("{角色}", "%CALLNAME:TARGET%");
  const code = stripComment(first);
  const comment = first.slice(code.length);
  return `${indent}${keyword}${prose ? ` ${prose}` : ""}${comment ? ` ${comment}` : ""}${eol}`;
}

/** Rebuild an `IF` / `ELSEIF` line with a new condition. */
export function replaceCondition(anchor: Anchor, condition: string): string {
  const first = anchor.raw.split(/\r?\n/, 1)[0] ?? "";
  const indent = /^(\s*)/.exec(first)?.[1] ?? "";
  const keyword = anchor.kind === "elseif" ? "ELSEIF" : anchor.kind === "if" ? "IF" : "IF";
  const eol = anchor.raw.includes("\r\n") ? "\r\n" : "\n";
  const comment = first.slice(stripComment(first).length);
  return `${indent}${keyword} ${condition}${comment ? ` ${comment}` : ""}${eol}`;
}

/** Where a new `ELSEIF` branch may legally be inserted inside a block. */
export function branchInsertionPoint(file: KojoSourceFile, ifAnchor: Anchor): { anchor: Anchor | null; indent: string; reason?: string } {
  if (ifAnchor.kind !== "if") return { anchor: null, indent: "", reason: "只能在 IF 上加分支" };
  const closer = file.anchors.find(anchor => anchor.id === ifAnchor.closer);
  if (!closer) return { anchor: null, indent: "", reason: "这个 IF 没有配对的 ENDIF" };
  const closingElse = file.anchors.find(anchor =>
    anchor.role === "block-branch" && anchor.kind === "else" && anchor.opener === ifAnchor.id);
  // A branch after ELSE would be unreachable, so insert before the ELSE instead.
  const target = closingElse ?? closer;
  const indent = /^(\s*)/.exec(ifAnchor.raw)?.[1] ?? "";
  return { anchor: target, indent };
}

const PRINT_KEYWORD = /^\s*(PRINT(?:FORMDW|FORMDL|FORMD|FORML|FORMW|FORMS|FORM|FORMC|DL|DW|D|L|W|S|C)?|PRINTL|HTML_PRINT|HPH_PRINT)\b/i;

/** Reuse the print form the surrounding block already uses, so an inserted
 *  branch reads like its neighbours instead of inventing a new style. */
export function dominantPrintForm(file: KojoSourceFile, blockAnchor: Anchor): string {
  const closer = file.anchors.find(anchor => anchor.id === blockAnchor.closer);
  const end = closer?.startLine ?? blockAnchor.startLine + 1;
  const counts = new Map<string, number>();
  for (const anchor of file.anchors) {
    if (anchor.kind !== "emit" || anchor.startLine <= blockAnchor.startLine || anchor.startLine >= end) continue;
    const keyword = PRINT_KEYWORD.exec(anchor.raw)?.[1]?.toUpperCase();
    if (keyword && keyword.startsWith("PRINT")) counts.set(keyword, (counts.get(keyword) ?? 0) + 1);
  }
  let best = "PRINTFORMDW";
  let bestCount = 0;
  for (const [keyword, count] of counts) if (count > bestCount) { best = keyword; bestCount = count; }
  return best;
}

export interface PatchedFile {
  file: string;
  text: string;
  scanned: KojoSourceFile;
  bytes?: Uint8Array;
  /** Edits that could not be re-located, with the reason. */
  stale: Array<{ record: EditRecord; reason: string }>;
}

export function isEditRecord(value: unknown): value is EditRecord {
  if (!value || typeof value !== "object") return false;
  const item = value as EditRecord;
  return typeof item.id === "string" && typeof item.label === "string" && typeof item.createdAt === "string"
    && ["replace-text", "set-condition", "insert-branch", "insert-after", "graph"].includes(item.kind)
    && !!item.ref && typeof item.ref.file === "string" && typeof item.ref.functionName === "string"
    && Number.isInteger(item.ref.ordinal) && item.ref.ordinal >= 0 && typeof item.ref.expect === "string"
    && (item.ref.scope === undefined || typeof item.ref.scope === "string")
    && (item.text === undefined || typeof item.text === "string") && (item.condition === undefined || typeof item.condition === "string")
    && (item.raw === undefined || typeof item.raw === "boolean")
    && (item.kind !== "graph" || !!item.graph && typeof item.graph.snapshot === "string" && !!item.graph.action && typeof item.graph.action.op === "string");
}

/** Accept both the browser's JSON array and the exported JSONL ledger. */
export function parseLedger(text: string): EditRecord[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const value: unknown = trimmed.startsWith("[") ? JSON.parse(trimmed) : trimmed.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  if (!Array.isArray(value) || !value.every(isEditRecord)) throw new Error("编辑台账格式无效");
  return value;
}

/** One printer/validator for manual editing, AI review, ledger replay and export. */
export function recordEdits(scanned: KojoSourceFile, record: EditRecord): SourceEdit[] {
  if (!isEditRecord(record)) throw new Error("编辑记录格式无效");
  const located = resolveRef(scanned, record.ref);
  if (!located.anchor) throw new Error(located.reason);
  const anchor = located.anchor;
  const definitions = scanned.anchors.filter(item => item.role === "declaration" && /^@([^\s(,;]+)/.exec(item.raw.trim())?.[1] === record.ref.functionName);
  if (definitions.length !== 1) throw new Error("函数名重复，不能确定编辑入口");
  if (record.kind === "graph") {
    if (!record.graph || anchor.role !== "declaration") throw new Error("流程编辑必须定位到函数入口");
    if (anchor.inert || anchor.note) throw new Error("不生效或结构异常的函数不能调整流程");
    const original = parseSourceSyntax(scanned, record.ref.functionName);
    if (fingerprint(renderSyntax(original)) !== record.graph.snapshot) throw new Error("流程编辑对应的函数已改变，请重新操作");
    if (original.endLine - original.declaration.startLine > 20000) throw new Error("这个函数超过两万行，请先拆分函数再调整流程");
    const edited = editSourceGraph(original, record.graph.action);
    return [{ kind: "replace-range", anchorId: anchor.id, endLine: original.endLine, lines: syntaxLines(edited) }];
  }
  if (anchor.opaque || anchor.inert || anchor.note) throw new Error("不能编辑不透明、不生效或结构异常的节点");
  if (record.kind === "replace-text" || record.kind === "insert-after") {
    if (!canEditProse(anchor)) throw new Error("这个节点不是可编辑的纯文本打印语句");
    validateProse(record.text, record.kind === "insert-after");
    if (record.kind === "replace-text") return [{ kind: "replace", anchorId: anchor.id, text: replaceEmitText(anchor, record.text) }];
    const anchors = anchorsOf(scanned, record.ref.functionName);
    if (anchors[anchors.findIndex(item => item.id === anchor.id) - 1]?.kind === "sif") throw new Error("SIF 单行条件后的文本不能直接追加，请使用完整 IF 分支");
    return [{ kind: "insert-after", anchorId: anchor.id, lines: record.text.split("\n").map(line => replaceEmitText(anchor, line).trimEnd()) }];
  }
  if (anchor.kind !== "if" && anchor.kind !== "elseif") throw new Error("只能修改 IF/ELSEIF 条件");
  // Vocabulary conditions must round-trip exactly (so the studio and the AI can
  // never invent an expression). An author writing their own condition sets
  // `raw`, and then only provably-damaging text is refused.
  if (record.raw) {
    const checked = validateConditionText(record.condition ?? "");
    if (!checked.ok) throw new Error(checked.reason);
  } else {
    const spec = parseCondition(record.condition ?? "");
    if (!spec || buildCondition(spec) !== record.condition) throw new Error("条件必须完整来自白名单");
  }
  if (record.kind === "set-condition") return [{ kind: "replace", anchorId: anchor.id, text: replaceCondition(anchor, record.condition!) }];
  validateProse(record.text, true);
  const point = branchInsertionPoint(scanned, anchor);
  if (!point.anchor) throw new Error(point.reason);
  const keyword = dominantPrintForm(scanned, anchor);
  const body = { ...anchor, raw: `${point.indent}\t${keyword} \n` };
  return [{ kind: "insert-before", anchorId: point.anchor.id, lines: [
    `${point.indent}ELSEIF ${record.condition}`,
    ...record.text.split("\n").map(line => replaceEmitText(body, line).trimEnd()),
  ] }];
}

export function previewRecord(scanned: KojoSourceFile, record: EditRecord): string[] {
  const result = applyEdits(scanned, recordEdits(scanned, record));
  if (!result.verification.ok) throw new Error("补丁影响到了目标之外的行");
  return describePatch(scanned, result);
}

/** Replay every edit recorded for one file against its untouched original. */
export function replayEdits(base: LoadedFile, records: readonly EditRecord[]): PatchedFile {
  let text = render(base.scanned);
  let scanned = base.scanned;
  let bytes = base.originalBytes;
  const stale: PatchedFile["stale"] = [];

  for (const record of records) {
    if (record.ref.file !== base.file) continue;
    let edits: SourceEdit[];
    try { edits = recordEdits(scanned, record); }
    catch (error) { stale.push({ record, reason: error instanceof Error ? error.message : String(error) }); continue; }
    const result = applyEdits(scanned, edits);
    if (!result.verification.ok) { stale.push({ record, reason: "补丁影响到了目标之外的行" }); continue; }
    if (bytes) {
      try {
        const chunks = byteLines(bytes);
        for (const edit of [...edits].sort((a, b) => {
          const line = (id: string) => scanned.anchors.find(item => item.id === id)!.startLine;
          return line(b.anchorId) - line(a.anchorId);
        })) {
          const anchor = scanned.anchors.find(item => item.id === edit.anchorId)!;
          const eol = scanned.lines[anchor.startLine - 1]!.eol;
          const insertEol = eol || scanned.lines.find(item => item.eol)?.eol || "\n";
          if (edit.kind === "replace-range") {
            const replacement = edit.lines.map(item => item.originalLine === undefined ? encodeErb(item.text + item.eol, base.encoding) : chunks[item.originalLine - 1]!);
            chunks.splice(anchor.startLine - 1, edit.endLine - anchor.startLine + 1, ...replacement);
          } else if (edit.kind === "replace") chunks.splice(anchor.startLine - 1, anchor.endLine - anchor.startLine + 1, encodeErb(edit.text.replace(/\r?\n$/, eol), base.encoding));
          else if (edit.kind === "insert-before" || edit.kind === "insert-after") {
            chunks.splice(edit.kind === "insert-before" ? anchor.startLine - 1 : anchor.endLine, 0, encodeErb(`${edit.kind === "insert-after" && !eol ? insertEol : ""}${edit.lines.map(line => `${line}${insertEol}`).join("")}`, base.encoding));
          }
        }
        const nextBytes = joinBytes(chunks);
        if (new TextDecoder(base.encoding, { fatal: true, ignoreBOM: true }).decode(nextBytes) !== result.text) throw new Error("字节补丁与文本预览不一致");
        bytes = nextBytes;
      } catch (error) { stale.push({ record, reason: error instanceof Error ? error.message : String(error) }); continue; }
    }
    text = result.text;
    scanned = scanKojoSource(base.file, text, base.encoding);
  }

  return { file: base.file, text, scanned, bytes, stale };
}

/** Replay across a whole pack; files without edits keep their original text. */
export function replayPack(files: readonly LoadedFile[], records: readonly EditRecord[]): Map<string, PatchedFile> {
  const byFile = new Map<string, EditRecord[]>();
  for (const record of records) byFile.set(record.ref.file, [...(byFile.get(record.ref.file) ?? []), record]);
  const out = new Map<string, PatchedFile>();
  for (const file of files) out.set(file.file, replayEdits(file, byFile.get(file.file) ?? []));
  return out;
}

export function makeGraphRecord(scanned: KojoSourceFile, functionName: string, action: ProjectVisualAction, label: string): EditRecord {
  const syntax = parseSourceSyntax(scanned, functionName);
  return { id: "graph-preview", kind: "graph", createdAt: "", label, ref: makeRef(scanned.file, functionName, 0, syntax.declaration, scanned),
    graph: { snapshot: fingerprint(renderSyntax(syntax)), action } };
}
