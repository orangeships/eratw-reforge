import { useSpringView } from "./spring-view.js";
import { morningReplyView } from "../../../modernization/runtime/world/morning-reply.js";
/**
 * GameClient — the player-facing 3-zone shell.
 *
 * The default surface (per spec): top status / middle scene+portraits /
 * bottom command grid, with the action interaction box (S4) as an
 * overlay. Renders for `screen === "mainGame"`; pre-game and developer
 * screens are other surfaces (4.5E/4.5F).
 *
 * Data flow:
 *   - location = GameState.master.location (changed only via intents, S1).
 *   - scene = SCENES_BY_LOCATION[location]; present立绘 = selectPresentCharas.
 *   - exit button → ISSUE_COMMAND(moveNo) → applyIntent sets location →
 *     this component re-renders the new scene.
 *   - action button → opens the box (UI-only, S4) AND dispatches
 *     ISSUE_COMMAND; the action's events render inside the box.
 *   - escape → closeInteraction (UI-only, never an intent).
 *
 * This component reads the scene-store for the interaction state and
 * the GameState via props; it dispatches intents through `onIntent`
 * (the parent owns the game-state store).
 */

import { GameCommandSurface, PrevCommandFooter } from "./GameCommandSurface.js";
import { BugCatchingMenu, GameCommandPrompt, isInlineCommandPrompt } from "./GameCommandPrompt.js";
import { gameCommandMenu, L3_NARRATIVE_OPENING_COMMAND_NO } from "./game-command-menu.js";
import { ExComToolbar, GameToolPanels, useGameTools } from "./GameTools.js";
import { DateInvitationPanel, GameEventOverlays } from "./GameEventOverlays.js";
import { LockedDoorPanel, PrivateDoorPanel, WalkEncounterCard } from "./WalkEncounterPanels.js";
import { useGameActivities } from "./useGameActivities.js";
import { canHost, hostTableTurn, type TableSeat } from "../ai/table-host.js";
import { canPlayScene } from "../ai/everyday-scene.js";
import { disposeLocalEmbedding, warmLocalEmbedding } from "../ai/local-embedding.js";
import { getLocalMemoryEncoder, warmCharacterMemoryVectors } from "../ai/memory-archive.js";
import { isTimeStopped } from "../../../modernization/runtime/command/h-mode.js";
import { tableBeatOwner } from "../../../modernization/runtime/story/table-turn.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback, type CSSProperties } from "react";
import { useSceneStore } from "../state/scene-store.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { ownsReplyMenu, sceneDuringCommand } from "../state/dialogue-session.js";
import { SCENES_BY_LOCATION } from "./scenes.js";
import { BanquetPanel } from "./BanquetScene.js";
import { banquetView } from "../../../modernization/runtime/world/banquet-view.js";
import SceneView, { SceneRoster } from "./SceneView.js";
import ColoredMapView from "./ColoredMapView.js";
import WorldMapView from "./WorldMapView.js";
import { WalkRoute, WalkTrace } from "./WalkRoute.js";
import AutomaticWalkEncounter, { WalkProgress } from "./AutomaticWalkEncounter.js";
import { currentMapIdForLocation, regionByMapId, REGIONS } from "./regions.js";
import InteractionBox, { buildRadioCharacterEntry } from "./InteractionBox.js";
import SceneDialogueOverlay from "./SceneDialogueOverlay.js";
import HSessionView from "./HSessionView.js";
import DiaryBook, { diaryPages } from "./DiaryBook.js";
import GameStatusBar, { TextGameInfoPanel, type NarrativePursuitSummary } from "./GameStatusBar.js";
import { SceneAmbientPanel, SceneHistoryPanel, SceneMemoPanel } from "./SceneSidebar.js";
import { livePlayView } from "../../../modernization/runtime/play/live-play.js";
import { currentAiCharacterProfile, useAiStore } from "../ai/store.js";
import { AI_CHAT_COMMAND_NO, cancelRealtimeAiKojo } from "../ai/kojo-runtime.js";
import { useSceneAmbient } from "../ai/use-scene-ambient.js";
import { startSceneTraceBatch } from "../ai/scene-traces.js";
import { dismissSceneAmbientForParticipant } from "../ai/ambient-runtime.js";
import { describeNarrativeDirectorStatus } from "../ai/narrative-status.js";
import { useReducedMotion } from "./ascii/AsciiEffects.js";
import { selectPresentCharas } from "../../../modernization/runtime/scene/presence.js";
import { canStartPlayerDate } from "../../../modernization/runtime/world/date-session.js";
import { offeredDateInvitations } from "../../../modernization/runtime/world/date-appointments.js";
import { liveAvailableCommands, isHMode, type CommandAvailabilityMode } from "../../../modernization/runtime/index.js";
import { BugNetReplay } from "./BugNet.js";
import type { NetCast } from "../../../modernization/runtime/state/bug-catching.js";
import { INSECT_TRAP_MODE_ID } from "../../../modernization/runtime/command/handlers/bug-catching.js";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import type {
  DatePlanEvent,
  TrainingSession,
} from "../../../modernization/runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, getCharaCflag } from "../../../modernization/runtime/state/settlement.js";
import {
  mobGirlProfileForCharacter,
} from "../../../modernization/runtime/world/dynamic-characters.js";
import type { WalkChoice, WalkChoiceToken } from "../../../modernization/runtime/world/skip-move.js";
import { privateDoorView } from "../../../modernization/runtime/world/private-door.js";
import { pickOneAnswer, type PromptAnswer } from "../../../modernization/runtime/command/prompt.js";
import type { AgentIntent, IssueCommandIntent, ObservationEvent } from "../../../modernization/schemas/types.js";
import { commandLabel } from "./command-label.js";
import { weatherBackgroundStyle } from "../../../modernization/runtime/weather/background-color.js";
import { findPathForPlayer } from "./pathfind.js";
import GatheringProgress from "./GatheringProgress.js";
import { sceneForPresentation, sceneTimeProse } from "./scene-intro.js";
import { privateRoomDescriptionProse } from "./room-description.js";
import { isNarrativePresentationEvent } from "./player-visible-events.js";
import { eventInstanceKey, eventKey, mergeCommandTranscript, trimSuffixOverlap } from "./event-merge.js";
import { currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import {
  fallbackMobGirlBasePersona,
  generateMobGirlBasePersona,
  mobGirlPersonaKey,
} from "../ai/mob-girl-profile.js";
import { PLAYER_BUILD } from "../player-build.js";
import DialogueAccompanyChoices from "./DialogueAccompanyChoices.js";
import { dialogueAccompanyInvitations, hasDialogueAccompanyPermit } from "../../../modernization/runtime/ai-state/dialogue-action.js";
import "./immersive.css";
import "./h-session.css";

export interface GameClientProps {
  state: GameState;
  /** Presentation experiment enabled only by the development shell. */
  sceneDialogue?: boolean;
  onIntent: (intent: AgentIntent) => void | Promise<void>;
  /** Phase D (实玩反馈 #9): walk a multi-hop map path (SKIP_MOVE) with
   *  pass-through encounters + time cost instead of teleporting. Optional:
   *  when absent, the map walk is a no-op. */
  onWalkPath?: (rooms: string[]) => void | Promise<void>;
  automaticWalkEncounters?: boolean;
  /** Player-build chunk preflight. Movement waits for every character that can
   *  be encountered along these locations so first-meeting remains one-shot. */
  onPrepareKojoForLocations?: (locations: readonly string[]) => Promise<void>;
  /** Phase D slice 2: resolve the current mid-walk encounter (无视/打招呼/停下来). */
  onResolveWalkEncounter?: (choice: WalkChoice, expected?: WalkChoiceToken) => void;
  /** Toggle an Act_COM filter (Parity QA P-1) for the focused target. */
  onToggleFilter?: (toggleId: number, target: number) => void;
  /**
   * Diagnostic tooling may inspect commands with incomplete upstream gates.
   * Player-facing callers must use the default `normal` fail-closed mode.
   */
  commandAvailabilityMode?: CommandAvailabilityMode;
}

type WalkEncounterInfo = NonNullable<NonNullable<GameState["walkSession"]>["encounter"]>;
type WalkEncounterLine = Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }>;

interface ClosingWalkEncounter {
  key: number;
  encounter: WalkEncounterInfo;
  eventLogIndexAtChoice: number;
  /**
   * Records whether more encounters were queued behind this one. UX is
   * identical for both — the card waits for a click either way (no more
   * auto-fade for the last character, see 2026-07-07 实玩反馈). Kept for
   * analytics/debugging only.
   *   - `single` — this was the only/last encounter in the walk.
   *   - `multi` — more encounters queued behind this one.
   * Detection: `state.walkSession.remaining.length` before resolving.
   */
  phase: "single" | "multi";
}

interface SuppressedWalkKojoRange {
  key: number;
  start: number;
  end: number;
  charaNum: number;
}

function isWalkEncounterKojo(
  event: ObservationEvent,
  charaNum: number,
): event is WalkEncounterLine {
  return event.kind === "DIALOGUE_LINE" && event.charaNum === charaNum;
}

function rangeSuppressesWalkKojo(
  range: SuppressedWalkKojoRange,
  event: ObservationEvent,
  index: number,
): boolean {
  return index >= range.start && index < range.end && isWalkEncounterKojo(event, range.charaNum);
}

/**
 * 神社闭环 v2 (刀二) — focused single-map / single-character TRIAL RUN.
 *
 * **Phase 8 Slice 6 (2026-06-20): flipped to `false`.** The trial-run
 * narrowing has served its purpose. The data-driven menu now considers the
 * registered catalog, but normal play surfaces only commands whose generated
 * `@COM_ABLE` audit is complete. Unsupported or missing gates stay hidden;
 * explicit diagnostic callers can still inspect them. Set back to `true` to
 * restore the focused 4-command single-map试运行.
 *
 * With TRIAL_RUN = false:
 *   - complete audited commands are clickable or dynamically blocked;
 *     incomplete commands are omitted from the player-facing grid;
 *   - exits to every built map remain available through the map surfaces;
 *   - the autonomous WorldScheduler tick is driven by SCHEDULER_ON (also
 *     already decoupled + on).
 */
const TRIAL_RUN = false;

/**
 * Parity QA P-9 — faithful TURN-BASED time. The original eraTW advances time
 * ONLY when the player issues a command (`TIME += N` in each command body);
 * there is no real-time autonomous clock. `SCHEDULER_ON = false` keeps the
 * 1500ms NOOP interval OFF, so the clock does NOT drift while the player is
 * idle and does NOT conflict with the player's own actions (a global real-time
 * tick would advance time + move NPCs while the player is reading/deciding,
 * racing the turn-based command path).
 *
 * NPC schedules advance on the COMMAND tick instead: `applyIntent`'s
 * ISSUE_COMMAND path calls `reprojectSchedules` after each time-advancing
 * command, moving every scheduled NPC (霊夢/留琴) to the slot their 24h
 * schedule puts them in at the new in-game time, and emitting the time-of-day
 * band narration + day-end settlement on midnight crossings. So the world
 * "catches up" as the player acts — faithful to the upstream 回合制 model. If
 * an NPC appears frozen, the cause is a command NOT advancing time (a
 * zero-timeCost action), not a missing real-time tick.
 *
 * Set to `true` only for an optional real-time "live world" ambient demo
 * (the autonomous tick path in `runSchedulerTick` is retained).
 */
const SCHEDULER_ON = false;

/**
 * Multi-map travel is driven by the data-backed `REGIONS` catalog and the
 * registered move handlers. Map IDs 0–10 currently have scenes and handlers;
 * map ID 11 remains rendered but disabled until its scene data is authored.
 * This is independent of the two `TRIAL_RUN` gates (autonomous scheduler tick
 * and intimate-action menu).
 */
const OPEN_MULTI_MAP = true;

/** True for a move whose destination is still inside the shrine map. */
function staysInShrine(toLocation: string): boolean {
  return toLocation === "神社" || toLocation.startsWith("神社:");
}

function issueCommand(
  commandNo: number,
  target?: number,
  promptAnswer?: PromptAnswer,
): IssueCommandIntent {
  const intent: IssueCommandIntent = { kind: "ISSUE_COMMAND", actor: 0, commandNo };
  if (target !== undefined) intent.target = target;
  if (promptAnswer !== undefined) intent.promptAnswer = promptAnswer;
  return intent;
}

/**
 * A queued command session can be opened after another owner has finished.
 * Recover its root command from the session transcript instead of opening
 * every queued session as command 0. This keeps command-specific surfaces
 * (notably COM496's radio page) owner-aware across queue transitions.
 */
function commandNoFromDialogueTranscript(
  events: readonly ObservationEvent[] | null,
): number | null {
  const command = events?.find((event) => event.kind === "COMMAND_ISSUED");
  return command?.kind === "COMMAND_ISSUED" ? command.commandNo : null;
}

export default function GameClient(props: GameClientProps) {
  const spring = useSpringView();
  const dialogueQueue = useGameStateStore((s) => s.dialogueQueue);
  const pendingDoorVisit = useGameStateStore(s => s.pendingDoorVisit);
  const commandScene = dialogueQueue[0]?.commandScene;
  const state = useMemo(() => sceneDuringCommand(props.state, commandScene), [props.state, commandScene]);
  const {
    onIntent,
    onWalkPath,
  automaticWalkEncounters = false,
    onPrepareKojoForLocations,
    onResolveWalkEncounter,
    onToggleFilter,
    commandAvailabilityMode = "normal",
  } = props;
  const [closingHSession, setClosingHSession] = useState<Pick<TrainingSession, "target" | "mode" | "startedAtTick"> | null>(null);
  const [hTranscriptStartIndex, setHTranscriptStartIndex] = useState<number | null>(null);
  const [hPortraitCommandNo, setHPortraitCommandNo] = useState<number | null>(null);
  const [hHistoryEvents, setHHistoryEvents] = useState<ObservationEvent[]>([]);
  const hHistoryOwnerRef = useRef<{ target: number; logLength: number } | null>(null);
  const interaction = useSceneStore((s) => s.interaction);
  const openInteraction = useSceneStore((s) => s.openInteraction);
  const closeInteraction = useSceneStore((s) => s.closeInteraction);
  const setScreen = useSceneStore((s) => s.setScreen);
  const reducedMotion = useReducedMotion();

  // P1 typed dialogue queue: the first session owns the active modal.
  // Closing advances the queue; a later arrival/event cannot replace it.
  const clearCompletedDialogueBeforeNavigation = useGameStateStore((s) => s.clearCompletedDialogueBeforeNavigationAction);
  // 问题1 — author DIALOGUE_LINE instance keys whose realtime AI replace succeeded;
  // the immersive history hides them in favour of the AI lines.
  const replacedAuthorLineKeys = useGameStateStore((s) => s.replacedAuthorLineKeys);
  const aiSettings = useAiStore((s) => s.settings);
  const continuationPhase = useAiStore((s) => s.continuationPhase);
  const planning = useAiStore(s => s.settings.personalPlansEnabled);
  const continuationStatus = continuationPhase === "judging" ? planning ? "判断行动与行程" : "判断持续动作"
    : continuationPhase === "voicing" ? "准备角色回应" : undefined;
  const aiDebugEntries = useAiStore((s) => s.debugEntries);
  const narrativeDirectorStatus = useGameStateStore((s) => s.narrativeDirectorStatus);
  const updateAiCharacterProfile = useAiStore((s) => s.updateCharacterProfile);
  const aiEnabled = aiSettings.enabled;
  const memoryEnabled = aiEnabled && state.agentRuntime?.settings.masterEnabled === true;
  useEffect(() => {
    if (!memoryEnabled || typeof Worker === "undefined") return;
    void warmLocalEmbedding();
    return disposeLocalEmbedding;
  }, [memoryEnabled]);
  // Visits follow the AI switch. Household activities only start in the
  // journal, including for saves which used to auto-enable them here.
  useEffect(() => {
    if (!aiEnabled || state.walkSession) return;
    const game = useGameStateStore.getState();
    if (!state.privateAccess?.enabled) game.setPrivateAccessAction(true);
  }, [aiEnabled, !!state.walkSession, state.privateAccess?.enabled]);
  const generatedPersonaKey = Object.entries(state.dynamicCharacters ?? {})
    .filter(([, meta]) => meta.origin === "generated")
    .map(([id, meta]) => `${id}:${meta.seed}:${meta.species}:${meta.encounterRegion}:${meta.lifecycle}:${meta.active ? 1 : 0}`)
    .join("|");

  // Dynamic roles get a deterministic persona immediately, then an optional
  // AI rewrite. The profile lives in the AI sidecar, so it never becomes a
  // second source of truth for character state or settlement.
  useEffect(() => {
    const controllers: Array<{ controller: AbortController; timer: number }> = [];
    for (const [idText, meta] of Object.entries(state.dynamicCharacters ?? {})) {
      if (meta.origin !== "generated") continue;
      const charaNum = Number(idText);
      const candidate = mobGirlProfileForCharacter(state, charaNum);
      if (!candidate) continue;
      const fallback = fallbackMobGirlBasePersona(candidate);
      const personaKey = mobGirlPersonaKey(candidate);
      const existing = currentAiCharacterProfile(charaNum);
      const profileMatches = existing.generatedPersonaKey === personaKey && Boolean(existing.generatedPersona);
      if (!profileMatches) {
        updateAiCharacterProfile(charaNum, {
          generatedPersona: fallback.persona,
          generatedPersonaSource: "fallback",
          generatedPersonaKey: personaKey,
        });
      }
      if (
        !aiSettings.enabled ||
        !aiSettings.kojoEnabled ||
        !aiSettings.baseUrl.trim() ||
        !aiSettings.model.trim() ||
        (profileMatches && existing.generatedPersonaSource === "ai") ||
        (profileMatches && existing.generatedPersonaSource !== "fallback")
      ) continue;

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort("timeout"), aiSettings.timeoutMs);
      controllers.push({ controller, timer });
      void generateMobGirlBasePersona(candidate, aiSettings, controller.signal)
        .then((generated) => {
          if (controller.signal.aborted) return;
          const liveState = useGameStateStore.getState().state;
          if (liveState?.dynamicCharacters?.[charaNum]?.seed !== candidate.seed) return;
          const latest = currentAiCharacterProfile(charaNum);
          if (
            latest.generatedPersonaKey !== personaKey ||
            latest.generatedPersona !== fallback.persona ||
            latest.generatedPersonaSource === "ai"
          ) return;
          updateAiCharacterProfile(charaNum, {
            generatedPersona: generated.persona,
            generatedPersonaSource: "ai",
            generatedPersonaKey: personaKey,
          });
        })
        .catch(() => {
          // The deterministic fallback is already persisted and usable.
        })
        .finally(() => window.clearTimeout(timer));
    }
    return () => {
      for (const { controller, timer } of controllers) {
        window.clearTimeout(timer);
        controller.abort("dynamic character changed");
      }
    };
  }, [
    generatedPersonaKey,
    aiSettings.enabled,
    aiSettings.kojoEnabled,
    aiSettings.baseUrl,
    aiSettings.model,
    aiSettings.apiKey,
    aiSettings.temperature,
    aiSettings.maxTokens,
    aiSettings.timeoutMs,
    updateAiCharacterProfile,
  ]);
  const activeDialogueSession = dialogueQueue[0] ?? null;
  // Keep the completed scene scrollable until the next command, including
  // in builds where ordinary command lines use the modal reader.
  const [holdGmScene, setHoldGmScene] = useState(false);
  useEffect(() => {
    if (activeDialogueSession || interaction.open) setHoldGmScene(!!activeDialogueSession?.gmScene);
  }, [activeDialogueSession?.id, activeDialogueSession?.gmScene, interaction.open]);
  const encounterDialogue = activeDialogueSession?.owner === "encounter";
  const sceneDialogue = encounterDialogue || (props.sceneDialogue === true && !PLAYER_BUILD)
    || !!activeDialogueSession?.gmScene || (holdGmScene && !activeDialogueSession && !interaction.open);
  const [playedNet, setPlayedNet] = useState<string>();
  const replay = activeDialogueSession?.id !== playedNet ? activeDialogueSession?.netReplay : undefined;
  // A continuation may already be queued while the player is still reading
  // the preceding command. Hide its result in both history surfaces until cast.
  const unrevealed = useMemo(() => new Set(dialogueQueue.flatMap(session =>
    session.netReplay && session.id !== playedNet ? session.transcript.map(eventInstanceKey) : [])), [dialogueQueue, playedNet]);
  // 问题1 — cross-session buffer for transcript lines that never enter the
  // eventLog (AI chat turns, AI-replaced kojo lines, kojo choice branches), so
  // the immersive history keeps them after the session closes.
  const [aiHistoryExtras, setAiHistoryExtras] = useState<ObservationEvent[]>([]);
  const prevHistoryLogLengthRef = useRef(state.eventLog.length);
  useEffect(() => {
    if (state.eventLog.length < prevHistoryLogLengthRef.current) {
      // 读档/重置: drop stale lines from a previous save.
      setAiHistoryExtras([]);
    }
    prevHistoryLogLengthRef.current = state.eventLog.length;
  }, [state.eventLog.length]);
  useEffect(() => {
    if (replay || (sceneDialogue && activeDialogueSession?.aiRequestId !== undefined)) return;
    const sessionLines = (activeDialogueSession?.transcript ?? [])
      .filter(isNarrativePresentationEvent);
    if (sessionLines.length === 0) return;
    const bandSet = new Set(sceneBandEventsForPresentation.map(eventKey));
    setAiHistoryExtras((prev) => {
      const existing = new Set(prev.map(eventKey));
      const additions = sessionLines.filter(
        (event) => !bandSet.has(eventKey(event)) && !existing.has(eventKey(event)),
      );
      return additions.length === 0 ? prev : [...prev, ...additions].slice(-200);
    });
    // sceneBandEventsForPresentation derives from state.eventLog; the length
    // keeps this effect from re-running on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, sceneDialogue, activeDialogueSession?.id, activeDialogueSession?.transcript, activeDialogueSession?.aiRequestId, state.eventLog.length]);
  const pendingArrivalEvents = activeDialogueSession?.transcript ?? null;
  const activeDialogueCommandNo = commandNoFromDialogueTranscript(pendingArrivalEvents);
  const offeredDates = offeredDateInvitations(state);
  const offeredDate = offeredDates[0];
  const accompanyInvitation = dialogueAccompanyInvitations(state)[0];
  const clearArrivalPopup = useGameStateStore((s) => s.clearArrivalPopup);
  const pendingKojoChoice = activeDialogueSession?.choice ?? null;
  const resolveKojoChoice = useGameStateStore((s) => s.resolveKojoChoiceAction);
  const turnDiaryPage = useGameStateStore(s => s.turnDiaryPageAction);
  const resolveStoryChoice = useGameStateStore((s) => s.resolveStoryChoiceAction);
  const recoverStoryProgram = useGameStateStore((s) => s.recoverStoryProgramAction);
  const abortStoryProgram = useGameStateStore((s) => s.abortStoryProgramAction);
  const skipStoryProgram = useGameStateStore((s) => s.skipStoryProgramAction);
  const favoriteNarrativeEvent = useGameStateStore((s) => s.favoriteNarrativeEventAction);
  const startNarrativeEvent = useGameStateStore((s) => s.startNarrativeEventAction);
  const startAiChat = useGameStateStore((s) => s.startAiChatAction);
  const respondAccompany = useGameStateStore((s) => s.respondDialogueAccompanyAction);
  const respondPersonalMeeting = useGameStateStore((s) => s.respondPersonalMeetingAction);
  const advancePartnerLedDate = useGameStateStore((s) => s.advancePartnerLedDateAction);
  const appendAiChatBranch = useGameStateStore((s) => s.appendAiChatBranchAction);
  const pendingPrompt = useGameStateStore((s) => s.pendingPrompt);
  const morningReply = morningReplyView(state);
  const togglePortraitKind = useGameStateStore((s) => s.togglePortraitKindAction);
  const setPortraitVariant = useGameStateStore((s) => s.setPortraitVariantAction);
  useEffect(() => {
    const session = state.dateSession;
    if (!session || session.controller !== "partner" || !session.autoAdvance || session.phase !== "active") return;
    if (dialogueQueue.length > 0 || pendingPrompt) return;
    const timer = window.setTimeout(() => { advancePartnerLedDate(); }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    state.dateSession?.eventId,
    state.dateSession?.phase,
    state.dateSession?.itineraryCursor,
    state.dateSession?.autoAdvance,
    dialogueQueue.length,
    pendingPrompt,
    advancePartnerLedDate,
  ]);
  const sleepPresentationRef = useRef<string | null>(null);
  useEffect(() => {
    if (state.storyProgram?.status === "active"
      && !dialogueQueue.some((session) => session.owner === "story")) {
      recoverStoryProgram();
    }
  }, [dialogueQueue, recoverStoryProgram, state.storyProgram?.id, state.storyProgram?.status]);
  const activeStoryArcId = state.storyProgram?.version === 2 ? state.storyProgram.arcId : undefined;
  const activeStoryEventId = state.storyProgram?.version === 2 ? state.storyProgram.eventId : undefined;
  const activeStoryArcPhase = activeStoryArcId
    ? state.storyArcs?.find((arc) => arc.id === activeStoryArcId)?.phase
    : undefined;
  const onArrivalExit = useCallback(() => {
    closeInteraction();
    clearArrivalPopup();
  }, [closeInteraction, clearArrivalPopup]);

  // Phase 8.4 — drive the WorldScheduler. We dispatch a NOOP every
  // 1500ms (matches `MS_PER_TICK` in `runtime/world/clock.ts`); the
  // NOOP path in `apply-intent.ts` calls `runSchedulerTick` which
  // advances the in-game clock and crosses 霊夢's schedule
  // boundaries. We deliberately don't tick while the interaction
  // box is open (the player is reading).
  useEffect(() => {
    // 刀二→Phase 8: the autonomous scheduler tick is now driven by
    // SCHEDULER_ON (decoupled from TRIAL_RUN). We deliberately don't tick
    // while the interaction box is open (the player is reading).
    if (!SCHEDULER_ON || interaction.open || offeredDate || accompanyInvitation || state.festivalEventSession) return;
    const id = setInterval(() => {
      onIntent({ kind: "NOOP", reason: "tick" });
    }, 1500);
    return () => clearInterval(id);
  }, [interaction.open, offeredDate?.id, accompanyInvitation?.requestId, onIntent, state.festivalEventSession]);

  // A sleep request is a queued screen transition, never permission to tear
  // down the command UI. The command/event tail and every owner-aware kojo
  // session must be acknowledged first. Forced exhaustion can be produced by
  // EVENTCOMEND without an already-open box, so its persisted log boundary is
  // used to create one presentation pass before settlement.
  useEffect(() => {
    const session = state.sleepSession;
    if (!session) {
      sleepPresentationRef.current = null;
      return;
    }
    const key = `${session.startedAtTick}:${session.forced ? 1 : 0}:${session.presentationEventLogIndex ?? "legacy"}`;
    if (interaction.open || pendingPrompt !== null || dialogueQueue.length > 0) {
      sleepPresentationRef.current = key;
      return;
    }
    if (sleepPresentationRef.current !== key && session.presentationEventLogIndex !== undefined) {
      sleepPresentationRef.current = key;
      openInteraction(402, Math.min(session.presentationEventLogIndex, state.eventLog.length));
      return;
    }
    setScreen("nightSettlement");
  }, [state.sleepSession, state.eventLog.length, interaction.open, dialogueQueue, pendingPrompt, openInteraction, setScreen]);

  const {
    battleReturn, danmakuExit, setDepartingBattle, farmScreenOpen, beginActivity,
    showBugCatchingMenu, setShowBugCatchingMenu, gatheringProgress, setGatheringProgress,
  } = useGameActivities(state, reducedMotion);

  const location = state.master.location;
  const currentMap = currentMapIdForLocation(location);
  // The global map owns the whole cross-region preparation and execution.
  const [showWorldMap, setShowWorldMap] = useState(false);
  const [worldTravel, setWorldTravel] = useState<{
    destination: number; origin: string; finished: boolean;
  } | null>(null);
  const worldTravelRef = useRef<typeof worldTravel>(null);
  const [worldTravelError, setWorldTravelError] = useState<string>();
  useLayoutEffect(() => () => { worldTravelRef.current = null; }, []);
  useLayoutEffect(() => {
    if (!worldTravel) return;
    // The intent promise can resolve before an AI-owned settlement publishes movement.
    if (props.state.master.location !== worldTravel.origin) {
      setShowWorldMap(false);
    } else if (worldTravel.finished && !dialogueQueue.some(session => session.aiSettlesCommand && session.aiRequestId)) {
      setWorldTravelError("未能前往目的地，请重新选择。");
    } else {
      return;
    }
    worldTravelRef.current = null;
    setWorldTravel(null);
  }, [props.state.master.location, dialogueQueue, worldTravel]);
  const previousLocation = useRef(location);
  const [mapArrival, setMapArrival] = useState<{
    from: number; to: number; fromSceneId?: string; location: string;
  } | null>(null);
  useLayoutEffect(() => {
    const before = previousLocation.current;
    previousLocation.current = location;
    const previousMap = currentMapIdForLocation(before);
    if (reducedMotion) {
      setMapArrival(null);
    } else if (previousMap !== null && currentMap !== null && previousMap !== currentMap) {
      setMapArrival({ from: previousMap, to: currentMap,
        fromSceneId: showWorldMap ? undefined : SCENES_BY_LOCATION[before]?.id, location });
    } else if (before !== location) {
      setMapArrival(null);
    }
  }, [location, currentMap, reducedMotion, showWorldMap]);
  useEffect(() => {
    if (mapArrival === null) return;
    const timer = window.setTimeout(() => setMapArrival(null), 1250);
    return () => window.clearTimeout(timer);
  }, [mapArrival]);
  const scene = SCENES_BY_LOCATION[location] ?? null;
  const present = useMemo(() => selectPresentCharas(state, location), [state, location]);
  const renderedScene = useMemo(() => sceneForPresentation(scene, state, present), [scene, state, present]);
  // `_ROOM_DESCRIPTION` personal kojo — when standing inside a chara's own
  // room, append the owner's room-description prose to the ambient layer
  // (upstream `@情景描写` → `K{n}_ROOM_DESCRIPTION`, ANOTHER_TALK.ERB:1023).
  const sceneRouter = currentIntentDeps().router;
  const sceneRouterRevision = "preparationRevision" in sceneRouter ? sceneRouter.preparationRevision : undefined;
  const roomDesc = useMemo(() => renderedScene
    ? privateRoomDescriptionProse(state, location, sceneRouter)
    : null, [renderedScene, state, location, sceneRouter, sceneRouterRevision]);
  const finalScene =
    renderedScene && roomDesc
      ? {
          ...renderedScene,
          ambientProse: [renderedScene.ambientProse, roomDesc].filter(Boolean).join("\n"),
        }
      : renderedScene;
  const allExits = scene?.exits ?? [];
  const exits =
    TRIAL_RUN && !OPEN_MULTI_MAP ? allExits.filter((e) => staysInShrine(e.toLocation)) : allExits;
  // Multi-map interaction. The action menu is shown whenever
  // ANY NPC (charaNum > 0) is present, not just 霊夢: village residents
  // (慧音/阿求/小鈴/…) become interactable in their own map. The player
  // picks the active target by clicking a portrait; we auto-default to
  // the first present NPC and fall back when the current target leaves.
  const presentNpcs = present.filter((c) => c.charaNum > 0);
  const hasNpc = presentNpcs.length > 0;
  // Slice 8 — the colored map exists for shrine, village, temple, koumakan,
  // and the 竹林 field map (mapId=4: 永遠亭 / 迷途竹林 / 夢幻館). The 竹林
  // prefixes were missing here (2026-07-04), so inside 竹林 the player had no
  // map button AND no 外出 button (canUseGoOut = hasMap), which
  // trapped them in the field — they could only walk back to the entrance
  // room by room.
  const hasMap = currentMap !== null;
  const [showMap, setShowMap] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<number | undefined>(activeDialogueSession?.returnTarget);
  const [historyOpen, setHistoryOpen] = useState(false);
  const tools = useGameTools();
  const { excomPanel, setExcomPanel, setCommissionPopupChara, setShowAiSettings } = tools;
  const [aiChatDraftOpen, setAiChatDraftOpen] = useState(false);
  // The story panel lives on the status bar's circled ! and is closed until
  // asked for — an always-open version of this is the banner it replaced.
  const [narrativePanelOpen, setNarrativePanelOpen] = useState(false);
  const walkEncounterCloseSeq = useRef(0);
  const [closingWalkEncounter, setClosingWalkEncounter] =
    useState<ClosingWalkEncounter | null>(null);
  const requestedWalk = useRef<string[]>([]);
  const lastWaypoint = useRef(0);
  const [preparingWalk, setPreparingWalk] = useState<string[] | null>(null);
  const [arrival, setArrival] = useState<{ route: string[]; from: number } | null>(null);
  const walking = state.walkSession;
  useEffect(() => {
    setArrival(null);
    if (closingWalkEncounter) return;
    if (walking) {
      lastWaypoint.current = walking.stepsTaken - (walking.lockedDoor ? 1 : 0);
      return;
    }
    const route = requestedWalk.current;
    requestedWalk.current = [];
    const from = lastWaypoint.current;
    lastWaypoint.current = 0;
    const reached = route.lastIndexOf(location);
    if (reached < 1) return;
    setArrival({ route: route.slice(0, reached + 1), from: Math.min(from, reached) });
    const timer = window.setTimeout(() => setArrival(null), 2050);
    return () => window.clearTimeout(timer);
  }, [location, walking, closingWalkEncounter]);
  const [suppressedWalkKojoRanges, setSuppressedWalkKojoRanges] =
    useState<SuppressedWalkKojoRange[]>([]);

  // Auto-default + stale fallback: if there's no selection, or the
  // selected NPC is no longer present (they walked away / we moved),
  // fall back to the first present NPC. `selectedTarget` persists when
  // the player navigates the action menu so the chosen NPC stays target.
  const presentNpcIds = new Set(presentNpcs.map((c) => c.charaNum));
  const targetStale =
    selectedTarget === undefined || !presentNpcIds.has(selectedTarget);
  // A persisted H session owns its target. Do not wait for the ephemeral
  // React selection to be rebuilt after a save/load or browser refresh: the
  // H controls, status panel, and portrait highlight must all recover from
  // the authoritative TrainingSession.
  const persistedTrainingTarget = state.training?.target;
  const trainingTargetPresent = persistedTrainingTarget !== undefined &&
    state.charas[persistedTrainingTarget]?.location === state.master.location
    ? persistedTrainingTarget
    : undefined;
  const actionTarget = trainingTargetPresent ?? (targetStale
    ? presentNpcs[0]?.charaNum
    : selectedTarget);
  const memoryHead = actionTarget && state.agentRuntime?.memoryArchive?.heads[actionTarget];
  const prepareMemory = memoryEnabled && !state.training && !state.sleepSession && !isTimeStopped(state);
  useEffect(() => {
    if (!prepareMemory || !actionTarget || !memoryHead || typeof Worker === "undefined") return;
    const controller = new AbortController();
    const { signal } = controller;
    // A new speaker or archive head can prepare the first batch while
    // the player reads. Nothing here waits on, or commits, a game action.
    void warmLocalEmbedding().then(ready => {
      if (ready && !signal.aborted) return warmCharacterMemoryVectors(state.agentRuntime, actionTarget,
        "", getLocalMemoryEncoder(), { dayIndex: state.time.dayIndex, tick: state.time.tickValue, signal,
          includeWorldEvidence: true, documentBatch: 4 });
    }).catch(() => {});
    return () => controller.abort();
  }, [prepareMemory, actionTarget, memoryHead]);
  useEffect(() => { setShowBugCatchingMenu(false); }, [location, actionTarget]);
  const walkEncounter = state.walkSession?.encounter;
  const automaticWalk = automaticWalkEncounters && walkEncounter ? state.walkSession : null;
  // A locked 私室 reached at the end of a walk → 潜入/算了 prompt (@潜入房間).
  const lockedDoor = state.walkSession?.lockedDoor;
  const doorView = privateDoorView(state);
  const awaitingDoor = !!pendingDoorVisit && pendingDoorVisit === state.walkSession?.privateDoor;
  // Any open walk encounter (choice OR result card), locked-door prompt, or
  // NPC date invitation blocks commands until the player resolves it.
  const stageBlocked =
    Boolean(commandScene) ||
    Boolean(pendingKojoChoice?.commandReplay) ||
    pendingKojoChoice?.kind === "date-confession" ||
    (sceneDialogue && interaction.open) ||
    walkEncounter !== undefined ||
    closingWalkEncounter !== null ||
    lockedDoor !== undefined ||
    doorView !== undefined ||
    offeredDate !== undefined ||
    accompanyInvitation !== undefined;
  // Reading/closing the previous dialogue stays available. Keep commands
  // visible but disabled until the follow-up is published or abandoned.
  const movementBlocked = stageBlocked || !!continuationPhase || worldTravel !== null;
  const hMode = actionTarget !== undefined ? isHMode(state, actionTarget) : false;
  // Legacy entry and the final transcript also own the stage until it returns.
  const trainingMovementLocked = !!state.training || hMode || !!closingHSession;
  const effectiveRootCommandNo = activeDialogueCommandNo ?? interaction.rootCommandNo;
  const radioInteractionActive =
    interaction.open &&
    effectiveRootCommandNo === 496;
  const npcChatTarget = activeDialogueSession?.npcCommandNo === 300 && !activeDialogueSession.gmScene && aiEnabled
    && activeDialogueSession.aiCharaNum && currentAiCharacterProfile(activeDialogueSession.aiCharaNum).enabled
    ? activeDialogueSession.aiCharaNum : undefined;
  const playableMenu = interaction.open && activeDialogueSession?.everyday && ownsReplyMenu(activeDialogueSession)
    && !activeDialogueSession.storyChoiceGrant && !pendingPrompt
    && dialogueQueue.length === 1 && !continuationPhase && !hMode
    && canPlayScene(props.state, activeDialogueSession.aiCharaNum, activeDialogueSession.everyday)
    && activeDialogueSession.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.charaNum === activeDialogueSession.aiCharaNum)
    ? activeDialogueSession : undefined;
  const aiChatInteractionActive =
    interaction.open &&
    (effectiveRootCommandNo === AI_CHAT_COMMAND_NO || npcChatTarget !== undefined);
  const radioUnderstood = (state.master.state.ABL[ABL_ID.教養] ?? 0) >= 2;
  const formalAmbientBlock =
    interaction.open || dialogueQueue.length > 0 || pendingPrompt !== null || pendingKojoChoice !== null || Boolean(state.festivalEventSession);
  const occupiedOutsideTools =
    showMap ||
    showWorldMap ||
    movementBlocked ||
    tools.popupOpen ||
    showBugCatchingMenu ||
    gatheringProgress !== null ||
    danmakuExit ||
    Boolean(
      state.outingEventSession ||
      morningReply ||
      state.mobGirlMemorySession ||
      state.mobMealSession ||
      state.festivalEventSession ||
      state.sleepSession ||
      state.danmakuBattle ||
      state.fishingGame ||
      state.stoneContestSession ||
      farmScreenOpen,
    );
  const exclusiveAmbientBlock = occupiedOutsideTools || excomPanel !== null;
  useEffect(() => {
    if (!aiSettings.enabled || !aiSettings.sceneTracesEnabled || formalAmbientBlock || exclusiveAmbientBlock
      || state.sceneTraces?.attemptedDay === state.time.dayIndex) return;
    const timer = window.setTimeout(() => startSceneTraceBatch(useGameStateStore), 250);
    return () => window.clearTimeout(timer);
  }, [state, aiSettings, formalAmbientBlock, exclusiveAmbientBlock]);
  const ambientEntry = useSceneAmbient({
    state,
    router: currentIntentDeps().router,
    formalInteractionActive: formalAmbientBlock,
    exclusiveSurfaceActive: exclusiveAmbientBlock,
    preserveEntryWhileFormal: radioInteractionActive,
  });
  const resultWalkEncounter = closingWalkEncounter;
  const visibleWalkEncounter = resultWalkEncounter?.encounter ?? walkEncounter;
  const sceneBandEventsForPresentation = useMemo(() => {
    const activeSuppressionRanges = [
      ...suppressedWalkKojoRanges,
      ...(closingWalkEncounter
        ? [{
            key: closingWalkEncounter.key,
            start: closingWalkEncounter.eventLogIndexAtChoice,
            end: state.eventLog.length,
            charaNum: closingWalkEncounter.encounter.charaNum,
          }]
        : []),
    ];
    const sceneBandEvents =
      activeSuppressionRanges.length === 0
        ? state.eventLog
        : state.eventLog.filter(
            (event, index) =>
              !activeSuppressionRanges.some((range) =>
                rangeSuppressesWalkKojo(range, event, index),
              ),
            );
    // Player surfaces keep narrative/dialogue/movement prose and remove
    // internal bookkeeping rows that are useful to creators but distracting
    // to players.
    return sceneBandEvents.filter(event => isNarrativePresentationEvent(event)
      && (!unrevealed.size || !unrevealed.has(eventInstanceKey(event))));
  }, [state.eventLog, suppressedWalkKojoRanges, closingWalkEncounter, unrevealed]);
  // 问题1 — immersive history merge: the full eventLog narrative stream plus
  // transcript-only lines (AI chat / AI-replaced kojo / choice branches).
  // fullAiKojo replace-authored successes hide their author DIALOGUE_LINEs so
  // the history shows the AI output instead of the original kojo.
  const immersiveHistoryEvents = useMemo(() => {
    const suppressed = new Set(replacedAuthorLineKeys);
    const band = sceneBandEventsForPresentation.filter(
      (event) =>
        !(event.kind === "DIALOGUE_LINE" && event.origin !== "ai" && suppressed.has(eventInstanceKey(event))),
    );
    const sessionPart = (replay || (sceneDialogue && activeDialogueSession?.aiRequestId !== undefined) ? [] : activeDialogueSession?.transcript ?? [])
      .filter(isNarrativePresentationEvent);
    const trimmedBand = trimSuffixOverlap(band, sessionPart);
    const sessionKeys = new Set(sessionPart.map(eventKey));
    const bandKeys = new Set(trimmedBand.map(eventKey));
    const extras = aiHistoryExtras.filter(
      (event) => !bandKeys.has(eventKey(event)) && !sessionKeys.has(eventKey(event)),
    );
    // Transcript-only lines are captured after the owning event is published.
    // Appending them blindly made an earlier movement line appear at the very
    // bottom of history. Reconstruct chronological order before the panel's
    // rolling window is applied; stable index order preserves same-tick prose.
    return [...trimmedBand, ...extras, ...sessionPart]
      .map((event, index) => ({ event, index }))
      .sort((a, b) => a.event.timestamp - b.event.timestamp || a.index - b.index)
      .map(({ event }) => event);
  }, [replay, sceneBandEventsForPresentation, sceneDialogue, activeDialogueSession?.transcript, activeDialogueSession?.aiRequestId, aiHistoryExtras, replacedAuthorLineKeys]);
  const walkEncounterKojoLines =
    closingWalkEncounter === null
      ? []
      : state.eventLog
          .slice(closingWalkEncounter.eventLogIndexAtChoice)
          .filter((event): event is WalkEncounterLine =>
            isWalkEncounterKojo(event, closingWalkEncounter.encounter.charaNum),
          );

  // Result-card UX (2026-07-07 实玩反馈): BOTH single and multi cards
  // wait for the player to click them. The earlier auto-fade timer for
  // `single` (the last encounter) was jarring — the last character
  // disappeared after ~1s while the player was still reading. Now the
  // card sticks until clicked (handleAdvanceWalkEncounterResult) for
  // either phase.

  useEffect(() => {
    if (!closingWalkEncounter) return;
    if (state.eventLog.length <= closingWalkEncounter.eventLogIndexAtChoice) return;
    const range: SuppressedWalkKojoRange = {
      key: closingWalkEncounter.key,
      start: closingWalkEncounter.eventLogIndexAtChoice,
      end: state.eventLog.length,
      charaNum: closingWalkEncounter.encounter.charaNum,
    };
    setSuppressedWalkKojoRanges((ranges) => {
      const existing = ranges.find((r) => r.key === range.key);
      if (
        existing &&
        existing.start === range.start &&
        existing.end === range.end &&
        existing.charaNum === range.charaNum
      ) {
        return ranges;
      }
      return [...ranges.filter((r) => r.key !== range.key), range].slice(-12);
    });
  }, [
    closingWalkEncounter?.key,
    closingWalkEncounter?.eventLogIndexAtChoice,
    closingWalkEncounter?.encounter.charaNum,
    state.eventLog.length,
  ]);

  const menu = gameCommandMenu(state, actionTarget, hMode, commandAvailabilityMode);
  const { filterTarget, readyNarrativeEvent, gridActions, filterButtons, hExitControls } = menu;
  // A legacy/just-entered H state can have the authoritative H flag before the
  // first command creates TrainingSession. Keep that real runtime mode visible.
  const hPresentationSession = state.training ?? (hMode && actionTarget !== undefined
    ? { target: actionTarget, mode: "h" as const, startedAtTick: state.time.tickValue }
    : closingHSession);
  const hPresentationClosing = !state.training && !hMode && closingHSession !== null;
  // H owns queued dialogue inline. Opening the modal here would fight the
  // H effect below, repeatedly opening/closing it until React tears down.
  useEffect(() => {
    if (hPresentationSession || interaction.open) return;
    if (pendingArrivalEvents?.length || pendingKojoChoice || activeDialogueSession?.aiRequestId !== undefined) {
      openInteraction(activeDialogueCommandNo ?? 0, state.eventLog.length);
    }
  }, [hPresentationSession, pendingArrivalEvents, pendingKojoChoice, activeDialogueSession?.aiRequestId, activeDialogueCommandNo, interaction.open, openInteraction, state.eventLog.length]);
  const dialoguePresentationOwner = useRef<{ id: string; interaction: typeof interaction } | null>(null);
  useEffect(() => {
    const previousOwner = dialoguePresentationOwner.current;
    dialoguePresentationOwner.current = activeDialogueSession && interaction.open
      ? { id: activeDialogueSession.id, interaction } : null;
    // Cancellation/load/owner withdrawal can clear the queue without going
    // through this component's onArrivalExit. Its UI shell must end as well.
    // An unbound shell may still be preparing a command or AI-chat draft.
    if (previousOwner !== null && activeDialogueSession === null && interaction.open
      && previousOwner.interaction === interaction && !aiChatDraftOpen && pendingPrompt === null) {
      closeInteraction();
    }
  }, [activeDialogueSession, interaction, aiChatDraftOpen, pendingPrompt, closeInteraction]);
  useEffect(() => {
    if (!hPresentationSession) {
      setHTranscriptStartIndex(null);
      setHPortraitCommandNo(null);
      setHHistoryEvents((history) => history.length ? [] : history);
      hHistoryOwnerRef.current = null;
      return;
    }
    const previousOwner = hHistoryOwnerRef.current;
    if (previousOwner && (previousOwner.target !== hPresentationSession.target || state.eventLog.length < previousOwner.logLength)) {
      setHHistoryEvents([]);
      setHTranscriptStartIndex(state.eventLog.length);
      setHPortraitCommandNo(null);
    }
    hHistoryOwnerRef.current = { target: hPresentationSession.target, logLength: state.eventLog.length };
    const initialIndex = interaction.open
      ? Math.min(interaction.eventLogIndexAtOpen, state.eventLog.length)
      : state.eventLog.length;
    if (hTranscriptStartIndex === null) setHTranscriptStartIndex(initialIndex);
    if (hPortraitCommandNo === null) {
      const transcriptIndex = hTranscriptStartIndex ?? initialIndex;
      const issued = [...state.eventLog.slice(transcriptIndex)].reverse().find(
        (event): event is Extract<ObservationEvent, { kind: "COMMAND_ISSUED" }> => event.kind === "COMMAND_ISSUED",
      );
      if (issued) setHPortraitCommandNo(issued.commandNo);
    }
    // A legacy command can have opened the modal just before the H session
    // flag committed. H owns the display now, so discard only that UI shell.
    if (interaction.open) closeInteraction();
  }, [
    hPresentationSession?.target,
    hPresentationSession?.startedAtTick,
    hTranscriptStartIndex,
    hPortraitCommandNo,
    interaction.open,
    interaction.eventLogIndexAtOpen,
    closeInteraction,
    state.eventLog,
  ]);
  const aiChatAvailable = aiEnabled && filterTarget > 0 && currentAiCharacterProfile(filterTarget).enabled;
  // The story the status bar reports on. A resolved or cancelled story is over
  // and says nothing; an expired one is still worth showing once, so the player
  // learns the scene they were told about has passed rather than watching it
  // silently disappear.
  const narrativePursuit = useMemo<NarrativePursuitSummary | null>(() => {
    const tracked = (state.narrativeEvents ?? [])
      .filter((event) => event.status === "scheduled" || event.status === "ready" || event.status === "active" || event.status === "missed" || event.status === "expired")
      .sort((left, right) => left.windowStartTick - right.windowStartTick || left.id.localeCompare(right.id));
    // A live story outranks a missed one: the player can still act on it.
    const live = tracked.filter((event) => event.status !== "expired" && event.status !== "missed");
    const chosen = live[0] ?? tracked[tracked.length - 1];
    if (!chosen) return null;
    const names = chosen.participantIds
      .filter((id) => id !== 0)
      .map((id) => state.charas[id])
      .map(slot => slot?.callName || slot?.name).filter(Boolean);
    return {
      id: chosen.id,
      hint: chosen.status === "expired" || chosen.status === "missed"
        ? "好像已经错过了什么，之后再留意一下吧。"
        : names.length > 1 ? `${names.join("、")}似乎正忙着什么。`
        : names.length === 1 ? `好像${names[0]}要找你，不妨留意一下。`
        : "好像附近有些事件，不妨留意一下。",
      state: chosen.status === "active" ? "active" : chosen.status === "expired" || chosen.status === "missed" ? "missed" : "waiting",
      count: Math.max(1, live.length),
    };
  }, [state.narrativeEvents, state.charas]);
  // What the L3 director is doing right now. During pre-authoring there is no
  // event yet — this readout is the only way the player can tell "the director
  // is working" or "a window is promised, go there" apart from silence.
  const narrativeDirector = useMemo(
    () => describeNarrativeDirectorStatus(state, narrativeDirectorStatus, aiDebugEntries),
    [state, narrativeDirectorStatus, aiDebugEntries],
  );
  // Collect available room-move commands from scene exits for the map view
  // (same trial-run filtering as the on-screen exits).
  // Parity QA P-22 — when a colored map exists, WITHIN-MAP destinations are
  // reached by clicking map cells (not flat-listed as buttons). Only CROSS-MAP
  // 外出 destinations (a different map root the map can't render as a cell)
  // stay as buttons. The map root is the part before ":" (神社 / 人間之里).
  const mapRoot = location.split(":")[0]!;
  const withinMapExits = exits.filter((e) => e.toLocation.split(":")[0] === mapRoot);
  // 外出 (P-22 follow-up): cross-map destinations no longer render as inline
  // Ex_COM buttons — they're reached through the global world map (the 外出
  // button below, faithful to COM405 → @OTHERREGIONS). The grid keeps only
  // within-map rooms the colored map can't render as a clickable cell
  // (神社:自室 has no upstream colored-map number). Unmapped areas have no
  // such rooms, so their grid is empty — their cross-map exit is covered by
  // 外出 too.
  const unnumberedRoomExits = withinMapExits.filter((e) => e.toLocation === "神社:自室");
  const gridExits = hasMap ? unnumberedRoomExits : [];
  const actualCompanions = Object.values(state.charas).filter((slot) => getCharaCflag(state, slot.charaNum, CFLAG_ID.同行) > 0);
  const dateEntry = actualCompanions.length === 1 && canStartPlayerDate(state, actualCompanions[0]!.charaNum).ok;
  const moveCommands = withinMapExits.map((e) => ({
    commandNo: e.commandNo,
    toLocation: e.toLocation,
    label: e.label,
  }));

  const handleExit = (commandNo: number): void => {
    if (movementBlocked || trainingMovementLocked) return;
    const destination = exits.find((exit) => exit.commandNo === commandNo)?.toLocation;
    const move = (): void => {
      if (destination) requestedWalk.current = [location, destination];
      onIntent(issueCommand(commandNo));
    };
    if (!destination || !onPrepareKojoForLocations) move();
    else void onPrepareKojoForLocations([destination]).then(move).catch((error) => {
      console.warn("[eraTW] movement kojo preflight failed:", error);
    });
  };

  // Map click → move, then auto-return to the scene view (the player asked
  // for "click a spot and go there" — not "click then manually close the map").
  const handleMapMove = (commandNo: number): void => {
    if (movementBlocked || trainingMovementLocked) return;
    const destination = commandNo === 10703
      ? state.homeLocation
      : moveCommands.find((move) => move.commandNo === commandNo)?.toLocation;
    const move = (): void => {
      if (destination) requestedWalk.current = [location, destination];
      onIntent(issueCommand(commandNo));
    };
    if (!destination || !onPrepareKojoForLocations) move();
    else void onPrepareKojoForLocations([destination]).then(move).catch((error) => {
      console.warn("[eraTW] map kojo preflight failed:", error);
    });
    setShowMap(false);
  };

  // Map click → walk a full multi-hop path to a clicked room (实玩反馈 #9,
  // Phase D). Instead of teleporting (or silently issuing N per-hop intents),
  // run ONE faithful SKIP_MOVE: walk the route, narrate who you pass in each
  // intermediate room, and pay the time cost once. `rooms` is the ordered
  // [first hop … destination] room list from ColoredMapView's pathfind.
  const handleMapPath = (rooms: string[]): void => {
    if (movementBlocked || trainingMovementLocked) return;
    if (onWalkPath) {
      const route = [location, ...rooms];
      setArrival(null);
      requestedWalk.current = route;
      try {
        const result = onWalkPath(rooms);
        if (result && typeof result.then === "function") {
          setPreparingWalk(route);
          void result.catch((error) => {
            if (requestedWalk.current === route) requestedWalk.current = [];
            console.warn("[eraTW] map path kojo preflight failed:", error);
          }).finally(() => setPreparingWalk(pending => pending === route ? null : pending));
        }
      } catch (error) {
        requestedWalk.current = [];
        console.warn("[eraTW] map path failed:", error);
      }
    }
    setShowMap(false);
  };

  // 外出 / 移動至其他地域 → pick a region on the world map → cross-map move
  // (10701/10702/10703). The handler deposits the master at the region
  // entrance, then we return to the scene view.
  const handleWorldTravel = (commandNo: number): void => {
    if (movementBlocked || trainingMovementLocked || worldTravelRef.current) return;
    const region = REGIONS.find((item) => item.commandNo === commandNo);
    if (!region || region.mapId === currentMap) return;
    const request = { destination: region.mapId, origin: location, finished: false };
    worldTravelRef.current = request;
    setWorldTravel(request);
    setWorldTravelError(undefined);
    const intent = state.dateSession?.phase === "active"
      ? issueCommand(19997, state.dateSession.partner, pickOneAnswer(region.mapId))
      : !state.outing && !state.dateSession
        ? issueCommand(405, dateEntry ? actualCompanions[0]!.charaNum : 0, pickOneAnswer(region.mapId))
        : issueCommand(commandNo);
    const finish = (): void => {
      if (worldTravelRef.current === request) setWorldTravel({ ...request, finished: true });
    };
    const fail = (error: unknown): void => {
      console.warn("[eraTW] travel preparation or execution failed:", error);
      finish();
    };
    const travel = (): void => {
      if (worldTravelRef.current !== request) return;
      const result = onIntent(intent);
      if (result) void result.then(finish, fail);
      else finish();
    };
    const regionLocations = [...new Set(Object.values(state.charas)
      .filter((chara) => currentMapIdForLocation(chara.location) === region.mapId)
      .map((chara) => chara.location))];
    try {
      if (regionLocations.length === 0 || !onPrepareKojoForLocations) travel();
      else void onPrepareKojoForLocations(regionLocations).then(travel).catch(fail);
    } catch (error) {
      fail(error);
    }
  };
  const openWorldMap = (): void => {
    if (movementBlocked || trainingMovementLocked) return;
    setShowMap(false);
    setWorldTravelError(undefined);
    setShowWorldMap(true);
  };

  const handleResolveWalkEncounter = (choice: WalkChoice): void => {
    if (!walkEncounter || !onResolveWalkEncounter) return;
    walkEncounterCloseSeq.current += 1;
    // Phase detection: a `stop` always ends the walk → single. For
    // greet/ignore, the walk continues into the queued rooms; if
    // `walkSession.remaining` is empty this was the last encounter →
    // single, otherwise the walk pauses at the next person → multi.
    const capturedEventLogIndex = state.eventLog.length;
    const capturedEncounter = walkEncounter;
    const hasMore = state.walkSession && state.walkSession.remaining.length > 0;
    const phase: ClosingWalkEncounter["phase"] =
      choice === "stop" || !hasMore ? "single" : "multi";
    onResolveWalkEncounter(choice);
    setClosingWalkEncounter({
      key: walkEncounterCloseSeq.current,
      encounter: capturedEncounter,
      eventLogIndexAtChoice: capturedEventLogIndex,
      phase,
    });
  };

  // Locked door (潜入/算了) — simpler than the encounter card: just forward the
  // choice; the @潜入房間 narration lands in the scene band.
  const handleResolveLockedDoor = (choice: WalkChoice): void => {
    if (!lockedDoor || !onResolveWalkEncounter) return;
    onResolveWalkEncounter(choice);
  };

  const handleAdvanceWalkEncounterResult = (): void => {
    // 2026-07-07: both `single` and `multi` wait for a click. Clearing
    // here surfaces the next encounter's choice UI (multi) or just
    // dismisses the card (single).
    setClosingWalkEncounter(null);
  };

  const handleDateInvitationResponse = (commandNo: 19989 | 19988, invitation: DatePlanEvent): void => {
    if (!interaction.open) {
      openInteraction(commandNo, state.eventLog.length);
    }
    dismissSceneAmbientForParticipant(invitation.partner);
    onIntent(issueCommand(commandNo, invitation.partner));
  };

  /**
   * Open the interaction box (if not already open) and issue `commandNo` on the
   * present NPC. Split out of {@link handleAction} so a pre-phase overlay (e.g.
   * the 採集中 progress frames) can defer the issue until it finishes without
   * duplicating the box/ambient bookkeeping.
   */
  const issueActionCommand = (commandNo: number, target = actionTarget): void => {
    // Open the box on the first action of a sub-loop, capturing the
    // eventLog length BEFORE the action's events are appended (S4). If
    // the box is already open we keep accumulating, index unchanged.
    if (!interaction.open) {
      openInteraction(commandNo, state.eventLog.length);
    }
    // Real COMF command on the present NPC. The resolver
    // settles it for real; with no NPC present `target` is omitted and
    // the handler blocks gracefully.
    if (commandNo !== 497 && target !== undefined && target > 0) dismissSceneAmbientForParticipant(target);
    onIntent(issueCommand(commandNo, target));
  };

  const handleAction = (commandNo: number, directHSession = false): void => {
    if (movementBlocked || pendingPrompt || showBugCatchingMenu) return;
    if (!directHSession && commandNo === 350 && !hPresentationSession) {
      // COM350 may create the H session during this intent. Keep its first
      // result, rather than starting the center transcript after settlement.
      setHTranscriptStartIndex(state.eventLog.length);
      setHPortraitCommandNo(commandNo);
    }
    if (!directHSession && (commandNo === 999 || commandNo === 850) && hPresentationSession) {
      setClosingHSession(hPresentationSession);
    }
    if (commandNo === L3_NARRATIVE_OPENING_COMMAND_NO && readyNarrativeEvent) {
      if (startNarrativeEvent(readyNarrativeEvent.id) && !interaction.open) {
        openInteraction(L3_NARRATIVE_OPENING_COMMAND_NO, state.eventLog.length);
      }
      return;
    }
    if (beginActivity(commandNo, actionTarget)) return;
    // Open the box on the first action of a sub-loop, capturing the
    // eventLog length BEFORE the action's events are appended (S4). If
    // the box is already open we keep accumulating, index unchanged.
    if (!directHSession && !interaction.open) {
      openInteraction(commandNo, state.eventLog.length);
    }
    // Real COMF command on the present NPC. The resolver
    // settles it for real; with no NPC present `target` is omitted and
    // the handler blocks gracefully.
    if (commandNo !== 497 && actionTarget !== undefined) dismissSceneAmbientForParticipant(actionTarget);
    onIntent(issueCommand(commandNo, actionTarget));
  };

  const handleHAction = (commandNo: number): void => {
    if (!clearCompletedDialogueBeforeNavigation()) return;
    // Archive the final transcript once, at the command boundary. Streaming
    // and choice replay continue to replace only the live tail above it.
    setHHistoryEvents((history) => [...history, ...hCurrentEvents]);
    setHTranscriptStartIndex(state.eventLog.length);
    setHPortraitCommandNo(commandNo);
    if ((commandNo === 999 || commandNo === 850) && hPresentationSession) {
      setClosingHSession(hPresentationSession);
    }
    if (interaction.open) closeInteraction();
    handleAction(commandNo, true);
  };

  const handleAiChatSubmit = (semantic: string) => {
    if ((!aiChatAvailable && npcChatTarget === undefined) || continuationPhase) return false;
    const target = npcChatTarget ?? filterTarget;
    const started = startAiChat(target, semantic);
    if (started) {
      dismissSceneAmbientForParticipant(target);
      setAiChatDraftOpen(false);
    }
    return started;
  };

  const handleTrackChara = (charaNum: number): void => {
    if (movementBlocked || trainingMovementLocked) return;
    const target = state.charas[charaNum];
    if (!target) return;
    const path = findPathForPlayer(state, target.location);
    if (!path) return;
    setSelectedTarget(charaNum);
    setExcomPanel(null);
    if (path.length > 0) handleMapPath(path.map(step => step.toLocation));
  };

  const handleBugCatchingAction = (commandNo: 448 | 449, netCast?: NetCast): void => {
    if (movementBlocked) return;
    setShowBugCatchingMenu(false);
    if (!interaction.open) {
      openInteraction(commandNo, state.eventLog.length);
    }
    if (actionTarget !== undefined) dismissSceneAmbientForParticipant(actionTarget);
    onIntent({ ...issueCommand(commandNo, actionTarget), ...(netCast ? { netCast } : {}),
      ...(commandNo === 448 ? { promptAnswer: { kind: "pick_sequence" as const, values: [INSECT_TRAP_MODE_ID] } } : {}) });
  };

  const handleDateReturn = (): void => {
    if (!state.dateSession || movementBlocked || trainingMovementLocked) return;
    onIntent(issueCommand(19998, state.dateSession.partner));
  };

  const readerEvents = interaction.open
    ? pendingArrivalEvents ?? state.eventLog.slice(interaction.eventLogIndexAtOpen)
    : [];
  // A command and its direct reaction each own their own menu. Arrival
  // and log playback retain the text without reopening old choices.
  const menuSpeaker = ownsReplyMenu(activeDialogueSession) &&
    (!activeDialogueSession.everyday || canPlayScene(props.state, activeDialogueSession.aiCharaNum, activeDialogueSession.everyday))
    ? activeDialogueSession.aiCharaNum : undefined;
  const staleMenu = (event: ObservationEvent) => event.kind === "DIALOGUE_LINE" &&
    event.aiChoice !== undefined && (!menuSpeaker || event.charaNum !== menuSpeaker);
  const boxEvents = readerEvents.some(staleMenu) ? readerEvents.map(event => {
    if (event.kind !== "DIALOGUE_LINE" || !staleMenu(event)) return event;
    const { aiChoice: _menu, ...line } = event;
    return line;
  }) : readerEvents;
  const hLogEvents = hPresentationSession
    ? state.eventLog.slice(Math.min(hTranscriptStartIndex ?? state.eventLog.length, state.eventLog.length))
      .filter((event) => !(event.kind === "DIALOGUE_LINE" && event.origin !== "ai"
        && replacedAuthorLineKeys.includes(eventInstanceKey(event))))
    : [];
  const hTranscriptEvents = hPresentationSession ? activeDialogueSession?.transcript ?? [] : [];
  const hCurrentEvents = mergeCommandTranscript(hLogEvents, hTranscriptEvents);
  const hSessionEvents = [...hHistoryEvents, ...hCurrentEvents];
  const boxSessionId =
    activeDialogueSession?.id ?? `command:${interaction.eventLogIndexAtOpen}`;
  const [focus, setFocus] = useState<{ session: string; speaker?: number; partner?: number; third?: number }>();
  const onSceneSpeaker = useCallback((speaker?: number, previous?: number, earlier?: number) => {
    const [partner, third] = [speaker, previous, earlier].filter(id => id && id !== actionTarget);
    setFocus({ session: boxSessionId, speaker, partner, third });
  }, [actionTarget, boxSessionId]);
  const diaryBookActive =
    interaction.open &&
    !pendingKojoChoice &&
    (effectiveRootCommandNo === 406 || activeDialogueSession?.owner === "diary") &&
    diaryPages(boxEvents).length > 0;
  const radioNarrations = effectiveRootCommandNo === 496
    ? boxEvents.filter((event): event is Extract<ObservationEvent, { kind: "NARRATION" }> => event.kind === "NARRATION")
    : [];
  const radio = radioNarrations.find(event => event.radio !== undefined)
    ?? radioNarrations.find(event => event.text.includes("收音机"));
  const radioCharacterEntry = radioInteractionActive
    ? buildRadioCharacterEntry(boxEvents, boxSessionId)
    : null;
  // COM496 owns the same formal InteractionBox surface as command dialogue.
  // Suppress any stale scene-ambient entry from the first radio render so the
  // radio page always has presentation priority; ambient resumes only after
  // the modal closes and useSceneAmbient's post-paint delay elapses.
  const weatherStyle = weatherBackgroundStyle(state) as CSSProperties;

  const replyKey = activeDialogueSession?.id + ":" + (pendingKojoChoice?.storyBeatId ?? "");
  const onFreeReply = pendingKojoChoice
    ? pendingKojoChoice.kind === "story" && activeStoryArcId
      && state.storyArcs?.some(arc => arc.id === activeStoryArcId && arc.templateId === "free-story")
      ? async (text: string) => useGameStateStore.getState().submitStoryReplyAction(
          pendingKojoChoice.storyProgramId!, pendingKojoChoice.storyBeatId!, text)
      : undefined
    : ownsReplyMenu(activeDialogueSession)
      ? (text: string) => appendAiChatBranch(activeDialogueSession.id, text) : undefined;

  // Free-story answers already have a program owner. Host the entered
  // action inline and return it through the existing validated handoff.
  const pendingAttempt = useRef<AbortController>();
  useEffect(() => () => {
    pendingAttempt.current?.abort();
    pendingAttempt.current = undefined;
  }, [activeDialogueSession, interaction, aiSettings]);
  const openStory = pendingKojoChoice?.kind === "story" && onFreeReply && pendingKojoChoice.storyBeatId
    && state.storyProgram?.version === 2 && state.storyProgram.id === activeDialogueSession?.id
    && canHost(state, aiSettings) ? pendingKojoChoice : undefined;
  const playStoryReply = openStory && activeDialogueSession && state.storyProgram ? async (action: string) => {
    if (pendingAttempt.current) return false;
    const program = state.storyProgram!;
    const owner = tableBeatOwner(program, openStory.storyBeatId!, state.time.tickValue);
    const seat: TableSeat = {
      state, purpose: "reply", owner, question: openStory.storyQuestion,
      present: presentNpcs.map(c => c.charaNum).filter(id => program.actorIds.includes(id)),
      visible: activeDialogueSession.transcript.filter(isNarrativePresentationEvent).flatMap(e =>
        e.kind === "DIALOGUE_LINE" || e.kind === "NARRATION" ? [e.text] : []),
      commit: async turns => useGameStateStore.getState().submitStoryReplyAction(
        program.id, openStory.storyBeatId!, action, { owner, turns }),
    };
    const controller = new AbortController();
    pendingAttempt.current = controller;
    try {
      const { lines, scene } = await hostTableTurn(seat, { move: { action }, previous: [], mode: "play" },
        aiSettings, controller.signal, () => {});
      const live = useGameStateStore.getState();
      return !controller.signal.aborted && live.state === state && live.dialogueQueue[0] === activeDialogueSession
        && await seat.commit([{ action, scene, lines }]);
    } catch { return false; }
    finally { if (pendingAttempt.current === controller) pendingAttempt.current = undefined; }
  } : undefined;
  const interactionBoxProps = {
      manualAdvance: encounterDialogue,
      everyday: !!playableMenu,
      checkEverydayOptions: !!activeDialogueSession?.everyday,
      replyKey, onFreeReply: playStoryReply ?? onFreeReply, onSceneSpeaker,
      sessionId: boxSessionId,
      events: boxEvents,
      state,
      onExit: () => {
        if (activeDialogueSession) onArrivalExit();
        else closeInteraction();
        setAiChatDraftOpen(false);
        if (!state.training) setClosingHSession(null);
      },
      pendingChoice: pendingKojoChoice
        ? {
            options: pendingKojoChoice.options,
            ...(pendingKojoChoice.kind === "date-confession"
              ? { cancelIndex: pendingKojoChoice.options.length - 1 } : {}),
            ...(pendingKojoChoice.continuationInputMode
              ? { inputMode: pendingKojoChoice.continuationInputMode }
              : {}),
          }
        : null,
      onPickChoice: (idx: number | string) => {
        if (typeof idx === "number" && !pendingKojoChoice?.continuationInputMode && pendingKojoChoice?.options[idx]?.disabled) return;
        if (pendingKojoChoice?.kind === "story") {
          const choiceId = pendingKojoChoice.storyChoiceIds?.[Number(idx)];
          if (choiceId) resolveStoryChoice(choiceId);
          return;
        }
        resolveKojoChoice(idx, pendingKojoChoice ?? undefined);
      },
      aiPending: activeDialogueSession?.aiRequestId !== undefined,
      onSkipAfterScene: activeDialogueSession?.pendingAfterScene && activeDialogueSession.aiRequestId
        ? () => cancelRealtimeAiKojo(activeDialogueSession.aiRequestId!) : undefined,
      aiCharaNum: activeDialogueSession?.aiCharaNum ?? (aiChatInteractionActive ? filterTarget : undefined),
      aiChatMode: aiChatInteractionActive,
      aiChatInput: aiChatInteractionActive && (aiChatDraftOpen || npcChatTarget !== undefined),
      onSubmitAiChat: handleAiChatSubmit,
      onRespondAccompany: respondAccompany,
      npcJointLabel: activeDialogueSession?.npcJointCommand && activeDialogueSession.npcJointCommand !== 480
        ? commandLabel(activeDialogueSession.npcJointCommand, state, activeDialogueSession.aiCharaNum) : undefined,
      onRespondDuel: activeDialogueSession?.npcJointCommand ? (accept: boolean) => {
        if (useGameStateStore.getState().respondNpcJointCommand(activeDialogueSession.id, accept) && accept) {
          const battle = useGameStateStore.getState().state?.danmakuBattle;
          if (battle) setDepartingBattle(battle);
        }
      } : undefined,
      onPickAiBranch: (choiceLabel: string, lines: ObservationEvent[]) => {
        if (boxSessionId) return appendAiChatBranch(boxSessionId, choiceLabel, lines);
      },
      radioActive: radioInteractionActive,
      radioBroadcast: radio?.text,
      radioEdition: radio?.radio,
      radioUnderstood: radio?.radio === undefined ? radioUnderstood : radio.radio !== null,
      radioCharacterEntry,
  };
  const sceneDialogueActive = sceneDialogue && !hPresentationSession
    && !diaryBookActive && !radioInteractionActive && !state.sleepSession
    && (activeDialogueSession?.owner !== "story" || !!activeStoryArcId &&
      state.storyArcs?.some(arc => arc.id === activeStoryArcId && arc.templateId === "free-story"));

  // Small, plain choices belong where the action was clicked. Rich surfaces,
  // staged workflows and any session with existing text retain the full reader.
  const inlinePrompt = !!pendingPrompt && !hMode && !hPresentationSession && isInlineCommandPrompt(pendingPrompt)
    && boxEvents.length === 0 && !activeDialogueSession && !diaryBookActive && !radioInteractionActive && !state.sleepSession;
  const promptMenu = pendingPrompt && (
    <GameCommandPrompt
      state={state}
      pendingPrompt={pendingPrompt}
      inline={inlinePrompt}
      hasText={boxEvents.length > 0}
      onBattleStart={setDepartingBattle}
    />
  );
  const bugMenu = showBugCatchingMenu && (
    <BugCatchingMenu
      inline={!hPresentationSession}
      canUseTrap={menu.bugTrapAvailable}
      state={state}
      onCatch={cast => handleBugCatchingAction(449, cast)}
      onTrap={() => handleBugCatchingAction(448)}
      onClose={() => setShowBugCatchingMenu(false)}
    />
  );
  const normalStage = !lockedDoor && !doorView && !visibleWalkEncounter && !showWorldMap && !(hasMap && showMap);
  const stageFocus = sceneDialogueActive && interaction.open
    ? (focus?.session === boxSessionId ? focus : {})
    : undefined;
  const rosterFocus = stageFocus ?? (!radioInteractionActive && ambientEntry?.mode === "character-dialogue"
    ? { speaker: ambientEntry.lines.at(-1)?.participantId } : undefined);
  const canChangeTarget = normalStage && !movementBlocked && !interaction.open && !pendingPrompt && !showBugCatchingMenu;
  const banquet = normalStage && !hPresentationSession ? banquetView(state) : undefined;
  const nearby = hasMap && canChangeTarget && !trainingMovementLocked && !hPresentationSession && (
    <nav className="scene-nearby" aria-label="附近出口">
      {exits.filter(exit => currentMapIdForLocation(exit.toLocation) === currentMapIdForLocation(location)
        && exit.toLocation !== location && !gridExits.includes(exit)).map(exit =>
        <button key={exit.commandNo} type="button" title={exit.toLocation}
          onClick={() => onWalkPath ? handleMapPath([exit.toLocation]) : handleExit(exit.commandNo)}>
          → {exit.toLocation.split(":").at(-1)}
        </button>)}
      <button type="button" onClick={() => setShowMap(true)}>[地图]</button>
    </nav>
  );
  const sceneAmbientPanel = <SceneAmbientPanel
    entry={radioInteractionActive ? null : ambientEntry}
    sceneEvents={sceneBandEventsForPresentation}
    dynamicProse={[sceneTimeProse(state), finalScene?.ambientProse]
      .filter(Boolean).join("\n")}
    state={state}
    enabled={aiSettings.enabled && !radioInteractionActive}
  />;
  const openCommission = canChangeTarget ? setCommissionPopupChara : undefined;
  const excomTools = (
    <ExComToolbar
      state={state} tools={tools} actionTarget={actionTarget} aiEnabled={aiEnabled}
      movementBlocked={movementBlocked} menuOpen={showBugCatchingMenu || !!pendingPrompt}
      blockedReason={continuationStatus ?? (offeredDate ? `请先回应${state.charas[offeredDate.partner]?.callName ?? `#${offeredDate.partner}`}的邀约` : undefined)}
      travel={{
        hasMap, showMap, dateEntry, trainingMovementLocked, gridExits,
        toggleMap: () => setShowMap((s) => !s), openWorldMap, handleDateReturn, handleExit,
      }}
    />
  );
  const activityLocked = !canChangeTarget || trainingMovementLocked || !!hPresentationSession ||
    formalAmbientBlock || occupiedOutsideTools;
  const memoLocked = activityLocked || excomPanel !== null;
  const notesRef = useRef<HTMLDivElement>(null);
  const playCommandAvailable = (candidate: GameState, commandNo: number, target: number) =>
    liveAvailableCommands(candidate, target).some(command => command.commandNo === commandNo && command.usable && !command.hidden && !command.deferred);
  const play = livePlayView(state, playCommandAvailable);

  return (
    <div className={`game-client game-client--immersive${sceneDialogueActive ? " game-client--scene-dialogue" : ""}${hPresentationSession ? " game-client--h-session" : ""}${danmakuExit && !reducedMotion ? " game-client--battle-exit" : ""}${battleReturn && !reducedMotion ? " game-client--battle-return" : ""}`} data-testid="game-client" style={weatherStyle}
      data-spring={spring.enabled && !hPresentationSession ? "soft" : undefined}
      data-corners={spring.enabled && spring.corners || undefined}>
      <div className="game-client__top">
        <GameStatusBar
          state={state}
          target={actionTarget}
          showHSessionStatus={!hPresentationSession}
          onReleaseTimeStop={() => handleAction(999)}
          onTimeStop={() => handleAction(355)}
          narrativePursuit={narrativePursuit}
          narrativeDirector={narrativeDirector}
          narrativePanelOpen={narrativePanelOpen}
          onToggleNarrativePanel={() => setNarrativePanelOpen((open) => !open)}
        />
      </div>

      {hPresentationSession && (
        <HSessionView
          key={hPresentationSession.target}
          state={state}
          session={hPresentationSession}
          scene={finalScene}
          tools={excomTools}
          closing={hPresentationClosing}
          actions={hPresentationClosing ? [] : gridActions}
          filters={hPresentationClosing ? [] : filterButtons}
          exitControls={hExitControls}
          onAction={handleHAction}
          onToggleFilter={onToggleFilter}
          events={hSessionEvents}
          currentEvents={hCurrentEvents}
          commandNo={hPortraitCommandNo}
          onOpenAiSettings={() => setShowAiSettings(true)}
          onClose={() => {
            setClosingHSession(null);
            closeInteraction();
          }}
          choices={pendingKojoChoice?.options ?? null}
          onPickChoice={(index) => {
            if (pendingKojoChoice?.options[index]?.disabled) return;
            if (pendingKojoChoice?.kind === "story") {
              const choiceId = pendingKojoChoice.storyChoiceIds?.[index];
              if (choiceId) resolveStoryChoice(choiceId);
              return;
            }
            resolveKojoChoice(index, pendingKojoChoice ?? undefined);
          }}
          reading={pendingPrompt !== null || activeDialogueSession?.aiRequestId !== undefined}
        />
      )}

      {!hPresentationSession && <div className="game-client__middle">
        <TextGameInfoPanel
          state={state}
          target={actionTarget}
          onOpenCharaInfo={tools.setCharacterInfoChara}
          onOpenMasterAbility={() => setExcomPanel("ability-master")}
          onSetPortraitVariant={setPortraitVariant}
        />
        <div className={`game-client__scene-slot${sceneDialogueActive ? " game-client__scene-slot--dialogue" : ""}${mapArrival ? " game-client__scene-slot--map-arriving" : ""}`}>
        {doorView ? (
          <div className="walk-encounter-layer private-door-layer" data-testid="private-door-layer">
            <SceneView scene={finalScene} present={present} selectedChara={actionTarget} state={state} />
            <div className="walk-encounter-stack">
              {walking && walking.stepsTaken > 0 && <WalkProgress walk={walking} route={requestedWalk.current} />}
              <PrivateDoorPanel
                doorView={doorView}
                awaitingDoor={awaitingDoor}
                blocked={!!pendingKojoChoice || !!pendingPrompt || dialogueQueue.some(session => session.choice !== null || session.aiRequestId !== undefined)}
                onResolve={onResolveWalkEncounter}
              />
            </div>
          </div>
        ) : lockedDoor ? (
          <div className="walk-encounter-layer" data-testid="locked-door-layer">
            <SceneView
              scene={finalScene}
              mapArrival={mapArrival ?? undefined}
              present={present}
              ambientEntry={radioInteractionActive ? null : ambientEntry}
              selectedChara={actionTarget}
              state={state}
            />
            <div className="walk-encounter-stack" data-testid="locked-door-stack">
              {walking && <WalkProgress walk={walking} route={requestedWalk.current} />}
              <LockedDoorPanel state={state} lockedDoor={lockedDoor} onChoice={handleResolveLockedDoor} />
            </div>
          </div>
        ) : visibleWalkEncounter ? (
          <div className="walk-encounter-layer" data-testid="walk-encounter-layer">
            <SceneView
              scene={finalScene}
              mapArrival={mapArrival ?? undefined}
              present={present}
              ambientEntry={radioInteractionActive ? null : ambientEntry}
              selectedChara={actionTarget}
              state={state}
            />
            {automaticWalk && walkEncounter && onResolveWalkEncounter ? (
              <AutomaticWalkEncounter
                key={`${automaticWalk.dest}:${automaticWalk.stepsTaken}:${walkEncounter.charaNum}`}
                state={state}
                walk={automaticWalk}
                route={requestedWalk.current}
                encounter={walkEncounter}
                onResolve={onResolveWalkEncounter}
                onReply={(encounter, opening, reply) => {
                  const before = useGameStateStore.getState().state;
                  if (before?.walkSession?.encounter !== encounter) return;
                  onResolveWalkEncounter("engage", encounter);
                  const stopped = useGameStateStore.getState().state;
                  if (!stopped || stopped.walkSession || stopped.master.location !== encounter.location) return;
                  setSelectedTarget(encounter.charaNum);
                  dismissSceneAmbientForParticipant(encounter.charaNum);
                  if (startAiChat(encounter.charaNum, reply, opening) && !interaction.open) {
                    openInteraction(AI_CHAT_COMMAND_NO, stopped.eventLog.length);
                  }
                }}
              />
            ) : (
              <WalkEncounterCard
                state={state}
                encounter={visibleWalkEncounter}
                route={requestedWalk.current}
                resultPhase={resultWalkEncounter?.phase}
                kojoLines={walkEncounterKojoLines}
                onChoice={handleResolveWalkEncounter}
                onAdvance={handleAdvanceWalkEncounterResult}
              />
            )}
          </div>
        ) : showWorldMap ? (
          <WorldMapView
            currentLocation={location}
            onTravel={handleWorldTravel}
            onClose={() => { if (!worldTravelRef.current) setShowWorldMap(false); }}
            travellingTo={worldTravel?.destination}
            travelError={worldTravelError}
            season={state.time.season}
          />
        ) : hasMap && showMap ? (
          <ColoredMapView
            currentLocation={location}
            onMove={handleMapMove}
            onMovePath={handleMapPath}
            moveCommands={moveCommands}
            onClose={() => setShowMap(false)}
            onOpenWorldMap={openWorldMap}
            onReturnHome={() => handleMapMove(10703)}
            canReturnHome={location !== (state.homeLocation ?? "")}
            season={state.time.season}
            gameState={state}
          />
        ) : hasNpc ? (
          <SceneView
            nearbyExits={nearby}
            scene={finalScene}
            mapArrival={mapArrival ?? undefined}
            banquet={banquet}
            present={present}
            ambientEntry={radioInteractionActive ? null : ambientEntry}
            selectedChara={actionTarget}
            rosterInSidebar
            showAmbientProse={false}
            dialogueFocus={stageFocus}
            onSelectChara={canChangeTarget ? setSelectedTarget : undefined}
            state={state}
            onCommissionClick={openCommission}
            onTogglePortraitKind={togglePortraitKind}
          />
        ) : (
          <SceneView
            nearbyExits={nearby}
            scene={finalScene}
            mapArrival={mapArrival ?? undefined}
            banquet={banquet}
            present={present}
            ambientEntry={radioInteractionActive ? null : ambientEntry}
            showAmbientProse={false}
            state={state}
          />
        )}
        {canChangeTarget && !hPresentationSession && (
          preparingWalk?.[0] === location
            ? <div className="walk-trace walk-trace--preparing"><WalkRoute route={preparingWalk} current={0} /></div>
            : arrival?.route.at(-1) === location && <WalkTrace key={location} route={arrival.route} from={arrival.from} />
        )}
        {sceneDialogueActive && (
          <SceneDialogueOverlay
            key={`${location}:${state.time.dayIndex}`}
            state={state}
            live={interaction.open && !inlinePrompt && !replay ? interactionBoxProps : null}
            canComplete={pendingPrompt === null}
            onSkipReply={interaction.open && activeDialogueSession?.aiRequestId !== undefined
              && !activeDialogueSession.aiSettlesCommand && !activeDialogueSession.pendingAfterScene && !pendingKojoChoice
              ? interactionBoxProps.onExit : undefined}
          />
        )}
        {mapArrival !== null && !reducedMotion && (
          <div key={mapArrival.location} className="game-client__map-arrival" data-testid="map-arrival" aria-hidden="true"
            onAnimationEnd={event => { if (event.target === event.currentTarget) setMapArrival(active => active === mapArrival ? null : active); }}>
            <span className="game-client__map-arrival-origin">{regionByMapId(mapArrival.from)?.label}</span>
            <span className="game-client__map-arrival-track" />
            <span className="game-client__map-arrival-destination">{regionByMapId(mapArrival.to)?.label}</span>
          </div>
        )}
        </div>
        <aside className="text-game-right" data-testid="text-game-right-column" aria-label="场景、备忘与历史" data-history-open={historyOpen} data-play-active={play?.status === "active"}>
          <div className="scene-notes" ref={notesRef}>
            {banquet && <BanquetPanel key={banquet.id} view={banquet} target={actionTarget}
              available={gridActions.map(action => action.commandNo)}
              onAction={canChangeTarget ? handleAction : undefined} />}
            {!banquet?.onsite && sceneAmbientPanel}
            {normalStage && <SceneRoster banquet={banquet}
              present={presentNpcs} state={state} selectedChara={actionTarget}
              dialogueFocus={rosterFocus}
              onSelectChara={canChangeTarget ? setSelectedTarget : undefined}
              onCommissionClick={openCommission}
            />}
            {banquet?.onsite && sceneAmbientPanel}
            <SceneMemoPanel state={state} present={presentNpcs.map(c => c.charaNum)}
              pursuit={narrativePursuit} director={narrativeDirector} onCommission={openCommission}
              play={play}
              onPlayChoice={(id, revision, ref) => {
                if (memoLocked) return;
                const choice = useGameStateStore.getState().resolveLifePlayChoiceAction(id, revision, ref);
                if (choice) {
                  if (choice.target > 0) setSelectedTarget(choice.target);
                  issueActionCommand(choice.commandNo, choice.target);
                }
              }}
              onPlayDismiss={(id, revision) => { if (!memoLocked) useGameStateStore.getState().dismissLifePlayAction(id, revision); }}
              locked={memoLocked} canWalk={!!onWalkPath}
              onCalendar={() => setExcomPanel("calendar")}
              onStory={() => setExcomPanel("l3-status")}
              onMeetingReply={(actor, planId, reply) => { if (!memoLocked) respondPersonalMeeting(actor, planId, reply); }}
              onStartStory={readyNarrativeEvent && readyNarrativeEvent.id === narrativePursuit?.id
                && narrativeDirector?.state === "window-open"
                ? () => handleAction(L3_NARRATIVE_OPENING_COMMAND_NO) : undefined}
              onAction={action => {
                if (memoLocked) return;
                if (action.kind === "world") return openWorldMap();
                if (action.kind === "walk") return handleMapPath(action.rooms);
                if (action.target > 0) setSelectedTarget(action.target);
                issueActionCommand(action.command, action.target);
              }} />
          </div>
          <section className="text-game-history-panel" data-testid="text-game-history-panel">
            <button type="button" className="scene-history-toggle" aria-expanded={historyOpen}
              aria-controls="scene-history-body" onClick={() => setHistoryOpen(open => !open)}>
              {historyOpen ? "▾" : "▸"} 历史
            </button>
            <div id="scene-history-body" hidden={!historyOpen}>
              <SceneHistoryPanel
                key={historyOpen ? "reading" : "folded"}
                events={immersiveHistoryEvents}
                state={state}
                animateNewLines={!sceneDialogue}
                // The immersive history is the complete player-visible event
                // stream. Keep the bounded default for inline scene bands,
                // but do not silently drop older command prose from this
                // dedicated history column (large imported saves can exceed
                // 500 events).
                max={Math.max(1, immersiveHistoryEvents.length)}
              />
            </div>
          </section>
        </aside>
      </div>}

      <DateInvitationPanel
        state={state} offeredDates={offeredDates}
        interactionOpen={interaction.open} onReply={handleDateInvitationResponse}
      />

      {!hPresentationSession && <div className="game-controls" data-continuation={continuationPhase ?? undefined}>
        {excomTools}
        <div className="game-client__bottom">
          {inlinePrompt ? promptMenu : replay && interaction.open ? (
            <div className="inline-choice">
              <div className="prompt-menu" role="group" aria-label="角色捕虫">
                <BugNetReplay key={boxSessionId} replay={replay} reducedMotion={reducedMotion}
                  onFinish={() => setPlayedNet(boxSessionId)} />
              </div>
            </div>
          ) : showBugCatchingMenu ? bugMenu : (
            <GameCommandSurface
              state={state} menu={menu} hasNpc={hasNpc}
              continuationStatus={continuationStatus} continuing={!!continuationPhase}
              stageBlocked={stageBlocked} sceneDialogueActive={sceneDialogueActive}
              movementBlocked={movementBlocked} travelling={worldTravel !== null}
              onToggleFilter={onToggleFilter}
              onExit={handleExit}
              onAction={handleAction}
              aiChatEnabled={aiChatAvailable}
              onAiChat={() => {
                if (movementBlocked) return;
                setAiChatDraftOpen(true);
                if (!interaction.open) openInteraction(AI_CHAT_COMMAND_NO, state.eventLog.length);
              }}
            />
          )}
        </div>
      </div>}

      {gatheringProgress !== null && (
        <GatheringProgress
          {...(actionTarget !== undefined
            ? { companionName: state.charas[actionTarget]?.callName ?? undefined }
            : {})}
          onDone={() => {
            const commandNo = gatheringProgress;
            setGatheringProgress(null);
            issueActionCommand(commandNo);
          }}
        />
      )}

      {activeDialogueSession?.owner === "story" && state.storyProgram?.version === 2 && (
        <div className="story-session-header" data-testid="story-session-header">
          <div>
            <strong>{state.storyProgram.title}</strong>
            <span>{state.storyProgram.actorIds.map((id) => id === 0 ? state.master.callName ?? "主人公" : state.charas[id]?.callName ?? `#${id}`).join(" · ")}</span>
            {state.storyProgram.arcId && <span>第 {activeStoryArcPhase ?? 1} 章</span>}
          </div>
          <div>
            <button type="button" onClick={skipStoryProgram}>跳过</button>
            <button type="button" onClick={abortStoryProgram}>中止</button>
            {state.storyProgram.status === "completed" && activeStoryEventId && (
              <button type="button" onClick={() => favoriteNarrativeEvent(activeStoryEventId)}>收藏为模板</button>
            )}
          </div>
        </div>
      )}

      {diaryBookActive && (
        <DiaryBook
          key={`diary:${boxSessionId}`}
          events={boxEvents}
          onTurnPage={slot => turnDiaryPage(boxSessionId, slot)}
          onClose={pendingArrivalEvents && pendingArrivalEvents.length > 0
            ? onArrivalExit
            : closeInteraction}
        />
      )}

      {!inlinePrompt && !replay && !hPresentationSession && interaction.open && !diaryBookActive && !sceneDialogueActive && (
        <InteractionBox key={boxSessionId} {...interactionBoxProps} />
      )}
      {!interaction.open && (accompanyInvitation
        || (actionTarget !== undefined && hasDialogueAccompanyPermit(state, actionTarget))) && (
        <div className="date-invitation-card">
          {accompanyInvitation && <span>{state.charas[accompanyInvitation.target]?.callName ?? "对方"}邀你一起出门。</span>}
          <DialogueAccompanyChoices state={state} target={accompanyInvitation?.target ?? actionTarget}
            pending={dialogueQueue.some(session => !!session.aiRequestId || !!session.choice) || pendingPrompt !== null}
            onRespond={respondAccompany} />
        </div>
      )}

      {hPresentationSession && bugMenu}
      {!inlinePrompt && promptMenu}

      <GameEventOverlays
        state={state} morningReply={morningReply} formalAmbientBlock={formalAmbientBlock}
        promptOpen={!!pendingPrompt} storyBusy={narrativeDirectorStatus !== null}
      />
      <GameToolPanels
        state={state} tools={tools} actionTarget={actionTarget}
        activityLocked={activityLocked} notesRef={notesRef} onIntent={onIntent}
        onTrackChara={handleTrackChara}
        onCancelAppointment={(eventId) => onIntent(issueCommand(19996, 0, pickOneAnswer(eventId)))}
      />

      {/* Parity QA P-31 (Wave 7) — footer 上回指令 (PREVCOM). eraTW's
          USERCOM sets `PREVCOM = SELECTCOM` on each command selection; the
          footer shows the label of the most recently issued command. We read
          the last COMMAND_ISSUED event from the append-only eventLog (NOOP /
          scheduler ticks emit TIME_TICK, not COMMAND_ISSUED, so the last one
          stays the last real command until the next action). */}
      <PrevCommandFooter eventLog={state.eventLog} />
    </div>
  );
}
