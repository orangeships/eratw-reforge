import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, Handle, MarkerType, MiniMap, Panel, Position, ReactFlow, useEdgesState, useNodesState, useReactFlow, useViewport, type Connection, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { describeCondition, isBranch, NODE_INFO, NODE_KINDS, ports, reachable, visibleNodeIds, type NodeKind, type StoryDocument, type StoryNode } from "./model.js";
import { Icon, type IconName } from "./icons.js";
import { reconcileCanvasNodes } from "./canvas-state.js";

type FlowData = { story: StoryNode; ordinal: number; hiddenCount: number; issue: boolean; onCollapse: (id: string) => void };
type FlowNode = Node<FlowData, "story">;
export const KIND_ICON: Record<NodeKind, IconName> = { entry: "entry", dialogue: "message", narration: "text", condition: "branch", choice: "choice", random: "random", image: "image", note: "note", end: "end" };

function StoryCard({ data, selected }: NodeProps<FlowNode>) {
  const node = data.story; const info = NODE_INFO[node.kind]; const outputs = ports(node);
  return <article className={`ks-node ks-node--${node.kind} ${selected ? "is-selected" : ""} ${node.collapsed ? "is-collapsed" : ""}`} style={{ "--node-accent": info.accent } as React.CSSProperties} aria-label={`${info.label}：${node.title}`}>
    {node.kind !== "entry" && node.kind !== "note" && <Handle type="target" position={Position.Top} aria-label={`连接到${node.title}`} />}
    <div className="ks-node__eyebrow"><span><Icon name={KIND_ICON[node.kind]} size={14} />{info.label}</span><span className="ks-node__ordinal">{String(data.ordinal).padStart(2, "0")}</span></div>
    <div className="ks-node__title"><strong>{node.title}</strong>{isBranch(node.kind) && <button type="button" className="ks-fold nodrag" aria-label={`${node.collapsed ? "展开" : "收起"}${node.title}的分支`} aria-expanded={!node.collapsed} onClick={event => { event.stopPropagation(); data.onCollapse(node.id); }}><Icon name="chevron" size={15} /></button>}</div>
    {node.kind === "condition" ? <div className="ks-node__conditions">{node.conditions.slice(0, 2).map((condition, index) => <span key={index}>{describeCondition(condition)}</span>)}{node.conditions.length > 2 && <span>还有 {node.conditions.length - 2} 个条件</span>}</div>
      : node.kind === "choice" ? <div className="ks-node__choices">{node.options.slice(0, 3).map((option, index) => <span key={option.id}><i>{index + 1}</i>{option.label}</span>)}{node.options.length > 3 && <small>还有 {node.options.length - 3} 个选项</small>}</div>
      : node.kind === "random" ? <p className="ks-node__body">{node.options.length} 种表达 · 等概率出现</p>
      : node.kind === "image" ? <div className="ks-node__image"><Icon name="image" size={24} /><span>{node.resource || "选择一个图片资源"}</span></div>
      : node.kind === "entry" || node.kind === "end" ? null
      : <p className="ks-node__body">{node.text || "尚未填写"}</p>}
    {node.collapsed && <div className="ks-node__summary"><Icon name="folder" size={13} />收起了 {data.hiddenCount} 个后续节点</div>}
    {data.issue && <span className="ks-node__issue" title="这个节点还有内容需要补充" aria-label="待完善" />}
    {!node.collapsed && outputs.length > 0 && <div className={`ks-node__ports ${outputs.length === 1 ? "ks-node__ports--single" : ""}`}>{outputs.map((port, index) => <span key={port.id} title={port.label}>{outputs.length > 1 && <small>{port.label}</small>}<Handle type="source" id={port.id} position={Position.Bottom} style={{ left: `${(index + 1) / (outputs.length + 1) * 100}%` }} aria-label={`${node.title}：${port.label}出口`} /></span>)}</div>}
  </article>;
}
const nodeTypes = { story: StoryCard };

interface Props {
  document: StoryDocument;
  selectedId: string | null;
  issueIds: Set<string>;
  onSelect: (id: string | null) => void;
  onCollapse: (id: string) => void;
  onConnect: (connection: Connection) => void;
  onMove: (id: string, position: { x: number; y: number }) => void;
  onDeleteNodes: (ids: string[]) => void;
  onDeleteEdges: (ids: string[]) => void;
  onAdd: (kind: NodeKind, position: { x: number; y: number }) => void;
  onArrange: () => void;
}
export default function StoryCanvas(props: Props) {
  const { document, selectedId, onCollapse } = props;
  const flow = useReactFlow<FlowNode>(); const viewport = useViewport();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"select" | "pan">("select");
  useEffect(() => {
    if (!canvasRef.current) return;
    let previousWidth = canvasRef.current.clientWidth;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width ?? previousWidth;
      if (previousWidth && Math.abs(width - previousWidth) > 1) {
        const camera = flow.getViewport();
        void flow.setViewport({ ...camera, x: camera.x + (width - previousWidth) / 2 });
      }
      previousWidth = width;
    });
    observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [flow]);
  const visible = useMemo(() => visibleNodeIds(document), [document]);
  const [shown, setShown] = useState(visible);
  // Keep disappearing cards mounted for the short opacity transition.
  useEffect(() => {
    setShown(previous => new Set([...previous, ...visible]));
    const timer = window.setTimeout(() => setShown(visible), 170);
    return () => window.clearTimeout(timer);
  }, [visible]);
  const mappedNodes = useMemo<FlowNode[]>(() => document.nodes.map((story, index) => ({
    id: story.id, type: "story", position: story.position, selected: story.id === selectedId,
    hidden: !shown.has(story.id), deletable: story.kind !== "entry", style: { opacity: visible.has(story.id) ? 1 : 0, pointerEvents: visible.has(story.id) ? "auto" : "none" },
    data: { story, ordinal: index + 1, issue: props.issueIds.has(story.id), onCollapse,
      hiddenCount: [...reachable(document, story.id)].filter(id => id !== story.id && !visible.has(id)).length },
  })), [document, selectedId, shown, visible, onCollapse, props.issueIds]);
  const mappedEdges = useMemo<Edge[]>(() => document.edges.map(edge => ({
    id: edge.id, source: edge.source, target: edge.target, sourceHandle: edge.port, type: "smoothstep",
    hidden: !shown.has(edge.source) || !shown.has(edge.target) || !!document.nodes.find(node => node.id === edge.source)?.collapsed,
    style: { stroke: "#c6c1b8", strokeWidth: 1.7, opacity: visible.has(edge.source) && visible.has(edge.target) ? 1 : 0 },
    markerEnd: { type: MarkerType.ArrowClosed, color: "#c6c1b8", width: 15, height: 15 },
  })), [document, visible, shown]);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(mappedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(mappedEdges);
  const lastDocument = useRef(document);
  useEffect(() => {
    const changed = lastDocument.current !== document;
    lastDocument.current = document;
    setNodes(previous => reconcileCanvasNodes(previous, mappedNodes, changed));
  }, [document, mappedNodes, setNodes]);
  useEffect(() => setEdges(mappedEdges), [mappedEdges, setEdges]);
  const fit = useCallback(() => { void flow.fitView({ nodes: document.nodes.filter(node => visible.has(node.id)), padding: 0.16, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 280, maxZoom: 1 }); }, [flow, document.nodes, visible]);
  return <div ref={canvasRef} className="ks-canvas" data-testid="story-canvas" onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }} onDrop={event => {
    event.preventDefault(); const kind = event.dataTransfer.getData("application/kojo-component") as NodeKind;
    if (NODE_KINDS.includes(kind) && kind !== "entry") props.onAdd(kind, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  }}>
    <ReactFlow<FlowNode> nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
      onNodeClick={(_, node) => props.onSelect(node.id)} onPaneClick={() => props.onSelect(null)} onConnect={props.onConnect}
      onNodeDragStop={(_, node) => props.onMove(node.id, node.position)} onNodesDelete={deleted => props.onDeleteNodes(deleted.map(node => node.id))} onEdgesDelete={deleted => props.onDeleteEdges(deleted.map(edge => edge.id))}
      panOnDrag={mode === "pan" ? true : [1, 2]} selectionOnDrag={mode === "select"} nodesDraggable={mode === "select"}
      minZoom={0.2} maxZoom={1.75} defaultViewport={{ x: 40, y: 35, zoom: 0.83 }} deleteKeyCode={["Backspace", "Delete"]}
      onInit={instance => { const entry = document.nodes.find(node => node.kind === "entry"); if (entry && canvasRef.current) void instance.setViewport({ x: canvasRef.current.clientWidth / 2 - (entry.position.x + 124) * 0.9, y: 35, zoom: 0.9 }); }}
      connectionLineStyle={{ stroke: "#a15d47", strokeWidth: 2 }} onlyRenderVisibleElements={false} proOptions={{ hideAttribution: false }}
      ariaLabelConfig={{ "node.a11yDescription.default": "按方向键移动节点，按删除键删除。", "controls.fitView.ariaLabel": "查看整个故事" }}>
      <Background variant={BackgroundVariant.Dots} color="#d8d3c9" gap={22} size={1} />
      <Panel position="top-right"><button type="button" className="ks-canvas__arrange" onClick={props.onArrange}><Icon name="layout" size={15} />整理画布</button></Panel>
      <MiniMap nodeColor={node => NODE_INFO[(node.data as FlowData).story.kind].accent} nodeStrokeWidth={0} maskColor="rgba(242,239,233,.7)" pannable zoomable position="bottom-right" ariaLabel="故事缩略图" />
      <Panel position="bottom-center" className="ks-canvas__dock">
        <button type="button" className={mode === "select" ? "active" : ""} aria-label="选择与移动节点" aria-pressed={mode === "select"} onClick={() => setMode("select")}><Icon name="pointer" size={17} /></button>
        <button type="button" className={mode === "pan" ? "active" : ""} aria-label="平移画布" aria-pressed={mode === "pan"} onClick={() => setMode("pan")}><Icon name="hand" size={17} /></button>
        <i /><button type="button" aria-label="缩小画布" onClick={() => void flow.zoomOut({ duration: 150 })}>−</button><span>{Math.round(viewport.zoom * 100)}%</span><button type="button" aria-label="放大画布" onClick={() => void flow.zoomIn({ duration: 150 })}>+</button><i />
        <button type="button" aria-label="查看整个故事" onClick={fit}><Icon name="expand" size={17} /></button>
      </Panel>
    </ReactFlow>
  </div>;
}
