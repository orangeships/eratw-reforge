/**
 * Phase 4.5D — InteractionBox (action sub-loop modal, S4).
 *
 * era's `BEGIN TRAIN` "screen takeover" modernized into an owned transcript
 * surface (A1 / S1: not GameState, not persisted). Modal callers retain the
 * close-and-continue controls; H-session callers write the same output into
 * their center narrative panel and release automatically after it completes.
 *
 * 实玩反馈 (2026-06-28) — restructured into a 立绘 + 口上 dialogue panel:
 *  1. LEFT  = the speaker's portrait (立绘), keyed by the kojo line's charaNum.
 *  2. MIDDLE = the speaker's name + their spoken 口上 lines, colored by the
 *     per-character 口上 color (`@M_KOJO_COLOR_K{N}`, see kojo-colors.ts).
 *  3. Player-visible prose narration is shown before 口上, but migration-era
 *     English placeholder narration is filtered out. Commands with no kojo
 *     (master-only 休憩/做饭/…) still fall back to prose so the box is never blank.
 *  4. The reaction is revealed by lines; the 「继续」 button advances ONE line at a
 *     time (eraTW advances 口上 one PRINTL/WAIT at a time). The 「跳过」 button
 *     (实玩反馈 2026-07-05) jumps to the next speaker — i.e. reveals every line
 *     belonging to the currently-shown charaNum (and inline NARRATION in between),
 *     leaving only the lines after the next chara change still hidden. This
 *     mirrors 「A 連打」pacing without hiding the rest of the current reaction.
 */

import { DialogueText, dialoguePages, expressiveSpeaker, KojoArt } from "./KojoText.js";
import { previewTableAttempt } from "../../../modernization/runtime/story/table-checks.js";
import { speechScore } from "./speech-score.js";
import { useUiPreferences } from "../state/ui-preferences.js";
import StoryTable, { type TableView } from "./StoryTable.js";
import PinnedMemories from "../ai/PinnedMemories.js";
import StoryReplyMenu from "./StoryReplyMenu.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cycleDialogTab } from "./dialog-focus.js";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { isInteractionVisibleEvent, isMovementNarration } from "./player-visible-events.js";
import CharacterFace from "./CharacterFace.js";
import PortraitSprite from "./PortraitSprite.js";
import { portraitForSpriteName } from "./portrait-expression.js";
import { resolveClassicPortrait } from "./portrait-display.js";
import { kojoColor } from "./kojo-colors.js";
import { isPlainKojoProse } from "../components/TextWindow.js";
import { formatGameEvent } from "./event-format.js";
import RadioBroadcast, { type RadioBroadcastProps } from "../ai/RadioBroadcast.js";
import { SceneAmbientPanel } from "./SceneSidebar.js";
import type { SceneAmbientEntry, SceneAmbientLine } from "../ai/types.js";
import { portraitForDynamicCharacter } from "../../../modernization/runtime/world/dynamic-portraits.js";
import MobPortrait from "./MobPortrait.js";
import { AsciiSpinner, useTypewriter } from "./ascii/AsciiEffects.js";
import DialogueAccompanyChoices, { type DialogueAccompanyChoicesProps } from "./DialogueAccompanyChoices.js";
import { dialogueAccompanyInvitations } from "../../../modernization/runtime/ai-state/dialogue-action.js";

/**
 * COM496 keeps its formal interaction surface, but character reactions belong
 * in the radio side column. Only formal character dialogue is eligible here;
 * scene-ambient prose must stay out of this surface.
 */
export function buildRadioCharacterEntry(
  events: ReadonlyArray<ObservationEvent>,
  sessionId?: string,
): SceneAmbientEntry | null {
  const lines: SceneAmbientLine[] = [];
  const seen = new Set<string>();
  const append = (line: SceneAmbientLine): void => {
    const text = line.text.trim();
    if (!text) return;
    const key = `${line.participantId}:${line.form}:${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    lines.push({ ...line, text });
  };

  for (const event of events) {
    if (event.kind !== "DIALOGUE_LINE" || event.charaNum <= 0) continue;
    append({
      participantId: event.charaNum,
      // PRINT*D / PRINTFORMD* are authored plain-prose forms; all other
      // dialogue forms retain a visible speaker label in the side column.
      form: event.form?.includes("D") ? "action" : "speech",
      text: event.text,
      ...(event.performance && { performance: event.performance }),
    });
  }

  if (lines.length === 0) return null;
  return {
    requestId: `radio:${sessionId ?? "current"}`,
    trigger: "interaction-ended",
    mode: "character-dialogue",
    kind: "event-echo",
    participantIds: [...new Set(lines.map((line) => line.participantId))],
    lines,
    complete: true,
  };
}

export interface InteractionBoxProps {
  /** Render the owned transcript in the scene or in the modal reader. */
  presentation?: "modal" | "scene";
  /** First meetings keep their explicit continue, skip and close controls in the scene. */
  manualAdvance?: boolean;
  onSceneSpeaker?: (speaker: number | undefined, previous?: number, earlier?: number) => void;
  /** Release the owning session once its text and all choices have completed. */
  onReadComplete?: (events: ReadonlyArray<ObservationEvent>) => void;
  /** Stable owner-aware session identity. Reveal state resets when it changes. */
  sessionId?: string;
  /** The sub-loop's output: eventLog tail since the box opened. */
  events: ReadonlyArray<ObservationEvent>;
  /** The live game state — resolves the speaker's 称呼 (callName). */
  state: GameState;
  /** Close the box and return to the scene (S4 exit). */
  onExit: () => void;
  /** Mid-kojo player choice paused (KOJO-CHOICE-PLAN P3). When set, the box
   *  renders the option buttons after the dialogue stream and the "继续" /
   *  "跳过" buttons hide — the player must pick a branch to continue. */
  pendingChoice?: { options: { label: string; disabled?: boolean }[]; inputMode?: "number" | "string"; cancelIndex?: number } | null;
  /** Resume a paused choice with the picked option index. Wired to the
   *  store's `resolveKojoChoiceAction(idx)`. */
  onPickChoice?: (optionIndex: number | string) => void;
  /** This exact command session is waiting for a realtime AI reaction. */
  aiPending?: boolean;
  onSkipAfterScene?: () => void;
  aiCharaNum?: number;
  /** Explicit presentation-only AI chat stays inside this existing character
   * dialogue surface. Draft input and the generated reply share one box. */
  aiChatMode?: boolean;
  aiChatInput?: boolean;
  everyday?: boolean;
  checkEverydayOptions?: boolean;
  onSubmitAiChat?: (semantic: string) => boolean | Promise<boolean>;
  /** Persist a picked AI branch in the same chat episode when available. */
  onFreeReply?: (text: string) => Promise<boolean>;
  tableSeat?: import("../ai/table-host.js").TableSeat;
  directTable?: boolean;
  replyKey?: string;
  onPickAiBranch?: (choiceLabel: string, lines: ObservationEvent[]) => void | Promise<boolean>;
  /** COM496 owns the formal radio surface regardless of AI settings. */
  radioActive?: boolean;
  /** AI-enhanced deterministic weather broadcast from COM496. */
  radioBroadcast?: string;
  radioEdition?: RadioBroadcastProps["edition"];
  /** Whether the protagonist can understand the broadcast language. */
  radioUnderstood?: boolean;
  /** Formal authored/AI character dialogue shown beside the COM496 radio. */
  radioCharacterEntry?: SceneAmbientEntry | null;
  onRespondAccompany?: DialogueAccompanyChoicesProps["onRespond"];
  onRespondDuel?: (accept: boolean) => void;
  npcJointLabel?: string;
}

export default function InteractionBox(props: InteractionBoxProps) {
  const streamRef = useRef<HTMLDivElement | null>(null);
  const inScene = props.presentation === "scene";
  const autoRead = inScene && !props.manualAdvance;
  const completedTranscriptRef = useRef<{ sessionId?: string; events: ReadonlyArray<ObservationEvent>; branch: number | null } | null>(null);

  // DISPLAY_COM_IMAGE is a visual request, not printable dialogue. The
  // browser currently uses the deterministic speaker portrait; retaining the
  // original command number leaves the resource adapter an explicit seam for
  // authored expression/pose assets.
  const commandImage = props.events.find(
    (event): event is Extract<ObservationEvent, { kind: "KOJO_HOST_EVENT" }> =>
      event.kind === "KOJO_HOST_EVENT" && event.operation === "host-call" && event.name === "DISPLAY_COM_IMAGE",
  );

  // 口上: the character's reaction lines.
  const kojoLines = props.events.filter(
    (e): e is Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }> =>
      e.kind === "DIALOGUE_LINE",
  );
  const hasKojo = kojoLines.length > 0;
  const hasCommandImage = commandImage !== undefined;
  // Keep command prose, kojo, and later world narration in the exact order the
  // runtime emitted them. Grouping all narration before all dialogue made NPC
  // background messages appear to interrupt the command reaction.
  const baseLines: ReadonlyArray<ObservationEvent> = useMemo(() => props.events.filter(
    (e) => e.kind === "DIALOGUE_LINE" || (e.kind === "NARRATION" && isInteractionVisibleEvent(e)),
  ), [props.events]);
  const aiChoiceLine = [...baseLines].reverse().find(
    (line): line is Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }> =>
      line.kind === "DIALOGUE_LINE" && line.origin === "ai" && line.aiChoice !== undefined,
  );
  const [selectedAiChoice, setSelectedAiChoice] = useState<number | null>(null);
  const [branchPending, setBranchPending] = useState(false);
  const branchEpoch = useRef(0);
  const selectedAiOption = selectedAiChoice === null
    ? undefined
    : aiChoiceLine?.aiChoice?.options[selectedAiChoice];
  const aiBranchLines: ObservationEvent[] = selectedAiOption?.lines.map((line) => ({
    kind: "DIALOGUE_LINE" as const,
    timestamp: aiChoiceLine?.timestamp ?? Date.now(),
    charaNum: aiChoiceLine?.charaNum ?? props.aiCharaNum ?? 0,
    text: line.text,
    form: line.form,
    ...(line.performance && { performance: line.performance }),
    origin: "ai" as const,
  })) ?? [];
  const transcript: ReadonlyArray<ObservationEvent> = selectedAiOption
    ? [...baseLines, ...aiBranchLines]
    : baseLines;
  const lines = useMemo(() => dialoguePages(transcript), [transcript]);
  const omikujiResultCount = baseLines[0]?.kind === "NARRATION" && baseLines[0].surface === "omikuji"
    ? baseLines.findIndex((line) => line.kind !== "NARRATION" || line.surface !== "omikuji")
    : 0;
  const initialRevealCount = omikujiResultCount < 0 ? baseLines.length : Math.max(1, omikujiResultCount);
  const hasStreamingAi = lines.some(
    (line) => line.kind === "DIALOGUE_LINE" && line.origin === "ai",
  );

  // Click-to-advance: reveal lines one at a time. Starts at 1 on open; new
  // lines appended later stay hidden until the player clicks (eraTW pacing).
  const [revealed, setRevealed] = useState(initialRevealCount);
  const [inputValue, setInputValue] = useState("");
  const [chatStatus, setChatStatus] = useState<"sending" | "failed">();
  const chatSubmitting = useRef(false);
  const [recalling, setRecalling] = useState(false);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setRevealed(initialRevealCount);
    setInputValue("");
    setChatStatus(undefined);
    chatSubmitting.current = false;
    setRecalling(false);
    setSelectedAiChoice(null);
    setBranchPending(false);
    branchEpoch.current++;
  }, [props.sessionId, initialRevealCount]);
  const sendChat = async () => {
    if (!inputValue.trim() || !props.onSubmitAiChat || chatSubmitting.current || props.aiPending) return;
    const epoch = branchEpoch.current;
    chatSubmitting.current = true;
    setChatStatus("sending");
    setRecalling(false);
    let sent = false;
    try {
      const result = props.onSubmitAiChat(inputValue);
      sent = typeof result === "boolean" ? result : await result;
    } catch { /* Keep the input intact and re-enable submission below. */ }
    if (epoch !== branchEpoch.current) return;
    chatSubmitting.current = false;
    setChatStatus(sent ? undefined : "failed");
    if (sent) setInputValue("");
  };
  // A choice pause belongs after the lines emitted before it. Keep the normal
  // line-by-line pacing until then, so a selected branch can continue in this
  // same dialogue session instead of appearing to replay its prelude.
  const inputMode = props.pendingChoice?.inputMode;
  const hasAiChoice = aiChoiceLine?.aiChoice !== undefined && selectedAiChoice === null
    && dialogueAccompanyInvitations(props.state).length === 0;
  const hasChoice = (props.pendingChoice?.options.length ?? 0) > 0 || inputMode !== undefined || hasAiChoice;
  const streamingAi = (props.aiPending === true || props.aiChatMode === true) && hasStreamingAi;
  const shownCount = Math.min(revealed, lines.length);
  const more = shownCount < lines.length;
  const choiceReady = hasChoice && !more;
  const panel = useRef<HTMLDivElement>(null);
  const modalReader = !inScene && !props.radioActive && !props.radioBroadcast && !props.aiChatInput && !props.tableSeat;
  useLayoutEffect(() => {
    if (!modalReader || !panel.current) return;
    const previous = document.activeElement;
    panel.current.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [modalReader, props.sessionId]);
  useLayoutEffect(() => {
    // Revealing the next page or question can remove the focused button.
    // Return to the reader, never implicitly to the next answer.
    if (modalReader && (document.activeElement === document.body || document.activeElement?.matches(":disabled"))) {
      panel.current?.focus({ preventScroll: true });
    }
  }, [modalReader, choiceReady, more, props.pendingChoice?.options]);
  const pick = (index: number) => {
    const option = props.pendingChoice?.options[index];
    if (option && !option.disabled) props.onPickChoice?.(index);
  };
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key;
    if (key === "Tab") {
      cycleDialogTab(event);
      if (!event.currentTarget.querySelector("button:enabled, input:enabled, [tabindex='0']")) event.preventDefault();
      return;
    }
    if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && props.pendingChoice?.cancelIndex !== undefined) pick(props.pendingChoice.cancelIndex);
      else if (!event.repeat && !hasChoice && !more && !props.aiPending) props.onExit();
      return;
    }
    if (event.repeat && key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!choiceReady || !props.pendingChoice || inputMode || props.onFreeReply || hasAiChoice) return;
    if (/^[1-9]$/.test(key)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) pick(Number(key) - 1);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    const enabled = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".interaction-box__choice button:enabled"));
    if (!enabled.length) return;
    const index = enabled.findIndex(button => button === event.target);
    const direction = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
    const start = index < 0 && direction < 0 ? 0 : index;
    enabled[(start + direction + enabled.length) % enabled.length]?.focus();
  };
  const shownLines = lines.slice(0, shownCount);
  const typingLine = shownLines.length - 1;
  const typingEvent = shownLines[typingLine];
  const typeable = !typingEvent?.artwork && (typingEvent?.kind === "DIALOGUE_LINE" || (inScene && typingEvent?.kind === "NARRATION"
    && !typingEvent.tableCheck && typingEvent.surface !== "player-change"))
    && (inScene || (typingEvent?.kind === "DIALOGUE_LINE" && (typingEvent.origin === "ai" || !props.aiChatMode)));
  const typingText = typeable ? formatGameEvent(typingEvent, props.state) : "";
  const effects = useUiPreferences(s => s.dialogueEffects);
  const score = typingEvent?.kind === "DIALOGUE_LINE" && expressiveSpeaker(typingEvent, effects)
    ? speechScore(typingText, typingEvent.performance) : undefined;
  // Character text is typed glyph by glyph. Streamed AI chunks extend the same
  // line key, so arrival bursts never restart or skip the typing head.
  const typed = useTypewriter(typingText, {
    key: `${props.sessionId ?? "default"}:${typingLine}`,
    active: typeable,
    openingBurst: score?.openingLength,
    pace: score?.pace,
    backlog: streamingAi ? lines.length - shownCount : 0,
  });

  // A live AI reply flows on by itself: each line starts once the previous one
  // has finished typing. A long backlog (reopened chat history) jumps to the
  // newest line instead of replaying the whole transcript.
  useEffect(() => {
    if ((!streamingAi && !autoRead) || !more) return;
    if (!inScene && lines.length - shownCount > 3) {
      setRevealed(lines.length - 1);
      return;
    }
    if (typed.done) setRevealed((r) => Math.max(r, shownCount) + 1);
  }, [streamingAi, inScene, autoRead, more, typed.done, lines.length, shownCount]);

  const hasAccompanyInvitation = !!props.onRespondDuel || props.onRespondAccompany !== undefined
    && dialogueAccompanyInvitations(props.state).some((invitation) =>
      props.aiCharaNum === undefined || invitation.target === props.aiCharaNum);
  // Empty shells cannot auto-acknowledge a command that is still preparing.
  // Keep a manual exit after preparation fails or the UI outlives its owner;
  // App's preparation gate still intercepts input until preparation settles.
  const canCloseEmptyScene = inScene && props.onReadComplete !== undefined
    && lines.length === 0 && !props.aiChatInput && !hasAccompanyInvitation
    && !props.radioActive && !props.radioBroadcast;
  useEffect(() => {
    if (!autoRead || !props.onReadComplete || props.events.length === 0 || more || !typed.done
      || props.aiPending || props.aiChatInput || hasChoice || hasAccompanyInvitation
      || props.radioActive || props.radioBroadcast) return;
    const completed = completedTranscriptRef.current;
    if (completed && completed.sessionId === props.sessionId && completed.events === props.events && completed.branch === selectedAiChoice) return;
    // Cancel on transcript/owner updates. Opening an empty shell before async
    // command preparation must never acknowledge a command that has not run.
    const timer = window.setTimeout(() => {
      completedTranscriptRef.current = { sessionId: props.sessionId, events: props.events, branch: selectedAiChoice };
      props.onReadComplete?.(transcript);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoRead, more, typed.done, props.onReadComplete, props.events, props.aiPending, props.aiChatInput,
    hasChoice, hasAccompanyInvitation, props.radioActive, props.radioBroadcast, props.sessionId, selectedAiChoice, transcript]);

  // The portrait + name follow the most-recently-revealed speaker. If the first
  // revealed line is narration, use the first kojo speaker so the portrait is
  // already present beside the description.
  const lastShownDialogue = [...lines.slice(0, shownCount)]
    .reverse()
    .find((e): e is Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }> => e.kind === "DIALOGUE_LINE");
  const showingOmikujiResult = shownLines.some(
    (line) => line.kind === "NARRATION" && line.surface === "omikuji",
  ) && lastShownDialogue === undefined;
  const activeSpeakerLine = hasKojo ? lastShownDialogue ?? (showingOmikujiResult ? undefined : kojoLines[0]) : undefined;
  const recent = [...new Set(shownLines.flatMap(line =>
    line.kind === "DIALOGUE_LINE" && line.charaNum > 0 ? [line.charaNum] : []).reverse())].slice(0, 3);
  const [revealedSpeaker, previous, earlier] = recent;
  const speakerNum = props.aiChatMode
    ? revealedSpeaker ?? props.aiCharaNum
    : activeSpeakerLine?.charaNum ?? commandImage?.charaNum ?? props.aiCharaNum;
  // Follow the reader, including skipped lines, without exposing future speakers.
  const { onSceneSpeaker } = props;
  useEffect(() => {
    if (inScene) onSceneSpeaker?.(revealedSpeaker, previous, earlier);
  }, [inScene, onSceneSpeaker, revealedSpeaker, previous, earlier]);
  const speakerName =
    speakerNum !== undefined
      ? props.state.charas[speakerNum]?.callName ?? `角色${speakerNum}`
      : undefined;
  const speakerColor = speakerNum !== undefined ? kojoColor(speakerNum) : undefined;
  const speaker = speakerNum !== undefined ? resolveClassicPortrait(props.state, speakerNum) : undefined;
  const speakerPortrait = portraitForSpriteName(speaker?.source, commandImage?.args?.[0], speaker?.crop);
  const dynamicSpeakerPortrait = speakerNum !== undefined
    ? portraitForDynamicCharacter(props.state, speakerNum)
    : undefined;

  // Pin the transcript to its newest wrapped row while lines reveal. Character
  // progress matters on narrow screens because one authored line can grow by
  // several visual rows before `shownCount` changes.
  useEffect(() => {
    const el = streamRef.current;
    if (!inScene && el) el.scrollTop = el.scrollHeight;
  }, [inScene, lines.length, shownCount, typed.shown]);

  const advance = (): void => {
    if (more) setRevealed((r) => r + 1);
  };
  const onStreamClick = (): void => {
    if (!typed.done) typed.complete();
    else advance();
  };

  // 跳过 — reveal every remaining line belonging to the currently-shown
  // speaker (the portrait's charaNum). Stop just BEFORE the first DIALOGUE_LINE
  // whose charaNum differs (the next speaker); inline NARRATION between the
  // current speaker's lines is included so reactions don't get cut mid-thought.
  // Falls back to "reveal everything" if no current speaker (narration-only
  // box) or the current speaker has no more lines.
  const skipSpeaker = (): void => {
    if (!more) return;
    const currentCharaNum = lastShownDialogue?.charaNum;
    let target = lines.length;
    if (currentCharaNum !== undefined) {
      for (let i = shownCount; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.kind === "DIALOGUE_LINE" && line.charaNum !== currentCharaNum) {
          target = i;
          break;
        }
      }
    }
    setRevealed(target);
  };

  // Keep this branch after all hooks. The radio surface and the ordinary
  // dialogue surface can replace each other when a queued session advances;
  // returning before the dialogue hooks would change the hook count and blank
  // the app with React's "Rendered more hooks" error.
  if (props.radioActive || props.radioBroadcast) {
    const hasRadioCharacterEntry = (props.radioCharacterEntry?.lines.length ?? 0) > 0;
    return (
      <div className="interaction-box__scrim" data-testid="interaction-box">
        <div className="interaction-box interaction-box--radio" role="dialog" aria-modal="true" aria-label="收音机">
          <div className={`interaction-box__radio-layout${hasRadioCharacterEntry ? "" : " interaction-box__radio-layout--solo"}`}>
            <div className="interaction-box__radio-main">
              <RadioBroadcast
                key={props.sessionId}
                edition={props.radioEdition}
                rawBroadcast={props.radioBroadcast ?? ""}
                canUnderstand={props.radioUnderstood ?? true}
              />
            </div>
            {hasRadioCharacterEntry && (
              <div className="interaction-box__radio-side" data-testid="radio-character-dialogue">
                <SceneAmbientPanel
                  entry={props.radioCharacterEntry}
                  state={props.state}
                  enabled
                  allowCharacterDialogue
                  title="角色口上"
                />
              </div>
            )}
          </div>
          <div className="interaction-box__grid" data-testid="interaction-actions">
            <button type="button" className="interaction-box__btn interaction-box__btn--exit" onClick={props.onExit}>[关闭]</button>
          </div>
        </div>
      </div>
    );
  }

  const reader = (table?: TableView) => {
    // A generated menu already has an editable reply. Don't put a second
    // composer above it (or let it skip a pending authored decision).
    const talking = !!props.aiChatInput && !table?.composer && !hasChoice && !hasAccompanyInvitation;
    const continuing = !!(props.everyday || props.tableSeat?.inConversation);
    const sending = chatStatus === "sending" || !!props.aiPending;
    const startTable = table && !more && !sending && !hasAccompanyInvitation ? table.start : undefined;
    const recallActor = talking && props.state.agentRuntime?.settings.masterEnabled && props.aiCharaNum
      && props.state.agentRuntime.memoryArchive?.heads[props.aiCharaNum] ? props.aiCharaNum : undefined;
    const question = props.tableSeat?.question;
    const hasQuestion = choiceReady && question && !props.tableSeat?.visible.at(-1)?.includes(question);
    const inFlow = !!props.tableSeat || !!props.aiChatMode || lines.some(line => line.kind === "NARRATION"
      ? line.tableCheck : line.kind === "DIALOGUE_LINE" && line.origin === "ai" && isPlainKojoProse(line));
    return (
    <div className={inScene ? "interaction-box__scene" : "interaction-box__scrim"} data-testid="interaction-box"
      onMouseDown={event => {
        if (modalReader && event.target === event.currentTarget) event.preventDefault();
      }}>
      <div
        ref={panel}
        tabIndex={modalReader ? -1 : undefined}
        onKeyDownCapture={modalReader ? navigate : undefined}
        className={
          "interaction-box" + (hasKojo || hasCommandImage || props.aiChatMode ? " interaction-box--kojo" : "")
          + (inScene ? " interaction-box--scene" : "")
          + (inFlow ? " interaction-box--flow" : "")
          + (table?.composer ? " interaction-box--table" : "")
        }
        role={inScene ? "region" : "dialog"}
        aria-modal={inScene ? undefined : true}
        aria-label={inScene ? "当前对话" : "动作交互"}
      >
        {!inScene && (hasKojo || hasCommandImage || props.aiChatMode) && (
          <div
            className="interaction-box__portrait"
            data-testid="interaction-portrait"
            data-kojo-com-image={commandImage?.args?.[0]}
          >
            {dynamicSpeakerPortrait ? (
              <MobPortrait
                className="interaction-box__portrait-img interaction-box__portrait-img--mob"
                portrait={dynamicSpeakerPortrait}
                alt={speakerName ?? "立绘"}
                testId="interaction-mob-portrait"
              />
            ) : (
              <PortraitSprite
                fallback={<span className="interaction-box__portrait-fallback" aria-hidden="true" />}
                state={props.state}
                charaNum={speakerNum ?? -1}
                className="interaction-box__portrait-img"
                source={speakerPortrait}
                alt={speakerName ?? "立绘"}
                frameWidth={112}
                frameHeight={172}
                cropTestId="interaction-portrait-crop"
                imageTestId="interaction-portrait-img"
              />
            )}
          </div>
        )}

        <div className="interaction-box__body">
          {!inScene && speakerName && (!inFlow || !shownLines.length && !table?.rows.length) && (
            <div
              className="interaction-box__speaker"
              data-testid="interaction-speaker-name"
              style={{ color: speakerColor }}
            >
              {recent.length > 1 ? <div className="interaction-box__cast">
                {[...recent].sort((a, b) => a - b).map(id =>
                  <span key={id} aria-current={id === speakerNum} style={{ color: kojoColor(id) }}>
                    <CharacterFace state={props.state} charaNum={id} size={32} />
                    {props.state.charas[id]?.callName ?? `角色${id}`}
                  </span>)}
              </div> : speakerName}
            </div>
          )}

          <div
            className="interaction-box__stream"
            ref={streamRef}
            data-testid="interaction-stream"
            onClick={onStreamClick}
            role={more || !typed.done ? "button" : undefined}
            title={!typed.done ? "点击显示整句" : more ? "点击继续" : undefined}
          >
            {lines.length === 0 && !props.aiPending && !props.aiChatInput && !inFlow ? (
              <p className="interaction-box__empty">……</p>
            ) : (
              shownLines.map((event, i) => {
                if (event.artwork) return <KojoArt key={i} art={event.artwork} inScene={inScene} />;
                const authored = event.kind === "DIALOGUE_LINE" && event.origin !== "ai";
                const generated = event.kind === "DIALOGUE_LINE" && event.origin === "ai";
                const prose = event.kind === "NARRATION" || (event.kind === "DIALOGUE_LINE" && event.charaNum > 0 && isPlainKojoProse(event));
                const eventText = formatGameEvent(event, props.state);
                const check = event.kind === "NARRATION" && event.tableCheck;
                const settlement = event.kind === "NARRATION" && event.surface === "player-change";
                const typing = i === typingLine && typeable && !typed.done;
                return (
                <p
                  key={`${props.sessionId ?? "default"}:${i}`}
                  className={
                    `interaction-box__line interaction-box__line--${event.kind}` +
                    (isMovementNarration(event) ? " interaction-box__line--movement" : "") +
                    (authored ? " interaction-box__line--authored-stream" : "") +
                    (generated ? " interaction-box__line--ai-stream" : "") +
                    (event.kind === "NARRATION" && event.surface !== undefined
                      ? ` interaction-box__line--${event.surface} interaction-box__line--${event.surface}-${event.tone ?? "plain"}`
                      : "")
                  }
                  data-event-kind={event.kind}
                  data-table-check={check || undefined}
                  data-scene-dialogue-line={inScene ? true : undefined}
                  data-origin={event.kind === "DIALOGUE_LINE" ? event.origin : undefined}
                  data-stream-state={authored || generated ? typing ? "typing" : "complete" : undefined}
                  style={{
                    ...(!inScene && event.kind === "DIALOGUE_LINE" ? { color: kojoColor(event.charaNum) } : {}),
                  }}
                >
                  {(inScene || inFlow || recent.length > 1) && event.kind === "DIALOGUE_LINE" && !(inFlow && prose) && (
                    <span className={inScene ? "scene-dialogue__name" : "interaction-box__line-name"} style={{ color: kojoColor(event.charaNum) }}>
                      {props.state.charas[event.charaNum]?.callName ?? (event.charaNum === 0 ? props.state.master.callName ?? "你" : `角色${event.charaNum}`)}
                    </span>
                  )}
                  {(settlement || (inFlow && prose)) && <span className={inScene ? "scene-dialogue__name" : "interaction-box__line-name"}
                    style={{ color: check || settlement ? "var(--era-gold)" : "var(--era-muted)" }}>
                    {settlement ? "结算" : check ? "检定" : "旁白"}
                  </span>}
                  <DialogueText state={props.state} text={eventText} event={event}
                    enabled={effects} shown={typing ? typed.shown : undefined} />
                </p>
                );
              })
            )}
            {hasQuestion && <p className="interaction-box__line" data-scene-dialogue-line={inScene || undefined}>
              <span className={inScene ? "scene-dialogue__name" : "interaction-box__line-name"} style={{ color: "var(--era-gold)" }}>抉择</span>
              <span>{question}</span>
            </p>}
            {table?.rows.map(({ label, speakerId, text, performance }, i) => {
              const actor = speakerId && props.state.charas[speakerId];
              const event: ObservationEvent = actor && speakerId
                ? { kind: "DIALOGUE_LINE", charaNum: speakerId, timestamp: 0, origin: "ai", text, form: "PRINTFORML", performance }
                : { kind: "NARRATION", timestamp: 0, text };
              const color = actor && speakerId ? kojoColor(speakerId) : label === "检定" ? "var(--era-gold)"
                : label === "你" || label === "主持" ? "var(--era-cyan)" : "var(--era-muted)";
              return <p key={i} className={"interaction-box__line interaction-box__line--" + event.kind}
                data-table-check={label === "检定" || undefined}
                data-scene-dialogue-line={inScene || undefined} data-event-kind={event.kind}
                style={{ color: !inScene && actor ? color : undefined }}>
                <span className={inScene ? "scene-dialogue__name" : "interaction-box__line-name"} style={{ color }}>
                  {actor ? actor.callName ?? actor.name : label}
                </span>
                <DialogueText state={props.state} text={actor ? formatGameEvent(event, props.state) : text} event={event} enabled={effects} />
              </p>;
            })}
            {table?.pending && <p className="interaction-box__ai-pending" role="status">{table.pending}</p>}
            {recallActor && recalling && <PinnedMemories key={recallActor} state={props.state} actor={recallActor}
              capacity={1000 - inputValue.length - Number(!!inputValue.trim())}
              onQuote={quote => {
                setInputValue(draft => quote + draft);
                setRecalling(false);
                chatInput.current?.focus();
              }} />}
            {props.aiPending && (
              <p className="interaction-box__ai-pending" data-testid="interaction-ai-pending">
                <AsciiSpinner label={`${props.state.charas[props.aiCharaNum ?? -1]?.callName ?? "角色"}正在回应`} />
                {props.onSkipAfterScene && <button type="button" className="interaction-box__btn"
                  onClick={e => { e.stopPropagation(); props.onSkipAfterScene?.(); }}>[不等了]</button>}
              </p>
            )}
          </div>

          {table?.composer}
          {talking && (
            <form
              className={"interaction-box__ai-chat-input" + (continuing ? " interaction-box__ai-chat-input--joined" : "")}
              data-testid="interaction-ai-chat-input"
              onKeyDown={event => {
                if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                setInputValue("");
                props.onExit();
              }}
              onSubmit={(event) => {
                event.preventDefault();
                void sendChat();
              }}
            >
              {(startTable || recallActor) && <div className="interaction-box__chat-tools">
                {startTable && <button type="button" disabled={inputValue.length > 200 || /[\r\n]/u.test(inputValue)}
                  title="沿用这句话，接着演下去。单次行动最多 200 字，限一行。" onClick={() => {
                    setRecalling(false);
                    setChatStatus(undefined);
                    startTable(inputValue);
                    setInputValue("");
                  }}>{continuing ? "行动" : "跑团"}</button>}
                {recallActor && <button type="button" disabled={sending} aria-expanded={recalling} onClick={() => setRecalling(!recalling)}>
                  {recalling ? "收起旧话" : "翻旧话"}</button>}
              </div>}
              <textarea
                ref={chatInput}
                autoFocus
                readOnly={sending}
                aria-label="想对当前角色说什么，或希望聊什么？"
                maxLength={continuing ? 200 : 1_000}
                placeholder={continuing ? "接着说，或写下行动…" : "说话或行动…"}
                value={inputValue}
                onChange={(event) => { setChatStatus(undefined); setInputValue(event.target.value); }}
              />
              <button
                type="submit"
                className="interaction-box__btn interaction-box__btn--ai-chat-send"
                disabled={sending || !inputValue.trim()}
              >
                {sending ? "发送中" : "[发送]"}
              </button>
              <button type="button" className="interaction-box__btn" onClick={() => { setInputValue(""); props.onExit(); }}>
                {continuing ? "[结束]" : "[取消]"}</button>
              {chatStatus === "failed" && <small role="alert">没能接上，原话还在。可以再试。</small>}
            </form>
          )}

          {!table?.composer && <div className="interaction-box__controls" data-testid="interaction-controls">
          <div className="interaction-box__grid" data-testid="interaction-actions">
            {!autoRead && more && (
              <>
                <button
                  type="button"
                  className="interaction-box__btn interaction-box__btn--more"
                  data-testid="interaction-more-button"
                  onClick={advance}
                >
                  ▼ 继续（{shownCount}/{lines.length}）
                </button>
                <button
                  type="button"
                  className="interaction-box__btn interaction-box__btn--skip"
                  data-testid="interaction-skip-button"
                  onClick={skipSpeaker}
                  title="跳过当前角色的口上，直接显示完"
                >
                  [跳过]
                </button>
              </>
            )}
            {(!autoRead || canCloseEmptyScene) && !more && !hasChoice && !props.aiPending && !talking && (
              <button
                type="button"
                className="interaction-box__btn interaction-box__btn--exit"
                data-testid="interaction-exit-button"
                onClick={props.onExit}
              >
                [关闭]
              </button>
            )}
          </div>

          {props.onRespondDuel && shownCount >= lines.length && typed.done && !props.pendingChoice && (
            <div className="dialogue-accompany-choices" role="group" aria-label={(props.npcJointLabel ?? "弹幕胜负") + "邀请"}>
              <button type="button" onClick={() => props.onRespondDuel?.(true)}>{props.npcJointLabel ? "[接受邀请]" : "[接受挑战]"}</button>
              <button type="button" onClick={() => props.onRespondDuel?.(false)}>[婉拒]</button>
            </div>
          )}
          {!props.onRespondDuel && props.onRespondAccompany && shownCount >= lines.length && typed.done && !props.pendingChoice && (
            <DialogueAccompanyChoices state={props.state} target={props.aiCharaNum}
              pending={props.aiPending} onRespond={props.onRespondAccompany} />
          )}
          {choiceReady && (
            <div
              className="interaction-box__choice"
              data-testid="interaction-choice-row"
              role="group"
              aria-label="选择"
            >
              {inputMode ? (
                <>
                  <input
                    className="interaction-box__input"
                    data-testid="interaction-choice-input"
                    type={inputMode === "number" ? "number" : "text"}
                    value={inputValue}
                    onChange={(event) => setInputValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      const value = inputMode === "number" ? Number(inputValue) : inputValue;
                      if (inputMode !== "number" || Number.isFinite(value)) props.onPickChoice?.(value);
                    }}
                    aria-label={inputMode === "number" ? "数值输入" : "文本输入"}
                  />
                  <button
                    type="button"
                    className="interaction-box__btn interaction-box__btn--choice"
                    data-testid="interaction-choice-submit"
                    onClick={() => {
                      const value = inputMode === "number" ? Number(inputValue) : inputValue;
                      if (inputMode !== "number" || Number.isFinite(value)) props.onPickChoice?.(value);
                    }}
                  >
                    [确定]
                  </button>
                </>
              ) : hasAiChoice ? (
                <div className="interaction-box__ai-choice" data-testid="interaction-ai-choice">
                  <StoryReplyMenu key={props.replyKey} pending={branchPending || sending} onReply={props.onFreeReply}
                    startTable={startTable} initial={table?.draft} inConversation={continuing}
                    onPass={continuing ? props.onExit : undefined}
                    speaker={props.state.charas[aiChoiceLine!.charaNum]?.callName}>
                  {attempt => aiChoiceLine!.aiChoice!.options.map((option, idx) => {
                    const playable = props.checkEverydayOptions && props.onFreeReply && !aiChoiceLine!.aiChoice!.storyArcId;
                    const risk = playable && previewTableAttempt(option.label);
                    return <button
                      key={idx}
                      type="button"
                      className="interaction-box__btn interaction-box__btn--choice"
                      data-testid={`interaction-ai-choice-${idx}`}
                      disabled={branchPending || sending}
                      onClick={() => {
                        const epoch = branchEpoch.current;
                        const reveal = () => { setSelectedAiChoice(idx); setRevealed(baseLines.length + 1); };
                        const select = () => props.onPickAiBranch?.(option.label, option.lines.map((line) => ({
                          kind: "DIALOGUE_LINE" as const,
                          timestamp: aiChoiceLine?.timestamp ?? Date.now(),
                          charaNum: aiChoiceLine?.charaNum ?? props.aiCharaNum ?? 0,
                          text: line.text,
                          form: line.form,
                          ...(line.performance && { performance: line.performance }),
                          origin: "ai" as const,
                        })));
                        if (playable) {
                          // The owner publishes one scene and releases the command surface.
                          // Never locally reveal the prompt's speculative branch.
                          attempt(option.label, props.onPickAiBranch ? async () => !!(await select()) : undefined);
                          return;
                        }
                        const result = select();
                        if (result instanceof Promise) {
                          setBranchPending(true);
                          void result.then(ok => {
                            if (epoch !== branchEpoch.current) return;
                            setBranchPending(false);
                            if (ok) reveal();
                          }).catch(() => { if (epoch === branchEpoch.current) setBranchPending(false); });
                        } else reveal();
                      }}
                    >
                      <span>{inScene ? "›" : (idx + 1) + "."}</span><span>{option.label}</span>
                      {risk && <span className="story-replies__check" title="点选后检定，按实际成败接着演">
                        {risk.name}
                      </span>}
                    </button>;
                  })}
                  </StoryReplyMenu>
                </div>
              ) : <StoryReplyMenu key={props.replyKey} onReply={props.onFreeReply} startTable={table?.start} initial={table?.draft}>
              {props.pendingChoice!.options.map((opt, idx) => (
                <button
                  key={idx + ":" + opt.label}
                  type="button"
                  className="interaction-box__btn interaction-box__btn--choice"
                  data-testid={`interaction-choice-${idx}`}
                  disabled={opt.disabled}
                  onClick={event => { if (event.detail < 2) pick(idx); }}
                >
                  {props.onFreeReply ? <><span>{inScene ? "›" : (idx + 1) + "."}</span><span>{opt.label}</span></> : inScene ? `[ ${opt.label} ]` : `[${idx + 1}] ${opt.label}`}
                </button>
              ))}
              </StoryReplyMenu>}
            </div>
          )}
          </div>}
        </div>
      </div>
    </div>
    );
  };
  return props.tableSeat
    ? <StoryTable key={props.tableSeat.owner} seat={props.tableSeat} direct={props.directTable}
        streamRef={streamRef} onExit={props.onExit}
        restoreDraft={props.aiChatInput && !hasChoice ? setInputValue : undefined}>{reader}</StoryTable>
    : reader();
}
