import { useMemo, useRef, useState } from "react";
import { liveAvailableCommands } from "../../../modernization/runtime/index.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { discoverLivePlayOffer } from "../../../modernization/runtime/play/live-play.js";
import { liveCommandCatalog } from "../../../modernization/runtime/play/live-command.js";
import { exportPlayRecipe } from "../../../modernization/runtime/play/recipe-library.js";
import { playGoalText, portablePlayGoal } from "../../../modernization/runtime/play/presentation.js";
import { useAiStore } from "../ai/store.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { AsciiSpinner } from "./ascii/AsciiEffects.js";
import { useLocalPlayProposal } from "./use-local-play-proposal.js";

/** A section of the existing story journal, also available with AI disabled. */
export default function PlayRecipeJournal({ state, onStartPlay }: { state: GameState; onStartPlay?: () => void }) {
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(false);
  const settings = useAiStore(s => s.settings);
  const canStart = expanded && !!onStartPlay && !state.lifePlay?.episode && !state.walkSession;
  const offer = useMemo(() => {
    if (!canStart) return;
    // A preview must not switch on activities in a new save or consume a day.
    const preview = { ...state, lifePlay: { considered: [], ...state.lifePlay, enabled: true } };
    return discoverLivePlayOffer(preview, (candidate, commandNo, target) =>
      liveAvailableCommands(candidate, target).some(c => c.commandNo === commandNo && c.usable && !c.hidden && !c.deferred));
  }, [canStart, state]);
  const generated = useLocalPlayProposal(state, offer, settings);
  const proposal = generated.current?.phase === "ready" ? generated.current : undefined;
  const companionId = offer?.binding.commands.talk?.target;
  const companion = companionId ? state.charas[companionId]?.callName ?? state.charas[companionId]?.name : undefined;
  const start = (source: "basic" | "saved" | "generated") => {
    const game = useGameStateStore.getState();
    if (!onStartPlay || !offer || game.state !== state || (source === "generated" && !proposal)
      || (source === "saved" && !offer.savedMethod)) return;
    game.setLifePlayAction(true);
    const accepted = source === "generated" ? game.acceptGeneratedLifePlayAction(proposal!.proposal)
      : game.decideLifePlayAction(offer.binding.cause, true, source === "saved" ? offer.savedMethod!.id : undefined);
    if (accepted) onStartPlay();
    else setMessage("这里已经用不了这套做法了。");
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const entries = [...(state.lifePlay?.library?.entries ?? [])].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.lastUsedDay - a.lastUsedDay || b.id - a.id);
  const toggleFavorite = useGameStateStore(s => s.toggleLifePlayRecipeFavoriteAction);
  const importRecipe = useGameStateStore(s => s.importLifePlayRecipeAction);
  const download = (id: number) => {
    const recipe = exportPlayRecipe(state, id);
    if (!recipe) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(recipe, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `eratw-play-method-${id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("做法已导出，可以在其他存档里使用。");
  };
  const readRecipe = async (file: File) => {
    const current = useGameStateStore.getState().state;
    if (file.size > 64 * 1024) { setMessage("文件过大，请选择单个做法的 JSON 文件。"); return; }
    try {
      const value: unknown = JSON.parse(await file.text());
      if (useGameStateStore.getState().state !== current) {
        setMessage("当前存档已经变化，请重新选择文件。");
        return;
      }
      setMessage(importRecipe(value) ? "已记下做法。遇到合适的情境时可以再试。" : "无法导入，请检查做法格式或收藏空间。");
    } catch {
      setMessage("无法读取这份做法，请检查 JSON 文件。");
    }
  };
  return <details className="story-journal play-recipes" data-testid="play-recipe-journal" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>生活中记下的做法{entries.length > 0 ? ` · ${entries.length}` : ""}</summary>
    {offer && <div className="play-recipe-entry" data-testid="life-play-offer">
      <small className="story-journal__meta">{offer.binding.location.split(":").at(-1)}{companion ? ` · ${companion}` : ""}</small>
      {offer.savedMethod && <div className="memo-next">
        <button type="button" onClick={() => start("saved")}>沿用做法</button>{offer.savedMethod.goal}
      </div>}
      {!offer.savedMethod?.sameMethod && <div className="memo-next">
        <button type="button" onClick={() => start("basic")}>开始</button>{playGoalText(offer.rule, liveCommandCatalog(offer.binding))}
      </div>}
      {proposal && <div className="memo-next" role="status">
        <button type="button" onClick={() => start("generated")}>采用新做法</button>{proposal.goal}
      </div>}
      {generated.current?.phase === "empty" && <p role="status">眼下没有其他可行的做法。</p>}
      {generated.enabled && <div className="memo-next">
        <button type="button" disabled={generated.current?.phase === "loading"} onClick={generated.request}>
          {generated.current?.phase === "loading" ? <AsciiSpinner label="构思中" /> : "另拟做法"}
        </button>
      </div>}
    </div>}
    {entries.length === 0 && <p>完成小事务后，合适的做法会留在这里。</p>}
    {entries.map(entry => <article className="play-recipe-entry" key={entry.id}>
      <p>{entry.favorite && <span aria-hidden="true">★</span>}{portablePlayGoal(entry.recipe)}</p>
      <small className="story-journal__meta">{entry.completions ? `实际完成过 ${entry.completions} 次` : "已导入 · 等待合适的情境"}</small>
      <div className="memo-next">
        <button type="button" aria-pressed={entry.favorite} onClick={() => toggleFavorite(entry.id)}>{entry.favorite ? "取消收藏" : "收藏"}</button>
        <button type="button" onClick={() => download(entry.id)}>导出做法</button>
      </div>
    </article>)}
    <button type="button" onClick={() => fileInput.current?.click()}>导入做法</button>
    <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label="选择做法文件" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void readRecipe(file);
    }} />
    {message && <p role="status">{message}</p>}
  </details>;
}
