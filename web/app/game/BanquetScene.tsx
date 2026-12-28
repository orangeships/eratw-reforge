import type { BanquetView } from "../../../modernization/runtime/world/banquet-view.js";
import "./banquet-scene.css";

function hour(tick: number) {
  const pad = (value: number) => String(value).padStart(2, "0");
  const minute = ((tick % 1440) + 1440) % 1440;
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

function programmeTime(start: number, tick: number) {
  const day = Math.floor(tick / 1440) - Math.floor(start / 1440);
  return (day > 0 ? "次日 " : day < 0 ? "前一日 " : "") + hour(tick);
}

export function BanquetBanner({ view }: { view: BanquetView }) {
  const beat = view.beats[view.current];
  const caption = view.active && beat ? beat.title : view.phase;
  return (
    <div className="banquet-banner" data-theme={view.templateId} data-testid="banquet-banner">
      <i aria-hidden="true" />
      <div>
        <strong>{view.title}</strong>
        <span>{caption}　·　{view.seats.size} 人在场</span>
      </div>
      <i aria-hidden="true" />
    </div>
  );
}

interface Props {
  view: BanquetView;
  target?: number;
  available: readonly number[];
  onAction?: (command: number) => void;
}

export function BanquetPanel({ view, target, available, onAction }: Props) {
  const selected = target === undefined ? undefined : view.seats.get(target);
  const day = view.day > 1 ? `${view.day} 天后` : view.day === 1 ? "明日" : view.day === 0 ? "今日" : "昨日";
  const next = view.beats[view.current + 1];
  const command = selected?.work ? 304 : 334;
  const actions = selected && !selected.resting ? [
    [command, selected.work ? "帮忙" : "碰杯"], [300, "交谈"],
  ] as const : [];
  const visible = actions.filter(([no]) => available.includes(no));
  return (
    <section className="banquet-panel" aria-label="宴会" data-testid="banquet-panel">
      <h2 className="text-game-panel__heading">
        <span>{view.onsite ? "宴席" : view.title}</span>
        <small>{view.phase}</small>
      </h2>
      {!view.onsite && <p>{view.venue.replace(":", " · ")}　{day} {hour(view.start)}</p>}
      {view.onsite && <>
        <p className="banquet-panel__cue">
          {next && (view.active || view.stage === "preparing")
            ? <>接下来　<time>{programmeTime(view.start, view.start + next.offsetMinutes)}</time>　{next.title}</>
            : view.stage === "cleanup" ? "宾客散去，主人正在善后。" : "席间渐渐静了下来。"}
        </p>
        <div className="banquet-track" aria-hidden="true">{view.beats.map((beat, i) =>
          <span key={beat.id} data-step={i === view.current ? "now" : beat.status} />)}</div>
        {selected?.outfit && <p>衣装　{selected.outfit}</p>}
        {selected && <p className="banquet-panel__focus">{selected.detail}</p>}
        {visible.length > 0 && <div className="banquet-panel__actions">
          {visible.map(([no, label]) => <button type="button" key={no} disabled={!onAction}
            aria-label={`${label} · ${selected!.name}`} onClick={() => onAction?.(no)}>[{label}]</button>)}
        </div>}
      </>}
      <details>
        <summary>{view.onsite ? "查看席次与时刻" : "查看请帖"}</summary>
        {view.hosts && <p>主办　{view.hosts}</p>}
        <p>开宴　{day} {hour(view.start)}　规模 {view.scale}</p>
        <p>预计散席　{programmeTime(view.start, view.closing)}</p>
        {view.supplied && <p>你送来了{view.supplied}十瓶。</p>}
        {view.weatherSensitive && <p>遇恶劣天气中止</p>}
        <ol aria-label="宴会日程">{view.beats.map((beat, i) =>
          <li key={beat.id} aria-current={view.onsite && view.current === i ? "step" : undefined}>
            <time>{programmeTime(view.start, view.start + beat.offsetMinutes)}</time>
            <span>{beat.title}</span>
            {view.onsite && <span>{i === view.current && view.active ? "◆" : beat.status === "completed" ? "✓" : ""}</span>}
          </li>)}</ol>
      </details>
    </section>
  );
}
