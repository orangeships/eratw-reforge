import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useUiPreferences } from "../../state/ui-preferences.js";

export function useReducedMotion(): boolean {
  const preference = useUiPreferences(s => s.reducedMotion);
  const [reduced, setReduced] = useState(() =>
    typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reduced || preference;
}

export const ASCII_NOISE = "!#$%&*+-/:;<=>?@[]^_{|}~";

const LONG_PAUSE = new Set(Array.from("。！？!?…」』～♪"));
const SHORT_PAUSE = new Set(Array.from("、，,；;：:"));

/** Delay after `ch` is printed. Sentence ends hold longer than commas. */
export function typewriterDelay(ch: string, base: number): number {
  if (LONG_PAUSE.has(ch)) return base * 6;
  if (SHORT_PAUSE.has(ch)) return base * 3;
  return base;
}

/** Base per-character delay. Long lines type faster so a paragraph never stalls the box. */
export function typewriterBase(length: number, backlog = 0): number {
  const base = Math.max(14, Math.min(34, Math.floor(3_200 / Math.max(1, length))));
  return Math.max(6, Math.floor(base / (1 + Math.max(0, backlog))));
}

export interface TypewriterState {
  /** Characters (code units, surrogate-safe) currently visible. */
  shown: number;
  done: boolean;
  complete: () => void;
}

/**
 * Reveals `text` one glyph at a time. The same `key` keeps progress when the
 * text grows (streamed chunks extend the line instead of restarting it).
 */
export function useTypewriter(text: string, options: { key: string; active: boolean; backlog?: number; openingBurst?: number; pace?: (shown: number) => number }): TypewriterState {
  const reduced = useReducedMotion();
  const speed = useUiPreferences(s => s.textSpeed);
  const [progress, setProgress] = useState({ key: options.key, shown: options.active ? 0 : text.length });
  const current = progress.key === options.key ? progress.shown : options.active ? 0 : text.length;
  const enabled = options.active && !reduced && speed > 0;
  const shown = enabled ? Math.min(current, text.length) : text.length;
  const done = shown >= text.length;
  const backlog = options.backlog ?? 0;
  const openingBurst = options.openingBurst ?? 0;
  const pace = options.pace?.(shown) ?? 1;

  useEffect(() => {
    if (progress.key !== options.key) setProgress({ key: options.key, shown: options.active ? 0 : text.length });
  }, [options.key, options.active, progress.key, text.length]);

  useEffect(() => {
    if (!enabled || done || progress.key !== options.key) return;
    const previous = shown > 0 ? text[shown - 1] ?? "" : "";
    const delay = shown === 0 ? 0 : typewriterDelay(previous, typewriterBase(text.length, backlog)) * pace / Math.max(.5, speed);
    const timer = window.setTimeout(() => {
      setProgress((p) => {
        if (p.key !== options.key) return p;
        const code = text.charCodeAt(p.shown);
        const step = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
        const next = p.shown === 0 ? Math.max(step, openingBurst) : p.shown + step;
        return { key: p.key, shown: Math.min(text.length, next) };
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [enabled, done, shown, text, backlog, speed, openingBurst, pace, options.key, progress.key]);

  const complete = useCallback(() => {
    setProgress({ key: options.key, shown: Number.MAX_SAFE_INTEGER });
  }, [options.key]);

  return { shown, done, complete };
}

/** Visual-only glyph at the typing head; changes with each printed character. */
export function noiseGlyph(seed: number): string {
  return ASCII_NOISE[Math.abs(Math.imul(seed + 1, 2654435761) >>> 0) % ASCII_NOISE.length]!;
}

export function TypingHead({ seed }: { seed: number }) {
  return (
    <span className="ascii-type-head" aria-hidden="true">
      <span className="ascii-type-head__noise">{noiseGlyph(seed)}</span>
      <span className="ascii-cursor">_</span>
    </span>
  );
}

/** A short asynchronous status whose full accessible label stays stable. */
export function AsciiWaveStatus({ label }: { label: string }) {
  const reduced = useReducedMotion();
  return (
    <p className="ascii-wave-status" role="status" aria-label={label}>
      {reduced ? <span aria-hidden="true">{label}</span>
        : Array.from(label, (letter, index) => (
          <span key={index} className="ascii-wave-status__letter" aria-hidden="true"
            style={{ "--ascii-wave-index": index % 12 } as CSSProperties}>{letter}</span>
        ))}
    </p>
  );
}

/** Spinner for a reply that has not produced its first glyph yet. */
export function AsciiSpinner({ label }: { label: string }) {
  const reduced = useReducedMotion();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 110);
    return () => window.clearInterval(timer);
  }, [reduced]);
  const frames = "|/-\\";
  return (
    <span className="ascii-spinner">
      <span className="ascii-spinner__frame" aria-hidden="true">[{reduced ? "*" : frames[tick % 4]}]</span>
      {" "}{label}<span className="ascii-spinner__dots" aria-hidden="true">{reduced ? "……" : ".".repeat((tick >> 1) % 4).padEnd(3, " ")}</span>
    </span>
  );
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function formatNumber(value: number, grouped: boolean): string {
  return grouped ? value.toLocaleString() : String(value);
}

/**
 * The text node is always the authoritative value. While a change animates, the
 * text is painted transparent and a CSS overlay (`data-roll`) counts toward it.
 */
export function AsciiNumber({ value, grouped = false, prefix = "", suffix = "" }: { value: number; grouped?: boolean; prefix?: string; suffix?: string }) {
  const previous = useRef(value);
  const valueRef = useRef<HTMLSpanElement | null>(null);
  const [change, setChange] = useState<{ delta: number; sequence: number } | null>(null);
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    const from = previous.current;
    const delta = value - from;
    previous.current = value;
    const el = valueRef.current;
    if (!delta || reduced || !el) return;
    setChange((last) => ({ delta, sequence: (last?.sequence ?? 0) + 1 }));
    const duration = Math.min(700, 260 + Math.log10(Math.abs(delta) + 1) * 120);
    let frame = 0;
    let start: number | null = null;
    const paint = (n: number) => { el.dataset.roll = `${prefix}${formatNumber(n, grouped)}${suffix}`; };
    paint(from);
    el.classList.add("ascii-number__value--rolling");
    const tick = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      paint(Math.round(from + delta * easeOutCubic(t)));
      if (t < 1) frame = requestAnimationFrame(tick);
      else el.classList.remove("ascii-number__value--rolling");
    };
    frame = requestAnimationFrame(tick);
    const timeout = window.setTimeout(() => setChange(null), 1_200);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      el.classList.remove("ascii-number__value--rolling");
    };
  }, [value, reduced, prefix, suffix, grouped]);

  const tone = change ? (change.delta < 0 ? " ascii-number--loss" : " ascii-number--gain") : "";
  return (
    <span className={`ascii-number${tone}`}>
      <span ref={valueRef} className="ascii-number__value">{`${prefix}${formatNumber(value, grouped)}${suffix}`}</span>
      {change && !reduced && (
        <span key={change.sequence} className={`ascii-number__delta${change.delta < 0 ? " ascii-number__delta--loss" : ""}`} data-delta={`${change.delta > 0 ? "+" : ""}${change.delta}`} aria-hidden="true" />
      )}
    </span>
  );
}

/**
 * Solid-block resource bar. When the fill changes, cells step toward the new count;
 * gained cells flash bright, lost cells drain in red.
 */
export function AsciiBar({ fill01, cells, fillChar = "█", emptyChar = ".", segmented = false }: {
  fill01: number; cells: number; fillChar?: string; emptyChar?: string;
  /** Fit the meter to the available space and retain partial cells. */
  segmented?: boolean;
}) {
  const reduced = useReducedMotion();
  const scaled = clampRatio(fill01) * cells;
  const target = segmented ? scaled : Math.round(scaled);
  const [anim, setAnim] = useState({ from: target, shown: target });
  const settled = useRef(target);

  useEffect(() => {
    const from = settled.current;
    settled.current = target;
    if (reduced || target === from) { setAnim({ from: target, shown: target }); return; }
    const direction = target > from ? 1 : -1;
    let n = from;
    let hold = 0;
    setAnim({ from, shown: from });
    const timer = window.setInterval(() => {
      n = Math.abs(target - n) <= 1 ? target : n + direction;
      setAnim({ from, shown: n });
      if (n === target) {
        window.clearInterval(timer);
        hold = window.setTimeout(() => setAnim({ from: target, shown: target }), 360);
      }
    }, Math.max(18, Math.floor(360 / Math.max(3, Math.abs(target - from)))));
    return () => { window.clearInterval(timer); window.clearTimeout(hold); };
  }, [target, reduced]);

  const visible = reduced ? target : anim.shown;
  const from = reduced ? target : anim.from;
  const base = Math.min(from, visible, target);
  const gain = visible > from ? visible - base : 0;
  const loss = visible > target ? visible - Math.max(base, target) : 0;
  const steady = visible - gain - loss;
  if (segmented) {
    return <MeterTrack fill01={visible / cells} cells={cells} gain={gain / cells} loss={loss / cells} />;
  }
  return (
    <span className="ascii-bar" aria-hidden="true">
      [<span className="ascii-bar__filled" style={{ width: `${steady}ch` }}>{fillChar.repeat(steady)}</span>
      {gain > 0 && <span className="ascii-bar__gain" style={{ width: `${gain}ch` }}>{fillChar.repeat(gain)}</span>}
      {loss > 0 && <span className="ascii-bar__loss" style={{ width: `${loss}ch` }}>{fillChar.repeat(loss)}</span>}
      <span className="ascii-bar__empty">{emptyChar.repeat(Math.max(0, cells - visible))}</span>]
    </span>
  );
}

function clampRatio(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** Paint the current fraction directly for real-time meters. AsciiBar supplies
 * the same track with stepped gain/loss feedback for turn-based stats. */
export function MeterTrack({ fill01, cells, gain = 0, loss = 0 }: {
  fill01: number; cells: number; gain?: number; loss?: number;
}) {
  const ratio = clampRatio(fill01);
  const width = (n: number) => `${100 * clampRatio(n)}%`;
  return (
    <span className="ascii-bar ascii-bar--segmented" aria-hidden="true"
      data-empty={ratio === 0 || undefined}
      style={{ "--meter-step": width(1 / Math.max(1, cells)), "--meter-tip": width(ratio) } as CSSProperties}>
      <span className="ascii-bar__ink">
        <span className="ascii-bar__filled" style={{ width: width(ratio - gain - loss) }} />
        {gain > 0 && <span className="ascii-bar__gain" style={{ width: width(gain) }} />}
        {loss > 0 && <span className="ascii-bar__loss" style={{ width: width(loss) }} />}
      </span>
    </span>
  );
}

/** One named stat row shared by the HUD, morning menu and character panels. */
export function StatMeter({ label, value, max, cells = 20 }: {
  label: string; value: number; max: number; cells?: number;
}) {
  const name = label === "気力" ? "气力" : label;
  const ratio = max > 0 ? clampRatio(value / max) : 0;
  return (
    <span className="bar stat-meter" data-stat={name}>
      <span className="bar__label">{name}</span>
      <span className="bar__track" role="progressbar" aria-label={name}
        aria-valuemin={0} aria-valuemax={Math.max(0, max)}
        aria-valuenow={Math.max(0, Math.min(value, max))} aria-valuetext={`${value}/${max}`}>
        <AsciiBar fill01={ratio} cells={cells} segmented />
      </span>
      <span className="bar__num"><AsciiNumber value={value} /><span className="bar__max">/{max}</span></span>
    </span>
  );
}

/** Plain text only. Never interprets authored dialogue as HTML or effect markup. */
export function AsciiText({ text, animate = false, typingKey, renderText = value => value, pace, openingBurst }: {
  text: string; animate?: boolean; typingKey?: string; renderText?: (visible: string) => React.ReactNode;
  pace?: (shown: number) => number; openingBurst?: number;
}) {
  const typed = useTypewriter(text, { key: typingKey ?? text, active: animate, pace, openingBurst });
  if (!animate || typed.done) return <span>{renderText(text)}</span>;
  return (
    <span className="ascii-text">
      <span className="ascii-sr-only">{text}</span>
      <span aria-hidden="true">{renderText(text.slice(0, typed.shown))}<TypingHead seed={typed.shown} /></span>
    </span>
  );
}
