import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { duelForecast, rankPercent, nameFieldType, type BattleSnapshot, type DuelBeat } from "../../../modernization/runtime/state/bug-battle.js";
import { bugDefFor } from "../../../modernization/runtime/state/bug-catching.js";
import { allowOriginalEffects } from "../../../modernization/runtime/state/original-effects.js";
import type { CommandContext } from "../../../modernization/runtime/command/types.js";
import { DUEL_COST, MUSHI_TRAINERS, TRAINER_MINUTES, bugMatchInput, duelGuests, duelRoster, previewBugDuel, type BugMatch } from "../../../modernization/runtime/command/handlers/mushi-battle-483.js";
import type { PromptAnswer } from "../../../modernization/runtime/command/prompt.js";
import { MeterTrack, useReducedMotion } from "./ascii/AsciiEffects.js";
import { drawDuelist } from "./pixel/station-art.js";
import { pixelEllipse, pixelLine } from "./pixel/primitives.js";
import { cycleDialogTab } from "./dialog-focus.js";
import "./ascii/stations.css";

interface Props {
  state: GameState;
  target: number;
  training?: boolean;
  router?: CommandContext["dialogueRouter"];
  onPick: (answer: PromptAnswer) => void;
  onCancel?: () => void;
}

function duelScene(ctx: CanvasRenderingContext2D, before: BattleSnapshot[], beat: DuelBeat | undefined, t: number, reduced: boolean, team: boolean) {
  ctx.clearRect(0, 0, 760, 370);
  const swing = !beat || reduced ? 0 : Math.sin(Math.PI * Math.min(1, t * 1.3));
  for (let i = 0; i < 100; i++) {
    ctx.fillStyle = i % 2 ? "#263929" : "#1a2921";
    ctx.fillRect(i * 151 % 750, 170 + (i * 37 % 47), 3 + i % 10, 2);
  }
  const group = before.length > 2;
  const place = (i: number) => ({ x: i % 2 ? 565 : 192,
    y: group ? (i === 0 || i === 3 ? 332 : 152) : i ? 140 : 310 });
  before.forEach((side, index) => {
    const sign = index % 2 ? -1 : 1;
    const { x, y } = place(index);
    const col = index && !(team && index === 2) ? "#f0b35f" : "#8bd4b2";
    pixelEllipse(ctx,x,y,139,23,"#27241d",true,3);
    pixelEllipse(ctx,x,y-12,137,19,"#495834",true,3);
    pixelEllipse(ctx,x,y-18,129,13,"#202c21",true,3);
    for (let i=0;i<35;i++) {
      ctx.fillStyle = i%2 ? "#849456" : "#344322";
      ctx.fillRect(x-115+(i*37%230), y-24+i*7%19, 5, 3);
    }
    const next = beat?.sides[index] ?? side;
    const switching = (side.bugNum !== next.bugNum || side.slot !== next.slot) && next.bugNum !== null;
    const damage = switching ? 0 : side.hp - next.hp;
    const acting = beat?.actor === side.player;
    const moving = acting && beat.messages.some(l => l.kind === "attack" || l.kind === "damage");
    const dx = moving ? 85 * swing : !reduced && damage > 0 && t > .4 ? 8 * Math.sin(t*50) : 0;
    const visible = t < .55 || !next.bugName ? side : next;
    if (visible.bugName && visible.bugNum !== null) {
      ctx.save();
      if (!next.bugName && !reduced) ctx.globalAlpha = Math.max(0,1-t*t);
      drawDuelist(ctx,visible.bugNum,visible.bugName,x+sign*dx,y-78-(moving?sign*36*swing:0),
        (group ? 3.65 : index ? 4.4 : 5.4) * (visible.gType ? 1.08 : visible.xType ? .9 : 1),col,!!(index % 2),reduced?0:t);
      ctx.restore();
    }
    if (!reduced && acting && beat.messages.some(l => l.text.includes("蓄力防守"))) {
      for (let j = 0; j < 3; j++) {
        const r = 71 + j * 13 + 5 * swing;
        pixelEllipse(ctx, x, y - 65, r, r * .8, j === 1 ? "#ceffe7" : "#488b88", false, 3);
      }
    }
    if (moving && t < .62 && !reduced) {
      const k = Math.min(1,t*2);
      const hit = beat.sides.findIndex((b,i) => b.player !== side.player && b.hp < before[i]!.hp);
      const victim = place(hit >= 0 ? hit : (index % 2 ? 0 : 1));
      const vx = victim.x - x, vy = victim.y - y;
      for (let j=0;j<3;j++) {
        const px = x+vx*k, py=y-75+vy*k+j*7;
        pixelLine(ctx,px-vx*.2,py-vy*.2,px,py,j===1?"#ffe9aa":col,3);
      }
    }
    if (beat && t > .4 && damage !== 0 && side.bugNum !== null) {
      ctx.fillStyle=damage>0?"#ffbc72":"#91efb1";
      ctx.font="bold 25px monospace";
      ctx.textAlign="center";
      ctx.fillText(`${damage>0?"−":"+"}${Math.abs(damage)}`,x+sign*86,y-104-(reduced?0:18*t));
      if(!reduced) for(let i=0;i<12;i++){
        const a=i*Math.PI/6, r=40+t*45;
        pixelLine(ctx,x+r*Math.cos(a),y-75+r*Math.sin(a),x+(r+13)*Math.cos(a),y-75+(r+13)*Math.sin(a),col,2);
      }
    }
  });
}

function localize(text: string) {
  return text.replaceAll("緑","绿").replaceAll("黒","黑").replaceAll("赤","红").replaceAll("無","无")
    .replaceAll("攻撃","攻击").replaceAll("通常攻击","普通攻击").replaceAll("発動","发动")
    .replaceAll("敗退","退场").replaceAll("勝者","胜者").replaceAll("得意地形","地利")
    .replaceAll("得意季節","当季").replaceAll("緩慢","迟缓").replaceAll("状態","状态")
    .replaceAll("逆襲","逆袭").replaceAll("高揚","高昂");
}

const skillHints: Record<string, string> = {
  "大将": "最后一只登场时，攻击和速度提升两成",
  "硬撑": "受到致命伤害时有机会保留 1 点体力",
  "睡眠粉": "有机会令对方睡着，无法攻击和闪避",
  "麻痹攻撃": "有机会让对方速度减半，无法闪避",
  "蝴蝶效应": "有机会让场上所有战虫损失一半当前体力",
  "毒攻撃": "中毒后每回合扣除最大体力的四分之一",
  "猛毒攻撃": "中猛毒后每回合扣除最大体力的一半",
  "吸収攻撃": "命中后吸取伤害等量的体力",
  "強攻撃": "有机会打出 1.3 倍伤害",
  "要害攻撃": "有机会打出双倍伤害",
  "逆襲": "体力降到一半时，攻击和速度提升五成",
  "高揚": "击倒对手后，攻击和速度提升五成",
  "怪诞攻撃": "无法闪避，还会击伤对方精神，精神归零直接退场",
  "陽炎": "登场后挡下一次命中",
  "主宰": "满体力时伤害翻倍",
  "高速回避": "闪避率增加 30 个百分点",
  "極小": "闪避率增加 30 个百分点",
  "先手必勝": "沿用原版判定，单挑中不会触发",
};

function skills(side: BattleSnapshot) {
  const raw = bugDefFor(side.bugNum ?? 0)?.skl;
  if (!raw) return "无";
  return localize(raw.replace(/\[([^\]]+)\]/g, (tag, name: string) =>
    skillHints[name] ? tag + skillHints[name] + " " : tag));
}

function BugIcon({ num }: { num: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0,0,96,72);
    drawDuelist(ctx, num, bugDefFor(num)?.name ?? "", 48, 38, 2, "#8bd4b2", false, 0);
  }, [num]);
  return <canvas ref={canvas} width="96" height="72" aria-hidden="true" />;
}

function sideLabel(side: { player: number; name: string }, group: boolean, team: boolean) {
  if (!group) return side.player === 1 ? "我方" : side.name;
  const role = side.player === 1 ? "我方" : team && side.player === 3 ? "同伴" : "对手";
  return `P${side.player} ${role}${side.player === 1 ? "" : " · " + side.name}`;
}

function Status({ side, group, team }: { side: BattleSnapshot; group: boolean; team: boolean }) {
  const ally = side.player === 1 || (team && side.player === 3);
  return <div className={`duel-status duel-side-${side.player}`} data-ally={ally}>
    <small>{sideLabel(side, group, team)}　{side.forfeited ? "已出局" : "剩 " + side.remaining + " 只"}</small>
    <b>{side.bugName ?? "退场"}</b> {side.bugName && <span>Lv.{side.rank}{side.gType?" G":""}{side.xType?" X":""} · {localize(side.type)}</span>}
    <MeterTrack fill01={side.hp / Math.max(1, side.maxHp)} cells={26} />
    <small className="duel-stats"><span>体力 {side.hp}/{side.maxHp}</span><span>攻 {side.atk}</span><span>速 {side.spd}</span></small>
    <small>{localize(side.statuses.join(" · "))}</small>
  </div>;
}

export function BugDuel({ state, target, training, router, onPick, onCancel }: Props) {
  const guests = useMemo(() => training ? [] : duelGuests(state, target), [state, target, training]);
  const [match, choose] = useState<BugMatch>(training ? { mode: "trainer", trainer: 0 } : { mode: "duel" });
  const group = match.mode === "team" || match.mode === "royale";
  const team = match.mode === "team";
  const needed = group ? Math.max(0, (team ? 2 : 1) - match.guests.length) : 0;
  const targetName = state.charas[target]?.callName || state.charas[target]?.name || `角色${target}`;
  function chooseGroup(mode: "royale" | "team") {
    if (match.mode === mode) return;
    choose({ mode, guests: group ? match.guests : guests.slice(0, mode === "team" ? 2 : 1).map(g => g.id) });
  }
  const charge = !training && (!group || allowOriginalEffects(state));
  const roster = useMemo(() => duelRoster(state), [state]);
  const strongest = roster.slice(0,3).map(b=>b.id);
  const [ids, select] = useState(strongest);
  const [live, begin] = useState(false);
  const [moves, setMoves] = useState<string[]>([]);
  const [auto, setAuto] = useState(false);
  const [index, setIndex] = useState(0);
  const [impact, showImpact] = useState(false);
  const reduced = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const orders = useRef<HTMLElement>(null);
  const closed = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const duel = useMemo(() => previewBugDuel(state,target,ids,moves,false,match,router), [state,target,ids,moves,match,router]);
  const beat = duel?.control.beats[index];
  const initial = duel?.result.snapshots[0];
  const before = duel?.control.beats[index-1]?.sides ?? initial;
  const done = !!duel?.result.winner;
  const player = duel?.player;
  const current = player?.standIndex ?? 0;
  const active = player?.bugs[current];
  const stock = duel?.control.stock[current];
  const shown = (impact && beat ? beat.sides : before) ?? [];
  const log = [...(duel?.result.rounds[0]?.filter(line => !line.text.startsWith("◆")) ?? []),
    ...(duel?.control.beats.slice(0,index+(beat?1:0)).flatMap(v=>v.messages) ?? [])];
  const finished = done && !beat;
  const completedRounds = Math.max(0, (duel?.result.rounds.length ?? 2) - 2);
  // The remaining battlers keep playing after P1 drops out. Their rounds
  // have no corresponding player orders, so count the replay itself.
  const round = beat?.messages[0]?.round ?? (finished ? completedRounds : moves.length + 1);
  const cancel = () => {
    if ((live && duel) || closed.current || !onCancel) return;
    closed.current = true;
    onCancel();
  };
  const submit = (quick: boolean) => {
    if (closed.current || needed || !roster.length || (!quick && !duel)) return;
    closed.current = true;
    onPick(quick ? bugMatchInput(match) : bugMatchInput(match, ids, moves));
  };
  useLayoutEffect(() => {
    const previous = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    if (!live || !orders.current) return;
    // A long cage list may have left the commands or result off screen.
    orders.current.scrollTop = 0;
    orders.current.focus({ preventScroll: true });
    orders.current.scrollIntoView?.({ block: "nearest" });
  }, [live, finished]);
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (event.repeat && event.key === "Enter") event.preventDefault();
    if (event.key === "Escape" && (!live || !duel)) {
      event.stopPropagation();
      event.preventDefault();
      if (!event.repeat) cancel();
    }
    cycleDialogTab(event);
  };
  useEffect(()=>{
    const ctx = canvas.current?.getContext("2d");
    if (!before) { ctx?.clearRect(0, 0, 760, 370); return; }
    if (!beat) { if(ctx)duelScene(ctx,before,undefined,0,reduced,team);return; }
    const start = performance.now();
    let frame = 0;
    const duration = reduced ? 240 : auto ? 385 : 720;
    function tick(now:number){
      const t = Math.min(1,(now-start)/duration);
      if(ctx)duelScene(ctx,before!,beat,t,reduced,team);
      if(t>.4)showImpact(true);
      if(t>=1){setIndex(n=>n+1);showImpact(false);}
      else frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[beat,before,reduced,auto,team]);
  useEffect(()=>{
    if (!auto || beat || done || !duel || closed.current) return;
    const timer = window.setTimeout(()=>{ if (!closed.current) setMoves(m=>[...m,"attack"]); },240);
    return ()=>window.clearTimeout(timer);
  },[duel,auto,beat,done]);
  const command = (move:string) => { if(!beat&&!done&&!auto&&!closed.current)setMoves([...moves,move]); };
  const lead = shown[0];
  const foe = shown[1];
  const ready = !group && lead?.bugName && foe?.bugName && !beat && !done;
  const forecast = ready ? duelForecast(lead, foe, stock?.charged) : null;
  const enemy = ready ? duelForecast(foe, lead) : null;
  const lastRound = completedRounds ? duel?.result.rounds[completedRounds] : undefined;
  const message = (beat?.messages ?? lastRound)?.filter(l => !l.text.startsWith("◆")).map(l => localize(l.text)).join(" ");
  const promote = (id: string) => select([id,...(ids.includes(id) ? ids.filter(k=>k!==id) : ids.slice(1))]);
  return <div className="era-station era-duel-station" data-testid="prompt-menu" role="dialog" aria-modal="true" aria-label="斗虫擂台"
    ref={dialog} tabIndex={-1} onKeyDown={navigate}>
    <header><strong>斗虫擂台　/　{live?`第 ${round} 回合`:"排阵"}</strong>
      <span>{state.master.location}　{duel && nameFieldType(duel.control.field)}</span>
      <span>{training ? TRAINER_MINUTES : DUEL_COST.minutes} 分钟
         {charge && <> · {group ? "全员" : "双方"}体力 −{DUEL_COST.stamina}　气力 −{DUEL_COST.will}</>}</span>
      {(!live || !duel) && onCancel && <button type="button" aria-keyshortcuts="Escape" onClick={cancel}>{live ? "退出对战" : "取消"}</button>}</header>
    <div className="station-layout station-layout--battle">
      <section className="station-stage">
        <div className={group ? "duel-scene duel-scene--group" : "duel-scene"}>
          <canvas width="760" height="370" ref={canvas} aria-label="斗虫战场" />
          {shown.map(side=><Status key={side.player} side={side} group={group} team={team}/>)}
          {!duel && <p role="status">{needed ? `还需选择 ${needed} 位对手` :
            ids.length ? "参赛阵容已变化，请重新选择。" : "从虫笼选择一至三只参战"}</p>}
        </div>
        {duel && <>
          {!live && <p className="station-message" aria-live="polite">{team
            ? "P1 与 P3 同队，对战 P2 与 P4。击败对方全部战虫获胜。"
            : group ? "全员各自为战，最后留在场上的人获胜。" : "首只先发，依次替补。击败对方全部战虫获胜。"}</p>}
          {!live && duel.opening.map(({ id, text }, i) => <small key={i}>{state.charas[id]?.callName}　{text}</small>)}
          {forecast && enemy && <div className="duel-matchup">
            <b>{lead.spd >= foe.spd ? "我方先手" : "对方先手"}</b>
            <span>我方伤害 ×{forecast.multiplier}　对方伤害 ×{enemy.multiplier}</span>
            <small>我方普攻 {forecast.normal.join("–")} · 对方闪避 {forecast.evade}%</small>
            <small>对方普攻 {enemy.normal.join("–")} · 我方闪避 {enemy.evade}%</small>
          </div>}
          {shown.filter(s => s.bugName).map(s => <small key={s.player}>
            {group ? `P${s.player} ` : s.player === 1 ? "我方" : "对方"}技能　{skills(s)}</small>)}
          <details><summary>怎么看等级、克制和伤害？</summary>
            <small>捕获时定级（0–99），斗虫不升级。等级将物种基础三围调整到 80%–130%。G 型体力和攻击 ×1.5，X 型速度 ×1.5。稀有度不直接加伤害。</small>
            <small>地利、当季各让攻击和速度 ×1.2，已计入场上面板。速度高的先攻，同速我方先攻。换虫、回春、蓄力优先执行。</small>
            <small>红克绿、绿克青、青克红，黑白互克。每次克制伤害 ×1.5，可叠乘。预计伤害为命中后的范围，不计额外技能、异常和防守效果。</small>
          </details>
        </>}
        {live && <details><summary>交锋记录　{log.length} 条</summary>
          <ol className="duel-log">{log.map((l,i)=><li key={i}>{localize(l.text)}</li>)}</ol></details>}
      </section>
      <section className="station-orders" ref={orders} tabIndex={-1} aria-label={!live ? "排阵" : finished ? "比赛结果" : "回合指挥"}>
        {!live ? <>
          {match.mode === "trainer" && <div className="duel-select">
            <h2>选择训练师</h2>
            {MUSHI_TRAINERS.map((t, trainer) => <button key={trainer}
              aria-pressed={match.trainer === trainer} onClick={() => choose({ mode: "trainer", trainer })}>
              {t.name}　{"★".repeat(t.level + 1)}</button>)}
            <small>训练赛只消耗时间。对手的队伍已在场上就绪。</small>
          </div>}
          {!!guests.length && <div className="duel-select">
            <h2>参赛方式</h2>
            <button aria-pressed={!group} onClick={() => choose({ mode: "duel" })}>单挑</button>
            <button aria-pressed={match.mode === "royale"} onClick={() => chooseGroup("royale")}>大乱斗</button>
            {guests.length >= 2 && <button aria-pressed={team} onClick={() => chooseGroup("team")}>团队战</button>}
            {group && <>
              <small>{team ? "P3 同伴" : "P2 对手"}　{targetName}　另选{team ? "两" : "一至两"}位对手</small>
              <small aria-live="polite">已选 {match.guests.length} / 2　{needed ? `还差 ${needed} 位对手` :
                match.guests.length === 2 ? "如需更换，请先取消勾选。" : "可以直接出战或再选一位。"}</small>
              <div className="duel-guests" role="group" aria-label="选择对手">
                {guests.map(g => {
                  const slot = match.guests.indexOf(g.id);
                  const selected = slot >= 0;
                  return <button key={g.id} aria-pressed={selected} disabled={!selected && match.guests.length === 2}
                    onClick={() => choose({ mode: match.mode,
                      guests: selected ? match.guests.filter(n => n !== g.id) : [...match.guests, g.id] })}>
                    {selected && `✓ P${team ? 2 + 2 * slot : 3 + slot} `}{g.name}</button>;
                })}
              </div>
            </>}
          </div>}
          <h2>出战顺序　{ids.length} / 3</h2>
          <div className="duel-lineup">{ids.map((id,i)=>{
            const bug=roster.find(r=>r.id===id)?.bug;
            return <div key={id}><span>{i===0?"先发":"替补"+i}　{bug?.name} Lv.{bug?.rank}</span>
              {i>0 && <button aria-label={`将替补${i} ${bug?.name}设为先发`} onClick={()=>promote(id)}>设为先发</button>}
              <button aria-label={`移除${i===0?"先发":"替补"+i} ${bug?.name}`} onClick={()=>select(ids.filter(k=>k!==id))}>×</button></div>;
          })}</div>
          <div><button onClick={()=>select(strongest)}>自动选虫</button>
            <button onClick={()=>select([])}>清空阵容</button></div>
          <small>按体力＋攻击＋速度推荐。{ids.length===3?"已满，选新虫可替换先发。":"点击虫子依次加入。"}</small>
          <div className="station-list duel-roster">{roster.map(({id,bug,score})=><button key={id} aria-pressed={ids.includes(id)}
            onClick={()=>ids.includes(id)?select(ids.filter(k=>k!==id)):ids.length===3?promote(id):select([...ids,id])}>
            <BugIcon num={bug.bugNum} />
            <span>{bug.name}　总值 {score} {ids.includes(id) && `· 已选 ${ids.indexOf(id)+1}`}</span>
            <small>Lv.{bug.rank} · {rankPercent(bug.rank)}%{bug.gType?" G":""}{bug.xType?" X":""}　{localize(bug.type)} · 稀有 {bug.rare}</small>
            <small>体 {bug.maxHp}　攻 {bug.atk}　速 {bug.spd}</small>
            {bug.skl&&<small>{localize(bug.skl)}</small>}</button>)}</div>
          <small>开战前可取消，开战后可快速结算剩余回合。</small>
          <button className="station-go" disabled={!duel} onClick={()=>begin(true)}>出战</button>
          <button disabled={needed > 0 || !roster.length} onClick={()=>submit(true)}>快速斗虫 · 自动选虫并生成文字战报</button>
        </> : !duel ? <p>无法继续当前对战，请退出后重新选择阵容。</p> : finished ? <>
          <h2 role="status">{duel?.won?"胜利":"惜败"} · {completedRounds} 回合</h2>
          {message && <p className="station-message">{message}</p>}
          {group && duel?.battlers.map((b,i) => <small key={b.player}>{sideLabel(b, group, team)}　
            {team ? (duel.ranks[i] === 1 ? "胜利" : "落败") : "第" + duel.ranks[i] + "名"}</small>)}
          {charge && <p>{group ? "全员" : "双方"}体力 −{DUEL_COST.stamina}、气力 −{DUEL_COST.will}。{group ? "参赛角色" : targetName}的虫子今天要休息了。</p>}
          <button className="station-go" onClick={()=>submit(false)}>结束对战</button>
        </> : <>
          <h2>{beat ? (lead?.forfeited ? "已出局 · 观战中" : "交锋中") : <>指挥　{active?.name}{stock?.charged && " · 已蓄力"}</>}</h2>
          <div className="duel-controls">
            <button aria-pressed={auto} disabled={!!lead?.forfeited} onClick={()=>setAuto(!auto)}>{auto?"停止自动":"自动"}</button>
            <button disabled={!beat} onClick={()=>{setIndex(duel.control.beats.length);showImpact(false);}}>跳过演出</button>
            <button onClick={()=>submit(false)}>快速结算</button>
          </div>
          <p className="station-message" role="status">
            {group && beat && beat.actor > 0 && `P${beat.actor}　`}{message || `请选择第 ${round} 回合的行动`}
          </p>
          {lead?.forfeited ? <small>其余选手继续交锋。{team && "同伴获胜时，你也获胜。"}</small> : <>
          {stock && active && <fieldset disabled={!!beat||auto} className="duel-moves">
            <button onClick={()=>command("attack")}>{stock.charged?"蓄力一击":"普通攻击"}<small>{forecast?.normal.join("–")}</small></button>
            <button disabled={!stock.heavy} onClick={()=>command("heavy")}>重击 ×{stock.heavy}<small>{forecast?.heavy.join("–")}</small></button>
            <button disabled={!stock.guard||stock.charged} onClick={()=>command("guard")}>蓄力 ×{stock.guard}<small>减伤 60%</small></button>
            <button disabled={!stock.heal||active.hp>=active.maxHp} onClick={()=>command("heal")}>回春 ×{stock.heal}<small>{forecast && `体力 +${forecast.heal}`}</small></button>
          </fieldset>}
          <small>重击伤害 ×1.45。蓄力当回合减伤 60%，下次攻击翻倍。回春恢复 35% 体力。固定伤害不受倍率影响。</small>
          <h2>换虫　·　消耗一回合</h2>
          <div className="duel-reserves">{player?.bugs.map((bug,i)=>bug?<button key={i} disabled={i===current||!!beat||auto}
            onClick={()=>command(`swap:${i}`)}>{bug.name} Lv.{bug.rank}　{bug.hp}/{bug.maxHp}<small>{localize(bug.type)}　攻 {bug.atk}　速 {bug.spd}</small></button>:null)}</div>
          </>}
        </>}
      </section>
    </div>
  </div>;
}
