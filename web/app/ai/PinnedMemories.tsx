import { useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { playerDialogueActors, playerDialogues, setPlayerDialoguePin } from "./memory-archive.js";
import { MAX_PINNED_DIALOGUES } from "./memory-pins.js";

type Props = { state: GameState; actor: number; onQuote?: (quote: string) => void; capacity?: number };

function DialogueList({ state, actor, onQuote, capacity = 1000 }: Props) {
  const [cue, setCue] = useState("");
  const [message, setMessage] = useState("");
  const [, refresh] = useState(0);
  const [selected, setSelected] = useState<string>();
  const { entries, pinned } = playerDialogues(state, actor, cue);
  const index = Math.max(0, entries.findIndex(entry => entry.id === selected));
  const name = state.charas[actor]?.callName ?? state.charas[actor]?.name ?? "对方";
  const visible = onQuote ? entries.slice(index, index + 1) : entries;
  const full = pinned >= MAX_PINNED_DIALOGUES;
  const toggle = (id: string, next: boolean) => {
    if (!setPlayerDialoguePin(state, actor, id, next)) {
      setMessage("本机没能保存这次选择。");
      return;
    }
    setSelected(id);
    setMessage(next ? "聊到这个话题时，优先回想这段话。" : "已取消置顶。");
    refresh(version => version + 1);
  };
  return <>
    <div className="dialogue-recall__actions">
      <label>查找原话　<input type="search" size={12} value={cue} maxLength={80} placeholder="至少两个字"
        onChange={event => { setSelected(undefined); setCue(event.currentTarget.value); setMessage(""); }} /></label>
      {onQuote && entries.length > 1 && <>
        <button type="button" aria-label="上一段旧话" disabled={!index} onClick={() => setSelected(entries[index - 1]?.id)}>‹</button>
        <small>{index + 1}/{entries.length}</small>
        <button type="button" aria-label="下一段旧话" disabled={index === entries.length - 1} onClick={() => setSelected(entries[index + 1]?.id)}>›</button>
      </>}
    </div>
    {(!onQuote || full) && <p className="story-journal__meta">已置顶 {pinned} / {MAX_PINNED_DIALOGUES} · 只在本机保存选择。{full && "先取消一条才能再置顶。"}</p>}
    {message && <small role="status">{message}</small>}
    {!entries.length && <p>没找到这段对话。</p>}
    {visible.map(entry => {
      const lines = entry.text.split("\n");
      const reply = lines.find(line => line.startsWith("角色：")) ?? lines[0]!;
      const quote = "上次" + (reply.startsWith("玩家：") ? "我" : "你") + "说「"
        + reply.replace(/^(?:玩家|角色)：/u, "").slice(0, 100) + "」，";
      return <article className="dialogue-recall__entry" key={entry.id}>
      <div className="dialogue-recall__actions">
        <small>第 {entry.day + 1} 日 · 旧话</small>
        {onQuote && <button type="button" disabled={quote.length > capacity} title="引用到输入框，确认后再发送"
          onClick={() => onQuote(quote)}>接着聊</button>}
        <button type="button" aria-pressed={entry.pinned} disabled={full && !entry.pinned}
          onClick={() => toggle(entry.id, !entry.pinned)}>{entry.pinned ? "取消置顶" : "置顶"}</button>
      </div>
      {lines.map((line, i) => <p className="interaction-box__line" key={i}>
        <span className="interaction-box__line-name">{line.startsWith("玩家：") ? "你" : name}</span>
        <span>{line.replace(/^(?:玩家|角色)：/u, "")}</span>
      </p>)}
      {onQuote && quote.length > capacity && <small>输入框余量不足，先缩短草稿。</small>}
    </article>})}
  </>;
}

function SharedDialogues({ state }: { state: GameState }) {
  const [selected, setSelected] = useState<number>();
  const actors = playerDialogueActors(state);
  const actor = selected && actors.includes(selected) ? selected : actors[0];
  if (!actor) return <p>还没有可置顶的对话。</p>;
  return <>
    <p>聊到相关话题时，优先想起一段置顶的对话。</p>
    <div className="l3-status__actions">
      <label>交谈对象　<select value={actor} onChange={event => setSelected(Number(event.currentTarget.value))}>
        {actors.map(id => <option key={id} value={id}>{state.charas[id]!.callName ?? "同行者"}</option>)}
      </select></label>
    </div>
    <DialogueList key={state.agentRuntime?.memoryArchive?.heads[actor]} state={state} actor={actor} />
  </>;
}

/** Only the expanded journal asks for names or transcripts. */
export default function PinnedMemories({ state, actor, onQuote, capacity }: Partial<Props> & Pick<Props, "state">) {
  const [open, setOpen] = useState(false);
  if (!state.agentRuntime?.settings.masterEnabled) return null;
  if (actor && onQuote) return <section className="dialogue-recall" aria-label="你们的旧话" onClick={e => e.stopPropagation()}>
    <DialogueList state={state} actor={actor} onQuote={onQuote} capacity={capacity} />
  </section>;
  return <details className="story-journal play-recipes" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>对话回顾</summary>
    {open && <SharedDialogues state={state} />}
  </details>;
}
