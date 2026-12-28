import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "./ascii/AsciiEffects.js";

function room(location: string) {
  return location.split(":").at(-1);
}

/** A single axis for map preview, live pauses and the short trail of confirmed hops. */
export function WalkRoute({ route, current }: { route: readonly string[]; current: number }) {
  const rail = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const track = rail.current, here = marker.current;
    if (track && here) track.scrollLeft = here.offsetLeft + (here.offsetWidth - track.clientWidth) / 2;
  }, [current, route.length]);
  return (
    <div ref={rail} className="walk-axis" role="list" aria-label="移动路线" title={route.map(room).join(" › ")}>
      {route.map((location, i) => (
        <span key={i} ref={i === current ? marker : undefined} role="listitem"
          className="walk-axis__stop" data-passed={i < current || undefined}
          aria-current={i === current ? "location" : undefined} title={location}>
          {i > 0 && <span className="ascii-sr-only"> › </span>}
          <span className="walk-axis__node" aria-hidden="true" />
          <span className="walk-axis__name">{room(location)}</span>
        </span>
      ))}
    </div>
  );
}

// SKIP_MOVE settles empty rooms together. Only animate that confirmed segment,
// without scheduling gameplay commands or making the player wait to act again.
export function WalkTrace({ route, from }: { route: string[]; from: number }) {
  const reduced = useReducedMotion();
  const last = route.length - 1;
  const [step, setStep] = useState(from);
  useEffect(() => {
    if (reduced || last <= from) return;
    const delay = Math.min(230, 1050 / (last - from));
    const timers = route.slice(from + 1).map((_, i) =>
      window.setTimeout(() => setStep(from + i + 1), delay * (i + 1)));
    return () => timers.forEach(id => window.clearTimeout(id));
  }, [route, from, last, reduced]);
  const current = reduced ? last : step;
  return (
    <div className="walk-trace" data-testid="walk-trace">
      <WalkRoute route={route} current={current} />
    </div>
  );
}
