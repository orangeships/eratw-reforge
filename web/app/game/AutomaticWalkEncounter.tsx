import { WalkRoute } from "./WalkRoute.js";
import { kojoMentions } from "./kojo-mentions.js";
import { useEffect, useRef, useState } from "react";
import type { GameState, WalkEncounter, WalkSession } from "../../../modernization/runtime/state/game-state.js";
import { skipMoveSteps, walkPassageText, type WalkChoice } from "../../../modernization/runtime/world/skip-move.js";
import { useAiStore } from "../ai/store.js";
import { prepareWalkEncounter, walkPassageFor, type WalkEncounterOpening, type WalkPassage } from "../ai/walk-encounter.js";
import { AsciiWaveStatus } from "./ascii/AsciiEffects.js";

interface Props {
  state: GameState;
  walk: WalkSession;
  route?: readonly string[];
  encounter: WalkEncounter;
  onResolve: (choice: WalkChoice, encounter: WalkEncounter) => void;
  onReply: (encounter: WalkEncounter, opening: string, reply: string) => void;
}

/** An encounter holds the real waypoint while MASTER is still at departure.
 * At a locked door the final step has been charged, but the player is outside. */
export function WalkProgress({ walk, route }: { walk: WalkSession; route?: readonly string[] }) {
  const here = walk.encounter?.location ?? walk.prevLocation;
  const taken = Math.max(0, walk.stepsTaken - (walk.lockedDoor ? 1 : 0));
  const left = skipMoveSteps(walk.remaining);
  const past = route?.[taken] === here && route.at(-1) === walk.dest ? route.slice(0, taken) : [];
  return (
    <div className="walk-progress" data-testid="walk-progress">
      <div className="walk-progress__readout">
        <span>当前位置 · {here.split(":").pop()}　→　{walk.dest.split(":").pop()}</span>
        <span>已行 {taken} 步　还剩 {left} 步</span>
      </div>
      <WalkRoute route={[...past, here, ...walk.remaining, walk.dest]} current={past.length} />
    </div>
  );
}

const PASSAGE_NOTICE_MS = 1_200;

export default function AutomaticWalkEncounter({ state, walk, route, encounter, onResolve, onReply }: Props) {
  const settings = useAiStore(s => s.settings);
  const [result, setResult] = useState<{
    walk: WalkSession;
    settings: typeof settings;
    value: WalkPassage | WalkEncounterOpening;
  }>();
  const advanced = useRef<WalkSession | null>(null);
  const active = result?.walk === walk && result.settings === settings ? result.value : undefined;

  useEffect(() => {
    const controller = new AbortController();
    // Defer the request so React's setup/cleanup rehearsal does not send a second decision.
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      const value = await prepareWalkEncounter(state, encounter, walk.dest, settings, controller.signal);
      if (!controller.signal.aborted) setResult({ walk, settings, value });
    }).catch(error => {
      if (!controller.signal.aborted) {
        console.warn("[eraTW] Walk encounter preparation failed:", error);
        setResult({ walk, settings, value: walkPassageFor(state, encounter) });
      }
    });
    return () => controller.abort();
    // The pause is the owner. Unrelated game-state renders must not restart a request.
  }, [walk, encounter, settings]);

  useEffect(() => {
    if (typeof active !== "string") return;
    const timer = setTimeout(() => {
      if (advanced.current === walk) return;
      advanced.current = walk;
      onResolve(active, encounter);
    }, PASSAGE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [active, onResolve, walk, encounter]);

  const progress = `正在前往${walk.dest.split(":").pop()}…`;
  return (
    <div className="walk-encounter-stack">
      <WalkProgress walk={walk} route={route} />
      <div className="walk-encounter walk-encounter--automatic" data-testid="automatic-walk-encounter">
        {active === undefined ? (
          <AsciiWaveStatus label={progress} />
        ) : typeof active === "string" ? (
          <p className="walk-encounter__text" role="status">{walkPassageText(encounter.name, active)}</p>
        ) : (
          <>
            <div className="walk-encounter__body">
              <strong className="walk-encounter__name">{encounter.name}</strong>
              <p className="walk-encounter__text">{kojoMentions(active.opening, state, encounter.charaNum)}</p>
            </div>
            <div className="walk-encounter__choices">
              {active.replies.map(reply => (
                <button key={reply} type="button" onClick={() => {
                  if (advanced.current === walk) return;
                  advanced.current = walk;
                  onReply(encounter, active.opening, reply);
                }}>{reply}</button>
              ))}
              <button type="button" onClick={() => {
                if (advanced.current === walk) return;
                advanced.current = walk;
                onResolve("continue", encounter);
              }}>继续移动</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
