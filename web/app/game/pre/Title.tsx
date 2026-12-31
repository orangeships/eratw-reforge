/**
 * Phase 4.5E — Title screen (era-style, single centered stream).
 *
 * The modern title uses authored character art. Below it sit the menu and the
 * demoted dev entry. `继续游戏` is enabled only when a game state is
 * available; `开发者工具` reaches the demoted Mod Studio surfaces.
 */

import { useState } from "react";
import { importSaveDocument, type SaveSlot, type SlotInfo } from "../../ipc/tauri-bridge.js";
import AsciiBackdrop from "../ascii/AsciiBackdrop.js";

export interface TitleProps {
  onStart: () => void;
  /** Enter the game after a selected slot has loaded successfully. */
  onContinue?: () => void;
  /** Load one of the three persisted slots. When present, 读取存档 opens a picker. */
  onLoadSlot?: (slot: SaveSlot) => void | boolean | Promise<void | boolean>;
  onRefreshSlots?: () => void | Promise<void>;
  saveKey?: string;
  saveSlots?: SlotInfo[] | null;
  /** Defined only outside a PLAYER_BUILD; when omitted, the dev entry is hidden. */
  onDev?: () => void;
}

function savedTime(value: number | null): string {
  if (value === null || value <= 0) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function Title(props: TitleProps) {
  const [showLoadSlots, setShowLoadSlots] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [overwrite, setOverwrite] = useState<SaveSlot | null>(null);
  const [imported, setImported] = useState<SaveSlot | null>(null);
  const [loadingSlot, setLoadingSlot] = useState<SaveSlot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const latest = props.saveSlots?.filter(s => s.exists && s.savedAt != null && s.savedAt > 0 && Number.isFinite(s.savedAt))
    .sort((a, b) => b.savedAt! - a.savedAt!)[0]?.slot;
  const hasReadableSlot = props.onLoadSlot
    ? Boolean(props.saveSlots?.some((slot) => slot.exists))
    : Boolean(props.onContinue);

  const openLoadSlots = async (): Promise<void> => {
    if (!props.onLoadSlot) {
      props.onContinue?.();
      return;
    }
    setShowLoadSlots(true);
    setLoadError(null);
    try {
      await props.onRefreshSlots?.();
    } catch {
      setLoadError("未能刷新存档目录，请返回后重试。");
    }
  };

  const importSlot = async (slot: SaveSlot) => {
    if (!props.saveKey || !importFile || loadingSlot !== null) return;
    if (props.saveSlots?.some(info => info.slot === slot && info.exists) && overwrite !== slot) {
      setOverwrite(slot);
      return;
    }
    setLoadingSlot(slot);
    setLoadError(null);
    try {
      const data = JSON.parse((await importFile.text()).replace(/^\uFEFF/, ""));
      const raw = data?.state ?? data;
      if (!raw?.master?.state || !raw.time || !raw.charas || !Array.isArray(raw.eventLog)) throw new Error();
      const { migrateGameState } = await import("../../../../modernization/runtime/state/game-state-migration.js");
      const { buildInitialState } = await import("../../state/game-state-store.js");
      const migration = migrateGameState(raw, buildInitialState());
      if (!migration.valid) throw new Error();
      const { state } = migration;
      await importSaveDocument(props.saveKey, slot, {
        version: 2, savedAt: Date.now(), state, memoryBlocks: data.memoryBlocks,
        summary: { day: state.time.dayIndex + 1, name: state.master.callName || "主人公", place: state.master.location },
      });
      setImported(slot);
      setImportFile(null);
      try { await props.onRefreshSlots?.(); }
      catch { setLoadError("已写入，请重新打开读档列表。"); }
    } catch {
      setLoadError("导入失败，请选择完整的 GensoEra JSON 存档（含所需记忆附件），并检查剩余空间。");
    } finally {
      setOverwrite(null);
      setLoadingSlot(null);
    }
  };

  const loadSlot = async (slot: SaveSlot): Promise<void> => {
    if (!props.onLoadSlot || loadingSlot !== null) return;
    setLoadingSlot(slot);
    setLoadError(null);
    try {
      const loaded = await props.onLoadSlot(slot);
      if (loaded === false) {
        setLoadError(`槽位 ${slot} 读取失败。`);
        return;
      }
      props.onContinue?.();
    } catch (error) {
      setLoadError(`槽位 ${slot} 读取失败：${String(error)}`);
    } finally {
      setLoadingSlot(null);
    }
  };

  return (
    <section className="pre-screen pre-screen--title" data-testid="screen-title">
      <div className="title-landscape" aria-hidden="true">
        <AsciiBackdrop sceneId="title-moonlit-approach" />
      </div>
      <pre className="ascii-title" role="img" aria-label="eraTW" data-testid="title-ascii">{String.raw`
 ______                 _______ __          __
|  ____|               |__   __|\ \        / /
| |__   _ __ __ _         | |    \ \  /\  / /
|  __| | '__/ _' |        | |     \ \/  \/ /
| |____| | | (_| |        | |      \  /\  /
|______|_|  \__,_|        |_|       \/  \/

`}<span>- - - <span className="spring-title-name">幻 想 乡</span> - - -</span></pre>
      <div className="title-actions">
        {!showLoadSlots && <div className="pre-screen__menu pre-screen__menu--title">
          <button type="button" data-testid="title-start" onClick={props.onStart}>[ 开始游戏 ]</button>
          <button type="button" data-testid="title-continue" onClick={() => void openLoadSlots()}
            disabled={!props.onContinue || (!hasReadableSlot && !props.saveKey)}>[ 读取存档 ]</button>
        </div>}
        {showLoadSlots && props.onLoadSlot && (
          <div className="pre-screen__load-panel" data-testid="title-load-panel">
            <div className="save-index__head">
              <strong>{importFile ? "◆ 选择导入位置" : "◆ 读取存档"}</strong>
              {props.saveKey && !importFile && <label className="title-import">
                [导入存档]
                <input type="file" aria-label="导入存档" accept=".json,application/json" disabled={loadingSlot !== null}
                  onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) { setImportFile(file); setImported(null); setLoadError(null); }
                  }} />
              </label>}
              <button type="button" disabled={loadingSlot !== null} onClick={() => {
                if (importFile) { setImportFile(null); setOverwrite(null); setLoadError(null); }
                else { setShowLoadSlots(false); setImported(null); }
              }}>{importFile ? "[取消]" : "[返回]"}</button>
            </div>
            <div className="save-index" aria-busy={loadingSlot !== null}>
              {([1, 2, 3] as const).map((slot) => {
                const info = props.saveSlots?.find((candidate) => candidate.slot === slot);
                const summary = info?.summary;
                return (
                  <button
                    type="button"
                    key={slot}
                    className="save-index__line"
                    data-latest={latest === slot || undefined}
                    data-testid={`title-load-slot-${slot}`}
                    disabled={(!info?.exists && !importFile) || loadingSlot !== null}
                    onClick={() => void (importFile ? importSlot(slot) : loadSlot(slot))}
                  >
                    <span className="save-index__slot">档{["一", "二", "三"][slot - 1]}</span>
                    <span className="save-index__record">
                      {info?.exists ? <>
                        <span>{summary ? `第${summary.day}日 · ${summary.place} · ${summary.name}` : "有存档"}</span>
                        <small>{savedTime(info.savedAt) || "时间未记录"} {latest === slot && <b>最近存档</b>}</small>
                      </> : "空位"}
                    </span>
                    <span className="save-index__read">{loadingSlot === slot ? "处理中…" : importFile ? overwrite === slot ? "[确认覆盖]" : "[导入]" : info?.exists ? "[读取]" : "···"}</span>
                  </button>
                );
              })}
            </div>
            {overwrite && <p role="alert">再次点击将覆盖档位 {overwrite}，此操作无法撤销。</p>}
            {imported && <p role="status">档位 {imported} 已导入，点击该档位读取。</p>}
            {loadError && <p className="pre-screen__load-error" role="alert">{loadError}</p>}
          </div>
        )}
        {props.onDev && !showLoadSlots && (
          <button
            type="button"
            className="pre-screen__dev"
            data-testid="title-dev"
            onClick={props.onDev}
          >
            开发者工具
          </button>
        )}
      </div>
    </section>
  );
}
