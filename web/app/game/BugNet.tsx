import { useEffect, useRef, useState, type Ref } from "react";
import { BUG_BAIT_CATALOG, NET_SPOTS, netWindow, bugDefFor, type NetCast, type NpcNetReplay } from "../../../modernization/runtime/state/bug-catching.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { itemCount } from "../../../modernization/runtime/state/items.js";
import "./ascii/garden.css";

const spots = ["  ✧  ╲│╱  ✧  ", "  ⠿⣿╱╲⣿⠿  ", "  ⠤⋰⠶⠤⋱⠤  "];
const groups = ["缓", "快", "中"];

function NetSpots({ spot, rustle, onChoose }: {
  spot: NetCast["spot"]; rustle: number; onChoose?: (spot: NetCast["spot"]) => void;
}) {
  return <div className="bug-net__spots">
    {NET_SPOTS.map((name, i) => <button key={name} type="button" aria-pressed={spot === i}
      disabled={!onChoose} onClick={() => onChoose?.(i as NetCast["spot"])}>
      <b className={i === rustle ? "net-rustle" : undefined}>{i === rustle ? "✧ 沙沙 ✧" : spots[i]}</b>{name} · {groups[i]}
    </button>)}
  </div>;
}

function NetTrack({ cast, pointer, stopped }: { cast: NetCast; pointer?: Ref<HTMLElement>; stopped?: boolean }) {
  const { cursor, center, radius } = netWindow(cast);
  return <div className="bug-net__line" aria-hidden="true">
    <span style={{ left: `${center - radius}%`, width: `${radius * 2}%` }}>» ＊ «</span>
    <i ref={pointer} style={{ left: `${cursor}%` }}>
      <svg viewBox="0 0 32 22" width="32" height="22" fill="currentColor" data-flying={!stopped}>
        <path d="M16 9Q15 4 11 2M16 9Q17 4 21 2" stroke="currentColor" fill="none" />
        <g>{[1, -1].map(side => <path key={side} transform={`translate(16 0) scale(${side} 1)`}
          d={["M2 12Q8 1 15 4Q16 10 9 13Q14 20 7 20L2 15Z",
            "M2 11L13 3L15 8L3 14L11 17L10 20L2 16Z",
            "M2 11Q16 2 15 9L3 13Q15 13 14 18L2 15Z"][cast.spot]} />)}</g>
        <circle cx="16" cy="8" r="2" /><ellipse cx="16" cy="15" rx="1.5" ry="6" />
      </svg>┃
      {stopped && <em className="bug-net__swing">◯╱</em>}
    </i>
  </div>;
}

/** The audience can skip presentation, never change timing or settle again. */
export function BugNetReplay({ replay, reducedMotion, onFinish }: {
  replay: NpcNetReplay; reducedMotion: boolean; onFinish: () => void;
}) {
  const { name, cast, catch: caught } = replay;
  const [stage, setStage] = useState<"approach" | "aim" | "result">(reducedMotion ? "result" : "approach");
  const [elapsedMs, setElapsed] = useState(0);
  const finish = useRef(onFinish);
  useEffect(() => { finish.current = onFinish; }, [onFinish]);
  useEffect(() => {
    if (stage === "result") {
      const timer = window.setTimeout(() => finish.current(), 1900);
      return () => window.clearTimeout(timer);
    }
    if (reducedMotion) { setStage("result"); return; }
    if (stage === "approach") {
      const timer = window.setTimeout(() => setStage("aim"), 650);
      return () => window.clearTimeout(timer);
    }
    const start = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick() {
      const elapsed = Math.floor(performance.now() - start);
      if (elapsed >= cast.elapsedMs) { setStage("result"); return; }
      setElapsed(elapsed);
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [stage, cast.elapsedMs, reducedMotion]);
  const done = stage === "result";
  const result = caught
    ? "捕获成功 · " + bugDefFor(caught.bugNum)!.name + (caught.kept ? " · 等级 " + caught.rank + " · 已收入自己的虫笼" : " · 虫笼已满，放生了")
    : netWindow(cast).hit ? "捕获失败 · 对准了虫影，虫子却逃走了" : "捕获失败 · 挥空了";
  return <section className="bug-net bug-net--replay" aria-label={name + "正在捕虫"} data-stage={stage} data-reduced={reducedMotion}>
    <strong>{name} · {NET_SPOTS[cast.spot]} · {stage === "approach" ? "靠近虫影" : done ? "挥网！" : "瞄准中"}</strong>
    {stage === "approach" ? <NetSpots spot={cast.spot} rustle={cast.spot} />
      : <NetTrack cast={done ? cast : { ...cast, elapsedMs }} stopped={done} />}
    <div role="status" data-caught={done ? !!caught : undefined}>{done ? result : "正在旁观 · 由角色自己挥网"}</div>
    <div><button type="button" onClick={() => done ? finish.current() : setStage("result")}>{done ? "继续" : "跳到结果"}</button></div>
  </section>;
}

export function BugNet({ state, onCast, onBack }: {
  state: GameState;
  onCast: (cast: NetCast) => void;
  onBack: () => void;
}) {
  const [spot, select] = useState<NetCast["spot"]>(0);
  const [baitItemId, bait] = useState<number>();
  const [aiming, aim] = useState(false);
  const [rustle, setRustle] = useState(0);
  useEffect(() => {
    if (aiming) return;
    const timer = window.setInterval(() => setRustle(previous => (previous + 1) % 3), 2000);
    return () => window.clearInterval(timer);
  }, [aiming]);
  const pointer = useRef<HTMLElement>(null);
  const elapsed = useRef(0);
  const baits = BUG_BAIT_CATALOG.filter(b => itemCount(state, b.itemId) > 0);
  useEffect(() => {
    if (!aiming) return;
    const start = performance.now();
    let frame = 0;
    function tick() {
      elapsed.current = Math.floor(performance.now() - start);
      const { cursor } = netWindow({ spot, elapsedMs: elapsed.current });
      if (pointer.current) pointer.current.style.left = `${cursor}%`;
      frame = requestAnimationFrame(tick);
    }
    tick();
    return () => cancelAnimationFrame(frame);
  }, [spot, aiming]);
  return <section className="bug-net" aria-label="主动捕虫">
    {aiming ? <>
      <small>{NET_SPOTS[spot]} · 白针进入绿色区时挥网</small>
      <NetTrack pointer={pointer} cast={{ spot, elapsedMs: 0, baitItemId }} />
    </> : <>
      <small>选择虫迹 · 点金色响动可直接靠近</small>
      <NetSpots spot={spot} rustle={rustle} onChoose={i => {
        select(i);
        if (i === rustle) aim(true);
      }} />
      {baits.length > 0 && <select aria-label="捕虫诱饵" value={baitItemId ?? ""}
        onChange={e => bait(e.target.value ? Number(e.target.value) : undefined)}>
        <option value="">不用诱饵</option>
        {baits.map(b => <option key={b.itemId} value={b.itemId}>{b.name} ×{itemCount(state, b.itemId)} · 判定区加宽</option>)}
      </select>}
    </>}
    <small>挥网消耗 40 分钟{baitItemId !== undefined ? " · 诱饵 ×1" : ""}</small>
    <div>
      <button type="button" onClick={() => aiming
        ? onCast({ spot, elapsedMs: elapsed.current, ...(baitItemId !== undefined ? { baitItemId } : {}) })
        : aim(true)}>{aiming ? "挥网" : "靠近虫影"}</button>
      <button type="button" onClick={aiming ? () => aim(false) : onBack}>返回</button>
    </div>
  </section>;
}
