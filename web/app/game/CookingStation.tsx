import { useEffect, useRef, useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { blenderToolBonus, dishByNo } from "../../../modernization/runtime/state/dish-menu.js";
import { itemCount } from "../../../modernization/runtime/state/items.js";
import { cookTechnique, cookingSelection, judgeCooking } from "../../../modernization/runtime/command/handlers/cook.js";
import { pickOneAnswer, type PromptAnswer, type PromptSpec } from "../../../modernization/runtime/command/prompt.js";
import { useReducedMotion } from "./ascii/AsciiEffects.js";
import { drawMeal } from "./pixel/station-art.js";
import "./ascii/stations.css";

interface Props {
  state: GameState;
  target: number;
  spec: PromptSpec;
  selections: readonly (number | string)[];
  onPick: (answer: PromptAnswer) => void;
  onCancel?: () => void;
}

const stages = ["类别", "菜谱", "食材", "预处理", "添加物", "制作"];

export function CookingStation({ state, target, spec, selections, onPick, onCancel }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [query, search] = useState("");
  const [available, filter] = useState(false);
  const [highlight, inspect] = useState<number>();
  const [heat, setHeat] = useState(1);
  const [marks, setMarks] = useState<number[]>([]);
  const [active, start] = useState(false);
  const [paused, pause] = useState(false);
  const [value, update] = useState(0);
  const progress = useRef(0);
  const reduced = useReducedMotion();
  const stage = selections.length;
  const selected = cookingSelection(state, target, selections);
  const shown = spec.options.filter(o => (!available || !o.disabled) && o.label.includes(query.trim()));
  const hovered = stage === 1 ? dishByNo(highlight ?? Number(String(shown.find(o => !o.disabled)?.id ?? shown[0]?.id).slice(5))) : undefined;
  const dish = selected.dish ?? hovered;
  const method = dish && cookTechnique(dish);
  const result = dish && judgeCooking(dish, marks);
  const point = method?.targets[marks.length] ?? 0;
  const radius = method?.radius ?? 0;
  const running = active && !result;
  const finalStep = spec.options.some(o => o.id === "commit:yes");

  function mark() {
    if (!running || paused) return;
    const next = Math.round(progress.current);
    progress.current = 0;
    update(0);
    setMarks([...marks, next]);
  }
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx || !dish || !method) return;
    let raf = 0;
    let last = performance.now();
    function render(now: number) {
      const dt = Math.max(0, Math.min(100, now - last));
      last = now;
      if (running && !paused) {
        progress.current = Math.min(100, progress.current + dt * [32, 55, 84][heat] / 1000);
        update(Math.round(progress.current));
        if (progress.current >= 100) { mark(); return; }
      }
      drawMeal(ctx!, method!.method, dish!.name, method!.cold, running ? heat + 1 : 0,
        reduced ? 0 : now / 1000, marks.reduce((sum, v, i) => sum + Math.max(0, v - method!.targets[i] - radius), 0));
      if (running && !paused) raf = requestAnimationFrame(render);
    }
    render(last);
    return () => cancelAnimationFrame(raf);
  }, [dish, running, heat, paused, marks, reduced]);
  useEffect(() => {
    const hide = () => { if (document.hidden && running) pause(true); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [running]);
  function choose(answer: PromptAnswer) {
    search(""); filter(false); inspect(undefined);
    onPick(answer);
  }
  const back = (n: number) => choose({ kind: "pick_sequence", values: selections.slice(0, n) });
  const options = shown.map(o => {
    const id = Number(String(o.id).split(":")[1]);
    const preview = () => { if (stage === 1) inspect(id); };
    return <button type="button" key={o.id} disabled={o.disabled} title={o.detail}
      onPointerEnter={preview} onFocus={preview} onClick={() => choose(pickOneAnswer(o.id))}>
      {o.id === "commit:yes" ? "直接制作" : o.label}{stage >= 2 && id > 0 && <em> ×{itemCount(state, id)}</em>}
      {o.detail && <small>{o.detail}</small>}
    </button>;
  });
  return <div className="era-station" data-testid="prompt-menu" role="dialog" aria-modal="true" aria-label="料理工作台">
    <header><strong>灶间　/　料理工作台</strong><span>料理 Lv.{selected.skill}　{selected.helper && `助手 · ${selected.helper}`}</span>
      {!active && <button type="button" onClick={onCancel}>取消</button>}</header>
    <nav aria-label="料理分类">{stages.map((label, i) => <button type="button" key={label} disabled={active || i >= stage}
      aria-current={stage === i ? "step" : undefined} onClick={() => back(i)}>{label}</button>)}</nav>
    <div className="station-layout">
      <section className="station-stage" aria-label="料理预览">
        <h2>{dish?.name ?? "今日食单"}</h2>
        {dish ? <canvas width={420} height={260} ref={canvas} aria-label={dish.name} /> :
          <pre className="station-pot">{"　 ♨    ♨    ♨\n ╭─────────────╮\n╶┤  一 期 一 会  ├╴\n ╰─────────────╯\n   ░▒▓▓▒░▓▒░"}</pre>}
        {dish && <p>{dish.type}　·　{dish.time} 分钟　·　保鲜 {dish.maxLimit} 分钟</p>}
        {dish && blenderToolBonus(state, dish.no) > 0 && <small>搅拌机 · 品质 +20（受料理品质上限约束）</small>}
        {dish && <small>{dish.comment || dish.ingredientCategory}</small>}
        {selected.ingredient && <p>主料　{selected.ingredient.name}　等级 {selected.ingredient.rank}</p>}
        {selected.cost && <small>体力 −{selected.cost.stamina}　气力 −{selected.cost.will}
          {selected.drug && `　预处理 · ${selected.drug}`}{selected.additive && `　添加 · ${selected.additive}`}</small>}
      </section>
      <section className="station-orders">
        <h2>{active ? result ? "装盘" : method?.steps[marks.length] : spec.question}</h2>
        {active && method ? result ? <>
          <p className="station-grade">{result.grade}</p>
          <p>{method.steps.map((s,i) => `${s} ${marks[i]} / ${method.targets[i]}`).join("　·　")}</p>
          <p>品质修正 {result.adjustment > 0 ? "+" : ""}{result.adjustment * 20}　·　受品质上限约束</p>
          <button className="station-go" type="button" onClick={() => choose({ kind: "pick_sequence",
            values: [...selections, `heat:${marks.join(":")}`, "commit:yes"] })}>完成制作</button>
        </> : <>
          <small>第 {marks.length + 1} 步 / 2　·　指针进入金色区域时操作</small>
          {marks.length > 0 && <p>{method.steps[0]} · {Math.abs(marks[0] - method.targets[0]) <= radius ? "恰到好处" : marks[0] < method.targets[0] ? "稍早" : "过迟"}</p>}
          <div className="heat-scale" role="meter" aria-label={method.cold ? "进度" : "火候"} aria-valuenow={value}>
            <span style={{ left: `${point - radius}%`, width: `${radius * 2}%` }} /><i style={{ left: `${value}%` }}>┃</i>
          </div>
          <p>{value} / 100　·　目标 {point - radius}～{point + radius}</p>
          <div>{(method.cold ? ["慢", "匀速", "快"] : ["文火", "中火", "旺火"]).map((label,i) =>
            <button key={label} type="button" aria-pressed={heat === i} onClick={() => setHeat(i)}>{label}</button>)}</div>
          <button type="button" className="station-go" disabled={paused} onClick={mark}>{method.steps[marks.length]}</button>
          <button type="button" onClick={() => pause(!paused)}>{paused ? "继续" : "暂停"}</button>
          <button type="button" onClick={() => { start(false); setMarks([]); pause(false); progress.current = 0; update(0); }}>{method.cold ? "重新准备" : "熄火重来"}</button>
        </> : <>
          {stage === 1 && <div className="station-search">
            <input type="search" aria-label="搜索菜谱" value={query} placeholder="搜索菜谱" onChange={e => { search(e.target.value); inspect(undefined); }} />
            <button type="button" aria-pressed={available} onClick={() => { filter(!available); inspect(undefined); }}>只看可做</button>
          </div>}
          {finalStep && <><p>亲手制作需把握两次时机。命中金色区域提高品质，偏差过大会降低品质。直接制作不受时机影响。</p>
            <button className="station-go" type="button" onClick={() => start(true)}>亲手制作</button></>}
          <div className="station-list" key={stage}>{options.length ? options : <p>没有符合条件的菜谱</p>}</div>
          {stage > 0 && <button type="button" onClick={() => back(stage - 1)}>上一步</button>}
        </>}
      </section>
    </div>
  </div>;
}
