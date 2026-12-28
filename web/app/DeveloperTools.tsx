import { useState } from "react";
import { listSaveSlots, type SlotInfo } from "./ipc/tauri-bridge.js";
import type { LegacyPreview } from "./legacy-save-import.js";

export interface DeveloperToolsProps {
  saveKey?: string;
  onRefreshSlots?: () => void | Promise<void>;
  onBack: () => void;
}

export default function DeveloperTools({ saveKey, onBack, onRefreshSlots }: DeveloperToolsProps) {
  const [preview, setPreview] = useState<LegacyPreview>();
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [selected, setSelected] = useState<SlotInfo>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function prepare(file: File) {
    if (!saveKey || busy) return;
    setBusy(true);
    setPreview(undefined);
    setSelected(undefined);
    setConfirmed(false);
    setError("");
    setMessage("正在本机读取并校验存档…");
    try {
      const { convertLegacySave } = await import("./legacy-save-import.js");
      const result = await convertLegacySave(file);
      const available = await listSaveSlots(saveKey);
      setPreview(result);
      setSlots(available);
      setSelected(available.find(s => !s.exists));
      setMessage(file.name);
    } catch (err) {
      setMessage("");
      setError(err instanceof Error ? err.message : "存档转换失败，请检查所选文件。");
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!saveKey || !preview || !selected || busy || (selected.exists && !confirmed)) return;
    setBusy(true);
    setError("");
    try {
      const { writeLegacySave } = await import("./legacy-save-import.js");
      await writeLegacySave(saveKey, selected, preview, confirmed);
      setPreview(undefined);
      setMessage(`已写入第 ${selected.slot} 档。返回标题后，选择「读取存档」进入该档。`);
      await onRefreshSlots?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "无法写入，请检查本地存储空间。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dev-tools" data-testid="screen-developer">
      <div className="dev-tools__bar">
        <button type="button" data-testid="dev-back" disabled={busy} onClick={onBack}>← 返回标题</button>
        <span>开发者工具</span>
      </div>
      <h1>上传文档</h1>
      <p>将原版 eraTW 4980 的普通存档（.sav）转换为当前版本。文件只在本机读取，原文件和当前游戏进度保持不变。</p>
      <label className="dev-tools__file">
        <span>选择原版存档</span>
        <input type="file" accept=".sav" disabled={busy || !saveKey} onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void prepare(file);
        }} />
      </label>
      {!saveKey && <p>存档目录尚未就绪。</p>}
      <p role="status">{message}</p>
      {error && <p role="alert">{error}</p>}
      {preview && <>
        <div className="dev-tools__preview">
          <h2>转换预览</h2>
          <strong>第 {preview.summary.day} 日 · {preview.summary.place} · {preview.summary.name}</strong>
          <p>金钱 {preview.state.money} 円　已匹配 {preview.report.progress.migratedCharacterCount} / {preview.report.sourceCharacterCount} 位角色</p>
          <p>旧版正在执行的事件会中止，部分扩展内容无法保留。</p>
          <details>
            <summary>未保留的内容与转换提醒（{preview.warnings.length + preview.report.progress.unsupported.length}）</summary>
            <ul>{[...preview.report.progress.unsupported, ...preview.warnings].map((line, i) => <li key={i}>{line}</li>)}</ul>
          </details>
        </div>
        <fieldset disabled={busy}>
          <legend>选择写入档位</legend>
          {slots.map(s => <label key={s.slot}>
            <input type="radio" name="destination" checked={selected?.slot === s.slot}
              onChange={() => { setSelected(s); setConfirmed(false); setError(""); }} />
            第 {s.slot} 档　{s.summary ? `第 ${s.summary.day} 日 · ${s.summary.place} · ${s.summary.name}` : s.exists ? "已有存档" : "空档"}
          </label>)}
          {selected?.exists && <label className="dev-tools__warning">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            确认覆盖第 {selected.slot} 档，原有进度将丢失
          </label>}
        </fieldset>
        <button type="button" className="dev-tools__commit" disabled={busy || !selected || (selected.exists && !confirmed)}
          onClick={() => void commit()}>{busy ? "正在写入…" : "写入存档"}</button>
      </>}
    </section>
  );
}
