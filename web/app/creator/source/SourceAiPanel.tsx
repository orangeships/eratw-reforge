import { useEffect, useMemo, useRef, useState } from "react";
import type { StudioConnection } from "../ai.js";
import { STUDIO_AI_REQUEST_TIMEOUT_MS } from "../ai-request.js";
import { buildSourceContext, CONFIDENCE_THRESHOLD, generateSourceEdits, SOURCE_PROMPT_VERSION, type EditCandidate, type SourceCompletion } from "./ai.js";
import type { EditRecord } from "./edits.js";
import type { LoadedFile, PackEntry } from "./model.js";

const CONNECTION_KEY = "eratw:kojo-studio:connection:v1";
function savedConnection(): StudioConnection {
  try {
    const value = JSON.parse(localStorage.getItem(CONNECTION_KEY) ?? "{}");
    return { baseUrl: typeof value.baseUrl === "string" ? value.baseUrl : "", model: typeof value.model === "string" ? value.model : "", apiKey: "" };
  } catch { return { baseUrl: "", model: "", apiKey: "" }; }
}

interface Props {
  file: LoadedFile;
  entry: PackEntry;
  onAccept: (records: EditRecord[], guard: { file: string; snapshot: string }) => void;
  complete?: SourceCompletion;
}

export default function SourceAiPanel({ file, entry, onAccept, complete }: Props) {
  const [connection, setConnection] = useState(savedConnection);
  const [intent, setIntent] = useState("");
  const [reference, setReference] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(1);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [candidates, setCandidates] = useState<EditCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const review = useRef<{ scope: string; snapshot: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const scope = `${file.file}:${entry.name}:${file.scanned.lines.map(line => line.text + line.eol).join("")}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const context = useMemo(() => {
    try { return { value: buildSourceContext(file, entry), error: "" }; }
    catch (issue) { return { value: null, error: issue instanceof Error ? issue.message : String(issue) }; }
  }, [file, entry]);
  useEffect(() => () => { controller.current?.abort(); }, []);
  useEffect(() => {
    if (!busy) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    controller.current?.abort(); review.current = null; setCandidates([]); setSelected(new Set()); setBusy(false); setConsent(false);
  }, [scope]);

  const generate = async () => {
    if (!context.value || !consent) return;
    const request = new AbortController();
    controller.current?.abort(); controller.current = request;
    const requestedScope = scope;
    setBusy(true); setAttempt(1); setElapsed(0); setError(""); setNotice(""); setCandidates([]); setSelected(new Set());
    try {
      localStorage.setItem(CONNECTION_KEY, JSON.stringify({ baseUrl: connection.baseUrl, model: connection.model }));
    } catch { /* Connection remains usable without local storage. */ }
    try {
      const result = await generateSourceEdits(context.value, intent, reference, connection, request.signal, complete,
        next => { if (!request.signal.aborted && currentScope.current === requestedScope) setAttempt(next); });
      if (request.signal.aborted || currentScope.current !== requestedScope) return;
      setCandidates(result);
      review.current = { scope: requestedScope, snapshot: context.value.snapshot };
      setSelected(new Set(result.filter(item => item.confidence >= CONFIDENCE_THRESHOLD).map(item => item.record.id)));
      if (!result.length) setNotice("模型没有提出可用编辑，原文保持不变。");
    } catch (issue) {
      if (!request.signal.aborted && currentScope.current === requestedScope) setError(issue instanceof Error ? issue.message : String(issue));
    } finally { if (controller.current === request && currentScope.current === requestedScope) setBusy(false); }
  };
  const adopt = () => {
    try {
      const chosen = candidates.filter(item => selected.has(item.record.id));
      if (!chosen.length) return;
      if (!review.current || review.current.scope !== currentScope.current) throw new Error("原文已改变，请重新生成编辑建议。");
      onAccept(chosen.map(item => ({ ...item.record, id: crypto.randomUUID(), createdAt: new Date().toISOString() })), { file: file.file, snapshot: review.current.snapshot });
      setCandidates([]); setSelected(new Set()); setNotice(`已采用 ${chosen.length} 条编辑。`);
    } catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
  };

  return <section className="ks-source-ai" aria-label="AI 转写">
    <details>
      <summary>AI 转写当前入口</summary>
      <p className="ks-source__hint">{entry.name} · {SOURCE_PROMPT_VERSION}</p>
      <label className="ks-field">服务地址<input type="url" autoComplete="off" value={connection.baseUrl} onChange={event => setConnection({ ...connection, baseUrl: event.target.value })} /></label>
      <label className="ks-field">模型名称<input value={connection.model} onChange={event => setConnection({ ...connection, model: event.target.value })} /></label>
      <label className="ks-field">API 密钥<input type="password" autoComplete="off" value={connection.apiKey} onChange={event => setConnection({ ...connection, apiKey: event.target.value })} /></label>
      <p className="ks-source__hint">密钥仅保留在当前页面。</p>
      <label className="ks-field">转写要求<textarea rows={3} maxLength={6000} value={intent} onChange={event => setIntent(event.target.value)} placeholder="例如：把这段对话改得更含蓄，保留原有分支。" /></label>
      <label className="ks-field">参考文或风格样例（可选）<textarea rows={2} maxLength={6000} value={reference} onChange={event => setReference(event.target.value)} /></label>
      <label className="ks-ai-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />我确认允许将当前函数摘要、台词样例（可能含成人内容）及转写要求发送到所填模型服务。</label>
      {context.error && <p role="alert" className="ks-source-error">{context.error}</p>}
      <div className="ks-ai-actions">
        <button type="button" className="ks-primary" disabled={busy || !consent || !context.value || !intent.trim()} onClick={() => void generate()}>{busy ? "正在生成…" : "生成编辑建议"}</button>
        {busy && <button type="button" className="ks-secondary" onClick={() => { controller.current?.abort(); setBusy(false); setNotice("已取消生成。"); }}>取消生成</button>}
      </div>
      {busy && <p role="status" className="ks-source__hint">
        {attempt === 1 ? "正在等待模型响应" : "上一份结果未通过格式校验，正在请求模型修正（第 2 次）"}；
        <span aria-live="off">本次已等待 {elapsed} 秒。</span>每次模型请求最多等待 {STUDIO_AI_REQUEST_TIMEOUT_MS / 1000} 秒，可随时取消。
      </p>}
      {error && <p role="alert" className="ks-source-error">{error}</p>}
      {notice && <p role="status" className="ks-source__hint">{notice}</p>}
      {candidates.map(item => <article className="ks-ai-candidate" key={item.record.id}>
        <label className="ks-ai-check"><input type="checkbox" checked={selected.has(item.record.id)} onChange={event => setSelected(previous => {
          const next = new Set(previous); if (event.target.checked) next.add(item.record.id); else next.delete(item.record.id); return next;
        })} />{item.record.label} · 置信度 {Math.round(item.confidence * 100)}%{item.confidence < CONFIDENCE_THRESHOLD ? "（请重点审阅）" : ""}</label>
        <pre className="ks-anchor-preview-block">{item.diff.join("\n")}</pre>
      </article>)}
      {candidates.length > 0 && <button type="button" className="ks-primary" disabled={!selected.size || busy} onClick={adopt}>采用选中的 {selected.size} 条编辑</button>}
    </details>
  </section>;
}
