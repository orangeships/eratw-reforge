import { useEffect, useRef, useState } from "react";
import type { GeneratedPlayRule } from "../../../modernization/runtime/play/generation.js";
import { liveCommandCatalog } from "../../../modernization/runtime/play/live-command.js";
import type { LivePlayOffer } from "../../../modernization/runtime/play/live-play.js";
import { playGoalText } from "../../../modernization/runtime/play/presentation.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { canGenerateLocalPlay, generateLocalPlayRule } from "../ai/local-play-runtime.js";
import type { AiSettings } from "../ai/types.js";

type RequestResult = { phase: "loading" | "empty" } | { phase: "ready"; proposal: GeneratedPlayRule; goal: string };
type ScopedResult = RequestResult & { state: GameState; settings: AiSettings; offer: LivePlayOffer };

/** A proposal is transient UI data. Moving, changing game state or disabling
 * the provider makes any outstanding result unusable immediately. */
export function useLocalPlayProposal(state: GameState, offer: LivePlayOffer | undefined, settings: AiSettings) {
  const [result, setResult] = useState<ScopedResult>();
  const pending = useRef<AbortController>();
  const enabled = !!offer && canGenerateLocalPlay(settings);
  const current = enabled && result?.state === state && result.settings === settings && result.offer === offer ? result : undefined;
  useEffect(() => () => pending.current?.abort(), [state, offer, settings]);

  function request() {
    if (!enabled || !offer || current?.phase === "loading") return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const scope = { state, offer, settings };
    setResult({ ...scope, phase: "loading" });
    void generateLocalPlayRule(offer, settings, controller.signal, undefined, current?.phase === "ready" ? current.proposal : undefined).then(proposal => {
      if (controller.signal.aborted || pending.current !== controller) return;
      setResult(proposal ? { ...scope, phase: "ready", proposal, goal: playGoalText(proposal.rule, liveCommandCatalog(offer.binding)) }
        : { ...scope, phase: "empty" });
    }).catch(() => {
      if (!controller.signal.aborted && pending.current === controller) setResult({ ...scope, phase: "empty" });
    });
  }

  return { enabled, current, request };
}
