import { useEffect, type ReactNode, useRef, useState } from "react";
import { MAX_TABLE_TURNS, MAX_TABLE_SCENE, TABLE_DICE, TABLE_EVENTS, tableCheck, type TableTurn } from "../../../modernization/runtime/story/table-turn.js";
import { canHost, hostTableTurn, type HostLine, type TableRequest, type TableSeat } from "../ai/table-host.js";
import { useAiStore } from "../ai/store.js";
import { AsciiSpinner } from "./ascii/AsciiEffects.js";
import "./story-table.css";

type Variant = { turn: TableTurn; lines: HostLine[]; mystery?: string };
export type TableRow = HostLine & { label?: "你" | "旁白" | "检定" | "场外" | "主持" };
export interface TableView {
  rows: TableRow[];
  composer?: ReactNode;
  pending?: ReactNode;
  start: (draft: string) => void;
  draft: string;
}
type Tool = "more" | "ask" | "event" | "die" | "leave";
const eventHints: Record<typeof TABLE_EVENTS[number], string> = {
  交锋: "有人会抢先出手，留意破绽。",
  新去处: "在熟悉的地方找一条新路。",
  人情: "有人想求你帮个难开口的忙。",
  心动: "让一件寻常小事多一点私心。",
  悬疑: "从一处矛盾查起，真相由你追问。",
  怪事: "让一件反常的事变得可以利用。",
  意外之财: "有人开出了好价钱，也有条件。",
};

/** The owner keys this component to one beat or journal opening. Previous
 * versions remain local until the player follows one or signs off on it. */
export default function StoryTable({ seat, direct, onExit, restoreDraft, children, streamRef }: {
  seat: TableSeat; direct?: boolean; onExit: () => void;
  restoreDraft?: (draft: string) => void;
  children: (view: TableView) => ReactNode;
  streamRef: React.RefObject<HTMLDivElement | null>;
}) {
  const settings = useAiStore(s => s.settings);
  const [active, setActive] = useState(!!direct);
  const [original, setOriginal] = useState("");
  const [previous, setPrevious] = useState<Variant[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [selected, setSelected] = useState(0);
  const [action, setAction] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [tool, setTool] = useState<Tool>();
  const [event, setEvent] = useState<TableTurn["event"]>();
  const [die, setDie] = useState<TableTurn["die"]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"ask" | "play" | "continue" | "commit">();
  const [stream, setStream] = useState<HostLine[]>([]);
  const [pending, setPending] = useState<TableTurn & { ordinal: number }>();
  const editor = useRef<HTMLInputElement>(null);
  const guard = useRef<AbortController | null>(null);
  const here = variants[selected];
  const shown = here?.turn;
  const asking = tool === "ask";
  const full = !!shown && previous.length + 1 >= MAX_TABLE_TURNS;
  const text = asking ? question : action;
  const available = canHost(seat.state, settings, seat.inConversation);
  const opening = seat.purpose === "opening";
  const dirty = !!(shown || action.trim() || question.trim());
  const start = (draft: string) => {
    setOriginal(draft);
    setAction(draft.slice(0, 200));
    setActive(true);
  };
  const onBack = (committed = false) => {
    if (direct) { onExit(); return; }
    if (committed) setOriginal("");
    else restoreDraft?.(original);
    setActive(false);
    setPrevious([]); setVariants([]); setSelected(0);
    setTool(undefined); setEvent(undefined); setDie(undefined);
    setAnswer(""); setQuestion(""); setError("");
  };
  const cancel = () => {
    guard.current?.abort();
    guard.current = null;
    setPending(undefined);
    setBusy(undefined);
    setStream([]);
  };
  useEffect(() => () => { guard.current?.abort(); guard.current = null; }, []);
  useEffect(() => {
    if (!available) cancel();
  }, [available]);
  useEffect(() => {
    if (active && !busy && (!tool || asking)) editor.current?.focus({ preventScroll: true });
  }, [active, busy, tool, asking]);
  useEffect(() => {
    // An explicit tool change starts from the end of the scene. In
    // particular, opening and closing a picker must not look like reading
    // history to the scene's scroll owner when the keyboard then appears.
    const viewport = streamRef.current?.closest(".scene-dialogue__transcript");
    if (active && viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [active, tool, streamRef]);
  useEffect(() => {
    const el = streamRef.current;
    if (el && active && !el.closest(".scene-dialogue")) el.scrollTop = el.scrollHeight;
  }, [active, stream, shown, answer, pending, error, streamRef, tool]);
  useEffect(() => {
    const el = streamRef.current;
    if (!active || !el || el.closest(".scene-dialogue") || typeof ResizeObserver === "undefined") return;
    // A mobile keyboard can shrink the transcript without appending a line.
    // Follow its end only if the reader wasn't looking back through history.
    let pinned = true;
    const track = () => { pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 8; };
    const resize = new ResizeObserver(() => { if (pinned) el.scrollTop = el.scrollHeight; });
    resize.observe(el);
    el.addEventListener("scroll", track);
    return () => { resize.disconnect(); el.removeEventListener("scroll", track); };
  }, [active, streamRef]);
  const edit = (value: string) => {
    if (asking) { setQuestion(value); setAnswer(""); }
    else setAction(value);
    setError("");
  };
  const pick = (next?: Tool) => {
    setError("");
    setTool(tool === next ? undefined : next);
  };
  async function run(mode: "send" | "again" | "continue" | "commit") {
    if (!available || busy || guard.current) return;
    const ask = mode === "send" && asking;
    const fresh = mode === "send" && !ask;
    if (mode === "send" && (!text.trim() || (!ask && full))) return;
    if ((mode !== "send" && !shown) || (mode === "again" && variants.length >= 5)) return;
    const controller = new AbortController();
    guard.current = controller;
    setError("");
    setStream([]);
    const retained = here && (fresh || ask || mode === "commit") ? [...previous, here] : previous;
    const past = retained.map(v => v.turn);
    try {
      if (mode === "commit") {
        setBusy("commit");
        const chosen = seat.inConversation || !opening ? retained.map(v => ({ ...v.turn, lines: v.lines })) : past;
        if (!await seat.commit(chosen)) throw Error();
        if (seat.inConversation && guard.current === controller) onBack(true);
        return;
      }
      const move = mode === "send" ? { action: text.trim(), ...(!ask && event ? { event } : {}),
        ...(!ask && die ? { die } : {}) } : { action: shown!.action, event: shown!.event, die: shown!.die };
      const request: TableRequest = { mode: ask ? "ask" : mode === "continue" ? "continue" : "play",
        previous: past, move, ...(mode === "again" ? { variation: variants.length } : {}),
        ...(mode === "continue" ? { scene: shown!.scene } : {}), mystery: here?.mystery };
      setBusy(request.mode);
      if (!ask) setPending({ ...move, scene: "", ordinal: past.length });
      const next = await hostTableTurn(seat, request, settings, controller.signal, line => {
        if (guard.current === controller) setStream(line);
      });
      if (controller.signal.aborted || guard.current !== controller) return;
      if (ask) { setAnswer(next.scene); return; }
      const variant: Variant = { turn: { ...move, scene: next.scene }, mystery: next.mystery,
        lines: mode === "continue" ? [...here!.lines, ...next.lines] : next.lines };
      if (fresh) {
        setPrevious(retained);
        setVariants([variant]);
        setSelected(0);
        setAction("");
        setDie(undefined);
        setEvent(undefined);
      } else if (mode === "again") {
        setVariants([...variants, variant]);
        setSelected(variants.length);
      } else setVariants(variants.map((v, i) => i === selected ? variant : v));
      setAnswer("");
      setQuestion("");
      setTool(undefined);
    } catch {
      if (guard.current === controller) setError(mode === "commit"
        ? "没能接入故事。留在本幕，可重试。" : "这次没能接上，原稿和检定还在。可以重试。");
    } finally {
      if (guard.current === controller) {
        guard.current = null;
        setBusy(undefined);
        setPending(undefined);
        setStream([]);
      }
    }
  }

  if (!active) return children({ rows: [], start, draft: original });
  const rows: TableRow[] = [];
  const history = [...previous.map(v => v.turn), ...(shown ? [shown] : [])];
  const preview = !busy && !asking && action.trim() && !full
    ? tableCheck(seat.state, seat.owner, history.length, { action: action.trim(), die }, history, seat.priorObservation) : undefined;
  const checkHint = preview?.label
    ? `${preview.label} · D20 · 7 起成功 · 情境 ${preview.receipt.situation}`
    : "冒险时自动检定";
  function append(turn: TableTurn, ordinal: number, lines: HostLine[]) {
    rows.push({ label: "你", text: turn.action });
    const check = tableCheck(seat.state, seat.owner, ordinal, turn, history, seat.priorObservation);
    if (check) rows.push({ label: "检定", text: check.text });
    for (const line of lines) rows.push(line.speakerId ? line : { label: "旁白", text: line.text });
  }
  previous.forEach(({ turn, lines }, i) => append(turn, i, lines));
  if (pending) {
    if (pending.ordinal > previous.length && here) append(here.turn, previous.length, here.lines);
    append(pending, pending.ordinal, busy === "continue" ? [...here!.lines, ...stream] : stream);
  } else if (here) append(here.turn, previous.length, here.lines);
  if (asking && (answer || busy === "ask")) {
    rows.push({ label: "场外", text: question.trim() });
    if (answer || stream.length) rows.push({ label: "主持", text: answer || stream.map(s => s.text).join(" ") });
  }
  const waiting = busy && !stream.length
    ? <AsciiSpinner label={busy === "commit" ? "接入故事" : busy === "ask" ? "查阅现场" : "等待主持"} /> : null;
  const expanded = tool === "more" || tool === "event";
  const back = () => dirty ? pick("leave") : onBack();
  const composer = <div className="story-table" role="group" aria-label="临场跑团" onKeyDown={e => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.nativeEvent.isComposing && !busy) tool ? pick() : back();
  }}>
    {error && <small role="alert">{error}</small>}
    {tool === "leave" ? <div className="story-table__line">
      <span>放弃未定稿的内容？</span>
      <button type="button" onClick={() => onBack()}>放弃</button>
      <button type="button" onClick={() => pick()}>留下</button>
    </div> : <>
    {!busy && tool === "more" && <div className="story-table__line story-table__tools">
      <button type="button" onClick={() => pick("ask")}>问主持</button>
      {!full && <button type="button" aria-label="插入事件" onClick={() => pick("event")}>事件</button>}
      {shown && <>
      {variants.length < 5 && <button type="button" onClick={() => void run("again")}>换稿</button>}
      {shown.scene.length < MAX_TABLE_SCENE - 60 && <button type="button" onClick={() => void run("continue")}>续写</button>}
      {variants.length > 1 && <>
        <button type="button" aria-label="上一稿" disabled={!selected} onClick={() => setSelected(selected - 1)}>‹</button>
        <span>{selected + 1}/{variants.length}</span>
        <button type="button" aria-label="下一稿" disabled={selected + 1 >= variants.length} onClick={() => setSelected(selected + 1)}>›</button>
      </>}
      </>}
    </div>}
    {!busy && tool === "event" && <div className="story-table__line story-table__tools">
      {TABLE_EVENTS.map(e => <button key={e} type="button" aria-pressed={e === event} title={eventHints[e]}
        onClick={() => { setEvent(e === event ? undefined : e); pick(); }}>{e}</button>)}
    </div>}
    {!busy && tool === "die" && <div className="story-table__line story-table__tools story-table__dice">
      <small>{checkHint}。优势取高，劣势取低。</small>
      {TABLE_DICE.map(d => <button key={d} type="button" aria-pressed={die === d}
        onClick={() => { setDie(d === die ? undefined : d); pick(); }}>{d}</button>)}
    </div>}
    <div className="story-table__line">
      {busy ? busy !== "commit" && <button type="button" onClick={cancel}>停止</button> : asking ? <>
        <button type="button" onClick={() => pick()}>回到现场</button>
        <small>角色听不见场外提问</small>
      </> : <>
        <button type="button" onClick={back}>‹ {opening ? direct ? "返回" : "对话" : "选项"}</button>
        <button type="button" aria-expanded={expanded} aria-label="更多操作"
          onClick={() => pick(expanded ? undefined : "more")}>{expanded ? "收起" : "更多"}</button>
        {event && !full && <button type="button" title={eventHints[event]} aria-label={"撤下事件" + event}
          onClick={() => setEvent(undefined)}>{event} ×</button>}
        {shown && <button className="story-table__accept" type="button" disabled={!available} onClick={() => void run("commit")}>
          {seat.inConversation ? "接着聊" : opening ? "用这幕开篇" : "接回故事"}</button>}
      </>}
    </div>
    {(!full || asking) && <div className="story-replies__write">
      <input ref={editor} value={text} maxLength={200} autoComplete="off" disabled={!!busy || !available}
        placeholder={asking ? "想确认什么？" : "你打算怎么做？"}
        aria-label={asking ? "场外提问" : "跑团行动"}
        onChange={e => edit(e.target.value)} onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
            e.preventDefault(); void run("send");
          }
        }} />
      {!asking && <button type="button" disabled={!!busy} aria-expanded={tool === "die"} aria-label={die ? "取消手动检定" : "选择检定"}
        title={die ? "改回自动检定" : checkHint + "。可指定这次怎么掷骰。"}
        onClick={() => die ? setDie(undefined) : pick("die")}>{die ? (die === "普通" ? "D20" : die) + " ×"
          : preview?.label ?? "骰"}</button>}
      <button type="button" disabled={!!busy || !available || !text.trim()} onClick={() => void run("send")}>{asking ? "提问" : "行动"}</button>
    </div>}
    {full && !asking && <small>本幕已满。选定一稿，交给故事接下去。</small>}
    </>}
  </div>;
  return children({ rows, start, draft: original, composer, pending: waiting });
}
