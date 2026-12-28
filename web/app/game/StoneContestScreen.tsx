import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { deriveRelationshipAuthority } from "../../../modernization/runtime/state/attitude.js";
import {
  STONE_CONTEST_THEMES,
  stoneClerkStoryOpportunity,
  stoneContestDifficulty,
  stoneContestReplayConfig,
  stoneOpponentStatus,
  type StoneContestItem,
  type StoneContestStrategy,
} from "../../../modernization/runtime/state/stone-contest.js";
import {
  STONE_CONTEST_DURATION_FRAMES,
  STONE_PLATFORM_LEFT_Q,
  STONE_PLATFORM_RIGHT_Q,
  STONE_WORLD_WIDTH_Q,
  advanceStoneSimulation,
  createStoneSimulation,
  stoneCandidateQueue,
  stoneFit,
  stoneBalance,
  stoneFaceAngle,
  stoneWorldVertices,
  stoneOperationFromKeyboard,
  stoneOperationFromPointer,
  stoneReplayFromSimulation,
  type StoneBody,
  type StoneCandidate,
  type StonePlacementOperation,
  type StoneReplayResult,
  type StoneSimulationState,
} from "../../../modernization/runtime/state/stone-contest-physics.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import { stoneContestViewport } from "./stone-contest-viewport.js";

const WIDTH = 1_000;
const HEIGHT = 680;

const STRATEGIES: readonly { id: StoneContestStrategy; label: string; hint: string }[] = [
  { id: "quick", label: "快速", hint: "候选更险，接触更活跃" },
  { id: "normal", label: "普通", hint: "标准物理手感" },
  { id: "careful", label: "小心", hint: "候选稍规整，摩擦更强" },
];

const ITEMS: readonly { id: StoneContestItem; label: string; level: number }[] = [
  { id: "small-hat", label: "小石帽", level: 1 },
  { id: "strength-jizo", label: "肉体强化地藏", level: 2 },
  { id: "carefree", label: "随心堆石", level: 3 },
  { id: "honest-sign", label: "诚实石路标", level: 4 },
  { id: "none", label: "不携带", level: 0 },
];

function polygonPath(ctx: CanvasRenderingContext2D, body: Pick<StoneBody, "verticesQ">, scale: number): void {
  body.verticesQ.forEach((point, index) => {
    const x = point.xQ * scale;
    const y = -point.yQ * scale;
    if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function topSupport(replay: StoneReplayResult | null | undefined) {
  return replay?.bodies.reduce<StoneBody | undefined>((top, body) =>
    body.stable && body.failedAt === null && body.state === "stacked" && (!top || top.yQ < body.yQ)
      ? body : top, undefined);
}

function drawBody(ctx: CanvasRenderingContext2D, body: StoneBody, width: number, floorY: number, scale: number): void {
  const returned = body.state === "returned";
  const x = returned ? 62 + (body.id % 10) * Math.min(58, (width - 120) / 10) : width / 2 + (body.xQ - STONE_WORLD_WIDTH_Q / 2) * scale;
  const y = returned ? floorY + 72 + (body.id % 2) * 13 : floorY - body.yQ * scale;
  ctx.save();
  ctx.translate(x, y);
  // The canvas Y axis points down, the simulation Y axis points up.
  ctx.rotate(-body.angleQ * Math.PI / 1_800);
  ctx.beginPath();
  polygonPath(ctx, body, scale);
  const failed = body.failedAt !== null || !!body.sliding;
  ctx.fillStyle = failed ? "#372426" : body.actor === "partner" ? "#152f33" : "#292934";
  ctx.strokeStyle = returned ? "#4b5054" : failed ? "#f48965" : !body.stable ? "#eee7d6" : body.actor === "partner" ? "#7cdbcb" : "#efc77f";
  ctx.lineWidth = body.stable ? 2 : 1.4;
  ctx.fill();
  ctx.stroke();
  ctx.clip();
  // Small, fixed mineral flecks rotate with the actual collision polygon.
  for (let i = 1; i <= 20; i++) {
    ctx.fillStyle = i % 3 ? "#736b66" : "#464553";
    const n = i + body.candidateId * 27;
    ctx.fillRect(Math.round(Math.sin(n * 73) * body.widthQ * scale * .44),
      Math.round(Math.cos(n * 25) * body.heightQ * scale * .42), 2 + i % 4, 2);
  }
  ctx.restore();
}

function drawCandidateGhost(ctx: CanvasRenderingContext2D, candidate: StoneCandidate, x: number, y: number, rotationQ: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-rotationQ * 5 * Math.PI / 180);
  ctx.beginPath();
  polygonPath(ctx, { verticesQ: candidate.verticesQ }, scale);
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = "rgba(150, 255, 238, .78)";
  ctx.lineWidth = 1.3;
  ctx.shadowColor = "rgba(91, 245, 220, .45)";
  ctx.shadowBlur = 0;
  ctx.stroke();
  ctx.restore();
}

function drawContest(
  canvas: HTMLCanvasElement,
  replay: StoneReplayResult | null,
  cursorQ: number,
  rotationQ: number,
  candidate: StoneCandidate,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || WIDTH));
  const height = Math.max(1, Math.round(rect.height || HEIGHT));
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  const viewport = stoneContestViewport(width, height, replay?.heightQ);
  const { floorY, scale } = viewport;

  ctx.font = "14px monospace";
  for (let i = 1; i < 60; i++) {
    ctx.fillStyle = i % 3 ? "#23434c" : "#376169";
    ctx.fillText(i % 4 ? "~" : "≈", (i * 83) % width, floorY + Math.sin(i * 5) * 12 + 9);
  }
  const left = viewport.x(STONE_PLATFORM_LEFT_Q);
  const right = viewport.x(STONE_PLATFORM_RIGHT_Q);
  ctx.fillStyle = "#605750";
  ctx.fillRect(left, floorY, right - left, 13);
  ctx.fillStyle = "#ffe6b6";
  ctx.fillRect(left, floorY, right - left, 3);
  ctx.fillRect(viewport.x(5000) - 1, floorY, 2, 9);
  // Mark the load-bearing axis separately from the player's pending drop.
  const support = topSupport(replay);
  const fit = stoneFit(candidate, rotationQ, support);
  const axis = replay?.bodies[0];
  if (axis?.stable) {
    const baseX = viewport.x(axis.xQ);
    ctx.fillStyle = "#aa9773";
    for (let y = floorY; y > height * .17; y -= 10) ctx.fillRect(baseX, y, 1, 3);
  }
  if (support) {
    ctx.fillStyle = "#7cdbcb";
    ctx.fillText("▼", viewport.x(support.xQ) - 6, floorY - (support.yQ + support.heightQ / 2) * scale - 6);
  }
  for (const body of replay?.bodies ?? []) {
    if (body.state !== "returned") drawBody(ctx, body, width, floorY, scale);
  }

  const cursorX = viewport.x(cursorQ);
  if (replay?.bodies.some(b => b.state === "falling" && b.failedAt === null && !b.sliding)) return;
  const releaseY = viewport.releaseQ + candidate.heightQ / 2;
  drawCandidateGhost(ctx, candidate, cursorX, floorY - releaseY * scale, fit.angle / 5, scale);
  const markFace = (points: StoneBody["verticesQ"], index: number, color: string) => {
    const a = points[index]!, b = points[index + 1]!;
    ctx.beginPath();
    ctx.moveTo(viewport.x(a.xQ), floorY - a.yQ * scale);
    ctx.lineTo(viewport.x(b.xQ), floorY - b.yQ * scale);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 1;
  };
  if (support) markFace(stoneWorldVertices(support), support.verticesQ.length / 2, "#ffc364");
  markFace(stoneWorldVertices({ ...candidate, xQ: cursorQ, yQ: releaseY, angleQ: fit.angle * 10 }), 0,
    fit.slips ? "#ff795a" : "#83f3c4");
  if (support && width > 630) {
    // Magnify both planes at the same scale, independent of camera zoom.
    const cx = width * .78, cy = height * .32;
    ctx.save();
    ctx.font = "15px monospace";
    const showAngle = (label: string, degrees: number, y: number, color: string) => {
      const radians = degrees * Math.PI / 180;
      const dx = Math.cos(radians) * 44, dy = Math.sin(radians) * 44;
      ctx.fillStyle = color;
      ctx.fillText(label, cx - 98, y + 5);
      ctx.fillText(`${degrees}°`, cx + 58, y + 5);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - dx, y + dy);
      ctx.lineTo(cx + dx, y - dy);
      ctx.stroke();
    };
    showAngle("底面", fit.bottom, cy, fit.slips ? "#ff795a" : "#83f3c4");
    showAngle("顶面", fit.top, cy + 52, "#ffc364");
    ctx.restore();
  }
  const load = stoneBalance(replay?.bodies ?? []);
  if (support) {
    ctx.fillStyle = "#83f3c4";
    ctx.fillText("◆", viewport.x(load.centreQ) - 6, floorY + 13);
  }
  ctx.setLineDash([5, 9]);
  ctx.strokeStyle = "rgba(128,255,236,.19)";
  ctx.beginPath();
  ctx.moveTo(cursorX, height * .16);
  ctx.lineTo(cursorX, floorY);
  ctx.stroke();
  ctx.setLineDash([]);
}

function CandidateGlyph({ candidate }: { candidate: StoneCandidate }) {
  const scale = Math.min(72 / candidate.widthQ, 42 / candidate.heightQ);
  const points = candidate.verticesQ.map(point => `${50 + point.xQ * scale},${30 - point.yQ * scale}`).join(" ");
  return <svg viewBox="0 0 100 60" aria-hidden="true"><polygon points={points} /></svg>;
}

export default function StoneContestScreen({ state }: { state: GameState }) {
  const session = state.stoneContestSession!;
  const progress = state.stoneContestProgress!;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveFrameRef = useRef(session.elapsedFrames);
  const simulationRef = useRef<StoneSimulationState>(createStoneSimulation());
  const simulationKeyRef = useRef("");
  const [mode, setMode] = useState<"solo" | "couple">(session.partner > 0 ? "couple" : "solo");
  const [rank, setRank] = useState(0);
  const [partner, setPartner] = useState(session.partner);
  const [theme, setTheme] = useState(session.theme);
  const [strategy, setStrategy] = useState<StoneContestStrategy>("normal");
  const [item, setItem] = useState<StoneContestItem>("none");
  const [cursorQ, setCursorQ] = useState(5_000);
  const [rotationQ, setRotationQ] = useState(0);
  const [candidateSlot, setCandidateSlot] = useState(0);
  const [confirmForfeit, setConfirmForfeit] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(progress.clerkName);
  const setScreen = useSceneStore((store) => store.setScreen);
  const startContest = useGameStateStore((store) => store.startStoneContestAction);
  const appendPlacement = useGameStateStore((store) => store.appendStoneContestPlacementAction);
  const advanceClock = useGameStateStore((store) => store.advanceStoneContestClockAction);
  const continueContest = useGameStateStore((store) => store.continueStoneContestAction);
  const withdrawContest = useGameStateStore((store) => store.withdrawStoneContestAction);
  const forfeitContest = useGameStateStore((store) => store.forfeitStoneContestAction);
  const commitSettlement = useGameStateStore((store) => store.commitStoneContestSettlementAction);
  const leaveLobby = useGameStateStore((store) => store.leaveStoneContestLobbyAction);
  const renameClerk = useGameStateStore((store) => store.renameStoneContestClerkAction);
  const advanceStory = useGameStateStore((store) => store.advanceStoneClerkStoryAction);
  const [replay, setReplay] = useState<StoneReplayResult | null>(null);
  const difficulty = stoneContestDifficulty(state);
  const candidates = useMemo(() => stoneCandidateQueue(session.seed, difficulty, session.operations, replay?.bodies), [difficulty, session.operations, session.seed, replay]);
  const candidate = candidates[Math.min(candidateSlot, candidates.length - 1)]!;
  const opponentStatus = stoneOpponentStatus(state);
  const story = stoneClerkStoryOpportunity(state);
  const clerk = progress.clerkCharaNum === undefined ? undefined : state.charas[progress.clerkCharaNum];
  const clerkRelationship = clerk
    ? deriveRelationshipAuthority(clerk, state.master, state)
    : undefined;
  const partners = Object.values(state.charas).filter((slot) => slot.charaNum !== progress.clerkCharaNum && slot.location === state.master.location);
  const dateLocked = state.dateSession?.phase === "active";
  const remainingSeconds = Math.max(0, (STONE_CONTEST_DURATION_FRAMES - session.elapsedFrames) / 50);
  const support = topSupport(replay);
  const standing = replay?.stableCount ?? 0;
  const returned = replay?.returnedCount ?? 0;
  const supportToleranceQ = stoneContestReplayConfig(state).supportToleranceQ;
  const fit = stoneFit(candidate, rotationQ, support);
  const predicted = stoneBalance(replay?.bodies ?? [], supportToleranceQ, difficulty,
    { ...candidate, xQ: cursorQ, yQ: 0, angleQ: fit.angle * 10 });
  const dropping = replay?.bodies.some(b => b.state === "falling" && b.failedAt === null && !b.sliding);
  const visualInputs = useRef({ session, config: stoneContestReplayConfig(state), candidate, cursorQ, rotationQ });
  visualInputs.current = { session, config: stoneContestReplayConfig(state), candidate, cursorQ, rotationQ };

  useEffect(() => {
    const key = `${session.id}:${session.round}:${session.bout}:${difficulty}:${session.item}:${supportToleranceQ}`;
    const config = stoneContestReplayConfig(state);
    if (simulationKeyRef.current !== key || session.elapsedFrames < simulationRef.current.frame) {
      simulationKeyRef.current = key;
      simulationRef.current = createStoneSimulation(config);
    }
    simulationRef.current = advanceStoneSimulation(simulationRef.current, session.operations, config, session.elapsedFrames);
    setReplay(stoneReplayFromSimulation(simulationRef.current, session.operations));
  }, [difficulty, session.bout, session.elapsedFrames, session.id, session.item, session.operations, session.round, session.seed, session.strategy, supportToleranceQ]);

  useEffect(() => {
    if (session.phase !== "round") return;
    const baseFrame = session.elapsedFrames;
    const startedAt = performance.now();
    let lastCommitted = baseFrame;
    let raf = 0;
    let visualSimulation = createStoneSimulation(visualInputs.current.config);
    const tick = (now: number) => {
      const frame = Math.min(STONE_CONTEST_DURATION_FRAMES, baseFrame + Math.floor((now - startedAt) / 20));
      liveFrameRef.current = frame;
      const input = visualInputs.current;
      visualSimulation = advanceStoneSimulation(visualSimulation, input.session.operations, input.config, frame);
      if (canvasRef.current) drawContest(canvasRef.current, stoneReplayFromSimulation(visualSimulation, input.session.operations), input.cursorQ, input.rotationQ, input.candidate);
      if (frame - lastCommitted >= 5 || frame === STONE_CONTEST_DURATION_FRAMES) {
        lastCommitted = frame;
        advanceClock(frame);
      }
      if (frame < STONE_CONTEST_DURATION_FRAMES) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [advanceClock, session.bout, session.id, session.phase, session.round]);

  useEffect(() => {
    if (session.phase !== "round" && canvasRef.current && candidate) drawContest(canvasRef.current, replay, cursorQ, rotationQ, candidate);
  }, [candidate, cursorQ, replay, rotationQ, session.elapsedFrames, session.phase]);

  const place = useCallback((operation: StonePlacementOperation) => {
    if (session.phase !== "round" || dropping) return;
    appendPlacement(operation);
    setRotationQ(0);
    setCandidateSlot(0);
  }, [appendPlacement, session.phase, dropping]);

  const releaseKeyboard = useCallback(() => {
    place(stoneOperationFromKeyboard(
      liveFrameRef.current,
      cursorQ,
      rotationQ,
      candidate.sizeQ,
      candidate.candidateId % 4,
      "player",
      candidate.candidateId,
    ));
  }, [candidate, cursorQ, place, rotationQ]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (session.phase !== "round" || confirmForfeit || historyOpen || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.target instanceof HTMLButtonElement && event.code === "Enter") return;
      if (event.code === "Space" && event.repeat) { event.preventDefault(); return; }
      if (["ArrowLeft", "ArrowRight", "Space", "Enter", "Escape", "KeyA", "KeyD", "KeyQ", "KeyE", "Digit1", "Digit2", "Digit3"].includes(event.code)) event.preventDefault();
      if (event.code === "Escape") { setConfirmForfeit(true); return; }
      if (event.code === "ArrowLeft" || event.code === "KeyA") setCursorQ((value) => Math.max(500, value - 80));
      if (event.code === "ArrowRight" || event.code === "KeyD") setCursorQ((value) => Math.min(9_500, value + 80));
      if (!dropping && support && event.code === "KeyQ") setRotationQ((value) => Math.min(12, value + 1));
      if (!dropping && support && event.code === "KeyE") setRotationQ((value) => Math.max(-12, value - 1));
      if (event.code === "Digit1") setCandidateSlot(0);
      if (event.code === "Digit2") setCandidateSlot(1);
      if (event.code === "Digit3") setCandidateSlot(2);
      if (event.code === "Space" || event.code === "Enter") releaseKeyboard();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [releaseKeyboard, session.phase, confirmForfeit, historyOpen, support, dropping]);

  const updatePointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const viewport = stoneContestViewport(rect.width, rect.height, replay?.heightQ);
    setCursorQ(Math.max(0, Math.min(STONE_WORLD_WIDTH_Q, Math.round((event.clientX - rect.left - viewport.left) / viewport.scale))));
  };

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (session.phase !== "round") return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const viewport = stoneContestViewport(rect.width, rect.height, replay?.heightQ);
    const operation = stoneOperationFromPointer(
      liveFrameRef.current,
      event.clientX,
      rect.left + viewport.left,
      viewport.worldWidth,
      rotationQ,
      candidate.sizeQ,
      candidate.candidateId % 4,
      "player",
      candidate.candidateId,
    );
    setCursorQ(operation.xQ);
    place(operation);
  };

  const leave = () => { leaveLobby(); setScreen("mainGame"); };
  const settleAndLeave = () => { commitSettlement(); setScreen("mainGame"); };
  const chosenPartner = dateLocked ? state.dateSession!.partner : partner;
  const result = session.pendingSettlement?.roundResult;
  const pending = session.pendingSettlement;
  const score = pending?.coupleScore;

  return (
    <main className={`stone-contest stone-contest--${session.phase}`} data-testid="stone-contest-screen">
      <header className="stone-contest__header">
        <div><small>彼岸 · 赛之河原</small><h1>积石竞赛</h1></div>
        <div className="stone-contest__clerk"><strong>{clerk?.callName ?? progress.clerkName}</strong><span>好感 {clerkRelationship?.favor ?? 0} · 信赖 {clerkRelationship?.trust ?? 0}</span></div>
        <button type="button" onClick={() => setHistoryOpen((value) => !value)}>记录</button>
      </header>

      {session.phase === "lobby" ? (
        <section className="stone-contest__lobby" data-testid="stone-contest-lobby">
          <div className="stone-contest__panel stone-contest__welcome">
            <small className="stone-contest__eyebrow">赛之河原 · 受付处</small>
            <h2>来试试手气和眼力吧！</h2>
            <p>「规矩很简单——三块里挑一块，稳稳垒上去。三十秒内垒得越高越好！等级越高，石头就越爱闹脾气；滚下台也别慌，下一块马上给你送来。」</p>
            <div className="stone-contest__tabs">
              <button className={mode === "solo" ? "is-active" : ""} type="button" onClick={() => setMode("solo")} disabled={dateLocked}>单人锦标赛</button>
              <button className={mode === "couple" ? "is-active" : ""} type="button" onClick={() => setMode("couple")} disabled={partners.length === 0 && !dateLocked}>双人共筑赛</button>
            </div>
            {mode === "solo" ? (
              <label>Rank
                <select value={rank} onChange={(event) => setRank(Number(event.target.value))}>
                  {["EASY", "NORMAL", "HARD", "LUNATIC", "PHANTASM"].map((label, index) => <option key={label} value={index} disabled={index > Math.min(4, progress.rank)}>{label} · 不规则度 {index + 1}</option>)}
                </select>
              </label>
            ) : (
              <>
                <label>搭档
                  <select value={chosenPartner} onChange={(event) => setPartner(Number(event.target.value))} disabled={dateLocked}>
                    <option value={0}>请选择</option>
                    {partners.map((slot) => <option key={slot.charaNum} value={slot.charaNum}>{slot.callName ?? `#${slot.charaNum}`}</option>)}
                  </select>
                </label>
                <label>主题
                  <select value={theme} onChange={(event) => setTheme(Number(event.target.value))} disabled={(state.time.date ?? 1) !== 31}>
                    {STONE_CONTEST_THEMES.map((label, index) => <option key={label} value={index + 1}>{index + 1}. {label}</option>)}
                  </select>
                </label>
              </>
            )}
            <label>手感
              <select value={strategy} onChange={(event) => setStrategy(event.target.value as StoneContestStrategy)}>
                {STRATEGIES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label} · {entry.hint}</option>)}
              </select>
            </label>
            <label>携带道具
              <select value={item} onChange={(event) => setItem(event.target.value as StoneContestItem)}>
                {ITEMS.map((entry) => <option key={entry.id} value={entry.id} disabled={entry.level > progress.itemLevel}>{entry.label}</option>)}
              </select>
            </label>
            <div className="stone-contest__lobby-actions">
              <button type="button" onClick={() => startContest({ mode, rank, partner: chosenPartner, theme, strategy, item })} disabled={mode === "couple" && chosenPartner <= 0}>START / 3,000 円</button>
              <button type="button" onClick={leave}>EXIT</button>
            </div>
          </div>
          <aside className="stone-contest__panel stone-contest__records">
            <h3>RECORD</h3>
            <p>单人 {progress.soloWins} 胜 / {progress.soloMatches} 次</p>
            <p>双人 {progress.coupleWins} 胜 / {progress.coupleMatches} 次</p>
            <p>主题奖杯 {progress.trophyCount} / 30</p>
            {story && <button type="button" onClick={advanceStory}>{story.title}</button>}
            {progress.namingStatus === "pending" && <div className="stone-contest__naming"><input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} maxLength={24} /><button type="button" onClick={() => renameClerk(nameDraft)}>决定称呼</button></div>}
          </aside>
        </section>
      ) : (
        <section className="stone-contest__arena" data-testid="stone-contest-arena">
          <canvas ref={canvasRef} aria-label="积石重力碰撞赛场" onPointerMove={updatePointer} onPointerDown={onCanvasPointerDown} />
          <div className="stone-contest__scoreboard">
            <span>{session.mode === "solo" ? `ROUND ${Math.min(session.round + 1, session.maxRounds)} / ${session.maxRounds}` : `THEME / ${STONE_CONTEST_THEMES[session.theme - 1]}`}</span>
            <strong className={remainingSeconds <= 5 ? "is-danger" : ""}>{remainingSeconds.toFixed(1).padStart(4, "0")}</strong>
            <span>稳定 <b>{standing}</b> · 回库 {returned}</span>
          </div>
          {session.phase === "round" && session.elapsedFrames < 34 && <div className="stone-contest__count-in">READY<br /><strong>30 SEC</strong></div>}
          <div className="stone-contest__candidate-rack" aria-label="石头库：候选石与回库石">
            {candidates.map((entry, index) => (
              <button key={entry.candidateId} className={candidate.candidateId === entry.candidateId ? "is-active" : ""} type="button" onClick={() => setCandidateSlot(index)}>
                <small>{index < 3 ? `0${index + 1}` : "回库"}</small><CandidateGlyph candidate={entry} /><span>{entry.widthQ > 1250 ? "宽" : entry.widthQ < 1000 ? "窄" : "中"} · {!support ? "基" : `${stoneFaceAngle(entry, true) - stoneFaceAngle(entry, false)}°`}</span>
              </button>
            ))}
          </div>
          <div className="stone-contest__controls">
            <button type="button" disabled={!support || dropping} onClick={() => setRotationQ((value) => Math.min(12, value + 1))}>Q 左旋</button>
            <button className="stone-contest__drop" type="button" disabled={dropping} onClick={releaseKeyboard}>{dropping ? "落石中" : `放下　${fit.bottom}°`}</button>
            <button type="button" onClick={() => setCursorQ(support?.xQ ?? 5000)}>对中</button>
            <button type="button" disabled={!support || dropping} onClick={() => setRotationQ((value) => Math.max(-12, value - 1))}>右旋 E</button>
          </div>
          <aside className="stone-contest__subtitles" aria-live="polite">
            <small>{session.mode === "couple" ? "搭档动态" : "对手动态"}</small>
            <p>{!support ? "基石自动放平 · 从第二块起 Q / E 旋转，A / D 微调" :
              `上石底面 ${fit.bottom}°　下石顶面 ${fit.top}°`}<br />
              {dropping ? "等待落稳…" : fit.slips ? (fit.error > 0 ? "E 右旋 · 两面未平行" : "Q 左旋 · 两面未平行")
                : predicted.margin <= 0 ? `重心偏${predicted.drift > 0 ? "右" : "左"} · 第${predicted.joint + 1}层将倾覆`
                : support ? `两面平行 · ${predicted.margin < 75 ? "重心靠边" : "重心稳定"}` : "金虚线标记基轴，◆ 标记整塔重心"}</p>
            {opponentStatus ? <p>{opponentStatus.text}</p> : <p>{state.charas[session.partner]?.callName ?? "搭档"} 正在自动挑选候选石，并与你交替共筑。</p>}
            {replay?.rescued && <p>小石帽介入：一枚落石被送回投放线上。</p>}
            {(replay?.failedCount ?? 0) > 0 && <p>发生倒塌：失败的石头不计分，落地两秒后回到石头库。</p>}
            {returned > 0 && <p>已回收 {returned} 次落石，可在石头库重新选择。</p>}
          </aside>
          {session.phase === "between-rounds" && <div className="stone-contest__modal"><small>ROUND CLEAR</small><h2>本场胜利</h2>{result && <div className="stone-contest__versus"><span>我方<strong>{result.playerTotal}</strong></span><i>VS</i><span>对方<strong>{result.opponentTotal}</strong></span></div>}<button type="button" onClick={continueContest}>继续下一场</button><button type="button" onClick={withdrawContest}>结束并退还参赛费</button></div>}
          {session.phase === "settlement" && <div className="stone-contest__modal stone-contest__modal--result"><small>TIME UP / RESULT</small><h2>{session.pendingSettlement?.outcome === "champion" ? "锦标赛冠军" : session.pendingSettlement?.outcome === "couple" ? "双人赛结算" : "比赛结束"}</h2>{result && <div className="stone-contest__versus"><span>我方共堆<strong>{result.playerTotal}</strong><em>块</em></span><i>VS</i><span>对方共堆<strong>{result.opponentTotal}</strong><em>块</em></span></div>}{score && <>
            <p>技巧 {score.technique}　配合 {score.cooperation}　主题 {score.theme}</p>
            <p>合计 {score.total} · {({ "champion-perfect": "满分冠军", champion: "冠军", "runner-up": "亚军", third: "季军", none: "未获奖" })[score.award]}</p>
          </>}
          {pending && <p>奖金 {pending.prize.toLocaleString()} 円　·　用时 {pending.timeMinutes} 分钟</p>}
          <button type="button" onClick={settleAndLeave}>确认结算并返回</button></div>}
        </section>
      )}

      {confirmForfeit && <div className="stone-contest__modal"><h2>比赛仍在计时</h2><p>现在离开会按本局失败结算。</p><button type="button" onClick={() => { setConfirmForfeit(false); forfeitContest(); }}>放弃本局</button><button type="button" onClick={() => setConfirmForfeit(false)}>继续比赛</button></div>}
      {historyOpen && <aside className="stone-contest__history"><button type="button" onClick={() => setHistoryOpen(false)}>CLOSE</button><h2>STONE LOG</h2>{progress.history.length === 0 ? <p>还没有已结算记录。</p> : progress.history.map((line, index) => <p key={`${index}-${line}`}>{line}</p>)}</aside>}
    </main>
  );
}
