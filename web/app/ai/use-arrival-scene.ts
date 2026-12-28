import { useEffect, useRef } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { detectEncounterTransition } from "../../../modernization/runtime/world/first-meeting.js";
import { presentArrivalScene, useGameStateStore } from "../state/game-state-store.js";
import { ambientEligibleCandidates } from "./ambient-eligibility.js";
import { useSceneAmbientStore } from "./ambient-store.js";
import { publishEverydayScene, sceneAvailable } from "./everyday-scene.js";
import { cancelRealtimeAiKojo, generateRealtimeAiKojo, prepareArrivalScene } from "./kojo-runtime.js";
import { currentAiCharacterProfile, currentAiSettings, useAiStore } from "./store.js";
import type { ArrivalTrigger, SceneAmbientSession } from "./types.js";

interface Arrival {
  trigger: ArrivalTrigger;
  location: string;
  tick: number;
  candidates: readonly number[];
  seen: string[];
}

function transition(before: GameState, after: GameState): Arrival | undefined {
  const location = after.master.location;
  const moved = before.master.location !== location;
  const change = detectEncounterTransition(before, after);
  if (change?.kind !== "arrived" && !moved) return;
  if (!location.trim() || ["不在", "外出中", "退場"].includes(location)) return;
  const candidates = change?.kind === "arrived" ? change.candidateCharaNums : [];
  return { trigger: moved ? "player-arrived" : "npc-entered", location, candidates, tick: after.time.tickValue, seen: [] };
}

function speaker(state: GameState, arrival: Arrival) {
  if (!arrival.candidates.length) return currentAiSettings().ambientEnabled ? 0 : undefined;
  const present = ambientEligibleCandidates(state, id => arrival.candidates.includes(id) && currentAiCharacterProfile(id).enabled);
  // Prefer someone already here to a companion who came through the door with us.
  const following = (id: number) => Number(!!state.charas[id]?.state.CFLAG[CFLAG_ID.同行]);
  return present.sort((a, b) => following(a.participantId) - following(b.participantId)
    || b.playerAffinity - a.playerAffinity || a.participantId - b.participantId)[0]?.participantId;
}

function ready(state: GameState, arrival: Arrival, epoch: number) {
  const ui = useGameStateStore.getState();
  const room = useSceneAmbientStore.getState().session;
  return state.master.location === arrival.location && state.time.tickValue === arrival.tick
    && room?.sceneEpoch === epoch && room.location === arrival.location && !room.requestId
    && !ui.loading && !ui.dialogueQueue.length && !ui.pendingPrompt && !ui.pendingKojoChoice
    && !ui.nightCycleStatus?.running && !ui.narrativeDirectorStatus && !useAiStore.getState().continuationPhase
    && !state.narrativeEvents?.some(e => e.status === "ready" || e.status === "active")
    && !state.master.state.CFLAG[CFLAG_ID.睡眠] && !state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]
    && sceneAvailable(state) && currentAiSettings().kojoEnabled;
}

/** Compare only committed rooms. Render-only command staging, initial load,
 * waking, exits, intermediate walk stops and the dismissal of an old reader
 * are not fresh arrivals. Never block the player's next action on a request. */
export function useArrivalScene(session: SceneAmbientSession | null, blocked: boolean,
  afterPaint: (callback: () => void) => () => void) {
  const state = useGameStateStore(s => s.state);
  const loading = useGameStateStore(s => s.loading);
  const directing = useGameStateStore(s => !!s.narrativeDirectorStatus);
  const enabled = useAiStore(s => s.settings.enabled && s.settings.kojoEnabled && s.settings.narrativeEnabled);
  const previous = useRef(state);
  const pending = useRef<Arrival | undefined>(undefined);
  const running = useRef<string | undefined>(undefined);
  const held = useRef(false);

  useEffect(() => {
    function discard() {
      if (running.current) cancelRealtimeAiKojo(running.current);
      running.current = undefined;
      pending.current = undefined;
      held.current = false;
    }
    const before = previous.current;
    if (!state || !before || !session || loading || !enabled || !state.agentRuntime?.settings.masterEnabled) {
      previous.current = loading ? null : state;
      discard();
      return;
    }
    if (state.walkSession) {
      discard();
      return;
    }
    previous.current = state;
    const change = before === state ? undefined : transition(before, state);
    if (change) {
      discard();
      pending.current = change;
      held.current = true;
    }
    const arrival = pending.current;
    if (!arrival) return;
    if (arrival.location !== state.master.location || arrival.tick !== state.time.tickValue
        || !sceneAvailable(state) || (running.current && (blocked || directing))) return discard();
    const ui = useGameStateStore.getState();
    if (ui.dialogueQueue.length) {
      const front = ui.dialogueQueue[0]!;
      if (front.owner === "story" || (front.everyday === "scene" &&
        front.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice))) return discard();
      // Only the person's own visible greeting may be continued.
      if (front.owner !== "command") arrival.seen = front.transcript.flatMap(e => e.kind === "DIALOGUE_LINE" &&
        arrival.candidates.length === 1 && e.charaNum === arrival.candidates[0] ? [e.text] : []).slice(-3);
      return;
    }
    if (blocked || directing || session.location !== arrival.location || session.requestId || running.current) return;
    const epoch = session.sceneEpoch;
    return afterPaint(() => {
      const live = useGameStateStore.getState().state;
      if (!live || !ready(live, arrival, epoch)) return discard();
      const target = speaker(live, arrival);
      if (target === undefined) return discard();
      const { trigger, location } = arrival;
      const request = prepareArrivalScene(live, target, { trigger, sceneEpoch: epoch }, arrival.seen);
      if (!request?.everydayPlan) return discard();
      const { requestId, everydayPlan: plan } = request;
      running.current = requestId;
      void generateRealtimeAiKojo(request).then(lines => {
        const now = useGameStateStore.getState().state;
        if (!now || !lines.length || running.current !== requestId || !ready(now, arrival, epoch)
            || speaker(now, arrival) !== target) return;
        const participantIds = target ? [target] : [];
        if (plan.background) {
          if (!currentAiSettings().ambientEnabled || (!target && lines.some(l => l.form !== "PRINTFORMDL"))) return;
          const ambient = useSceneAmbientStore.getState();
          ambient.startRequest(requestId, { location, trigger, participantIds, kind: "event-echo", mode: "scene-interaction" });
          ambient.completeRequest(requestId, lines.map(l => ({ participantId: target, text: l.text,
            form: l.form === "PRINTFORMDL" ? "action" : "speech" })), Date.now());
        } else if (!presentArrivalScene(request, lines)) return;
        publishEverydayScene(request, lines);
        useAiStore.getState().addInteractionHistory({
          id: requestId, source: "ambient", location, sceneEpoch: epoch, gameTick: arrival.tick, timestamp: Date.now(),
          trigger, mode: "scene-interaction", initiativeKind: plan.background ? "event-echo" : "address-player",
          participantIds, witnessIds: [], visibleLines: lines.map(l => l.text), everydaySource: plan.source,
          ...(!plan.background && { everydayBeat: target }),
        });
      }).catch(() => { /* Optional, no replacement for a rejected scene. */ }).finally(() => {
        if (running.current === requestId) discard();
      });
    });
  }, [state, session, blocked, loading, enabled, directing, afterPaint]);

  useEffect(() => () => {
    if (running.current) cancelRealtimeAiKojo(running.current);
    running.current = undefined;
  }, []);
  return held;
}
