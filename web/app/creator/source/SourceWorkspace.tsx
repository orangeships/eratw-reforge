/**
 * "原版口上" mode — the tool-shaped half of the studio.
 *
 * Left: the real directory hierarchy (角色 → 版本 → 入口清单). Middle: the
 * structural outline of the selected entry. Right: the node editor.
 *
 * Data flow: upstream text → scan → pack → *ledger replay* → outline/editor.
 * The ledger is append-only and the original text is never mutated, so undo is
 * dropping a record and the export is "mirror the pack, apply the ledger".
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import commandBundle from "../../game/commands.bundle.json";
import { categoryLabel, entryLabel } from "./entries.js";
import { buildPack, groupEntries, loadFile, rebuildPack, type KojoPack, type LoadedFile, type PackEntry } from "./model.js";
import { collectDropped, createDevApiTransport, createFolderTransport, decodeErb, type KojoCatalog, type KojoCharacterInfo, type KojoTransport } from "./transport.js";
import { fingerprint, makeGraphRecord, makeRef, parseLedger, replayPack, resolveRef, type AnchorRef, type EditRecord } from "./edits.js";
import { archiveName, buildModPackage, packageArchive, type ModPackage } from "./export.js";
import { Icon } from "../icons.js";
import StructureOutline from "./StructureOutline.js";
import SourceEditor from "./SourceEditor.js";
import SourceAiPanel from "./SourceAiPanel.js";
import SourceCanvas from "./SourceCanvas.js";
import type { ProjectVisualAction } from "./graph-operations.js";
import type { StoryDocument } from "../model.js";
import ProjectEntryDialog from "./ProjectEntryDialog.js";
import { entryContentIndex } from "./entry-content.js";
import CommandNavigation from "./CommandNavigation.js";

const COMMAND_LABELS = commandBundle as Record<string, { label: string; category: string }>;
const LEDGER_PREFIX = "eratw:kojo-studio:ledger:v1";

function defaultEdition(character: KojoCharacterInfo | undefined): string {
  return character?.editions.find(edition => edition.name === character.jpName)?.name
    ?? character?.editions.filter(edition => edition.name !== "直接放在角色目录").sort((a, b) => b.files.length - a.files.length)[0]?.name
    ?? character?.editions[0]?.name ?? "";
}

function ledgerKey(origin: string, character: string, edition: string): string {
  return `${LEDGER_PREFIX}:${origin}|${character}|${edition}`;
}

function loadLedger(key: string): EditRecord[] {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return [];
    return parseLedger(stored);
  } catch (error) { throw new Error(`无法读取本地编辑台账：${error instanceof Error ? error.message : String(error)}`); }
}

interface Selection {
  entryKey: string;
  ref: AnchorRef;
}

interface Props {
  onSwitchMode: () => void;
  incomingDraft?: StoryDocument | null;
  onDraftConsumed?: () => void;
  active?: boolean;
}

export default function SourceWorkspace({ onSwitchMode, incomingDraft, onDraftConsumed, active = true }: Props) {
  const [transport, setTransport] = useState<KojoTransport | null>(null);
  const [catalog, setCatalog] = useState<KojoCatalog | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [characterDir, setCharacterDir] = useState("");
  const [editionName, setEditionName] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [basePack, setBasePack] = useState<KojoPack | null>(null);
  const [ledger, setLedger] = useState<EditRecord[]>([]);
  const [future, setFuture] = useState<EditRecord[][]>([]);
  const [view, setView] = useState<"canvas" | "outline">("canvas");
  const [activeLedgerKey, setActiveLedgerKey] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [query, setQuery] = useState("");
  const [contentFilter, setContentFilter] = useState("all");
  const [fileFilter, setFileFilter] = useState("");
  const [installCharacterDir, setInstallCharacterDir] = useState("");
  const [dragging, setDragging] = useState(false);
  const [exported, setExported] = useState<ModPackage | null>(null);
  const [actionError, setActionError] = useState("");
  const [newEntry, setNewEntry] = useState(false);
  const [pendingFunction, setPendingFunction] = useState<string | null>(null);
  const [graphClipboard, setGraphClipboard] = useState("");
  const folderInput = useRef<HTMLInputElement>(null);
  const loadToken = useRef(0);

  useEffect(() => { setTransport(createDevApiTransport("upstream")); }, []);

  useEffect(() => {
    if (!transport) return;
    let cancelled = false;
    setCatalogError("");
    transport.catalog()
      .then(next => {
        if (cancelled) return;
        setCatalog(next);
        setCharacterDir(next.characters[0]?.dir ?? "");
        setEditionName(defaultEdition(next.characters[0]));
      })
      .catch(error => { if (!cancelled) setCatalogError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, [transport]);

  const character = useMemo(() => catalog?.characters.find(item => item.dir === characterDir) ?? null, [catalog, characterDir]);
  const edition = useMemo(() => character?.editions.find(item => item.name === editionName) ?? null, [character, editionName]);

  /** Replaying the ledger from the untouched original yields both the text to
   *  display and the anchors to edit. */
  const patched = useMemo(() => (basePack ? replayPack(basePack.files, ledger) : null), [basePack, ledger]);
  const pack = useMemo(() => {
    if (!basePack || !patched) return null;
    return rebuildPack(basePack, basePack.files.map(file => ({ file: file.file, encoding: file.encoding, scanned: patched.get(file.file)!.scanned })));
  }, [basePack, patched]);

  const stale = useMemo(() => (patched ? [...patched.values()].flatMap(item => item.stale) : []), [patched]);
  const contents = useMemo(() => entryContentIndex(pack?.entries ?? []), [pack]);

  const selectEntry = useCallback((entry: PackEntry, source?: KojoPack | null, openBody = true) => {
    const target = source ?? pack;
    if (!target) return;
    let fresh = target.entries.find(item => item.file === entry.file && item.name === entry.name) ?? entry;
    const info = (source ? entryContentIndex(target.entries) : contents).get(`${fresh.file}:${fresh.name}`);
    if (openBody && info?.body && info.textCount > 0) fresh = info.body;
    const anchor = fresh.anchors.find(item => item.kind === "emit") ?? fresh.anchors[0];
    if (!anchor) { setSelection(null); return; }
    const ordinal = fresh.anchors.findIndex(item => item.id === anchor.id);
    setSelection({ entryKey: `${fresh.file}:${fresh.name}`, ref: makeRef(fresh.file, fresh.name, ordinal, anchor, target.files.find(item => item.file === fresh.file)?.scanned) });
  }, [pack, contents]);

  useEffect(() => {
    if (!pack || !pendingFunction) return;
    const found = pack.entries.find(entry => entry.name === pendingFunction);
    if (found) { selectEntry(found); setPendingFunction(null); setFileFilter(""); setQuery(""); }
  }, [pack, pendingFunction, selectEntry]);

  useEffect(() => {
    const token = ++loadToken.current;
    if (!transport || !edition || !catalog) { setBasePack(null); setLoading(false); return; }
    setLoading(true);
    setLoadError("");
    setBasePack(null);
    setSelection(null);
    setExported(null);
    setActionError("");
    setFileFilter("");
    setInstallCharacterDir("");
    (async () => {
      const loaded: LoadedFile[] = [];
      let encodings: Record<string, string> = {};
      try { encodings = JSON.parse(localStorage.getItem(`${ledgerKey(catalog.origin, characterDir, editionName)}:encodings`) ?? "{}"); } catch { /* default auto detection */ }
      for (const file of edition.files) {
        const buffer = await transport.read(file);
        const { text, encoding } = decodeErb(buffer, encodings?.[file]);
        loaded.push(loadFile(file, text, encoding, new Uint8Array(buffer)));
      }
      return buildPack(loaded);
    })()
      .then(next => {
        if (token !== loadToken.current) return;
        const key = ledgerKey(catalog.origin, characterDir, editionName);
        const saved = loadLedger(key);
        setLedger(saved);
        setFuture([]);
        setActiveLedgerKey(key);
        setBasePack(next);
        const restored = replayPack(next.files, saved);
        const restoredPack = rebuildPack(next, next.files.map(file => ({ ...file, scanned: restored.get(file.file)!.scanned })));
        const first = restoredPack.entries.find(entry => entry.category === "COMMAND" && entry.key === "300") ?? groupEntries(restoredPack.entries)[0]?.entries[0];
        if (first) selectEntry(first, restoredPack);
      })
      .catch(error => { if (token === loadToken.current) setLoadError(error instanceof Error ? error.message : String(error)); })
      .finally(() => { if (token === loadToken.current) setLoading(false); });
    return () => { if (loadToken.current === token) loadToken.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, edition, catalog]);

  useEffect(() => {
    if (!activeLedgerKey) return;
    try { localStorage.setItem(activeLedgerKey, JSON.stringify(ledger)); }
    catch { setActionError("草稿未能保存到浏览器，请导出整包备份本次编辑。"); }
  }, [ledger, activeLedgerKey]);

  const groups = useMemo(() => {
    if (!pack) return [];
    const needle = query.trim();
    const entries = pack.entries.filter(entry => (!fileFilter || entry.file === fileFilter)
      && (contentFilter === "all" || (contentFilter === "text" ? (contents.get(`${entry.file}:${entry.name}`)?.textCount ?? 0) > 0 : contents.get(`${entry.file}:${entry.name}`)?.empty))
      && (!needle || entry.name.includes(needle) || entryLabel(entry, COMMAND_LABELS).includes(needle)));
    return groupEntries(entries);
  }, [pack, query, fileFilter, contentFilter, contents]);

  const activeEntry = useMemo(() => {
    if (!pack || !selection) return null;
    return pack.entries.find(entry => `${entry.file}:${entry.name}` === selection.entryKey) ?? null;
  }, [pack, selection]);
  const activeRoot = useMemo(() => (activeEntry && pack?.entries.find(entry => entry !== activeEntry && (contents.get(`${entry.file}:${entry.name}`)?.body === activeEntry || entry.category === activeEntry.category && !entry.key.includes(":") && activeEntry.name.startsWith(`${entry.name}_`)))) ?? null, [pack, activeEntry, contents]);
  const activeContent = activeEntry ? contents.get(`${activeEntry.file}:${activeEntry.name}`) : null;

  /** Resolve the selection against the *current* text so edits don't drop it. */
  const editor = useMemo(() => {
    if (!selection || !patched) return null;
    const scanned = patched.get(selection.ref.file)?.scanned;
    if (!scanned) return null;
    const located = resolveRef(scanned, selection.ref);
    if (!located.anchor) return null;
    const anchors = scanned.functions.find(fn => fn.name === selection.ref.functionName);
    const anchorIds = new Set(anchors?.anchorIds ?? []);
    const ordinal = scanned.anchors.filter(anchor => anchorIds.has(anchor.id)).sort((a, b) => a.startLine - b.startLine)
      .findIndex(anchor => anchor.id === located.anchor!.id);
    return {
      anchor: located.anchor,
      context: { file: selection.ref.file, functionName: selection.ref.functionName, ordinal: ordinal < 0 ? selection.ref.ordinal : ordinal, scanned },
    };
  }, [selection, patched]);

  const calledEntry = useMemo(() => {
    if (!pack || editor?.anchor.kind !== "call") return null;
    const name = /^\s*(?:TRY)?(?:CALL|JUMP)\s+([^\s,(;]+)/i.exec(editor.anchor.raw)?.[1];
    const entries = pack.entries.filter(item => item.name === name);
    return entries.length === 1 ? entries[0]! : null;
  }, [pack, editor]);

  const aiFile = useMemo(() => {
    if (!basePack || !activeEntry || !patched) return null;
    const base = basePack.files.find(file => file.file === activeEntry.file)!;
    const current = patched.get(base.file)!;
    return { ...base, scanned: current.scanned, originalBytes: current.bytes };
  }, [basePack, activeEntry, patched]);

  const undoTo = (next: EditRecord[]) => {
    if (next.length < ledger.length) setFuture(previous => [...previous, ledger]);
    setLedger(next); setExported(null); setActionError("");
    if (!basePack || !selection) return;
    const scanned = replayPack(basePack.files, next).get(selection.ref.file)?.scanned;
    const fn = scanned?.functions.find(item => item.name === selection.ref.functionName);
    if (!scanned || !fn) { setSelection(null); return; }
    const ids = new Set(fn.anchorIds);
    const anchors = scanned.anchors.filter(item => ids.has(item.id));
    const anchor = anchors[editor?.context.ordinal ?? selection.ref.ordinal] ?? anchors.find(item => item.kind === "emit") ?? anchors[0];
    if (anchor) setSelection({ ...selection, ref: makeRef(scanned.file, fn.name, anchors.indexOf(anchor), anchor, scanned) });
  };

  const recordBatch = (records: EditRecord[], guard?: { file: string; snapshot: string }) => {
    if (!basePack) throw new Error("口上包已关闭，请重新打开。");
    if (guard && fingerprint(patched?.get(guard.file)?.text ?? "") !== guard.snapshot) throw new Error("原文已改变，请重新生成编辑建议。");
    const next = [...ledger, ...records];
    const replayed = replayPack(basePack.files, next);
    const errors = [...replayed.values()].flatMap(item => item.stale);
    if (errors.length) throw new Error(`未采用任何编辑：${errors[0]!.reason}`);
    setLedger(next); setExported(null); setActionError("");
    setFuture([]);
    if (selection && editor) {
      const scanned = replayed.get(selection.ref.file)!.scanned;
      const fn = scanned.functions.find(item => item.name === selection.ref.functionName);
      const ids = new Set(fn?.anchorIds);
      const anchors = scanned.anchors.filter(item => ids.has(item.id));
      const at = anchors[editor.context.ordinal];
      if (at) setSelection({ ...selection, ref: makeRef(scanned.file, selection.ref.functionName, editor.context.ordinal, at, scanned) });
    }
  };
  const record = (draft: Omit<EditRecord, "id" | "createdAt">) => {
    try { recordBatch([{ ...draft, id: crypto.randomUUID(), createdAt: new Date().toISOString() }]); }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
  };

  const recordGraph = (action: ProjectVisualAction, label: string) => {
    if (!activeEntry || !patched) throw new Error("请先打开一个口上入口");
    const scanned = patched.get(activeEntry.file)!.scanned;
    const draft = makeGraphRecord(scanned, activeEntry.name, action, label);
    const record = { ...draft, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    recordBatch([record]);
  };
  const redo = () => {
    const next = future.at(-1); if (!next || !basePack) return;
    const stale = [...replayPack(basePack.files, next).values()].flatMap(item => item.stale);
    if (stale.length) { setActionError(`无法重做：${stale[0]!.reason}`); return; }
    setFuture(previous => previous.slice(0, -1)); setLedger(next); setExported(null);
  };

  const changeEncoding = (encoding: string) => {
    if (!basePack || !activeEntry) return;
    try {
      if (ledger.some(item => item.ref.file === activeEntry.file)) throw new Error("此文件已有编辑，请先撤销该文件的编辑再切换编码。");
      const current = basePack.files.find(item => item.file === activeEntry.file)!;
      if (!current.originalBytes) throw new Error("没有可用于重新解码的原始字节。");
      const buffer = new Uint8Array(current.originalBytes).buffer;
      const decoded = decodeErb(buffer, encoding);
      const nextFile = loadFile(current.file, decoded.text, decoded.encoding, current.originalBytes);
      const next = buildPack(basePack.files.map(file => file.file === current.file ? nextFile : file));
      setBasePack(next);
      const entry = next.entries.find(item => item.file === activeEntry.file && item.name === activeEntry.name);
      if (entry) selectEntry(entry, next); else setSelection(null);
      setExported(null); setActionError("");
      try {
        const overrides = JSON.parse(localStorage.getItem(`${activeLedgerKey}:encodings`) ?? "{}");
        localStorage.setItem(`${activeLedgerKey}:encodings`, JSON.stringify({ ...overrides, [current.file]: encoding }));
      } catch { setActionError("编码已切换，但浏览器未能保存该设置。"); }
    } catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
  };

  const openTransport = useCallback((next: KojoTransport) => {
    loadToken.current++;
    setCatalog(null);
    setBasePack(null);
    setLedger([]);
    setFuture([]);
    setActiveLedgerKey("");
    setSelection(null);
    setExported(null);
    setCatalogError("");
    setTransport(next);
    setCharacterDir("");
    setEditionName("");
  }, []);

  const handleDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    try {
      const dropped = await collectDropped(event.dataTransfer);
      openTransport(dropped.transport);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : String(error));
    }
  };

  const runExport = () => {
    if (!basePack || !catalog) return;
    try {
    if (catalog.transport === "folder" && character?.id === null && !installCharacterDir.trim()) throw new Error("请填写游戏中的角色目录名，确保导出口上安装到正确位置。");
    const mod = buildModPackage(basePack, ledger, { characterDir: installCharacterDir.trim() || characterDir, editionName, origin: catalog.origin });
    const bytes = packageArchive(mod);
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = archiveName(mod);
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(mod);
    setActionError("");
    } catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
  };

  return (
    <main className={`ks-root ks-root--source ${dragging ? "is-dropping" : ""}`}
      onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
      onDragLeave={event => { if (event.currentTarget === event.target) setDragging(false); }}
      onDrop={event => { if (event.dataTransfer.types.includes("Files")) void handleDrop(event); }}>
      <header className="ks-header">
        <a className="ks-brand" href="./kojo-studio.html" aria-label="口上工作台"><span className="ks-brand__mark"><Icon name="branch" size={22} /></span><span>口上<span className="ks-brand__light">工作台</span></span></a>
        <div className="ks-mode-switch" role="tablist" aria-label="工作模式">
          <button type="button" role="tab" aria-selected="true">原版口上</button>
          <button type="button" role="tab" aria-selected="false" onClick={onSwitchMode}>新建互动</button>
        </div>
        <div className="ks-header__origin">
          {catalog ? <span className="ks-origin-chip">{catalog.origin} · {catalog.characters.length} 个角色</span> : null}
          <button type="button" className="ks-secondary" onClick={() => folderInput.current?.click()}><Icon name="folder" size={15} />打开本地目录</button>
          <button type="button" className="ks-secondary" onClick={() => setNewEntry(true)} disabled={!activeEntry}><Icon name="plus" size={15} />新建入口</button>
          <button type="button" className="ks-primary" onClick={runExport} disabled={!basePack}><Icon name="download" size={15} />导出完整口上</button>
        </div>
        <input ref={folderInput} type="file" multiple hidden aria-label="选择本地口上目录"
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} onChange={event => { const files = event.target.files; if (files?.length) openTransport(createFolderTransport(Array.from(files))); }} />
      </header>

      {dragging && <div className="ks-drop-hint"><Icon name="folder" size={26} /><p>松开即打开：拖入口上角色目录或版本目录开始编辑</p></div>}
      {catalogError && <p className="ks-source-error" role="alert">{catalogError}　（也可以直接把口上目录拖进这个页面）</p>}
      {loadError && <p className="ks-source-error" role="alert">{loadError}</p>}
      {actionError && <p className="ks-source-error" role="alert">{actionError}</p>}
      {incomingDraft && !activeEntry && <p className="ks-source__hint">「{incomingDraft.title}」已带回；请选择一个角色和版本，将草稿放入项目。</p>}

      <div className="ks-source">
        <aside className="ks-source__nav" aria-label="口上目录">
          <label className="ks-field">角色
            <select value={characterDir} onChange={event => {
              const next = catalog?.characters.find(item => item.dir === event.target.value);
              setCharacterDir(event.target.value);
              setEditionName(defaultEdition(next));
            }}>
              {!catalog && <option value="">（未连接）</option>}
              {catalog?.characters.map(item => (
                <option key={item.dir} value={item.dir}>{item.id ?? "?"} {item.enName}{item.jpName ? ` [${item.jpName}]` : ""}</option>
              ))}
            </select>
          </label>
          <label className="ks-field">版本
            <select value={editionName} onChange={event => setEditionName(event.target.value)} disabled={!character}>
              {character?.editions.map(item => <option key={item.name} value={item.name}>{item.name}（{item.files.length} 文件）</option>)}
            </select>
          </label>
          {pack && <label className="ks-field">文件
            <select value={fileFilter} onChange={event => { setFileFilter(event.target.value); const entry = pack.entries.find(item => item.file === event.target.value); if (entry) selectEntry(entry); }}>
              <option value="">全部文件（{pack.files.length}）</option>
              {pack.files.map(file => <option key={file.file} value={file.file}>{file.file.split("/").slice(-2).join("/")}</option>)}
            </select>
          </label>}
          {catalog?.transport === "folder" && character?.id === null && <label className="ks-field">导出角色目录
            <input value={installCharacterDir} onChange={event => setInstallCharacterDir(event.target.value)} placeholder="例如 001 Reimu [霊夢]" />
          </label>}
          <label className="ks-search"><Icon name="search" size={15} />
            <input aria-label="搜索入口" placeholder="搜索函数或指令名…" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <label className="ks-field">入口内容<select aria-label="筛选口上内容" value={contentFilter} onChange={event => setContentFilter(event.target.value)}><option value="all">全部函数</option><option value="text">有正文（包含调用正文）</option><option value="empty">空白模板</option></select></label>
          <p className="ks-entry-help">点击指令名打开口上，展开后可分别编辑调用函数与执行函数。</p>
          <div className="ks-source__entries">
            {loading && <p className="ks-source__hint">正在读取并解析 {edition?.files.length ?? 0} 个文件…</p>}
            {!loading && !pack && <p className="ks-source__hint">选择一个角色与版本，或把口上目录拖进来。</p>}
            {groups.map(group => group.category === "COMMAND" ? <CommandNavigation key={group.category}
              entries={group.entries} allEntries={pack!.entries.filter(entry => entry.category === "COMMAND")} labels={COMMAND_LABELS}
              contents={contents} selectedKey={selection?.entryKey ?? null} onChoose={(entry, openBody) => selectEntry(entry, pack, openBody)} /> : (
              <div className="ks-entry-group" key={group.category}>
                <h4>{categoryLabel(group.category)}<span>{group.entries.length}</span></h4>
                <div>
                  {group.entries.map(entry => {
                    const key = `${entry.file}:${entry.name}`;
                    return (
                      <button type="button" key={key} className={`ks-entry ${entry.category === "COMMAND" && entry.key.includes(":") ? "is-fragment" : ""} ${key === selection?.entryKey ? "is-selected" : ""}`} onClick={() => selectEntry(entry)} title={entry.name}>
                        <span>{entryLabel(entry, COMMAND_LABELS)}</span>
                        <small>{contents.get(key)?.label}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="ks-source__main">
          {pack && (
            <div className="ks-pack-strip">
              <span className="ks-pack-strip__id">K{pack.identity.characterNum ?? "?"} · 版本 {pack.identity.variant ?? "覆盖默认"} · 签名 {pack.identity.signature ?? "?"}</span>
              <span>{pack.files.length} 文件</span>
              <span>{pack.entries.length} 个函数</span>
              <span className={ledger.length ? "ks-pack-strip__edited" : ""}>{ledger.length} 条编辑</span>
              {stale.length > 0 && <span className="ks-pack-strip__warn" title={stale.map(item => item.reason).join("\n")}>⚠ {stale.length} 条编辑失效</span>}
              {pack.identity.notes.length > 0 && <span className="ks-pack-strip__warn" title={pack.identity.notes.join("\n")}>⚠ {pack.identity.notes.length} 项提示</span>}
            </div>
          )}
          {activeEntry && <div className="ks-entry-context">
            <strong>{entryLabel(activeEntry, COMMAND_LABELS)}</strong><span>{activeContent?.label}</span>
            {activeRoot && <><span>由「{entryLabel(activeRoot, COMMAND_LABELS)}」入口调用</span><button type="button" onClick={() => selectEntry(activeRoot, pack, false)}>查看入口结构</button></>}
            {activeContent?.body && <button type="button" onClick={() => selectEntry(activeContent.body!, pack, false)}>打开正文</button>}
            {activeContent?.empty && <span>当前函数只有返回语句，尚未填写台词；可从组件库开始创作。</span>}
          </div>}
          {activeEntry && <div className="ks-source-view-switch" role="tablist" aria-label="口上编辑视图"><button type="button" role="tab" aria-selected={view === "canvas"} onClick={() => setView("canvas")}>流程图画布</button><button type="button" role="tab" aria-selected={view === "outline"} onClick={() => setView("outline")}>结构与原文</button></div>}
          {activeEntry && view === "canvas" && patched && active ? <SourceCanvas
            key={`${catalog?.origin}:${activeEntry.file}:${activeEntry.name}`}
            scanned={patched.get(activeEntry.file)!.scanned} functionName={activeEntry.name} selectedAnchorId={editor?.anchor.id ?? null}
            onSelect={anchor => {
              const ordinal = activeEntry.anchors.findIndex(item => item.id === anchor.id);
              if (ordinal >= 0) setSelection({ entryKey: `${activeEntry.file}:${activeEntry.name}`, ref: makeRef(activeEntry.file, activeEntry.name, ordinal, anchor, patched.get(activeEntry.file)!.scanned) });
            }} onAction={recordGraph} functions={pack?.entries.map(entry => entry.name) ?? []}
            onFollow={name => { const entries = pack?.entries.filter(entry => entry.name === name) ?? []; if (entries.length === 1) selectEntry(entries[0]!); else setActionError("没有找到唯一匹配的包内函数"); }}
            canUndo={ledger.length > 0} canRedo={future.length > 0} onUndo={() => undoTo(ledger.slice(0, -1))} onRedo={redo}
            clipboard={graphClipboard} onClipboardChange={setGraphClipboard} storageKey={`${activeLedgerKey}:${activeEntry.file}:${activeEntry.name}`} />
          : activeEntry
            ? <StructureOutline entry={activeEntry} selectedAnchorId={editor?.anchor.id ?? null} onSelect={anchor => {
                const ordinal = activeEntry.anchors.findIndex(item => item.id === anchor.id);
                setSelection({ entryKey: `${activeEntry.file}:${activeEntry.name}`, ref: makeRef(activeEntry.file, activeEntry.name, ordinal, anchor, patched!.get(activeEntry.file)!.scanned) });
              }} />
            : <div className="ks-source__empty"><Icon name="branch" size={30} /><p>选中左侧的一个入口，查看它的结构与文本。</p></div>}

          {ledger.length > 0 && (
            <div className="ks-ledger">
              <div className="ks-ledger__head">
                <strong>编辑台账</strong>
                <span>{ledger.length} 条{stale.length ? ` · ${stale.length} 条已失效` : ""}</span>
                <button type="button" className="ks-secondary" onClick={() => undoTo([])}>全部撤销</button>
              </div>
              <ol>
                {ledger.map((item, index) => {
                  const broken = stale.some(entry => entry.record.id === item.id);
                  return (
                    <li key={item.id} className={broken ? "is-stale" : ""}>
                      <span className="ks-ledger__index">{index + 1}</span>
                      <span className="ks-ledger__label">{item.label}</span>
                      <code>{item.ref.file.split("/").pop()}</code>
                      {broken && <span className="ks-tag">失效</span>}
                      <button type="button" aria-label={`撤销第 ${index + 1} 条`} onClick={() => undoTo(ledger.filter(entry => entry.id !== item.id))}>
                        <Icon name="close" size={13} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {exported && (
            <div className="ks-export-summary">
              <Icon name="check" size={15} />
              <span>
                已生成 <code>{exported.slug}</code>：{exported.summary.fileCount} 个文件、
                {exported.summary.editedFiles} 个含改动、{exported.summary.editCount} 条编辑。
                解压后把 <code>ERB/</code> 覆盖到游戏的 <code>ERB/</code> 下即可。
              </span>
            </div>
          )}
        </section>

        <aside className="ks-source__inspect" aria-label="节点编辑">
          <div className="ks-panel-heading"><span>节点编辑</span></div>
          {activeEntry && basePack && <label className="ks-field ks-file-encoding">文件编码
            <select value={basePack.files.find(item => item.file === activeEntry.file)!.encoding} onChange={event => changeEncoding(event.target.value)}>
              <option value="utf-8">UTF-8</option><option value="shift_jis">CP932 / Shift-JIS</option><option value="gb18030">GB18030</option>
            </select>
          </label>}
          {editor
            ? <SourceEditor key={`${editor.anchor.id}:${fingerprint(editor.anchor.raw)}`} anchor={editor.anchor} anchorRef={makeRef(editor.context.file, editor.context.functionName, editor.context.ordinal, editor.anchor, editor.context.scanned)} context={editor.context} onRecord={record} />
            : <p className="ks-source__hint">选中结构里的一个节点。文本、条件与分支在这里编辑。</p>}
          {calledEntry && <button type="button" className="ks-secondary ks-follow-call" onClick={() => selectEntry(calledEntry)}>打开被调用函数：{calledEntry.name}</button>}
          {activeEntry && aiFile && active && <SourceAiPanel
            key={`${catalog?.origin}:${activeEntry.file}:${activeEntry.name}`}
            entry={activeEntry}
            file={aiFile}
            onAccept={recordBatch} />}
        </aside>
      </div>
      {active && (newEntry || incomingDraft) && activeEntry && pack && <ProjectEntryDialog
        pack={pack} currentName={activeEntry.name} draft={incomingDraft ?? undefined} commands={COMMAND_LABELS}
        onCancel={() => { setNewEntry(false); onDraftConsumed?.(); }} onSubmit={(name, replace) => {
          if (incomingDraft) recordGraph({ op: "import-draft", document: incomingDraft, mode: replace ? "replace" : "new", functionName: name }, `导入可视化草稿：${incomingDraft.title}`);
          else recordGraph({ op: "add-function", functionName: name }, "新建口上入口");
          setPendingFunction(name); setView("canvas"); setNewEntry(false); onDraftConsumed?.();
        }} />}
    </main>
  );
}
