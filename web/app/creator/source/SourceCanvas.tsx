import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Background, BackgroundVariant, Handle, MarkerType, MiniMap, Panel, Position, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Connection, type Edge, type Node, type NodeProps } from "@xyflow/react";
import type { Anchor, KojoSourceFile } from "#kojo-source";
import { Icon, type IconName } from "../icons.js";
import { CONDITION_TEXT_LIMIT, parseCondition, validateConditionText, type ConditionSpec } from "./conditions.js";
import { parseState, SELECTOR_PRESETS } from "./states.js";
import { allUnits, codeOf, parseSourceSyntax, projectSourceGraph, proseOf, sourceGraphSlot, unitLines, type SourceGraph, type SyntaxUnit, type VisualKind, type VisualNode } from "./graph.js";
import { copyFragment, PALETTE, type PaletteKind, type SourceSlot, type VisualAction, type VisualTemplate } from "./graph-operations.js";
import GraphTemplateForm, { VisualConditionFields } from "./GraphTemplateForm.js";
import { fingerprint } from "./edits.js";
import { reconcileCanvasNodes } from "../canvas-state.js";

const COLORS: Record<VisualKind, string> = {
  entry: "#6f7d69", dialogue: "#a15d47", narration: "#827260", condition: "#58769e", choice: "#8d6fa0", random: "#aa8140", switch: "#667dab", branch: "#8d6fa0", loop: "#408882", join: "#8c9186", call: "#467da2", jump: "#9b6f94", label: "#9b6f94", effect: "#a87548", image: "#5b8a83", wait: "#818570", data: "#9b8152", note: "#ab9354", end: "#788079", raw: "#8a8780",
};
const ICONS: Record<VisualKind, IconName> = {
  entry: "entry", dialogue: "message", narration: "text", condition: "branch", choice: "choice", random: "random", switch: "branch", branch: "branch", loop: "redo", join: "branch", call: "arrow", jump: "arrow", label: "note", effect: "settings", image: "image", wait: "hand", data: "book", note: "note", end: "end", raw: "book",
};
type SourceNodeData = { visual: VisualNode; collapsed: boolean; match: boolean; onEdit: (id: string) => void; onText: (id: string, text: string) => boolean; onCollapse: (id: string) => void };
type SourceFlowNode = Node<SourceNodeData, "source">;

function SourceCard({ data, selected }: NodeProps<SourceFlowNode>) {
  const node = data.visual;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(node.text);
  useEffect(() => { setText(node.text); setEditing(false); }, [node.text]);
  const save = () => { if (data.onText(node.unitId, text)) setEditing(false); };
  const canText = ["dialogue", "narration"].includes(node.kind) && !node.protected && !node.outputs;
  return <article className={`ks-source-card ${selected ? "is-selected" : ""} ${data.match ? "is-match" : ""} ${node.protected ? "is-protected" : ""} ${node.kind === "join" ? "is-join" : ""}`}
    style={{ "--node-accent": COLORS[node.kind] } as CSSProperties} aria-label={`${node.title}：${node.text.slice(0, 60)}`}
    onDoubleClick={event => { event.stopPropagation(); if (canText) setEditing(true); else data.onEdit(node.id); }}>
    {node.kind !== "entry" && <Handle type="target" position={Position.Top} aria-label={`连接到${node.title}`} />}
    <div className="ks-source-card__head"><span><Icon name={ICONS[node.kind]} size={15} />{node.title}</span><small>L{node.line}</small>
      {["condition", "loop", "random", "choice", "switch"].includes(node.kind) && <button type="button" className="nodrag ks-graph-fold" aria-label={`${data.collapsed ? "展开" : "收起"}区块`} onClick={() => data.onCollapse(node.unitId)}><Icon name="chevron" size={14} /></button>}
    </div>
    {editing ? <div className="nodrag nowheel ks-card-edit" onKeyDown={event => {
      event.stopPropagation(); if (event.key === "Escape") setEditing(false); if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) save();
    }}>
      <textarea autoFocus aria-label="画布文本" value={text} maxLength={4000} rows={4} onChange={event => setText(event.target.value)} />
      <div><button type="button" onClick={() => setEditing(false)}>取消</button><button type="button" onClick={save}>保存文本</button></div>
    </div> : node.outputs ? <div className="ks-source-outputs nowheel">{node.outputs.map(output => <div className={`ks-source-output ks-source-output--${output.kind}`} key={output.id}>
      <div><span>{output.kind === "narration" ? "旁白" : "台词"}</span><small>L{output.line}{output.wait ? " · 等待点击" : ""}</small></div>
      <p>{output.text || <em>空行</em>}</p>
    </div>)}</div> : <div className="ks-source-card__body">{node.text || "在这里添加内容"}</div>}
    {data.collapsed && <small className="ks-source-card__collapsed">区块已收起</small>}
    {node.protected && node.kind !== "entry" && <small className="ks-source-card__locked">保留原文</small>}
    <div className="ks-source-card__ports">{(data.collapsed ? [{ id: "next", label: "之后" }] : node.ports).map((port, index, all) => <span key={port.id}>
      <small>{port.label}</small><Handle type="source" id={port.id} position={Position.Bottom} style={{ left: `${(index + 1) / (all.length + 1) * 100}%` }} aria-label={`${node.title}：${port.label}出口`} />
    </span>)}</div>
  </article>;
}
const NODE_TYPES = { source: SourceCard };

export function visibleSourceGraph(graph: SourceGraph, collapsed: Set<string>): SourceGraph {
  const hidden = new Set<string>();
  const units = new Map(allUnits(graph.syntax.children).map(unit => [unit.id, unit]));
  for (const id of collapsed) {
    const unit = units.get(id); if (!unit) continue;
    const children = new Set(allUnits(unit.arms?.flatMap(arm => arm.children) ?? []).map(item => item.id));
    for (const node of graph.nodes) if (children.has(node.unitId) || node.unitId === id && node.id !== id) hidden.add(node.id);
  }
  const edges = graph.edges.filter(edge => !hidden.has(edge.source) && !hidden.has(edge.target) && !collapsed.has(edge.source));
  for (const id of collapsed) {
    const unit = units.get(id); if (!unit || hidden.has(id)) continue;
    const join = unit.closeAnchor?.id ?? `${id}:join`;
    const after = graph.edges.find(edge => edge.source === (unit.kind === "loop" ? id : join) && edge.port === (unit.kind === "loop" ? "exit" : "next"));
    if (after && !hidden.has(after.target)) edges.push({ ...after, id: `${id}:collapsed`, source: id, port: "next", label: "收起的区块" });
  }
  return { ...graph, nodes: graph.nodes.filter(node => !hidden.has(node.id)), edges };
}

/** Longest-path rows with parallel branches laid out side by side. Back edges
 * remain explicit and are excluded only from the layout calculation. */
export function layoutSourceGraph(graph: SourceGraph): Record<string, { x: number; y: number }> {
  const ranks = new Map(graph.nodes.map(node => [node.id, 0]));
  const incoming = new Map(graph.nodes.map(node => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges.filter(item => !item.loop)) {
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
  }
  const queue = graph.nodes.filter(node => !incoming.get(node.id)).map(node => node.id);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor]!;
    for (const target of outgoing.get(id) ?? []) {
      ranks.set(target, Math.max(ranks.get(target) ?? 0, (ranks.get(id) ?? 0) + 1));
      incoming.set(target, incoming.get(target)! - 1);
      if (!incoming.get(target)) queue.push(target);
    }
  }
  const rows = new Map<number, VisualNode[]>();
  for (const node of graph.nodes) rows.set(ranks.get(node.id)!, [...(rows.get(ranks.get(node.id)!) ?? []), node]);
  const max = Math.max(1, ...[...rows.values()].map(nodes => nodes.length));
  const result: Record<string, { x: number; y: number }> = {};
  let y = 40;
  for (const [, nodes] of [...rows].sort((a, b) => a[0] - b[0])) {
    nodes.forEach((node, index) => { result[node.id] = { x: (max - nodes.length) * 170 + index * 340 + 40, y }; });
    const height = Math.max(...nodes.map(node => node.outputs ? 75 + Math.min(260, node.outputs.reduce((sum, output) => sum + 24 + Math.max(1, Math.ceil(output.text.length / 30)) * 21, 0)) : 120));
    y += Math.max(200, height + 60);
  }
  return result;
}

function templateFor(unit: SyntaxUnit): VisualTemplate | null {
  const code = codeOf(unit.lines[0]);
  if (["dialogue", "narration"].includes(unit.kind)) return { kind: unit.kind as "dialogue" | "narration", text: proseOf(unit.lines[0]!.text), continuation: /W\b/i.test(code.split(" ")[0]!) ? "wait" : /L\b/i.test(code.split(" ")[0]!) ? "line" : "join" };
  if (unit.kind === "condition") {
    // Never substitute a default: an unrecognised condition is carried verbatim
    // so opening the node cannot rewrite it.
    const expression = code.replace(/^(?:SIF|IF)\s+/i, "");
    const when = parseCondition(expression);
    return when ? { kind: "condition", when } : { kind: "condition", rawWhen: expression };
  }
  if (unit.kind === "note") return { kind: "note", text: unit.lines.map(item => item.text.trim().replace(/^;\s?/, "")).join("\n").trim() };
  if (unit.kind === "loop" && /^REPEAT\s+\d+\s*$/i.test(code)) return { kind: "loop", count: Number(code.split(/\s+/)[1]) };
  const effect = parseState(code);
  if (effect) return { kind: "effect", state: effect };
  const call = /^CALL\s+([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(code);
  if (call) return { kind: "call", functionName: call[1] };
  const image = /^CALL\s+PRINT_IMAGE\("([^"\r\n]+)",\s*(\d+),\s*"(left|center|right)"\)\s*$/i.exec(code);
  if (image) return { kind: "image", resource: image[1], height: Number(image[2]), alignment: image[3]!.toLowerCase() as VisualTemplate["alignment"] };
  if (/^WAIT\s*$/i.test(code)) return { kind: "wait" };
  const end = /^RETURN\s+(RESULT|-?[0-2])\s*$/i.exec(code);
  if (end) return { kind: "end", value: end[1]!.toUpperCase() };
  // A non-random SELECTCASE can be edited by choosing its selector.
  if (unit.kind === "switch") {
    const selector = code.replace(/^SELECTCASE\s+/i, "").trim();
    const preset = SELECTOR_PRESETS.find(([id]) => id === selector);
    const state = parseState(`${selector} = 0`);
    return preset ? { kind: "switch", selectorPreset: preset[0] } : state ? { kind: "switch", selectorState: state } : null;
  }
  return null;
}

interface Props {
  scanned: KojoSourceFile;
  functionName: string;
  selectedAnchorId: string | null;
  onSelect: (anchor: Anchor) => void;
  onAction: (action: VisualAction, label: string) => void;
  functions: string[];
  onFollow?: (functionName: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  storageKey: string;
  clipboard: string;
  onClipboardChange: (text: string) => void;
}
type Dialog = { mode: "insert"; kind: PaletteKind; at: SourceSlot; point?: { x: number; y: number } }
  | { mode: "edit"; id: string; template: VisualTemplate }
  | { mode: "branch"; id: string; set: boolean; condition: boolean; when?: ConditionSpec; rawWhen?: string; value?: string }
  | { mode: "data"; id: string; rows: string[] }
  | { mode: "outputs"; rows: NonNullable<VisualNode["outputs"]> };

function CanvasWorkspace(props: Props) {
  const flow = useReactFlow<SourceFlowNode>();
  const syntax = useMemo(() => parseSourceSyntax(props.scanned, props.functionName), [props.scanned, props.functionName]);
  const [showNotes, setShowNotes] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(allUnits(syntax.children).filter(unit => unit.arms && (unit.anchor?.depth ?? 0) >= 2).map(unit => unit.id)));
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<"select" | "pan">("select");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const clipboard = props.clipboard;
  const [port, setPort] = useState("next");
  const searchRef = useRef<HTMLInputElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const graph = useMemo(() => projectSourceGraph(syntax, showNotes), [syntax, showNotes]);
  const units = useMemo(() => new Map(allUnits(syntax.children).map(unit => [unit.id, unit])), [syntax]);
  const presented = useMemo(() => visibleSourceGraph(graph, collapsed), [graph, collapsed]);
  const arranged = useMemo(() => layoutSourceGraph(presented), [presented]);
  const layoutKeys = useMemo(() => {
    const occurrences = new Map<string, number>();
    return new Map(graph.nodes.map(node => {
      const signature = `${node.outputs ? "outputs" : node.kind}:${fingerprint(node.anchor?.raw ?? node.text)}`;
      const ordinal = occurrences.get(signature) ?? 0; occurrences.set(signature, ordinal + 1);
      return [node.id, `${signature}:${ordinal}`];
    }));
  }, [graph]);
  const previousKeys = useRef(layoutKeys);
  const pendingDrop = useRef<{ existing: Set<string>; point: { x: number; y: number } } | null>(null);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(() => {
    try { return JSON.parse(localStorage.getItem(`${props.storageKey}:layout`) ?? "{}"); } catch { return {}; }
  });
  useEffect(() => {
    const byKey = new Map([...layoutKeys].map(([id, key]) => [key, id]));
    const prior = previousKeys.current;
    previousKeys.current = layoutKeys;
    const rebase = (ids: Set<string>) => {
      const next = new Set([...ids].map(id => byKey.get(prior.get(id) ?? "")).filter((id): id is string => !!id));
      return ids.size === next.size && [...ids].every(id => next.has(id)) ? ids : next;
    };
    setCollapsed(rebase);
    setSelection(rebase);
    const drop = pendingDrop.current;
    if (!drop) return;
    const added = graph.nodes.filter(node => arranged[node.id] && !drop.existing.has(layoutKeys.get(node.id)!));
    if (!added.length) { pendingDrop.current = null; return; }
    pendingDrop.current = null;
    const origin = arranged[added[0]!.id]!;
    setPositions(previous => ({ ...previous, ...Object.fromEntries(added.map(node => {
      const position = arranged[node.id]!;
      return [layoutKeys.get(node.id)!, { x: drop.point.x + position.x - origin.x, y: drop.point.y + position.y - origin.y }];
    })) }));
  }, [layoutKeys, graph, arranged]);
  const perform = useCallback((action: VisualAction, label: string) => {
    try { props.onAction(action, label); setError(""); setNotice(label); return true; }
    catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); return false; }
  }, [props.onAction]);
  const primary = graph.nodes.find(node => selection.has(node.id)) ?? graph.nodes.find(node => node.id === props.selectedAnchorId || node.unitIds?.includes(props.selectedAnchorId ?? "")) ?? graph.nodes.find(node => node.kind === "entry")!;
  const selectedIds = [...new Set(graph.nodes.filter(node => selection.has(node.id) && !node.protected && !["entry", "join"].includes(node.kind)).flatMap(node => node.unitIds ?? [node.armId ?? node.unitId]))];
  const effectivePort = primary.kind === "end" && port === "next" ? "before" : port;
  const currentSlot: SourceSlot = sourceGraphSlot(primary, primary.kind === "join" ? "next" : effectivePort);
  const edit = useCallback((id: string) => {
    const node = graph.nodes.find(item => item.id === id);
    if (!node || node.protected) return;
    if (node.outputs) { setDialog({ mode: "outputs", rows: node.outputs }); return; }
    const unit = units.get(node.unitId);
    if (!unit) return;
    if (node.armId) {
      const marker = unit.arms?.find(arm => arm.id === node.armId)?.marker;
      if (/^(?:ELSE|CASEELSE)\s*$/i.test(codeOf(marker))) { setNotice("这是其他情况分支；可在出口添加内容，或选择该分支删除。"); return; }
      const armCode = codeOf(marker).replace(/^ELSEIF\s+/i, "");
      const armWhen = unit.kind === "condition" ? parseCondition(armCode) : null;
      setDialog({ mode: "branch", id: node.armId, set: true, condition: unit.kind === "condition", when: armWhen ?? undefined, rawWhen: unit.kind === "condition" && !armWhen ? armCode.trim() : undefined, value: /^CASE\s+(-?\d+)\s*$/i.exec(codeOf(marker))?.[1] }); return;
    }
    if (unit.kind === "data") {
      const rows = unitLines(unit).filter(line => /^\s*DATAFORM\w*\s/i.test(line.text)).map(line => line.text.trim().replace(/^DATAFORM\w*\s*/i, "").replaceAll("%CALLNAME:MASTER%", "{玩家}").replaceAll("%CALLNAME:TARGET%", "{角色}"));
      if (rows.length) { setDialog({ mode: "data", id: unit.id, rows }); return; }
    }
    const template = templateFor(unit);
    if (template) setDialog({ mode: "edit", id: unit.id, template });
    else if (unit.arms) setDialog({ mode: "branch", id: unit.id, set: false, condition: unit.kind === "condition" });
    else setNotice("原文与属性显示在右侧；此语句暂时保持原样。");
  }, [graph, units]);
  const hidden = useMemo(() => { const visible = new Set(presented.nodes.map(node => node.id)); return new Set(graph.nodes.filter(node => !visible.has(node.id)).map(node => node.id)); }, [presented, graph]);
  const collapse = useCallback((id: string) => setCollapsed(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; }), []);
  const mapped = useMemo<SourceFlowNode[]>(() => graph.nodes.map(visual => ({
    id: visual.id, type: "source", position: positions[layoutKeys.get(visual.id)!] ?? arranged[visual.id] ?? visual.position, selected: selection.has(visual.id), hidden: hidden.has(visual.id),
    deletable: !visual.protected && !["entry", "join"].includes(visual.kind),
    data: { visual, collapsed: collapsed.has(visual.unitId) && visual.id === visual.unitId, match: !!query && `${visual.title} ${visual.text}`.toLowerCase().includes(query.toLowerCase()), onEdit: edit,
      onText: (id, text) => perform({ op: "set-text", id, text }, "改写画布文本"), onCollapse: collapse },
  })), [graph, positions, arranged, layoutKeys, selection, hidden, collapsed, query, edit, perform, collapse]);
  const visualEdges = useMemo(() => {
    return presented.edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target, sourceHandle: edge.port, type: "smoothstep", label: edge.label,
      deletable: false, style: { stroke: edge.loop ? "#9b6f94" : "#b7b3a9", strokeWidth: 1.7, strokeDasharray: edge.loop ? "5 4" : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#9b9487" }, data: { sourceSlot: { unitId: edge.source, port: edge.port } } }));
  }, [presented]);
  const [nodes, setNodes, onNodesChange] = useNodesState<SourceFlowNode>(mapped);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(visualEdges);
  const selectionChanged = useCallback(({ nodes: selectedNodes }: { nodes: SourceFlowNode[] }) => {
    const next = new Set(selectedNodes.map(node => node.id));
    setSelection(previous => previous.size === next.size && [...previous].every(id => next.has(id)) ? previous : next);
  }, []);
  const lastLayout = useRef({ graph, arranged, positions });
  useEffect(() => {
    const prior = lastLayout.current;
    const changed = prior.graph !== graph || prior.arranged !== arranged || prior.positions !== positions;
    lastLayout.current = { graph, arranged, positions };
    setNodes(previous => reconcileCanvasNodes(previous, mapped, changed));
  }, [mapped, graph, arranged, positions, setNodes]);
  useEffect(() => setEdges(visualEdges), [visualEdges, setEdges]);
  useEffect(() => { try { localStorage.setItem(`${props.storageKey}:layout`, JSON.stringify(positions)); } catch { /* layout is presentation only */ } }, [positions, props.storageKey]);
  const focus = (id?: string) => {
    const node = nodes.find(item => item.id === (id ?? primary.id));
    if (node) void flow.setCenter(node.position.x + 145, node.position.y + 75, { zoom: 0.9, duration: 180 });
  };
  const add = (kind: PaletteKind, at = currentSlot) => { setError(""); setDialog({ mode: "insert", kind, at }); };
  const copy = () => {
    try { const fragment = copyFragment(syntax, selectedIds); props.onClipboardChange(fragment); setNotice("已复制所选卡片，包含全部文本段落"); }
    catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
  };
  const remove = () => { if (selectedIds.length) perform({ op: "delete", ids: selectedIds }, "删除所选卡片"); };
  const paste = () => { if (clipboard) perform({ op: "paste", at: currentSlot, fragment: clipboard }, "粘贴流程片段"); };
  const connect = (connection: Connection) => {
    const source = graph.nodes.find(node => node.id === connection.source);
    const target = graph.nodes.find(node => node.id === connection.target);
    if (!source || !target || target.protected || target.armId || target.kind === "join") { setError("请把出口连接到要移入该位置的内容节点或完整区块"); return; }
    perform({ op: "move", ids: target.unitIds ?? [target.unitId], at: sourceGraphSlot(source, connection.sourceHandle ?? "next") }, "通过连线调整顺序或分支");
  };
  const matches = nodes.filter(node => !node.hidden && node.data.match);
  return <div className="ks-source-canvas" ref={wrapper} onDragOver={event => { if (event.dataTransfer.types.includes("application/kojo-source-component")) { event.preventDefault(); event.stopPropagation(); } }} onDrop={event => {
    const kind = event.dataTransfer.getData("application/kojo-source-component");
    if (!PALETTE.some(item => item.kind === kind)) return;
    event.preventDefault(); event.stopPropagation(); setError("");
    setDialog({ mode: "insert", kind: kind as PaletteKind, at: currentSlot, point: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) });
  }} onKeyDown={event => {
    if ((event.target as HTMLElement).closest("input,textarea,select,[contenteditable=true]")) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === "c") { event.preventDefault(); copy(); }
      if (event.key.toLowerCase() === "v") { event.preventDefault(); paste(); }
      if (event.key.toLowerCase() === "d") { event.preventDefault(); if (selectedIds.length) perform({ op: "clone", ids: selectedIds, at: currentSlot }, "复制区块"); }
      if (event.key.toLowerCase() === "f") { event.preventDefault(); searchRef.current?.focus(); }
      if (event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) props.onRedo(); else props.onUndo(); }
    }
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(); }
  }} tabIndex={0} aria-label="口上流程图画布">
    <div className="ks-graph-tools" role="toolbar" aria-label="画布编辑工具">
      <button type="button" title="撤销 Ctrl+Z" aria-label="撤销画布编辑" disabled={!props.canUndo} onClick={props.onUndo}><Icon name="undo" size={15} /></button>
      <button type="button" title="重做 Ctrl+Shift+Z" aria-label="重做画布编辑" disabled={!props.canRedo} onClick={props.onRedo}><Icon name="redo" size={15} /></button>
      <span className="ks-graph-tools__divider" />
      <button type="button" disabled={!selectedIds.length} onClick={copy}><Icon name="copy" size={14} />复制</button>
      <button type="button" disabled={!clipboard} onClick={paste}>粘贴</button>
      <button type="button" disabled={!selectedIds.length} onClick={remove}><Icon name="trash" size={14} />删除</button>
      <button type="button" disabled={!selectedIds.length} onClick={() => perform({ op: "wrap", ids: selectedIds, template: { kind: "condition" } }, "用条件包裹所选节点")}>包裹条件</button>
      <button type="button" disabled={!selectedIds.length} onClick={() => perform({ op: "wrap", ids: selectedIds, template: { kind: "loop", count: 3 } }, "用循环包裹所选节点")}>包裹循环</button>
      <button type="button" onClick={() => { setPositions({}); setTimeout(() => void flow.fitView({ padding: 0.15, maxZoom: 0.9 }), 0); }}><Icon name="layout" size={14} />自动整理</button>
      <button type="button" onClick={() => { if (!selection.size) setSelection(new Set(nodes.filter(node => !node.hidden && !node.data.visual.protected && node.data.visual.kind !== "join").map(node => node.id))); else setSelection(new Set()); }}>全选 / 清除</button>
      <button type="button" onClick={() => { if (collapsed.size) setCollapsed(new Set()); else setCollapsed(new Set([...units.values()].filter(unit => unit.arms).map(unit => unit.id))); }}>折叠 / 展开</button>
      <label><input type="checkbox" checked={showNotes} onChange={event => setShowNotes(event.target.checked)} />显示便签</label>
    </div>
    <div className="ks-graph-palette" role="toolbar" aria-label="口上组件库">{PALETTE.map(item => <button key={item.kind} type="button" draggable onDragStart={event => { event.dataTransfer.setData("application/kojo-source-component", item.kind); event.dataTransfer.effectAllowed = "copy"; }} onClick={() => add(item.kind)}><Icon name={ICONS[item.kind]} size={14} />{item.label}</button>)}</div>
    <div className="ks-graph-context">
      <span>{primary.title} · L{primary.line}</span>
      <label>添加位置<select aria-label="画布添加位置" value={effectivePort} onChange={event => setPort(event.target.value)}>
        <option value="next">所选节点之后</option><option value="before">所选节点之前</option>
        {units.get(primary.unitId)?.arms && <><option value="body">满足条件 / 区块内部</option>{primary.kind === "condition" && <option value="otherwise">其他情况</option>}</>}
      </select></label>
      <button type="button" onClick={() => edit(primary.id)} disabled={primary.protected || primary.kind === "join"}>编辑组件</button>
      {units.get(primary.unitId)?.arms && !primary.protected && primary.kind !== "loop" && <button type="button" onClick={() => setDialog({ mode: "branch", id: primary.unitId, set: false, condition: units.get(primary.unitId)!.kind === "condition" })}>添加分支</button>}
      {primary.kind === "call" && props.onFollow && /^CALL\s+[^\s,(]+\s*$/i.test(codeOf(units.get(primary.unitId)?.lines[0])) && <button type="button" onClick={() => props.onFollow?.(codeOf(units.get(primary.unitId)?.lines[0]).replace(/^CALL\s+/i, ""))}>进入调用</button>}
      <div className="ks-graph-search"><Icon name="search" size={14} /><input ref={searchRef} aria-label="搜索画布节点" placeholder="搜索节点…" value={query} onChange={event => setQuery(event.target.value)} /><button type="button" disabled={!matches.length} onClick={() => focus(matches[0]?.id)}>定位 {matches.length || ""}</button></div>
    </div>
    {error && <p role="alert" className="ks-source-error">{error}</p>}
    {syntax.issues.length > 0 && <p className="ks-source-error">此函数包含 {syntax.issues.length} 处结构问题；画布保留显示，结构调整暂时锁定。</p>}
    <div className="ks-graph-stage">
      <ReactFlow<SourceFlowNode> nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onNodeClick={(event, node) => { setSelection(previous => event.shiftKey ? new Set([...previous, node.id]) : new Set([node.id])); if (node.data.visual.anchor) props.onSelect(node.data.visual.anchor); }}
        onPaneClick={() => setSelection(new Set())} onSelectionChange={selectionChanged}
        onNodeDragStop={(_, node, moved) => { setPositions(previous => ({ ...previous, ...Object.fromEntries((moved.length ? moved : [node]).map(item => [layoutKeys.get(item.id)!, item.position])) })); }} onConnect={connect}
        onEdgeDoubleClick={(_, edge) => { const source = graph.nodes.find(node => node.id === edge.source); if (source) add("dialogue", sourceGraphSlot(source, edge.sourceHandle ?? "next")); }}
        panOnDrag={mode === "pan" ? true : [1, 2]} selectionOnDrag={mode === "select"} nodesDraggable={mode === "select"}
        minZoom={0.1} maxZoom={1.8} deleteKeyCode={null} onlyRenderVisibleElements={false}
        onInit={instance => { const node = mapped.find(item => item.id === props.selectedAnchorId || item.data.visual.unitIds?.includes(props.selectedAnchorId ?? "")) ?? mapped[0]; if (node && wrapper.current) void instance.setViewport({ x: wrapper.current.clientWidth / 2 - (node.position.x + 145) * 0.8, y: 40 - node.position.y * 0.8, zoom: 0.8 }); }}>
        <Background variant={BackgroundVariant.Dots} color="#d8d3c9" gap={22} size={1} />
        <MiniMap nodeColor={node => COLORS[(node.data as SourceNodeData).visual.kind]} pannable zoomable ariaLabel="口上流程缩略图" />
        <Panel position="bottom-center" className="ks-canvas__dock">
          <button type="button" className={mode === "select" ? "active" : ""} aria-label="选择画布节点" onClick={() => setMode("select")}><Icon name="pointer" size={16} /></button>
          <button type="button" className={mode === "pan" ? "active" : ""} aria-label="平移口上画布" onClick={() => setMode("pan")}><Icon name="hand" size={16} /></button><i />
          <button type="button" aria-label="缩小口上画布" onClick={() => void flow.zoomOut()}>−</button><button type="button" aria-label="放大口上画布" onClick={() => void flow.zoomIn()}>+</button>
          <button type="button" onClick={() => focus()}>定位所选</button><button type="button" aria-label="显示完整流程" onClick={() => void flow.fitView({ padding: 0.15, maxZoom: 1 })}><Icon name="expand" size={16} /></button>
        </Panel>
      </ReactFlow>
    </div>
    <div className="ks-graph-status" role="status"><span>{notice || "双击文本直接编辑 · 拖线调整顺序或分支 · 双击连线插入组件"}</span><span>{graph.nodes.length} 节点 · {selection.size} 已选</span></div>
    {dialog && <div className="ks-modal-backdrop" onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) setDialog(null); }}><section className="ks-modal" role="dialog" aria-modal="true" aria-label="编辑画布组件">
      {(dialog.mode === "insert" || dialog.mode === "edit") ? <GraphTemplateForm initial={dialog.mode === "insert" ? { kind: dialog.kind } : dialog.template} functions={props.functions} label={dialog.mode === "insert" ? "添加到画布" : "保存组件"} onCancel={() => setDialog(null)} onSubmit={template => {
        const action: VisualAction = dialog.mode === "insert" ? { op: "insert", at: dialog.at, template } : { op: "set", id: dialog.id, template };
        if (dialog.mode === "insert" && dialog.point) pendingDrop.current = { existing: new Set(layoutKeys.values()), point: dialog.point };
        if (perform(action, `${dialog.mode === "insert" ? "添加" : "编辑"}${PALETTE.find(item => item.kind === template.kind)?.label}`)) { setDialog(null); if (template.kind === "note") setShowNotes(true); }
        else pendingDrop.current = null;
      }} /> : dialog.mode === "branch" ? <BranchForm condition={dialog.condition} set={dialog.set} initialWhen={dialog.when} initialRawWhen={dialog.rawWhen} initialValue={dialog.value} onCancel={() => setDialog(null)} onSubmit={(when, rawWhen, value) => {
        if (perform({ op: dialog.set ? "set-arm" : "add-arm", id: dialog.id, when, rawWhen, value }, dialog.set ? "编辑分支" : "添加分支")) setDialog(null);
      }} /> : dialog.mode === "outputs" ? <OutputForm rows={dialog.rows} onCancel={() => setDialog(null)} onSubmit={rows => { if (perform({ op: "set-texts", rows }, "编辑口上文本块")) setDialog(null); }} />
      : <DataForm rows={dialog.rows} onCancel={() => setDialog(null)} onSubmit={rows => { if (perform({ op: "set-data", id: dialog.id, rows }, "编辑文本差分")) setDialog(null); }} />}
    </section></div>}
  </div>;
}

function BranchForm({ condition, set, initialWhen, initialRawWhen, initialValue, onSubmit, onCancel }: {
  condition: boolean; set: boolean; initialWhen?: ConditionSpec; initialRawWhen?: string; initialValue?: string;
  onSubmit: (when?: ConditionSpec, rawWhen?: string, value?: string) => void; onCancel: () => void;
}) {
  // `null` means "no vocabulary condition chosen yet". A branch whose condition
  // the vocabulary cannot express opens in raw mode instead, where the author's
  // own text is edited and written back verbatim.
  const [mode, setMode] = useState<"vocabulary" | "raw">(() => (condition && initialRawWhen && !initialWhen ? "raw" : "vocabulary"));
  const [when, setWhen] = useState<ConditionSpec | null>(initialWhen ?? null);
  const [rawText, setRawText] = useState(initialRawWhen ?? "");
  const [value, setValue] = useState(initialValue ?? "");
  const rawCheck = validateConditionText(rawText);
  const canSubmit = !condition
    || (mode === "raw" ? rawCheck.ok : Boolean(when))
    || Boolean(initialRawWhen && !when);          // untouched existing branch
  return <form className="ks-graph-form" onSubmit={event => {
    event.preventDefault();
    if (!canSubmit) return;
    if (condition && mode === "raw") onSubmit(undefined, rawText.trim(), undefined);
    else onSubmit(condition ? when ?? undefined : undefined, undefined, condition || !value ? undefined : value);
  }}>
    <h2>{set ? "编辑分支" : "添加分支"}</h2>
    {!condition && <label className="ks-field">分支值<input inputMode="numeric" value={value} placeholder="留空自动选择下一个值" onChange={event => setValue(event.target.value)} /></label>}
    {condition && <>
      <div className="ks-op-switch" role="tablist" aria-label="条件编辑方式">
        <button type="button" role="tab" aria-selected={mode === "vocabulary"} onClick={() => setMode("vocabulary")}>词汇表</button>
        <button type="button" role="tab" aria-selected={mode === "raw"} onClick={() => setMode("raw")}>原文</button>
      </div>
      {mode === "raw"
        ? <>
            <label className="ks-field">条件原文
              <textarea className="ks-text-editor" aria-label="条件原文" rows={3} maxLength={CONDITION_TEXT_LIMIT} value={rawText} onChange={event => setRawText(event.target.value)} />
            </label>
            {!rawCheck.ok && <p className="ks-form-error" role="alert">{rawCheck.reason}</p>}
            {rawCheck.ok && <p className="ks-help">原样写入，工具不会替你改写。</p>}
          </>
        : <VisualConditionFields value={when ?? { fieldId: "trust", operator: "gte", value: "100" }} onChange={setWhen} />}
    </>}
    <div className="ks-modal__actions"><button type="button" className="ks-secondary" onClick={onCancel}>取消</button><button type="submit" className="ks-primary" disabled={!canSubmit}>{set ? "保存分支" : "添加分支"}</button></div>
  </form>;
}
function DataForm({ rows: initial, onSubmit, onCancel }: { rows: string[]; onSubmit: (rows: string[]) => void; onCancel: () => void }) {
  const [rows, setRows] = useState(initial);
  return <form className="ks-graph-form" onSubmit={event => { event.preventDefault(); onSubmit(rows); }}><h2>文本差分</h2>
    {rows.map((text, index) => <label className="ks-field" key={index}>差分 {index + 1}<textarea value={text} rows={2} onChange={event => setRows(previous => previous.map((value, at) => at === index ? event.target.value : value))} /></label>)}
    <div className="ks-modal__actions"><button type="button" className="ks-secondary" onClick={onCancel}>取消</button><button type="submit" className="ks-primary">保存差分</button></div>
  </form>;
}

export function OutputForm({ rows: initial, onSubmit, onCancel }: { rows: NonNullable<VisualNode["outputs"]>; onSubmit: (rows: Array<{ id: string; text: string; kind: "dialogue" | "narration"; wait: boolean }>) => void; onCancel: () => void }) {
  const [rows, setRows] = useState(initial);
  return <form className="ks-graph-form" onSubmit={event => { event.preventDefault(); onSubmit(rows); }}>
    <h2>口上文本</h2><p className="ks-source__hint">从上到下依次输出；每段可分别设置为旁白或台词，并选择是否等待玩家点击。</p>
    {rows.map((row, index) => <div className="ks-output-edit" key={row.id}>
      <label className="ks-field">第 {index + 1} 段类型<select value={row.kind} onChange={event => setRows(previous => previous.map((item, at) => at === index ? { ...item, kind: event.target.value as "dialogue" | "narration" } : item))}><option value="narration">旁白</option><option value="dialogue">台词</option></select></label>
      <label className="ks-field">第 {index + 1} 段文本<textarea rows={3} value={row.text} maxLength={4000} onChange={event => setRows(previous => previous.map((item, at) => at === index ? { ...item, text: event.target.value } : item))} /></label>
      <label><input type="checkbox" checked={row.wait} onChange={event => setRows(previous => previous.map((item, at) => at === index ? { ...item, wait: event.target.checked } : item))} />第 {index + 1} 段后等待玩家点击</label>
    </div>)}
    <div className="ks-modal__actions"><button type="button" className="ks-secondary" onClick={onCancel}>取消</button><button type="submit" className="ks-primary">保存文本块</button></div>
  </form>;
}

export default function SourceCanvas(props: Props) {
  return <ReactFlowProvider><CanvasWorkspace {...props} /></ReactFlowProvider>;
}
