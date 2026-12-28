import { scanKojoSource, stripComment, type SourcePatchLine } from "#kojo-source";
import { buildCondition, type ConditionSpec } from "./conditions.js";
import { allUnits, codeOf, parseSourceSyntax, syntaxLines, unitLines, type SourceSyntax, type SyntaxArm, type SyntaxUnit, type VisualKind } from "./graph.js";
import { buildReturn, buildSelector, buildStateLine, buildStateTarget, isKnownState, type StateSpec } from "./states.js";
import { validateConditionText } from "./conditions.js";
import { formatProse, validateAuthoredProse, validateProse } from "./text.js";
import { compileDraftBody } from "../compiler.js";
import type { StoryDocument } from "../model.js";

export type PaletteKind = "dialogue" | "narration" | "condition" | "choice" | "random" | "switch" | "loop" | "call" | "effect" | "image" | "wait" | "note" | "end";
export interface VisualTemplate {
  kind: PaletteKind;
  text?: string;
  when?: ConditionSpec;
  /** An existing condition the vocabulary cannot express. It is carried so the
   *  UI can show the author's real text and refuse to overwrite it by accident. */
  rawWhen?: string;
  options?: string[];
  count?: number;
  functionName?: string;
  resource?: string;
  height?: number;
  alignment?: "left" | "center" | "right";
  /** `switch`: a preset selector (`RESULT`, `SCENE`, …) or a catalogue-backed one. */
  selectorPreset?: string;
  selectorState?: StateSpec;
  /** `effect`: where to write, from the generated name catalogue. */
  state?: StateSpec;
  continuation?: "line" | "wait" | "join";
  variable?: "local" | "favor" | "trust";
  operator?: "=" | "+=" | "-=";
  value?: string;
}
export interface SourceSlot { unitId: string; port: string }
export type VisualAction =
  | { op: "insert"; at: SourceSlot; template: VisualTemplate }
  | { op: "delete"; ids: string[] }
  | { op: "move" | "clone"; ids: string[]; at: SourceSlot }
  | { op: "paste"; at: SourceSlot; fragment: string }
  | { op: "wrap"; ids: string[]; template: VisualTemplate }
  | { op: "set"; id: string; template: VisualTemplate }
  | { op: "set-text"; id: string; text: string }
  | { op: "set-texts"; rows: Array<{ id: string; text: string; kind: "dialogue" | "narration"; wait?: boolean }> }
  | { op: "add-arm"; id: string; when?: ConditionSpec; rawWhen?: string; value?: string }
  | { op: "set-arm"; id: string; when?: ConditionSpec; rawWhen?: string; value?: string }
  | { op: "set-data"; id: string; rows: string[] };
export type ProjectVisualAction = VisualAction
  | { op: "import-draft"; document: StoryDocument; mode: "replace" | "new"; functionName?: string }
  | { op: "add-function"; functionName: string };

export const PALETTE: Array<{ kind: PaletteKind; label: string }> = [
  { kind: "dialogue", label: "台词" }, { kind: "narration", label: "旁白" }, { kind: "condition", label: "条件分支" },
  { kind: "choice", label: "玩家选择" }, { kind: "random", label: "随机差分" }, { kind: "switch", label: "按数值分档" },
  { kind: "loop", label: "重复循环" },
  { kind: "call", label: "调用口上" }, { kind: "effect", label: "数值操作" }, { kind: "image", label: "图片" },
  { kind: "wait", label: "等待点击" }, { kind: "note", label: "便签" }, { kind: "end", label: "结束" },
];

function integer(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error(`数值必须是 ${min} 到 ${max} 之间的整数`);
  return parsed;
}
/** The same curated printer serves palette, inline edits and pasted drafts. */
export function printTemplate(template: VisualTemplate): string[] {
  if (!template || !PALETTE.some(item => item.kind === template.kind)) throw new Error("不支持这个组件");
  const text = template.text ?? "";
  if (template.kind !== "note") validateProse(text, true);
  const prose = formatProse(text);
  const options = template.options ?? ["选项一", "选项二"];
  if (options.length < 2 || options.length > 12) throw new Error("选项数量需要在 2 到 12 之间");
  for (const option of options) validateProse(option);
  switch (template.kind) {
    case "dialogue": case "narration": {
      if (template.continuation !== undefined && !["line", "wait", "join"].includes(template.continuation)) throw new Error("继续方式无效");
      const end = template.continuation === "wait" ? "W" : template.continuation === "join" ? "" : "L";
      const body = prose.split("\n");
      return body.map((line, index) => `PRINTFORM${template.kind === "narration" ? "D" : ""}${index === body.length - 1 ? end : "L"}${line ? ` ${line}` : ""}`);
    }
    case "condition": return [`IF ${buildCondition(template.when ?? { fieldId: "trust", value: "100", operator: "gte" })}`, "\t; 满足条件时的内容", "ELSE", "\t; 其他情况的内容", "ENDIF"];
    case "choice": return [
      `PRINTFORML ${prose || "请选择。"}`, ...options.map((option, index) => `PRINTFORML [${index}] ${formatProse(option)}`),
      "INPUT", "SELECTCASE RESULT", ...options.flatMap((_, index) => [`CASE ${index}`, `\tPRINTFORML ${formatProse(options[index]!)}`]),
      "CASEELSE", "\t; 未选择有效选项", "ENDSELECT",
    ];
    case "random": return [`SELECTCASE RAND:${options.length}`, ...options.flatMap((option, index) => [`CASE ${index}`, `\tPRINTFORML ${formatProse(option)}`]), "ENDSELECT"];
    case "loop": return [`REPEAT ${integer(template.count, 3, 1, 9999)}`, "\t; 循环内的内容", "REND"];
    case "call": {
      const name = template.functionName ?? "";
      if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) || name.length > 240) throw new Error("请选择或填写合法的函数名");
      return [`CALL ${name}`];
    }
    case "switch": {
      const selector = template.selectorState
        ? buildStateTarget(template.selectorState)
        : buildSelector(template.selectorPreset ?? "RESULT");
      if (template.selectorState && !isKnownState(template.selectorState)) throw new Error("这个分档目标不在名称表里");
      return [
        `SELECTCASE ${selector}`,
        "CASE 0", "\t; 情况 0 的内容", "CASEELSE", "\t; 其他情况的内容", "ENDSELECT",
      ];
    }
    case "effect": {
      // Catalogue-backed writes (the measured 90% of upstream assignments).
      if (template.state) return [buildStateLine(template.state)];
      const variable = { local: "LOCAL", favor: "CFLAG:TARGET:2", trust: "CFLAG:TARGET:4" }[template.variable ?? "local"];
      const operator = template.operator ?? "+=";
      if (!variable || !["=", "+=", "-="].includes(operator)) throw new Error("数值操作不在白名单中");
      if (!/^-?\d{1,9}$/.test(template.value ?? "1")) throw new Error("数值操作需要整数");
      return [`${variable} ${operator} ${template.value ?? "1"}`];
    }
    case "image": {
      if (!/^[\p{L}\p{N}_./-]{1,160}$/u.test(template.resource ?? "")) throw new Error("请填写已注册的图片资源名");
      const align = template.alignment ?? "center";
      if (!["left", "center", "right"].includes(align)) throw new Error("图片对齐方式无效");
      return [`CALL PRINT_IMAGE("${template.resource}", ${integer(template.height, 600, 20, 1600)}, "${align}")`];
    }
    case "wait": return ["WAIT"];
    case "note": {
      if (typeof text !== "string" || text.length > 4000 || /[\x00-\x08\x0b-\x1f\x7f]/.test(text.replace(/\r/g, ""))) throw new Error("便签内容无效");
      return (text || "创作便签").replace(/\r\n?/g, "\n").split("\n").map(line => `; ${line}`);
    }
    case "end": return [buildReturn(template.value ?? "1")];
  }
}

interface Location { list: SyntaxUnit[]; index: number; unit: SyntaxUnit }
function locate(syntax: SourceSyntax, id: string): Location {
  const visit = (list: SyntaxUnit[]): Location | null => {
    for (let index = 0; index < list.length; index++) {
      const unit = list[index]!;
      if (unit.id === id) return { list, index, unit };
      for (const arm of unit.arms ?? []) { const found = visit(arm.children); if (found) return found; }
    }
    return null;
  };
  const found = visit(syntax.children);
  if (!found) throw new Error("这个节点已改变，请重新选择");
  return found;
}
function armOf(syntax: SourceSyntax, id: string): { unit: SyntaxUnit; arm: SyntaxArm; index: number } | null {
  for (const unit of allUnits(syntax.children)) {
    const index = unit.arms?.findIndex(arm => arm.id === id) ?? -1;
    if (index >= 0) return { unit, arm: unit.arms![index]!, index };
  }
  return null;
}
function indentOf(unit: SyntaxUnit): string { return /^(\s*)/.exec(unit.lines[0]?.text ?? "")?.[1] ?? ""; }
function line(text: string, eol: string): SourcePatchLine { return { text, eol }; }
function newUnits(text: string, eol: string): SyntaxUnit[] {
  if (text.length > 160000 || text.split("\n").length > 3000) throw new Error("片段过大，请分段插入");
  if (/^\s*(?:@|#|\[SKIP)/m.test(text)) throw new Error("片段不能包含函数声明或文件级指令");
  const source = scanKojoSource("fragment.ERB", `@__FRAGMENT${eol}${text}`);
  const parsed = parseSourceSyntax(source, "__FRAGMENT");
  if (parsed.issues.length) throw new Error(`片段结构不完整：${parsed.issues[0]}`);
  let serial = 0;
  const reset = (units: SyntaxUnit[]) => {
    for (const unit of units) {
      unit.id = `inserted:${serial++}`; unit.anchor = undefined; unit.closeAnchor = undefined;
      unit.lines = unit.lines.map(item => line(item.text, item.eol));
      if (unit.close) unit.close = line(unit.close.text, unit.close.eol);
      for (const arm of unit.arms ?? []) { arm.id = `inserted:${serial++}`; arm.anchor = undefined; if (arm.marker) arm.marker = line(arm.marker.text, arm.marker.eol); reset(arm.children); }
    }
  };
  reset(parsed.children);
  return parsed.children;
}
function reindent(units: SyntaxUnit[], indent: string): SyntaxUnit[] {
  const base = units.find(unit => unit.kind !== "note");
  const old = base ? indentOf(base) : indentOf(units[0]!);
  const replace = (item: SourcePatchLine): SourcePatchLine => {
    if (!item.text.trim()) return item;
    const text = indent + (item.text.startsWith(old) ? item.text.slice(old.length) : item.text.trimStart());
    return text === item.text ? item : line(text, item.eol);
  };
  const visit = (list: SyntaxUnit[]) => {
    for (const unit of list) {
      unit.lines = unit.lines.map(replace); if (unit.close) unit.close = replace(unit.close);
      for (const arm of unit.arms ?? []) { if (arm.marker) arm.marker = replace(arm.marker); visit(arm.children); }
    }
  };
  visit(units); return units;
}
function slot(syntax: SourceSyntax, at: SourceSlot, eol: string): { list: SyntaxUnit[]; index: number; indent: string } {
  if (at.unitId === syntax.declaration.id) {
    let index = 0;
    while (index < syntax.children.length && (syntax.children[index]!.kind === "note" || /^#/.test(codeOf(syntax.children[index]!.lines[0])))) index++;
    return { list: syntax.children, index, indent: syntax.children.find(unit => unit.kind !== "note" && !unit.protected) ? indentOf(syntax.children.find(unit => unit.kind !== "note" && !unit.protected)!) : "" };
  }
  const branch = armOf(syntax, at.unitId);
  if (branch && at.port === "no") throw new Error("不满足连线用于继续判断后续分支；请在对应分支的内容出口添加内容");
  if (branch) return { list: branch.arm.children, index: 0, indent: indentOf(branch.unit) + "\t" };
  const found = locate(syntax, at.unitId);
  if (found.unit.protected) throw new Error("不能把内容插进不生效或结构异常的区块");
  if (found.unit.kind === "data" && at.port === "body" || allUnits(syntax.children).some(unit => unit.kind === "data" && unit.arms?.some(arm => arm.children === found.list))) throw new Error("数据表内部请使用文本差分编辑器，普通组件应添加在数据表之后");
  if (at.port === "body" && found.unit.arms) {
    if (/^SIF\b/i.test(codeOf(found.unit.lines[0]))) {
      found.unit.lines[0] = line(found.unit.lines[0]!.text.replace(/\bSIF\b/i, "IF"), found.unit.lines[0]!.eol || eol);
      found.unit.close = line(`${indentOf(found.unit)}ENDIF`, eol);
    }
    return { list: found.unit.arms[0]!.children, index: 0, indent: indentOf(found.unit) + "\t" };
  }
  if (at.port === "otherwise" && found.unit.kind === "condition" && found.unit.arms) {
    if (/^SIF\b/i.test(codeOf(found.unit.lines[0]))) {
      found.unit.lines[0] = line(found.unit.lines[0]!.text.replace(/\bSIF\b/i, "IF"), found.unit.lines[0]!.eol || eol);
      found.unit.close = line(`${indentOf(found.unit)}ENDIF`, eol);
    }
    let otherwise = found.unit.arms.find(arm => /^ELSE\s*$/i.test(codeOf(arm.marker)));
    if (!otherwise) { otherwise = { id: "inserted:else", marker: line(`${indentOf(found.unit)}ELSE`, eol), children: [] }; found.unit.arms.push(otherwise); }
    return { list: otherwise.children, index: 0, indent: indentOf(found.unit) + "\t" };
  }
  const arm = found.unit.arms?.find(item => item.id === at.port);
  if (arm) return { list: arm.children, index: 0, indent: indentOf(found.unit) + "\t" };
  if (!["next", "before", "exit"].includes(at.port)) throw new Error("请选择节点的继续、条件或分支出口");
  return { list: found.list, index: found.index + (at.port === "before" ? 0 : 1), indent: indentOf(found.unit) };
}
function selected(syntax: SourceSyntax, ids: string[]): Location[] {
  if (!Array.isArray(ids) || !ids.length || ids.length > 3000 || ids.some(id => typeof id !== "string")) throw new Error("请先选择节点");
  const expanded = ids.flatMap(id => {
    const arm = armOf(syntax, id);
    return arm ? ids.includes(arm.unit.id) ? [] : arm.arm.children.map(unit => unit.id) : [id];
  });
  if (!expanded.length) throw new Error("所选分支还没有内容");
  const all = [...new Set(expanded)].map(id => locate(syntax, id));
  return all.filter(item => !all.some(other => other !== item && allUnits(other.unit.arms?.flatMap(arm => arm.children) ?? []).some(child => child.id === item.unit.id)))
    .sort((a, b) => (a.unit.lines[0]?.originalLine ?? 0) - (b.unit.lines[0]?.originalLine ?? 0));
}
function renumberLabels(text: string, syntax: SourceSyntax): string {
  const existing = new Set(syntaxLines(syntax).map(item => /^\s*\$([^\s]+)/.exec(item.text)?.[1]).filter(Boolean));
  const map = new Map<string, string>();
  let serial = 1;
  for (const match of text.matchAll(/^\s*\$([^\s\r\n]+)/gm)) {
    let name: string;
    do { name = `${match[1]}_COPY_${serial++}`; } while (existing.has(name));
    map.set(match[1]!, name); existing.add(name);
  }
  return text.replace(/^(\s*)(\$|GOTO\s+)([^\s\r\n]+)/gim, (whole, indent: string, keyword: string, name: string) => map.has(name) ? `${indent}${keyword}${map.get(name)}` : whole);
}

function replaceOutput(syntax: SourceSyntax, id: string, text: string, eol: string, kind?: "dialogue" | "narration", wait?: boolean) {
  const found = locate(syntax, id);
  if (found.unit.protected || !["dialogue", "narration"].includes(found.unit.kind) || found.unit.lines.length !== 1) throw new Error("此节点不能直接改写文本");
  const original = found.unit.lines[0]!;
  const oldText = stripComment(original.text).trim().replace(/^PRINT(?:FORM)?D?[WL]?\s*/i, "").replaceAll("%CALLNAME:MASTER%", "{玩家}").replaceAll("%CALLNAME:TARGET%", "{角色}");
  const oldWait = /^PRINT\w*W(?:\s|$)/i.test(codeOf(original));
  if (text === oldText && (!kind || kind === found.unit.kind) && (wait === undefined || wait === oldWait)) return;
  validateAuthoredProse(text, original.text);
  const match = /^(\s*)(PRINT(?:FORM(?:D[WL]?|[WL]?)|[DWL]?)?)\b\s*/i.exec(original.text);
  if (!match) throw new Error("此打印形式请保持原样");
  let keyword = match[2]!;
  if (kind && kind !== found.unit.kind) {
    if (!/^PRINT(?:FORM)?D?[WL]?$/i.test(keyword)) throw new Error("此打印形式暂不支持切换旁白与台词");
    keyword = keyword.replace(/^(PRINT(?:FORM)?)(D)?/i, (_, prefix: string) => prefix + (kind === "narration" ? "D" : ""));
  }
  if (wait !== undefined && wait !== oldWait) {
    if (!/^PRINT(?:FORM)?D?[WL]?$/i.test(keyword)) throw new Error("此打印形式暂不支持切换等待点击");
    keyword = keyword.replace(/[WL]$/i, "") + (wait ? "W" : "L");
  }
  if (/\{玩家\}|\{角色\}/.test(text) && !/FORM/i.test(keyword)) throw new Error("此打印形式不支持称呼占位符");
  const comment = original.text.slice(stripComment(original.text).length);
  const updated = text.split("\n").map((part, index, all) => `${match[1]}${keyword}${part ? ` ${formatProse(part)}` : ""}${index === all.length - 1 && comment ? ` ${comment}` : ""}`).join(eol) + (original.eol || eol);
  found.list.splice(found.index, 1, ...newUnits(updated, eol));
}

export function copyFragment(syntax: SourceSyntax, ids: string[]): string {
  return selected(syntax, ids).map(item => unitLines(item.unit).map(source => source.text + source.eol).join("")).join("");
}

/** Returns a new lossless tree. It never changes the caller's source or state. */
export function editSourceGraph(input: SourceSyntax, action: ProjectVisualAction): SourceSyntax {
  const syntax = { ...input, children: structuredClone(input.children), head: { ...input.head } };
  if (syntax.issues.length) throw new Error(`此函数有结构问题，先在原文中修复后再调整流程：${syntax.issues[0]}`);
  const eol = syntax.head.eol || syntax.file.lines.find(item => item.eol)?.eol || "\n";
  if (!action || typeof action.op !== "string") throw new Error("流程操作无效");
  if (action.op === "import-draft" || action.op === "add-function") {
    const body = action.op === "import-draft" ? compileDraftBody(action.document) : `; 在画布中添加口上${eol}RETURN 1${eol}`;
    const children = newUnits(renumberLabels(body, syntax), eol);
    if (action.op === "import-draft" && action.mode === "replace") {
      if (syntax.children.some(unit => /^#(?:FUNCTION|FUNCTIONS)\b/i.test(codeOf(unit.lines[0])))) throw new Error("不能用互动草稿替换返回值函数");
      syntax.children = children;
    } else {
      const name = action.functionName ?? "";
      if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) || name.length > 240 || syntax.file.functions.some(fn => fn.name === name)) throw new Error("新函数名不合法或已经存在");
      syntax.children.push({ id: "new-function", kind: "entry", lines: [line("", eol), line(`@${name}`, eol)], protected: true }, ...children);
    }
  } else if (action.op === "insert" || action.op === "paste") {
    const target = slot(syntax, action.at, eol);
    const text = action.op === "insert" ? printTemplate(action.template).join(eol) + eol : renumberLabels(action.fragment, syntax);
    const units = reindent(newUnits(text, eol), target.indent);
    target.list.splice(target.index, 0, ...units);
  } else if (action.op === "delete") {
    const remaining = action.ids.filter(id => !armOf(input, id));
    const units = remaining.length ? selected(syntax, remaining) : [];
    for (const id of [...new Set(action.ids)]) {
      const arm = armOf(syntax, id);
      if (arm && arm.arm.marker) {
        if (units.some(item => item.unit.id === arm.unit.id || allUnits(item.unit.arms?.flatMap(branch => branch.children) ?? []).some(child => child.id === arm.unit.id))) continue;
        if (["choice", "switch", "random"].includes(arm.unit.kind) && arm.unit.arms!.filter(item => item.marker).length <= 1) throw new Error("至少保留一个分支");
        arm.unit.arms!.splice(arm.index, 1);
        const random = /^(\s*)SELECTCASE\s+RAND:\d+\s*$/i.exec(arm.unit.lines[0]!.text);
        const cases = arm.unit.arms!.filter(item => item.marker);
        if (random && cases.every(item => /^CASE\s+\d+\s*$/i.test(codeOf(item.marker)))) {
          cases.forEach((item, index) => { item.marker = line(`${indentOf(arm.unit)}CASE ${index}`, item.marker!.eol); });
          arm.unit.lines[0] = line(`${random[1]}SELECTCASE RAND:${cases.length}`, arm.unit.lines[0]!.eol);
        }
      }
    }
    for (const item of units) {
      if (item.unit.protected) throw new Error("不能删除受保护的源码区块");
      item.list.splice(item.list.indexOf(item.unit), 1);
    }
  } else if (action.op === "move" || action.op === "clone" || action.op === "wrap") {
    const locations = selected(syntax, action.ids);
    if (locations.some(item => item.unit.protected)) throw new Error("所选内容包含受保护区块");
    const moving = locations.map(item => item.unit);
    if (action.op === "wrap") {
      if (!["condition", "loop"].includes(action.template.kind)) throw new Error("只能用条件或循环包裹节点");
      if (locations.some(item => item.list !== locations[0]!.list)) throw new Error("包裹操作需要选择同一分支内连续的节点");
      const first = locations[0]!;
      const last = locations.at(-1)!;
      const contents = first.list.slice(first.index, last.index + 1);
      if (contents.some(unit => unit.kind !== "note" && !moving.includes(unit))) throw new Error("包裹操作不能跨过未选中的内容节点");
      const wrapper = newUnits(printTemplate(action.template).join(eol) + eol, eol)[0]!;
      const baseIndent = indentOf(moving[0]!);
      reindent([wrapper], baseIndent);
      wrapper.arms![0]!.children = reindent(contents, baseIndent + "\t");
      locations[0]!.list.splice(locations[0]!.index, contents.length, wrapper);
    } else {
      if (action.op === "move" && moving.some(unit => unit.id === action.at.unitId || allUnits(unit.arms?.flatMap(arm => arm.children) ?? []).some(child => child.id === action.at.unitId) || unit.arms?.some(arm => arm.id === action.at.unitId))) throw new Error("不能把区块接入自身或自己的分支");
      if (action.op === "move") for (const item of locations) item.list.splice(item.list.indexOf(item.unit), 1);
      const target = slot(syntax, action.at, eol);
      const content = action.op === "clone" ? newUnits(renumberLabels(moving.flatMap(unitLines).map(item => item.text + item.eol).join(""), syntax), eol) : moving;
      target.list.splice(target.index, 0, ...reindent(content, target.indent));
    }
  } else if (action.op === "set-text") {
    replaceOutput(syntax, action.id, action.text, eol);
  } else if (action.op === "set-texts") {
    if (!Array.isArray(action.rows) || !action.rows.length || action.rows.length > 3000 || new Set(action.rows.map(row => row.id)).size !== action.rows.length) throw new Error("文本块编辑无效");
    for (const item of action.rows) {
      if (!item || !["dialogue", "narration"].includes(item.kind) || typeof item.text !== "string") throw new Error("文本段落类型无效");
      if (item.wait !== undefined && typeof item.wait !== "boolean") throw new Error("等待点击选项无效");
      replaceOutput(syntax, item.id, item.text, eol, item.kind, item.wait);
    }
  } else if (action.op === "set") {
    const found = locate(syntax, action.id);
    if (found.unit.protected) throw new Error("这个节点保持原样");
    if (found.unit.arms && found.unit.kind === "condition" && action.template.kind === "condition") {
      // The line is rewritten only when the author supplied something. A
      // vocabulary condition and their own text are both legitimate; neither is
      // substituted for the other, and an untouched node is left alone.
      const supplied = action.template.rawWhen !== undefined
        ? validateConditionText(action.template.rawWhen).ok ? action.template.rawWhen.trim() : null
        : action.template.when ? buildCondition(action.template.when) : null;
      if (supplied !== null) {
        const old = found.unit.lines[0]!;
        const keyword = /^\s*SIF\b/i.test(old.text) ? "SIF" : "IF";
        const comment = old.text.slice(stripComment(old.text).length);
        found.unit.lines[0] = line(`${indentOf(found.unit)}${keyword} ${supplied}${comment ? ` ${comment}` : ""}`, old.eol);
      }
    } else if (found.unit.arms && found.unit.kind === "loop" && /^REPEAT\b/i.test(codeOf(found.unit.lines[0])) && action.template.kind === "loop") {
      found.unit.lines[0] = line(`${indentOf(found.unit)}REPEAT ${integer(action.template.count, 3, 1, 9999)}`, found.unit.lines[0]!.eol);
    } else {
      if (found.unit.arms) throw new Error("完整区块请使用分支或包裹工具编辑，不能当作单行替换");
      found.list.splice(found.index, 1, ...reindent(newUnits(printTemplate(action.template).join(eol) + eol, eol), indentOf(found.unit)));
    }
  } else if (action.op === "add-arm" || action.op === "set-arm") {
    const target = action.op === "set-arm" ? armOf(syntax, action.id) : null;
    const unit = target?.unit ?? locate(syntax, action.id).unit;
    if (!unit.arms || unit.protected || !["condition", "switch", "choice", "random"].includes(unit.kind)) throw new Error("这个区块不能直接增加或修改分支");
    if (/^SIF\b/i.test(codeOf(unit.lines[0]))) {
      unit.lines[0] = line(unit.lines[0]!.text.replace(/\bSIF\b/i, "IF"), unit.lines[0]!.eol || eol);
      unit.close = line(`${indentOf(unit)}ENDIF`, eol);
    }
    let text: string;
    if (unit.kind === "condition") {
      // Same rule as the block itself: write what the author supplied, keep an
      // arm they did not touch, and require something for a brand-new arm.
      if (action.rawWhen !== undefined) {
        const checked = validateConditionText(action.rawWhen);
        if (!checked.ok) throw new Error(checked.reason);
        text = `ELSEIF ${action.rawWhen.trim()}`;
      } else if (action.when) text = `ELSEIF ${buildCondition(action.when)}`;
      else if (target?.arm) text = codeOf(target.arm.marker ?? unit.lines[0]!).trim();
      else throw new Error("请选择一个条件");
    }
    else {
      const values = unit.arms.map(arm => /^CASE\s+(-?\d+)\s*$/i.exec(codeOf(arm.marker))?.[1]).filter((item): item is string => item !== undefined).map(Number);
      const value = action.value ?? String(Math.max(-1, ...values) + 1);
      if (!/^-?\d{1,9}$/.test(value)) throw new Error("分支值需要一个整数");
      if (unit.arms.some(arm => arm !== target?.arm && codeOf(arm.marker) === `CASE ${value}`)) throw new Error("这个分支值已存在");
      text = `CASE ${value}`;
      const match = /^(\s*)SELECTCASE\s+RAND:(\d+)\s*$/i.exec(unit.lines[0]!.text);
      if (match && Number(value) >= Number(match[2])) unit.lines[0] = line(`${match[1]}SELECTCASE RAND:${Number(value) + 1}`, unit.lines[0]!.eol);
    }
    if (target) target.arm.marker = line(`${indentOf(unit)}${text}`, target.arm.marker!.eol);
    else {
      const index = unit.arms.findIndex(arm => /^(?:ELSE|CASEELSE)\s*$/i.test(codeOf(arm.marker)));
      unit.arms.splice(index < 0 ? unit.arms.length : index, 0, { id: "inserted:arm", marker: line(`${indentOf(unit)}${text}`, eol), children: [] });
    }
  } else if (action.op === "set-data") {
    const unit = locate(syntax, action.id).unit;
    if (unit.protected || unit.kind !== "data") throw new Error("这不是可编辑的文本差分块");
    const rows = unitLines(unit).filter(item => /^\s*DATAFORM\w*\s/i.test(item.text));
    if (!Array.isArray(action.rows) || action.rows.length !== rows.length) throw new Error("请逐条修改已有差分，不改变数据表框架");
    let index = 0;
    const update = (list: SyntaxUnit[]) => {
      for (const itemUnit of list) {
        itemUnit.lines = itemUnit.lines.map(item => {
          const match = /^(\s*DATAFORM\w*\s+)(.*)$/i.exec(item.text);
          if (!match) return item;
          const text = action.rows[index++];
          if (text === match[2]!.replaceAll("%CALLNAME:MASTER%", "{玩家}").replaceAll("%CALLNAME:TARGET%", "{角色}")) return item;
          validateProse(text);
          return line(`${match[1]}${formatProse(text)}`, item.eol);
        });
        for (const arm of itemUnit.arms ?? []) update(arm.children);
      }
    };
    update([unit]);
  } else throw new Error("未知流程操作");
  for (const unit of allUnits(syntax.children)) {
    if (unit.arms && /^SIF\b/i.test(codeOf(unit.lines[0])) && (unit.arms.length > 1 || unit.arms[0]!.children.filter(child => child.kind !== "note").length !== 1)) {
      unit.lines[0] = line(unit.lines[0]!.text.replace(/\bSIF\b/i, "IF"), unit.lines[0]!.eol || eol);
      unit.close = line(`${indentOf(unit)}ENDIF`, eol);
    }
  }
  const result = syntaxLines(syntax);
  // Inserting after an unterminated EOF line must separate the next statement.
  result.forEach((item, index) => { if (index < result.length - 1 && !item.eol) { item.eol = eol; delete item.originalLine; } });
  const check = scanKojoSource(syntax.file.file, result.map(item => item.text + item.eol).join(""), syntax.file.encoding);
  if (check.issues.length) throw new Error(`流程调整产生了结构问题：${check.issues[0]!.detail}`);
  return syntax;
}

export function templateKind(kind: VisualKind): PaletteKind | null {
  return PALETTE.some(item => item.kind === kind) ? kind as PaletteKind : null;
}
