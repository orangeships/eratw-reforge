import { MeterTrack, useReducedMotion } from "./ascii/AsciiEffects.js";
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { useSceneStore } from "../state/scene-store.js";
import { useGameStateStore } from "../state/game-state-store.js";
import charas from "./charas.bundle.json";
import { clampDragVector, dragToDirectionalInput } from "./touch-gesture.js";
import {
  EMPTY_BATTLE_INPUT,
  danmakuBossMeterVisible,
  danmakuPhaseCount,
  danmakuPhaseLabel,
  danmakuTrainingFrames,
  danmakuTwinOffset,
  stepDanmakuBattle,
  type BattleInput,
  type DanmakuBattleState,
  type GameState,
} from "../../../modernization/runtime/state/index.js";
import type { SpriteCropSource } from "./SpriteCrop.js";
import { replayDanmakuBattle } from "../../../modernization/runtime/state/danmaku.js";
import { danmakuAssist, danmakuShotDamage } from "../../../modernization/runtime/state/danmaku-loadout.js";
import { danmakuSpeechEnabled } from "../../../modernization/runtime/kojo/danmaku-after.js";
import { classicPortraitForDisplay } from "./portrait-display.js";
import { activeLocalPortrait, useLocalPortraits } from "./local-portraits.js";
import { drawBattle as draw, drawDanmakuBackdrop, spellTheme } from "./ascii/danmaku-renderer.js";
import "./ascii/danmaku.css";

const WIDTH = 480;
const HEIGHT = 640;
const INTRO_MS = 960;
const EXIT_MS = 300;
const CHARAS = charas as unknown as Record<string, { name?: string; CSTR?: Record<string, string> }>;

function BattlePortrait({ source, name, className }: { source: SpriteCropSource; name: string; className: string }) {
  const clipId = useId();
  const [x, y, width, height] = source.rect;
  // SVG's viewBox crops the manifest rectangle and scales with the viewport,
  // including at 4K. No fixed-size rasterisation of the character art.
  return <svg className={className} viewBox={source.rect.join(" ")} role="img" aria-label={name}>
    <defs><clipPath id={clipId}><rect x={x} y={y} width={width} height={height} /></clipPath></defs>
    <image href={source.src} x="0" y="0" clipPath={`url(#${clipId})`} />
  </svg>;
}

function mergeBattleInput(keyboard: BattleInput, touch: BattleInput): BattleInput {
  return {
    up: keyboard.up || touch.up,
    down: keyboard.down || touch.down,
    left: keyboard.left || touch.left,
    right: keyboard.right || touch.right,
    focus: keyboard.focus || touch.focus,
  };
}

function battleIdentity(target: number, fallbackName: string): { fullName: string; title: string } {
  if (!target) return { fullName: fallbackName, title: "" };
  const meta = CHARAS[String(target)];
  const fullName = (meta?.name || fallbackName).replace(/\s+/g, "");
  const profile = meta?.CSTR?.["10"] ?? "";
  const title = profile.match(/～[^～]+～/)?.[0] ?? "";
  return { fullName, title };
}

function Meter({ label, value, max, className, concealed = false }: { label: string; value: number; max: number; className: string; concealed?: boolean }) {
  return (
    <div className={`danmaku-meter ${className}`}>
      <span>{label}</span>
      <span className="danmaku-meter__glyphs" aria-hidden="true">
        {concealed ? "[????????????]" : <MeterTrack fill01={value / Math.max(1, max)} cells={16} />}
      </span>
      <b>{concealed ? "??? / ???" : `${Math.ceil(value)} / ${Math.ceil(max)}`}</b>
    </div>
  );
}

function battleKojo(
  session: NonNullable<GameState["danmakuBattle"]>,
  battle: DanmakuBattleState,
): { speaker: string; text: string } | null {
  // Older training saves may already contain lines prepared at entry.
  if (session.config.mode === "training") {
    const lines = session.kojoLines ?? [];
    if (session.config.target <= 0 || lines.length === 0) return null;
    const index = Math.floor(battle.frame / 180) % lines.length;
    return { speaker: session.config.targetName, text: lines[index]!.text };
  }
  if (session.config.target !== 120) return null;
  const sourceLines: Record<DanmakuBattleState["phase"], string> = {
    1: "「符卡对决！我来当你的对手！」",
    2: "「犬符『野犬的散步』！」",
    3: "「这、这点程度不算什么！下一招绝对解决你！」",
    4: "「陀螺『Curl Up and Die』！」",
  };
  return { speaker: "阿吽", text: sourceLines[battle.phase] };
}

export default function DanmakuBattleScreen({ state }: { state: GameState }) {
  const session = state.danmakuBattle!;
  const backgroundRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bossRef = useRef<HTMLDivElement>(null);
  const bossTwinRef = useRef<HTMLDivElement>(null);
  const keyboardInputRef = useRef<BattleInput>({ ...EMPTY_BATTLE_INPUT });
  const touchInputRef = useRef<BattleInput>({ ...EMPTY_BATTLE_INPUT });
  const touchDragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const touchControlRef = useRef<HTMLDivElement>(null);
  const touchKnobRef = useRef<HTMLSpanElement>(null);
  const configRef = useRef(session.config);
  const bufferedRef = useRef<BattleInput[]>([]);
  // `useRef(replay(state))` evaluated the full deterministic replay before
  // every React render. Late phases therefore replayed the whole battle about
  // ten times per second. Initialise exactly once per mounted session.
  const battleRef = useRef<DanmakuBattleState | null>(null);
  if (battleRef.current === null) battleRef.current = replayDanmakuBattle(session);
  const lastHudFrameRef = useRef(battleRef.current.frame);
  const [battle, setBattle] = useState<DanmakuBattleState>(() => battleRef.current!);
  const reduced = useReducedMotion();
  const burstQueued = useRef(false);
  const [precise, setPrecise] = useState(false);
  const [intro, setIntro] = useState(!reduced && battle.frame === 0);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState<DanmakuBattleState["status"] | null>(battle.status === "active" ? null : battle.status);
  const [hitFlash, setHitFlash] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const exitTimer = useRef<number | null>(null);
  const previousHits = useRef(battle.hits);
  const appendInputs = useGameStateStore((s) => s.appendDanmakuInputsAction);
  const finishBattle = useGameStateStore((s) => s.finishDanmakuBattleAction);
  const setScreen = useSceneStore((s) => s.setScreen);
  const beginBattleReturn = useSceneStore((s) => s.beginBattleReturn);
  const identity = battleIdentity(session.config.target, session.config.targetName);
  const kojo = danmakuSpeechEnabled(state, session.config.target) ? battleKojo(session, battle) : null;
  const phaseCount = danmakuPhaseCount(session.config);
  const bossMeterVisible = danmakuBossMeterVisible(battle, session.config);
  const training = session.config.mode === "training";
  const basic = session.config.pattern === "training";
  const phaseLabel = basic ? "基础弹幕 · 混合练习"
    : `${training ? "特训" : "符卡"} ${battle.phase} / ${phaseCount} · ${danmakuPhaseLabel(battle, session.config)}`;
  const remaining = training ? Math.max(0, (danmakuTrainingFrames(session.config) - battle.frame) / 60) : 0;
  const theme = spellTheme(session.config.pattern);
  const { images } = useLocalPortraits();
  const portrait = session.config.target > 0 && (activeLocalPortrait(images, state, session.config.target)
    ?? classicPortraitForDisplay(state, session.config.target));
  const enemyArt = (className: string, name = identity.fullName) => portrait
    ? <BattlePortrait source={portrait} name={name} className={className} />
    : <span className="era-duel__enemy-fallback" aria-label={name}>{session.config.target > 0 ? "[ 相手 ]" : "[ + ]"}</span>;

  useEffect(() => {
    if (!intro) return;
    if (reduced) { setIntro(false); return; }
    const timer = window.setTimeout(() => setIntro(false), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, [intro, reduced]);
  useEffect(() => () => {
    if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
  }, []);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (finished || leaving) return;
      if (event.key.toLowerCase() === "x" && !event.repeat && !paused && !intro && battleRef.current?.spirit === 100) burstQueued.current = true;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Shift", "w", "a", "s", "d", "W", "A", "S", "D", "Escape"].includes(event.key)) event.preventDefault();
      if (event.key === "Escape") { if (!event.repeat) setPaused((value) => !value); return; }
      if (event.key === "ArrowUp" || event.key.toLowerCase() === "w") keyboardInputRef.current.up = true;
      if (event.key === "ArrowDown" || event.key.toLowerCase() === "s") keyboardInputRef.current.down = true;
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") keyboardInputRef.current.left = true;
      if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") keyboardInputRef.current.right = true;
      if (event.key === "Shift") keyboardInputRef.current.focus = true;
    };
    const up = (event: KeyboardEvent) => { if (event.key === "ArrowUp" || event.key.toLowerCase() === "w") keyboardInputRef.current.up = false; if (event.key === "ArrowDown" || event.key.toLowerCase() === "s") keyboardInputRef.current.down = false; if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") keyboardInputRef.current.left = false; if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") keyboardInputRef.current.right = false; if (event.key === "Shift") keyboardInputRef.current.focus = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [finished, intro, leaving, paused]);
  useEffect(() => {
    const suspend = () => {
      keyboardInputRef.current = { ...EMPTY_BATTLE_INPUT };
      touchInputRef.current = { ...EMPTY_BATTLE_INPUT };
      touchDragRef.current = null;
      if (touchControlRef.current) touchControlRef.current.hidden = true;
      burstQueued.current = false;
      setPaused(true);
    };
    window.addEventListener("blur", suspend);
    return () => window.removeEventListener("blur", suspend);
  }, []);
  useEffect(() => {
    const bg = backgroundRef.current?.getContext("2d");
    if (bg) drawDanmakuBackdrop(bg, battleRef.current!, configRef.current.pattern, reduced);
    if (canvasRef.current) draw(canvasRef.current, battleRef.current!, false, reduced);
  }, [reduced]);
  useEffect(() => {
    if (battle.hits <= previousHits.current) return;
    previousHits.current = battle.hits;
    setHitFlash(true);
    const timer = window.setTimeout(() => setHitFlash(false), 300);
    return () => window.clearTimeout(timer);
  }, [battle.hits]);
  useEffect(() => {
    if (intro || paused || finished || leaving) return;
    let raf = 0; let previous = performance.now(); let accumulator = 0;
    const tick = (now: number) => {
      accumulator += Math.min(100, now - previous); previous = now;
      let refreshHud = false;
      let steps = 0;
      while (accumulator >= 1000 / 60 && steps < 2) {
        const input = mergeBattleInput(keyboardInputRef.current, touchInputRef.current);
        if (precise) input.focus = true;
        if (burstQueued.current) {
          input.burst = true;
          burstQueued.current = false;
        }
        bufferedRef.current.push(input);
        const stepped = stepDanmakuBattle(battleRef.current!, configRef.current, input); battleRef.current = stepped.state; accumulator -= 1000 / 60; steps += 1;
        if (stepped.state.spirit === 100 && lastHudFrameRef.current < stepped.state.frame && stepped.events.some(e => e.kind === "graze")) refreshHud = true;
        if (stepped.events.some((event) => event.kind === "burst" || event.kind === "hit" || event.kind === "phase" || event.kind === "auto-bomb")) refreshHud = true;
        if (bufferedRef.current.length >= 600) { appendInputs(bufferedRef.current); bufferedRef.current = []; }
        if (stepped.state.status !== "active") { if (bufferedRef.current.length) appendInputs(bufferedRef.current); bufferedRef.current = []; setBattle(stepped.state); setFinished(stepped.state.status); return; }
      }
      // Do not enter a catch-up death spiral after a slow WebView frame. The
      // simulation remains fixed-step; excess wall-clock debt is discarded.
      if (steps === 2 && accumulator >= 1000 / 60) accumulator = 0;
      const current = battleRef.current!;
      const activeInput = mergeBattleInput(keyboardInputRef.current, touchInputRef.current);
      const bg = backgroundRef.current?.getContext("2d");
      if (bg) drawDanmakuBackdrop(bg, current, configRef.current.pattern, reduced);
      if (canvasRef.current) draw(canvasRef.current, current, precise || activeInput.focus, reduced);
      const offset = danmakuTwinOffset(current, configRef.current);
      if (bossRef.current) { bossRef.current.style.left = `${(current.bossX - offset) / WIDTH * 100}%`; bossRef.current.style.top = `${current.bossY / HEIGHT * 100}%`; }
      if (bossTwinRef.current) { bossTwinRef.current.style.display = offset ? "block" : "none"; bossTwinRef.current.style.left = `${(current.bossX + offset) / WIDTH * 100}%`; bossTwinRef.current.style.top = `${current.bossY / HEIGHT * 100}%`; }
      if (refreshHud || current.frame - lastHudFrameRef.current >= 12) {
        lastHudFrameRef.current = current.frame;
        setBattle(current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [appendInputs, finished, intro, leaving, paused, precise, reduced]);

  const clearTouchInput = (pointerId?: number) => {
    if (pointerId !== undefined && touchDragRef.current?.pointerId !== pointerId) return;
    touchDragRef.current = null;
    touchInputRef.current = { ...EMPTY_BATTLE_INPUT };
    if (touchControlRef.current) touchControlRef.current.hidden = true;
    if (touchKnobRef.current) touchKnobRef.current.style.transform = "translate(-50%, -50%)";
  };
  const updateTouchInput = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = touchDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    touchInputRef.current = { ...dragToDirectionalInput(dx, dy) };
    const knob = clampDragVector(dx, dy);
    if (touchKnobRef.current) touchKnobRef.current.style.transform = `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`;
  };
  const beginTouchInput = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (intro || paused || finished || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    touchDragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    touchInputRef.current = { ...EMPTY_BATTLE_INPUT };
    const rect = event.currentTarget.getBoundingClientRect();
    if (touchControlRef.current) {
      touchControlRef.current.hidden = false;
      touchControlRef.current.style.left = `${event.clientX - rect.left}px`;
      touchControlRef.current.style.top = `${event.clientY - rect.top}px`;
    }
  };
  const leave = (result: "victory" | "defeat" | "complete" | "aborted") => {
    if (exitTimer.current !== null) return;
    setLeaving(true);
    // Surrender can happen right after entering a new phase. Keep the last
    // partial input batch for the same deterministic replay as a normal end.
    if (bufferedRef.current.length) {
      appendInputs(bufferedRef.current);
      bufferedRef.current = [];
    }
    exitTimer.current = window.setTimeout(() => {
      if (useGameStateStore.getState().state?.danmakuBattle?.id !== session.id) return;
      beginBattleReturn();
      finishBattle(result, battleRef.current!.playerLives);
      setScreen("mainGame");
    }, reduced ? 0 : EXIT_MS);
  };
  const result = finished === "complete" ? "complete" : finished === "victory" ? "victory" : "defeat";
  const onFinishedClick = finished ? () => leave(result) : undefined;
  const twinOffset = danmakuTwinOffset(battle, session.config);
  return <section className={`era-duel danmaku-battle${intro ? " danmaku-battle--intro" : ""}${hitFlash ? " danmaku-battle--hit" : ""}${leaving ? " danmaku-battle--leaving" : ""}${finished ? " danmaku-battle--finished" : ""}`}
    style={{ "--spell": theme.accent, "--intro-time": `${INTRO_MS}ms`, "--exit-time": `${EXIT_MS}ms` } as CSSProperties}
    data-testid="danmaku-battle" onClick={onFinishedClick}>
    <header className="danmaku-battle__title">
      <h1><span aria-hidden="true">&gt; </span>[{session.commandNo === 411 ? "战斗训练" : "弹幕胜负"}]</h1>
      <div className="danmaku-battle__power">
        {session.config.attackPower !== undefined && <span>攻击力 <b>{danmakuShotDamage(session.config.attackPower, session.config.loadout)}</b></span>}
        {!!session.config.loadout?.gipsLevel && <span>特训负荷 {session.config.loadout.gipsLevel}</span>}
        {session.config.loadout?.assistItem !== undefined && <span>{danmakuAssist(session.config.loadout.assistItem)?.name}</span>}
        {session.config.assistTsp !== undefined && <span>TSP {Math.max(0, session.config.assistTsp - battle.tspSpent)}</span>}
        {training && <span>余时 {remaining.toFixed(1)} 秒</span>}
      </div>
      <button className="era-duel__button" type="button" aria-label="暂停弹幕战斗" disabled={Boolean(finished || leaving)} onClick={event => { event.stopPropagation(); setPaused(value => !value); }}>[ {paused ? "继续" : "暂停"} ]</button>
    </header>
    <aside className="danmaku-battle__stats danmaku-battle__stats--player">
      <h2>┌ {state.master.callName || "你"} ┐</h2>
      <Meter label="体力" value={battle.playerHp} max={battle.playerMaxHp} className="danmaku-meter--player" />
      <dl className="danmaku-battle__numbers"><div><dt>残机</dt><dd>{session.config.mode === "training" ? "∞" : battle.playerLives}</dd></div><div><dt>自动灵击</dt><dd>{battle.bombs}</dd></div><div><dt>擦弹</dt><dd>{battle.grazes.toString().padStart(3, "0")}</dd></div></dl>
      <p className="danmaku-battle__rule">
        被弹 {battle.hits} · 灵击 {battle.bursts} 次
      </p>
      <p className="danmaku-battle__rule">{basic ? "基础练习" : training ? "单阶段特训" : "符卡规则"}<br /><span>{basic ? "自由躲避，自动射击" : training ? "限时击破当前符卡" : "躲避弹幕，击破四张符卡"}</span></p>
    </aside>
    <div className="danmaku-battle__stage" onPointerDown={beginTouchInput} onPointerMove={updateTouchInput} onPointerUp={event => clearTouchInput(event.pointerId)} onPointerCancel={event => clearTouchInput(event.pointerId)} onLostPointerCapture={event => clearTouchInput(event.pointerId)}>
      <canvas ref={backgroundRef} className="danmaku-battle__vista" width={WIDTH} height={HEIGHT} aria-hidden="true" />
      <canvas ref={canvasRef} className="danmaku-battle__canvas" width={WIDTH} height={HEIGHT} aria-label="弹幕战斗画面" />
      {!reduced && !training && battle.phase > 1 && <div key={battle.phase} aria-hidden="true" className="danmaku-battle__declaration">{phaseLabel}</div>}
      <div ref={bossRef} className="danmaku-battle__boss" style={{ left: `${(battle.bossX - twinOffset) / WIDTH * 100}%`, top: `${battle.bossY / HEIGHT * 100}%` }}>{enemyArt("era-duel__actor")}</div>
      <div ref={bossTwinRef} className="danmaku-battle__boss danmaku-battle__boss--twin" style={{ display: twinOffset ? "block" : "none", left: `${(battle.bossX + twinOffset) / WIDTH * 100}%`, top: `${battle.bossY / HEIGHT * 100}%` }}>{enemyArt("era-duel__actor", `${identity.fullName}分身`)}</div>
      <div ref={touchControlRef} className="danmaku-battle__touch-control" data-testid="danmaku-touch-control" hidden><span ref={touchKnobRef} /></div>
      <p className="danmaku-battle__touch-hint">轻拖慢移 · 拉远快移</p>
    </div>
    <aside className="danmaku-battle__stats danmaku-battle__stats--boss">
      <h2>┌ 相手 ┐</h2>
      <div className="danmaku-battle__portrait">{enemyArt("era-duel__portrait")}<span>{identity.fullName}</span></div>
      {identity.title && <span className="danmaku-battle__identity">{identity.title}</span>}
      <Meter label="符力" value={battle.bossHp} max={battle.bossMaxHp} className="danmaku-meter--boss" concealed={!bossMeterVisible} />
      <div className="danmaku-battle__phase" role="status">
        {!basic && <span className="danmaku-battle__pips" aria-hidden="true">
          {Array.from({ length: phaseCount }, (_, i) => <i key={i} data-active={battle.phase === i + 1} data-cleared={!training && battle.phase > i + 1} />)}
        </span>}
        <span>{phaseLabel}</span>
      </div>
      {kojo && <div className="danmaku-battle__kojo" data-testid="danmaku-kojo"><b>{kojo.speaker}</b><p>{kojo.text}</p></div>}
    </aside>
    <footer className="danmaku-battle__controls">
      <span>方向键 / 拖动 · 自动射击 · Shift 慢移 · X 灵击</span>
      <button type="button" className="era-duel__button" disabled={paused || !!finished} aria-pressed={precise} onClick={() => setPrecise(v => !v)}>[ 慢移 {precise ? "开" : "关"} ]</button>
      <span className="danmaku-spirit">擦弹蓄力 <MeterTrack fill01={battle.spirit / 100} cells={10} /> {battle.spirit}%</span>
      <button type="button" className="era-duel__button" disabled={intro || paused || !!finished || battle.spirit < 100} onClick={() => { burstQueued.current = true; }}>[ 灵击清场 ]</button>
    </footer>
    {intro && <div className="danmaku-battle__entry" aria-hidden="true"><div className="era-duel__intro">
      {portrait && enemyArt("era-duel__cutin")}
      <div><span>{training ? "[ 开始演练 ]" : "[ 符卡对决 ]"}</span><h2>{identity.fullName}</h2><p>{phaseLabel}</p></div>
    </div></div>}
    {paused && !finished && <div className="danmaku-battle__overlay"><div className="era-duel__dialog" role="dialog" aria-label="战斗暂停"><h2>┌ 暂停 ┐</h2><button className="era-duel__button" type="button" onClick={() => setPaused(false)}>[ 继续对决 ]</button><button className="era-duel__button" type="button" onClick={() => leave(session.config.mode === "training" ? "aborted" : "defeat")}>[ {session.config.mode === "training" ? "结束练习" : "认输"} ]</button></div></div>}
    {finished && <div className="danmaku-battle__overlay"><div className="era-duel__dialog" role="dialog" aria-label="战斗结果"><h2>┌ {finished === "victory" ? "胜利" : finished === "complete" ? "训练结束" : "败北"} ┐</h2><dl className="danmaku-battle__result-numbers"><div><dt>被弹</dt><dd>{battle.hits}</dd></div><div><dt>擦弹</dt><dd>{battle.grazes}</dd></div><div><dt>自动灵击</dt><dd>{battle.autoBombs}</dd></div><div><dt>主动灵击</dt><dd>{battle.bursts}</dd></div></dl>
      <p>{phaseLabel}　·　{(battle.frame / 60).toFixed(1)} 秒</p>
      {!training && <p>下次与{session.config.targetName}训练时，从第 {Math.max(battle.phase, state.danmakuBestPhase?.[session.config.target] ?? 1)} 阶段开始。</p>}
      <button className="era-duel__button" type="button" onClick={event => { event.stopPropagation(); onFinishedClick?.(); }}>[ 继续 ]</button></div></div>}
  </section>;
}
