/** Lossless structured source projection. The graph is a view of the source,
 * not a replacement interpreter: every physical line survives projection. */
import { stripComment, type Anchor, type KojoSourceFile, type SourcePatchLine } from "#kojo-source";
import { readableExpression } from "./conditions.js";

export type VisualKind = "entry" | "dialogue" | "narration" | "condition" | "choice" | "random" | "switch" | "branch" | "loop" | "join" | "call" | "jump" | "label" | "effect" | "image" | "wait" | "data" | "note" | "end" | "raw";
export interface SyntaxArm { id: string; marker?: SourcePatchLine; anchor?: Anchor; children: SyntaxUnit[] }
export interface SyntaxUnit {
  id: string;
  anchor?: Anchor;
  kind: VisualKind;
  lines: SourcePatchLine[];
  arms?: SyntaxArm[];
  close?: SourcePatchLine;
  closeAnchor?: Anchor;
  protected: boolean;
}
export interface SourceSyntax {
  file: KojoSourceFile;
  functionName: string;
  declaration: Anchor;
  head: SourcePatchLine;
  endLine: number;
  children: SyntaxUnit[];
  issues: string[];
}
export interface GraphPort { id: string; label: string }
export interface VisualNode {
  id: string;
  unitId: string;
  armId?: string;
  kind: VisualKind;
  title: string;
  text: string;
  line: number;
  anchor?: Anchor;
  depth: number;
  position: { x: number; y: number };
  ports: GraphPort[];
  protected: boolean;
  /** One card can own several consecutive outputs, without changing source units. */
  unitIds?: string[];
  outputs?: Array<{ id: string; kind: "dialogue" | "narration"; text: string; line: number; wait: boolean }>;
}
export interface VisualEdge { id: string; source: string; target: string; port: string; label?: string; loop?: boolean }
export interface SourceGraph { syntax: SourceSyntax; nodes: VisualNode[]; edges: VisualEdge[] }

export const VISUAL_LABELS: Record<VisualKind, string> = {
  entry: "入口", dialogue: "台词", narration: "旁白", condition: "条件", choice: "玩家选择", random: "随机分支",
  switch: "多路分支", branch: "分支", loop: "循环", join: "汇合", call: "调用", jump: "跳转", label: "标签",
  effect: "数值操作", image: "图片", wait: "等待", data: "文本差分", note: "便签", end: "返回", raw: "原文块",
};

export function codeOf(line: SourcePatchLine | undefined): string { return stripComment(line?.text ?? "").trim(); }
export function proseOf(raw: string): string {
  return stripComment(raw.trimEnd()).trim().replace(/^PRINT(?:FORM(?:D[WL]?|[WLC]?)|[DWL]?)?\s*/i, "")
    .replaceAll("%CALLNAME:MASTER%", "{玩家}").replaceAll("%CALLNAME:TARGET%", "{角色}");
}
export function kindOf(anchor: Anchor | undefined, line: SourcePatchLine): VisualKind {
  const code = codeOf(line);
  if (/^\s*;/.test(line.text) || !code) return "note";
  if (anchor?.kind === "function") return "entry";
  if (anchor?.kind === "if" || anchor?.kind === "elseif" || anchor?.kind === "sif") return "condition";
  if (anchor?.kind === "selectcase") return /^SELECTCASE\s+RAND\s*:/i.test(code) ? "random" : /^SELECTCASE\s+RESULT\s*$/i.test(code) ? "choice" : "switch";
  if (["for", "while", "repeat", "do"].includes(anchor?.kind ?? "")) return "loop";
  if (anchor?.role === "block-branch") return "branch";
  if (anchor?.role === "block-close") return "join";
  if (/^(?:TRY)?JUMP\b|^GOTO\b/i.test(code)) return "jump";
  if (/^\$[^\s]+$/.test(code) || anchor?.kind === "label") return "label";
  if (/^(?:CALL|TRYCALL)\s+PRINT_IMAGE\s*\(/i.test(code)) return "image";
  if (anchor?.kind === "call") return "call";
  if (/^RETURNF?\b/i.test(code)) return "end";
  if (/^(?:T?WAIT|WAITANYKEY|FORCEWAIT)\b/i.test(code)) return "wait";
  if (/^(?:PRINTDATA\w*|DATAFORM\w*|DATALIST)\b/i.test(code)) return "data";
  if (/^PRINTFORMD\w*\b|^PRINTD[WL]?\b/i.test(code)) return "narration";
  if (/^PRINT(?:FORM\w*|[LWC]?)\b/i.test(code)) return "dialogue";
  if (anchor?.kind === "assignment" || ["setbit", "clearbit", "varset", "cvarset"].includes(anchor?.kind ?? "")) return "effect";
  return "raw";
}

export function parseSourceSyntax(file: KojoSourceFile, functionName: string): SourceSyntax {
  const functions = file.functions.filter(fn => fn.name === functionName);
  const fn = functions[0];
  if (!fn || functions.length !== 1) throw new Error("找不到唯一的口上函数");
  const declaration = file.anchors.find(anchor => anchor.startLine === fn.declLine)!;
  const next = file.functions.filter(item => item.declLine > fn.declLine).sort((a, b) => a.declLine - b.declLine)[0];
  const endLine = next ? next.declLine - 1 : file.lines.length;
  const byLine = new Map(file.anchors.map(anchor => [anchor.startLine, anchor]));
  const byId = new Map(file.anchors.map(anchor => [anchor.id, anchor]));
  const physical = (start: number, end: number): SourcePatchLine[] => file.lines.slice(start - 1, end).map(line => ({ text: line.text, eol: line.eol, originalLine: line.no }));
  const parse = (start: number, end: number, level = 0): SyntaxUnit[] => {
    const units: SyntaxUnit[] = [];
    let line = start;
    while (line <= end) {
      const anchor = byLine.get(line);
      const head = physical(line, line)[0]!;
      const id = anchor?.id ?? `${file.file}:trivia:${line}`;
      const kind = kindOf(anchor, head);
      const protectedUnit = Boolean(anchor?.inert || anchor?.note || /^\s*(?:#|\[SKIP)/i.test(head.text));
      const close = anchor?.closer && anchor.closer !== anchor.id ? byId.get(anchor.closer) : undefined;
      if (anchor?.role === "block-open" && close && close.startLine <= end && level < 250) {
        const markers = file.anchors.filter(item => item.role === "block-branch" && item.opener === anchor.id && item.startLine < close.startLine);
        const bounds = [line, ...markers.map(marker => marker.startLine), close.startLine];
        const arms = bounds.slice(0, -1).map((bound, index): SyntaxArm => ({
          id: index === 0 ? `${id}:body` : markers[index - 1]!.id,
          marker: index ? physical(bound, bound)[0] : undefined,
          anchor: index ? markers[index - 1] : undefined,
          children: parse(bound + 1, bounds[index + 1]! - 1, level + 1),
        }));
        units.push({ id, anchor, kind, lines: [head], arms, close: physical(close.startLine, close.startLine)[0], closeAnchor: close, protected: protectedUnit });
        line = close.startLine + 1;
      } else if (anchor?.kind === "sif" && line < end) {
        const following = file.anchors.find(item => item.startLine > line && item.startLine <= end);
        if (following && following.role !== "block-open" && following.role !== "block-close" && following.role !== "block-branch") {
          units.push({ id, anchor, kind: "condition", lines: [head], arms: [{ id: `${id}:body`, children: parse(line + 1, following.endLine, level + 1) }], protected: protectedUnit });
          line = following.endLine + 1;
        } else { units.push({ id, anchor, kind, lines: [head], protected: true }); line++; }
      } else if (/^PRINTDATA\w*\b/i.test(codeOf(head))) {
        let last = line;
        while (last < end && !/^ENDDATA\b/i.test(codeOf(physical(last, last)[0]))) last++;
        const complete = /^ENDDATA\b/i.test(codeOf(physical(last, last)[0]));
        units.push({ id, anchor, kind: "data", lines: physical(line, last), protected: protectedUnit || !complete }); line = last + 1;
      } else if (!anchor) {
        let last = line;
        while (last + 1 <= end && !byLine.has(last + 1)) last++;
        units.push({ id, kind: "note", lines: physical(line, last), protected: false }); line = last + 1;
      } else {
        units.push({ id, anchor, kind, lines: [head], protected: protectedUnit }); line++;
      }
    }
    return units;
  };
  const issues = file.issues.filter(issue => issue.line >= fn.declLine && issue.line <= endLine).map(issue => `${issue.line}: ${issue.detail}`);
  const children = parse(fn.declLine + 1, endLine);
  return { file, functionName, declaration, head: physical(fn.declLine, fn.declLine)[0]!, endLine, children, issues };
}

export function unitLines(unit: SyntaxUnit): SourcePatchLine[] {
  return [...unit.lines, ...(unit.arms?.flatMap(arm => [...(arm.marker ? [arm.marker] : []), ...arm.children.flatMap(unitLines)]) ?? []), ...(unit.close ? [unit.close] : [])];
}
export function syntaxLines(syntax: SourceSyntax): SourcePatchLine[] { return [syntax.head, ...syntax.children.flatMap(unitLines)]; }
export function renderSyntax(syntax: SourceSyntax): string { return syntaxLines(syntax).map(line => line.text + line.eol).join(""); }
export function allUnits(children: SyntaxUnit[]): SyntaxUnit[] { return children.flatMap(unit => [unit, ...(unit.arms?.flatMap(arm => allUnits(arm.children)) ?? [])]); }
export function visualText(unit: SyntaxUnit): string {
  const code = codeOf(unit.lines[0]);
  if (["dialogue", "narration"].includes(unit.kind)) return proseOf(unit.lines[0]!.text);
  if (unit.kind === "note") return unit.lines.map(line => line.text.trim().replace(/^;\s?/, "")).filter(Boolean).join("\n");
  if (unit.kind === "condition") return readableExpression(code.replace(/^(?:ELSE)?IF\s+|^SIF\s+/i, ""));
  if (unit.kind === "data") return unit.lines.filter(line => /^DATAFORM\w*\s/i.test(codeOf(line))).map(line => line.text.trim().replace(/^DATAFORM\w*\s*/i, "")).slice(0, 4).join("\n") || code;
  if (unit.kind === "effect") return code.replaceAll("CFLAG:TARGET:4", "信赖度").replaceAll("CFLAG:TARGET:2", "好感度");
  return code.replace(/^(?:CALL|TRYCALL|SELECTCASE|RETURNF?)\s+/i, "");
}

/** Build accurate control-flow edges. Sequential layout is separate from code
 * execution; jumps, returns and loop back-edges never become fake fallthroughs. */
export function projectSourceGraph(syntax: SourceSyntax, showNotes = false): SourceGraph {
  const nodes: VisualNode[] = [];
  const edges: VisualEdge[] = [];
  const labels = new Map<string, string>();
  const jumps: Array<{ id: string; label: string }> = [];
  let row = 0;
  const add = (unit: SyntaxUnit, depth: number, id = unit.id, kind = unit.kind, text = visualText(unit), armId?: string): VisualNode => {
    const node: VisualNode = { id, unitId: unit.id, armId, kind, title: VISUAL_LABELS[kind], text, line: unit.lines[0]?.originalLine ?? 0,
      anchor: unit.anchor, depth, position: { x: 60 + depth * 340, y: row++ * 154 + 40 }, ports: [], protected: unit.protected };
    nodes.push(node); return node;
  };
  const link = (source: string, target: string | null, port = "next", label?: string, loop = false) => {
    if (target) edges.push({ id: `${source}:${port}:${target}`, source, target, port, label, loop });
  };
  const visit = (list: SyntaxUnit[], after: string | null, depth: number): string | null => {
    let next = after;
    // Allocate in source order later; compute topology backwards to carry the
    // shared continuation through nested condition and selection branches.
    for (let index = list.length - 1; index >= 0; index--) {
      const unit = list[index]!;
      if (unit.kind === "note" && (!showNotes || !visualText(unit))) continue;
      const output = (item: SyntaxUnit) => !item.protected && !item.arms && item.lines.length === 1 && ["dialogue", "narration"].includes(item.kind) && /^PRINT(?:FORM)?D?[WL]?(?:\s|$)/i.test(codeOf(item.lines[0]));
      if (output(unit)) {
        let first = index;
        let cursor = index - 1;
        while (cursor >= 0) {
          const previous = list[cursor]!;
          if (!showNotes && previous.kind === "note" && !previous.protected) { cursor--; continue; }
          // Waiting is a property of each output row, not a card boundary.
          if (!output(previous)) break;
          first = cursor; cursor--;
        }
        const members = list.slice(first, index + 1);
        const outputs = members.filter(output);
        const node = add(outputs[0]!, depth);
        node.title = "口上文本";
        node.unitIds = members.map(item => item.id);
        node.outputs = outputs.map(item => ({ id: item.id, kind: item.kind as "dialogue" | "narration", text: visualText(item), line: item.lines[0]!.originalLine ?? 0, wait: /^PRINT\w*W(?:\s|$)/i.test(codeOf(item.lines[0])) }));
        node.text = node.outputs.map(item => item.text).join("\n");
        node.ports = [{ id: "next", label: "之后" }]; link(node.id, next);
        next = node.id; index = first;
        continue;
      }
      if (unit.arms) {
        const node = add(unit, depth);
        const joinId = unit.closeAnchor?.id ?? `${unit.id}:join`;
        const join = add({ ...unit, lines: unit.close ? [unit.close] : unit.lines, anchor: unit.closeAnchor }, depth, joinId, "join", unit.kind === "loop" ? "下一次循环 / 结束" : "分支汇合");
        join.unitId = unit.id;
        join.ports = [{ id: "next", label: "之后" }];
        if (unit.kind === "loop") {
          join.ports.push({ id: "repeat", label: "继续循环" });
          link(join.id, node.id, "repeat", "继续循环", true);
          link(node.id, next, "exit", "循环结束");
          node.ports = [{ id: "body", label: "循环体" }, { id: "exit", label: "结束后" }];
          link(node.id, visit(unit.arms[0]!.children, join.id, depth + 1), "body", "循环体");
          // An explicit after connector on the loop terminator is for source
          // insertion after the whole block, not another execution fallthrough.
        } else {
          link(join.id, next);
          if (unit.kind === "data") {
            node.ports = [{ id: "body", label: "数据内容" }];
            link(node.id, visit(unit.arms[0]!.children, join.id, depth + 1), "body");
          } else if (["switch", "choice", "random"].includes(unit.kind)) {
            const arms = unit.arms.filter(arm => arm.marker);
            node.ports = arms.map(arm => ({ id: arm.id, label: codeOf(arm.marker).replace(/^CASE\s*/i, "").replace(/^CASEELSE$/i, "其他") }));
            for (const arm of arms) {
              const branch = add({ ...unit, anchor: arm.anchor, lines: [arm.marker!] }, depth + 1, arm.id, "branch", codeOf(arm.marker).replace(/^CASE\s*/i, ""), arm.id);
              branch.ports = [{ id: "body", label: "分支内容" }];
              link(node.id, branch.id, arm.id, node.ports.find(port => port.id === arm.id)?.label);
              link(branch.id, visit(arm.children, join.id, depth + 1), "body");
            }
            if (!arms.some(arm => /^CASEELSE\b/i.test(codeOf(arm.marker)))) {
              node.ports.push({ id: "unmatched", label: "未匹配" });
              link(node.id, join.id, "unmatched", "未匹配");
            }
          } else {
            let otherwise = join.id;
            for (let armIndex = unit.arms.length - 1; armIndex >= 1; armIndex--) {
              const arm = unit.arms[armIndex]!;
              const branch = add({ ...unit, lines: [arm.marker!], anchor: arm.anchor }, depth + 1, arm.id, "branch", /^ELSE\s*$/i.test(codeOf(arm.marker)) ? "否则" : readableExpression(codeOf(arm.marker).replace(/^ELSEIF\s+/i, "")), arm.id);
              const isElse = /^ELSE\s*$/i.test(codeOf(arm.marker));
              branch.ports = [{ id: "body", label: isElse ? "分支内容" : "满足" }];
              link(branch.id, visit(arm.children, join.id, depth + 1), "body", isElse ? undefined : "满足");
              if (!isElse) {
                branch.ports.push({ id: "no", label: "不满足" });
                link(branch.id, otherwise, "no", "不满足");
              }
              otherwise = branch.id;
            }
            node.ports = [{ id: "body", label: "满足" }, { id: "otherwise", label: "否则" }];
            link(node.id, visit(unit.arms[0]!.children, join.id, depth + 1), "body", "满足");
            link(node.id, otherwise, "otherwise", "不满足");
          }
        }
        next = node.id;
      } else {
        const node = add(unit, depth);
        const code = codeOf(unit.lines[0]);
        if (unit.kind === "label") labels.set(code.replace(/^\$/, "").toUpperCase(), node.id);
        if (unit.kind === "jump") {
          const target = /^GOTO\s+\$?([^\s,]+)/i.exec(code)?.[1];
          if (target) jumps.push({ id: node.id, label: target.toUpperCase() });
        } else if (unit.kind !== "end") {
          node.ports = [{ id: "next", label: "之后" }]; link(node.id, next);
        }
        next = node.id;
      }
    }
    return next;
  };
  const entryId = syntax.declaration.id;
  const first = visit(syntax.children, null, 0);
  const entry = add({ id: entryId, anchor: syntax.declaration, kind: "entry", lines: [syntax.head], protected: true }, 0);
  entry.text = syntax.functionName; entry.ports = [{ id: "next", label: "开始" }]; link(entry.id, first);
  for (const jump of jumps) {
    const target = labels.get(jump.label);
    const from = nodes.find(node => node.id === jump.id);
    const destination = nodes.find(node => node.id === target);
    if (from && destination) from.ports.push({ id: "jump", label: "跳转" });
    link(jump.id, target ?? null, "jump", `跳至 ${jump.label}`, (destination?.line ?? 0) <= (from?.line ?? 0));
  }
  // Stable source order gives deterministic initial positions without recursive
  // layout explosions on real-world functions hundreds of levels deep.
  nodes.sort((a, b) => a.line - b.line || a.id.localeCompare(b.id));
  nodes.forEach((node, index) => { node.position = { x: 60 + Math.min(node.depth, 12) * 340, y: 40 + index * 154 }; });
  return { syntax, nodes, edges };
}

/** Source insertion after a grouped card means after its final output. */
export function sourceGraphSlot(node: VisualNode, port = "next"): { unitId: string; port: string } {
  return { unitId: node.armId ?? (port === "before" ? node.unitId : node.unitIds?.at(-1) ?? node.unitId), port: node.armId && port !== "no" ? "body" : port };
}
