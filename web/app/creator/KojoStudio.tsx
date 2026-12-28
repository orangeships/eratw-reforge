import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ReactFlowProvider, useReactFlow, type Connection } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./studio.css";
import StoryCanvas, { KIND_ICON } from "./StoryCanvas.js";
import NodeInspector from "./NodeInspector.js";
import { arrangeDocument, blankDocument, COMMANDS, connectDocument, createNode, describeCondition, DRAFT_KEY, exampleDocument, newId, NODE_INFO, NODE_LIMIT, parseDocument, ports, removeNodes, type ConditionField, type NodeKind, type StoryDocument, type StoryNode } from "./model.js";
import { compileDocument, exportIssues } from "./compiler.js";
import { generateDraft, type StudioConnection } from "./ai.js";
import SourceWorkspace from "./source/SourceWorkspace.js";
import { Icon } from "./icons.js";

function Modal({ title, subtitle, children, onClose, wide = false }: { title: string; subtitle?: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("input, textarea, button")?.focus());
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (event.key !== "Tab") return;
      const targets = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, select, a[href]') ?? []).filter(element => element.offsetParent !== null);
      const first = targets[0]; const last = targets.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("keydown", keydown); previous?.focus(); };
  }, [onClose]);
  return <div className="ks-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section ref={ref} className={`ks-modal ${wide ? "ks-modal--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}><div className="ks-modal__heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="ks-icon-button" aria-label="关闭窗口" onClick={onClose}><Icon name="close" /></button></div>{children}</section></div>;
}
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function useStoryHistory() {
  const recovery = useRef<string | null>(null);
  const [history, setHistory] = useState(() => {
    let initial = exampleDocument();
    try { const stored = localStorage.getItem(DRAFT_KEY); if (stored) { recovery.current = stored; initial = parseDocument(JSON.parse(stored)); recovery.current = null; } } catch { /* Preserve unreadable content before saving a replacement draft. */ }
    return { document: initial, past: [] as StoryDocument[], future: [] as StoryDocument[] };
  });
  const coalescing = useRef({ key: "", time: 0 });
  const update = useCallback((change: StoryDocument | ((document: StoryDocument) => StoryDocument), key = "") => {
    const now = Date.now(); const merge = !!key && coalescing.current.key === key && now - coalescing.current.time < 650;
    coalescing.current = { key, time: now };
    setHistory(previous => {
      const next = typeof change === "function" ? change(previous.document) : change;
      if (JSON.stringify(next) === JSON.stringify(previous.document)) return previous;
      return { document: next, past: merge ? previous.past : [...previous.past.slice(-59), previous.document], future: [] };
    });
  }, []);
  const undo = useCallback(() => { coalescing.current.key = ""; setHistory(previous => previous.past.length ? { document: previous.past.at(-1)!, past: previous.past.slice(0, -1), future: [previous.document, ...previous.future] } : previous); }, []);
  const redo = useCallback(() => { coalescing.current.key = ""; setHistory(previous => previous.future.length ? { document: previous.future[0], past: [...previous.past, previous.document], future: previous.future.slice(1) } : previous); }, []);
  return { ...history, update, undo, redo, recovery };
}

function Workspace({ embedded = false, onSwitchMode, onUseDraft }: { embedded?: boolean; onSwitchMode?: () => void; onUseDraft?: (document: StoryDocument) => void }) {
  const { document: story, past, future, update, undo, redo, recovery } = useStoryHistory();
  const flow = useReactFlow();
  const [selectedId, setSelectedId] = useState<string | null>(() => story.nodes.find(node => node.kind === "dialogue")?.id ?? story.nodes[0].id);
  const [shelfTab, setShelfTab] = useState<"components" | "fragments">("components");
  const [search, setSearch] = useState("");
  const [mobilePanel, setMobilePanel] = useState<"components" | "inspector" | null>(null);
  const [saved, setSaved] = useState<"saving" | "saved" | "error">("saving");
  const [notice, setNotice] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [connection, setConnection] = useState<StudioConnection>(() => {
    try { const stored = JSON.parse(localStorage.getItem("eratw:kojo-studio:connection:v1") ?? "{}"); return { baseUrl: typeof stored.baseUrl === "string" ? stored.baseUrl : "", model: typeof stored.model === "string" ? stored.model : "", apiKey: "" }; } catch { return { baseUrl: "", model: "", apiKey: "" }; }
  });
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [candidate, setCandidate] = useState<{ document: StoryDocument; base: string } | null>(null);
  const generation = useRef<AbortController | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const selected = story.nodes.find(node => node.id === selectedId) ?? null;
  const issues = useMemo(() => exportIssues(story), [story]);
  const issueIds = useMemo(() => new Set(issues.flatMap(issue => issue.nodeId ? [issue.nodeId] : [])), [issues]);
  const branchCount = story.nodes.filter(node => ["condition", "choice", "random"].includes(node.kind)).length;
  const wordCount = story.nodes.filter(node => ["dialogue", "narration"].includes(node.kind)).reduce((sum, node) => sum + node.text.replace(/\s/g, "").length, 0);
  const notify = useCallback((message: string) => setNotice(message), []);
  const closeExport = useCallback(() => setExportOpen(false), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeComposer = useCallback(() => { generation.current?.abort(); generation.current = null; setGenerating(false); setComposerOpen(false); }, []);
  useEffect(() => () => generation.current?.abort(), []);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(""), 4500); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    setSaved("saving");
    const timer = window.setTimeout(() => {
      try {
        const validDraft = JSON.stringify(parseDocument(story));
        if (recovery.current) { localStorage.setItem(`${DRAFT_KEY}:recovery:${Date.now()}`, recovery.current); recovery.current = null; notify("草稿无法读取，已备份到浏览器。"); }
        localStorage.setItem(DRAFT_KEY, validDraft); setSaved("saved");
      }
      catch { setSaved("error"); }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [story, recovery, notify]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (exportOpen || composerOpen || settingsOpen || (event.target instanceof HTMLElement && (event.target.matches("input, textarea, select") || event.target.isContentEditable))) return;
      if (event.key === "/") { event.preventDefault(); window.document.querySelector<HTMLInputElement>(".ks-search input")?.focus(); if (window.innerWidth < 768) setMobilePanel("components"); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); setExportOpen(true); }
    };
    window.addEventListener("keydown", keydown); return () => window.removeEventListener("keydown", keydown);
  }, [undo, redo, exportOpen, composerOpen, settingsOpen]);
  const patchNode = (patch: Partial<StoryNode>) => {
    if (!selected) return;
    update(previous => {
      const node = { ...previous.nodes.find(item => item.id === selected.id)!, ...patch };
      const validPorts = new Set(ports(node).map(port => port.id));
      return { ...previous, nodes: previous.nodes.map(item => item.id === selected.id ? node : item), edges: previous.edges.filter(edge => edge.source !== selected.id || validPorts.has(edge.port)) };
    }, `${selected.id}:${Object.keys(patch).join(",")}`);
  };
  const add = useCallback((kind: NodeKind, position?: { x: number; y: number }, field?: ConditionField) => {
    if (story.nodes.length >= NODE_LIMIT) { notify(`最多 ${NODE_LIMIT} 个节点。`); return; }
    const canvas = window.document.querySelector(".ks-canvas")?.getBoundingClientRect();
    const point = position ?? flow.screenToFlowPosition({ x: (canvas?.left ?? 260) + (canvas?.width ?? 800) / 2 - 110, y: (canvas?.top ?? 160) + (canvas?.height ?? 700) / 2 - 50 });
    const node = createNode(kind, point);
    if (field) { node.conditions = [{ field, operator: field === "trust" ? "gte" : "eq", value: field === "trust" ? "100" : "1" }]; node.title = NODE_INFO[kind].label; }
    update(previous => ({ ...previous, nodes: [...previous.nodes, node] })); setSelectedId(node.id); setMobilePanel(null);
  }, [story.nodes.length, flow, update]);
  const collapse = useCallback((id: string) => { setSelectedId(id); update(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id === id ? { ...node, collapsed: !node.collapsed } : node) })); }, [update]);
  const connect = useCallback((connectionValue: Connection) => {
    if (!connectionValue.source || !connectionValue.target) return;
    try { update(connectDocument(story, connectionValue.source, connectionValue.target, connectionValue.sourceHandle ?? "next")); } catch (error) { notify(error instanceof Error ? error.message : "无法连接这两个节点。"); }
  }, [story, update, notify]);
  const chooseExample = (theme: "tea" | "greeting" | "random") => {
    const next = exampleDocument(theme); update(next); setSelectedId(next.nodes[0].id); setMobilePanel(null);
    const canvas = window.document.querySelector(".ks-canvas");
    void flow.setViewport({ x: (canvas?.clientWidth ?? 900) / 2 - (next.nodes[0].position.x + 124) * 0.9, y: 35, zoom: 0.9 }, { duration: 240 });
  };
  const duplicate = () => {
    if (!selected || story.nodes.length >= NODE_LIMIT) return;
    const node = { ...structuredClone(selected), id: newId(), title: `${selected.title} · 副本`, position: { x: selected.position.x + 280, y: selected.position.y + 40 }, collapsed: false };
    update(previous => ({ ...previous, nodes: [...previous.nodes, node] })); setSelectedId(node.id);
  };
  const remove = (ids: string[]) => { update(previous => removeNodes(previous, ids)); if (selectedId && ids.includes(selectedId)) setSelectedId(null); };
  const startGeneration = async () => {
    if (!connection.baseUrl || !connection.model) { setSettingsOpen(true); return; }
    generation.current?.abort();
    const controller = new AbortController(); generation.current = controller;
    const base = JSON.stringify(story); setGenerating(true); setGenerationError(""); setCandidate(null);
    try {
      const next = await generateDraft(prompt, story, connection, controller.signal);
      if (generation.current === controller && !controller.signal.aborted) setCandidate({ document: next, base });
    } catch (error) {
      if (generation.current === controller) setGenerationError(controller.signal.aborted ? "已取消生成，你的作品没有改变。" : error instanceof Error ? error.message : "生成没有完成，请重试。");
    } finally { if (generation.current === controller) { generation.current = null; setGenerating(false); } }
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 1000000) throw new Error("草稿文件过大，上限 1 MB。");
      const next = parseDocument(JSON.parse(await file.text())); update(next); setSelectedId(next.nodes[0].id); notify("草稿已打开。");
    } catch (error) { notify(error instanceof Error ? error.message : "这个草稿无法打开。"); }
    if (importInput.current) importInput.current.value = "";
  };
  return <main className={`ks-root ${embedded ? "ks-root--embedded" : ""} ${mobilePanel ? `ks-root--show-${mobilePanel}` : ""}`}>
    <header className="ks-header"><a className="ks-brand" href="./kojo-studio.html" aria-label="口上工作台"><span className="ks-brand__mark"><Icon name="branch" size={22} /></span><span>口上<span className="ks-brand__light">工作台</span></span></a><div className="ks-header__divider" /><div className="ks-project"><input aria-label="作品名称" value={story.title} maxLength={120} onChange={event => update(previous => ({ ...previous, title: event.target.value }), "document-title")} /></div><div className={`ks-save-state is-${saved}`} role="status"><span />{saved === "saved" ? "草稿已保存" : saved === "saving" ? "正在保存" : "草稿暂未保存"}</div><div className="ks-header__actions">{onSwitchMode && <div className="ks-mode-switch" role="tablist" aria-label="工作模式"><button type="button" role="tab" aria-selected="false" onClick={onSwitchMode}>原版口上</button><button type="button" role="tab" aria-selected="true">新建互动</button></div>}{onUseDraft && <button type="button" className="ks-secondary" disabled={issues.some(issue => issue.severity === "error")} onClick={() => onUseDraft(story)}><Icon name="arrow" size={15} />加入项目画布</button>}<div className="ks-history"><button type="button" className="ks-icon-button" disabled={!past.length} aria-label="撤销" title="撤销 Ctrl+Z" onClick={undo}><Icon name="undo" size={17} /></button><button type="button" className="ks-icon-button" disabled={!future.length} aria-label="重做" title="重做 Ctrl+Shift+Z" onClick={redo}><Icon name="redo" size={17} /></button></div><button type="button" className="ks-secondary ks-import-button" onClick={() => importInput.current?.click()}><Icon name="upload" size={15} />打开草稿</button><button type="button" className="ks-primary" onClick={() => setExportOpen(true)}><Icon name="download" size={15} />导出作品</button></div></header>
    <div className="ks-workspace-bar"><div><button type="button" className="ks-mobile-toggle" onClick={() => setMobilePanel(mobilePanel === "components" ? null : "components")}><Icon name="plus" size={15} />组件</button><span className="ks-workspace-bar__label">故事编辑</span></div><div className="ks-story-meta"><span className="ks-character-dot">{story.character.slice(-2, -1)}</span>{story.character}<span className="ks-meta-divider" /><Icon name={story.trigger === "command" ? "message" : "entry"} size={14} />{story.trigger === "encounter" ? "初次见面" : COMMANDS.find(([id]) => id === story.commandId)?.[1] ?? `指令 ${story.commandId}`}</div><button type="button" className="ks-mobile-toggle" onClick={() => setMobilePanel(mobilePanel === "inspector" ? null : "inspector")}><Icon name="settings" size={15} />细节</button></div>
    <div className="ks-workspace">
      <aside className="ks-shelf" aria-label="创作组件库"><div className="ks-panel-heading"><span>组件库</span><button type="button" className="ks-icon-button ks-mobile-only" aria-label="关闭组件库" onClick={() => setMobilePanel(null)}><Icon name="close" /></button></div><div className="ks-segmented" role="tablist" aria-label="创作素材"><button type="button" role="tab" aria-selected={shelfTab === "components"} onClick={() => setShelfTab("components")}>组件</button><button type="button" role="tab" aria-selected={shelfTab === "fragments"} onClick={() => setShelfTab("fragments")}>起始片段</button></div>
        <label className="ks-search"><Icon name="search" size={15} /><input aria-label="搜索创作组件" placeholder="找一个合适的组件…" value={search} onChange={event => setSearch(event.target.value)} /><kbd>/</kbd></label>
        <div className="ks-shelf__scroll">{shelfTab === "components" ? <>{["写作", "分支", "素材", "组织"].map(category => {
          const kinds = (Object.keys(NODE_INFO) as NodeKind[]).filter(kind => kind !== "entry" && NODE_INFO[kind].category === category && `${NODE_INFO[kind].label}${NODE_INFO[kind].description}`.includes(search));
          if (!kinds.length) return null;
          return <div className="ks-component-group" key={category}><h3>{category}</h3>{kinds.map(kind => <button type="button" className="ks-component" key={kind} draggable onDragStart={event => { event.dataTransfer.setData("application/kojo-component", kind); event.dataTransfer.effectAllowed = "copy"; }} onClick={() => add(kind)}><span className="ks-component__icon" style={{ color: NODE_INFO[kind].accent }}><Icon name={KIND_ICON[kind]} size={19} /></span><span><strong>{NODE_INFO[kind].label}</strong><small>{NODE_INFO[kind].description}</small></span><Icon name="plus" size={13} /></button>)}</div>;
        })}<div className="ks-common-conditions"><h3>常用条件</h3><div>{([["trust", "关系差分"], ["season", "季节差分"], ["lover", "恋人差分"]] as [ConditionField, string][]).map(([field, label]) => <button type="button" key={field} onClick={() => add("condition", undefined, field)}>{label}<Icon name="plus" size={11} /></button>)}</div></div></>
          : <div className="ks-fragments">{([["tea", "春日的一杯茶", "关系差分 · 玩家选择", "茶"], ["greeting", "初次相遇", "初见入口 · 分支结构", "遇"], ["random", "每天的问候", "随机表达 · 可复用", "声"]] as const).filter(([, title]) => title.includes(search)).map(([theme, title, description, glyph]) => <button type="button" className={`ks-fragment ks-fragment--${theme}`} key={theme} onClick={() => chooseExample(theme)}><span>{glyph}<i /><i /><i /></span><strong>{title}</strong><small>{description}</small><Icon name="arrow" size={16} /></button>)}<button type="button" className="ks-add-row" onClick={() => { const next = blankDocument(); update(next); setSelectedId(next.nodes[0].id); }}><Icon name="plus" size={14} />从空白开始</button></div>}
        </div>
        <button type="button" className="ks-ai-invitation" onClick={() => { setComposerOpen(true); setGenerationError(""); }}><Icon name="spark" size={15} />用自然语言起稿</button>
      </aside>
      <StoryCanvas document={story} selectedId={selectedId} issueIds={issueIds} onSelect={id => { setSelectedId(id); if (id && window.innerWidth < 1050) setMobilePanel("inspector"); }} onCollapse={collapse} onConnect={connect}
        onMove={(id, position) => update(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id === id ? { ...node, position } : node) }))} onDeleteNodes={remove} onDeleteEdges={ids => update(previous => ({ ...previous, edges: previous.edges.filter(edge => !ids.includes(edge.id)) }))} onAdd={add} onArrange={() => update(arrangeDocument(story))} />
      <NodeInspector document={story} node={selected} onChange={patchNode} onDocumentChange={patch => update(previous => ({ ...previous, ...patch }))} onDuplicate={duplicate} onDelete={() => selected && remove([selected.id])} onClose={() => setMobilePanel(null)} />
    </div>
    <footer className="ks-footer"><span><i />{story.nodes.length} 个节点<span className="ks-footer__dot">·</span>{branchCount} 处分支<span className="ks-footer__dot">·</span>{wordCount} 字</span><button type="button" onClick={() => setExportOpen(true)} className={issues.length ? "ks-footer__pending" : ""}>{issues.length ? `${issues.length} 处待完善` : <><Icon name="check" size={13} />结构已检查</>}</button><span className="ks-footer__storage">草稿保存在当前浏览器</span></footer>
    <input type="file" accept=".json,application/json" ref={importInput} hidden aria-label="导入口上草稿文件" onChange={event => void importFile(event.target.files?.[0])} />
    {notice && <div className="ks-toast" role="status"><Icon name="check" size={15} />{notice}</div>}
    {exportOpen && <Modal title="导出" onClose={closeExport}><div className="ks-export-summary"><Icon name="book" size={25} /><div><strong>{story.title || "未命名的互动"}</strong><span>{story.character} · {story.nodes.length} 个节点 · {wordCount} 字</span></div></div>
      {issues.length > 0 ? <div className="ks-export-issues"><h3>导出前需要处理</h3>{issues.slice(0, 8).map((issue, index) => <button type="button" key={index} onClick={() => { if (issue.nodeId) { setSelectedId(issue.nodeId); void flow.fitView({ nodes: [{ id: issue.nodeId }], maxZoom: 1, duration: 240 }); } setExportOpen(false); }}><span />{issue.message}<Icon name="chevron" size={13} /></button>)}{issues.length > 8 && <p>还有 {issues.length - 8} 处。</p>}</div> : <p className="ks-export-ready"><Icon name="check" size={16} />结构检查通过。</p>}
      <p className="ks-help">口上文件使用 UTF-8。图片须已注册，追加版本编号须未被占用。</p><div className="ks-modal__actions"><button type="button" className="ks-secondary" onClick={() => { download(`${story.signature}.kojo.json`, JSON.stringify(story, null, 2), "application/json;charset=utf-8"); notify("可编辑草稿已下载。"); }}><Icon name="download" size={15} />下载草稿</button><button type="button" className="ks-primary" disabled={issues.some(issue => issue.severity === "error")} onClick={() => { try { download(`M_KOJO_K${story.characterId}_${story.variant}_${story.signature}.ERB`, compileDocument(story), "text/plain;charset=utf-8"); notify("口上文件已下载，原项目未被修改。"); } catch (error) { notify(error instanceof Error ? error.message : "导出未完成。"); } }}><Icon name="download" size={15} />下载口上</button></div></Modal>}
    {composerOpen && !settingsOpen && <Modal title="用自然语言起稿" wide onClose={closeComposer}><div className="ks-composer__suggestions">{["春天，灵梦邀我喝茶", "初次见面，有一点生疏", "同一句问候，三种语气"].map(suggestion => <button type="button" key={suggestion} disabled={generating} onClick={() => setPrompt(`${suggestion}。请安排一段自然的对话，并给玩家两个选择。`)}>{suggestion}</button>)}</div><textarea className="ks-composer__input" aria-label="故事想法" value={prompt} disabled={generating} maxLength={6000} onChange={event => setPrompt(event.target.value)} placeholder="比如：春天的午后，我给灵梦泡了一杯茶。关系熟悉时，她会留我多坐一会儿；还不熟时，她有些客气。玩家可以留下聊天，也可以约好下次再来。" />
      <div className="ks-composer__connection"><button type="button" onClick={() => setSettingsOpen(true)} disabled={generating}><Icon name="settings" size={14} />{connection.model || "连接你的模型"}</button></div>
      {generationError && <p className="ks-form-error" role="alert">{generationError}</p>}
      {candidate && <div className="ks-candidate"><div><Icon name="spark" size={18} /><strong>{candidate.document.title}</strong><span>{candidate.document.nodes.length} 个节点</span></div><ol>{candidate.document.nodes.filter(node => node.kind !== "end").slice(0, 7).map(node => <li key={node.id}><span>{NODE_INFO[node.kind].label}</span>{node.title}{node.kind === "condition" && <small>{node.conditions.map(describeCondition).join("、")}</small>}</li>)}</ol>{candidate.base !== JSON.stringify(story) && <p className="ks-form-error">画布已经改变，请重新生成后再采用。</p>}</div>}
      <div className="ks-modal__actions"><span className="ks-composer__privacy">仅发送这段想法与角色名称</span>{generating ? <button type="button" className="ks-secondary" onClick={() => generation.current?.abort()}>取消生成</button> : <button type="button" className="ks-primary" disabled={!prompt.trim()} onClick={() => void startGeneration()}><Icon name="spark" size={15} />{candidate ? "再试一种" : "生成故事草稿"}</button>}{candidate && <button type="button" className="ks-primary" disabled={candidate.base !== JSON.stringify(story)} onClick={() => { update(candidate.document); setSelectedId(candidate.document.nodes[0].id); closeComposer(); setCandidate(null); notify("草稿已放到画布上，可随时撤销。 "); }}><Icon name="check" size={15} />采用这份草稿</button>}</div>{generating && <div className="ks-generating" role="status"><span /><span /><span />正在整理故事与分支…</div>}</Modal>}
    {settingsOpen && <Modal title="连接创作模型" onClose={closeSettings}><label className="ks-field">服务地址<input type="url" value={connection.baseUrl} placeholder="https://你的服务地址/v1" onChange={event => setConnection(previous => ({ ...previous, baseUrl: event.target.value }))} /></label><label className="ks-field">模型名称<input value={connection.model} placeholder="填写服务提供的模型名称" onChange={event => setConnection(previous => ({ ...previous, model: event.target.value }))} /></label><label className="ks-field">API 密钥<input type="password" autoComplete="off" value={connection.apiKey} onChange={event => setConnection(previous => ({ ...previous, apiKey: event.target.value }))} /></label><p className="ks-help">密钥只保留在当前页面，关闭后需要重新填写。</p><div className="ks-modal__actions"><button type="button" className="ks-secondary" onClick={() => { try { const current = JSON.parse(localStorage.getItem("eratw:ai-settings:v1") ?? "null") as Partial<StudioConnection> | null; if (!current?.baseUrl || !current.model) throw new Error(); setConnection({ baseUrl: current.baseUrl, model: current.model, apiKey: typeof current.apiKey === "string" ? current.apiKey : "" }); notify("已读取此浏览器中的模型连接。"); } catch { notify("此浏览器没有可读取的游戏模型设置，请手动填写。"); } }}>使用已有连接</button><button type="button" className="ks-primary" onClick={() => { try { const url = new URL(connection.baseUrl); if (!["http:", "https:"].includes(url.protocol) || !connection.model.trim()) throw new Error(); localStorage.setItem("eratw:kojo-studio:connection:v1", JSON.stringify({ baseUrl: connection.baseUrl, model: connection.model })); closeSettings(); } catch { notify("请填写有效的服务地址和模型名称。"); } }}>保存连接</button></div></Modal>}
  </main>;
}
export default function KojoStudio(props: { embedded?: boolean }) {
  const [mode, setMode] = useState<"source" | "create">("source");
  const [incomingDraft, setIncomingDraft] = useState<StoryDocument | null>(null);
  return <>
    <div hidden={mode !== "source"}><SourceWorkspace active={mode === "source"} incomingDraft={incomingDraft} onDraftConsumed={() => setIncomingDraft(null)} onSwitchMode={() => setMode("create")} /></div>
    {mode === "create" && <ReactFlowProvider><Workspace {...props} onSwitchMode={() => setMode("source")} onUseDraft={document => { setIncomingDraft(structuredClone(document)); setMode("source"); }} /></ReactFlowProvider>}
  </>;
}
