import { canReplyToPersonalMeeting, describePlan, personalMeetingReplyText,
  type PersonalMeetingReply } from "../../../modernization/runtime/world/personal-plans.js";
import { eventMentions, kojoMentions } from "./kojo-mentions.js";
import { KojoText } from "./KojoText.js";
import { speechScore } from "./speech-score.js";
import { useUiPreferences } from "../state/ui-preferences.js";
import { memoCommissions, memoRoute, type MemoAction } from "./memo.js";
import { projectCalendarAgenda } from "../../../modernization/runtime/world/calendar-agenda.js";
import type { LivePlayView } from "../../../modernization/runtime/play/live-play.js";
import { TIME_ZONE_NARRATION } from "../../../modernization/runtime/world/time-of-day.js";
import { nextPublicStoryWindow, type NarrativeDirectorView } from "../ai/narrative-status.js";
import "./ascii/memo.css";
import { commissionStatusTitle } from "./CommissionPopup.js";
import type { NarrativePursuitSummary } from "./GameStatusBar.js";
import { useEffect, useMemo, useRef } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { SceneAmbientEntry } from "../ai/types.js";
import { formatEvent } from "../components/TextWindow.js";
import { formatGameEvent } from "./event-format.js";
import kojoColors from "./kojo-colors.bundle.json";
import { isMovementNarration, isPlayerVisibleEvent } from "./player-visible-events.js";
import { AsciiSpinner, AsciiText } from "./ascii/AsciiEffects.js";
import { useHistoryWindow } from "./use-history-window.js";

const KOJO_COLORS = kojoColors as Record<string, string>;
const DEFAULT_HISTORY_MAX = 20;
const DEFAULT_SCENE_EVENT_MAX = 8;
const TIME_ZONE_TRANSITIONS: ReadonlySet<string> = new Set(Object.values(TIME_ZONE_NARRATION));

export interface SceneHistoryPanelProps {
  events: ReadonlyArray<ObservationEvent>;
  state?: Readonly<GameState>;
  max?: number;
  /** The development scene owns streaming; history receives complete text. */
  animateNewLines?: boolean;
}

export function SceneHistoryPanel(props: SceneHistoryPanelProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const max = props.max ?? DEFAULT_HISTORY_MAX;
  const events = useMemo(() => {
    const visible = props.events.filter(isPlayerVisibleEvent);
    return visible.length > max ? visible.slice(visible.length - max) : visible;
  }, [props.events, max]);
  const initialLength = useRef(props.events.length);
  const windowed = events.length > 200;
  const historyWindow = useHistoryWindow(events, scrollRef, windowed);

  useEffect(() => {
    const element = scrollRef.current;
    if (element && !windowed) element.scrollTop = element.scrollHeight;
  }, [events.length, props.events.length, windowed]);

  return (
    <div
      className="text-game-history"
      data-testid="text-game-history"
      ref={scrollRef}
      onScroll={historyWindow.onScroll}
      aria-live="polite"
    >
      {events.length === 0 ? (
        <p className="text-game-panel__empty">……</p>
      ) : (
        <>
          {historyWindow.before > 0 && <div aria-hidden="true" style={{ height: historyWindow.before }} />}
          {events.slice(historyWindow.start, historyWindow.end).map((event, offset) => {
            const index = historyWindow.start + offset;
            const color = event.kind === "DIALOGUE_LINE"
              ? KOJO_COLORS[String(event.charaNum)]
              : undefined;
            const line = (
              <p
                key={`${event.timestamp}:${event.kind}:${index}`}
                className={`scene-view__line scene-view__line--${event.kind}${isMovementNarration(event) ? " scene-view__line--movement" : ""}${event.kind === "NARRATION" && event.surface !== undefined ? ` scene-view__line--${event.surface} scene-view__line--${event.surface}-${event.tone ?? "plain"}` : ""}`}
                data-event-kind={event.kind}
                style={color ? { color } : undefined}
              >
                <AsciiText text={props.state ? formatGameEvent(event, props.state) : formatEvent(event)}
                  renderText={text => props.state ? eventMentions(text, props.state, event) : text}
                  animate={props.animateNewLines !== false && props.events.length > initialLength.current && index === events.length - 1} />
              </p>
            );
            return windowed
              ? <div key={`${event.timestamp}:${event.kind}:${index}`} data-history-index={index} style={{ display: "flow-root" }}>{line}</div>
              : line;
          })}
          {historyWindow.after > 0 && <div aria-hidden="true" style={{ height: historyWindow.after }} />}
        </>
      )}
    </div>
  );
}

export interface SceneAmbientPanelProps {
  entry?: SceneAmbientEntry | null;
  /** Deterministic scene-description prose retained in the event log. */
  sceneEvents?: ReadonlyArray<ObservationEvent>;
  /** 问题1 — the CURRENT dynamic scene prose (`lookSceneProse` →
   *  `finalScene.ambientProse`), rendered as the 场景动态地文 block. Unlike
   *  `sceneEvents` this is recomputed per render and never carries
   *  world-broadcast narration (moves / work / schedule chatter). */
  dynamicProse?: string;
  state: Readonly<GameState>;
  enabled: boolean;
  /** Radio presents either ambient mode beside its own broadcast surface. */
  allowCharacterDialogue?: boolean;
  title?: string;
}

/** Scene-description panel. The central scene surface owns the static room
 * intro; this panel keeps the current dynamic scene prose (场景动态地文) and
 * the disposable AI scene interaction (场景ai地文) together. */
export function SceneAmbientPanel(props: SceneAmbientPanelProps) {
  const effects = useUiPreferences(s => s.dialogueEffects);
  const entry = props.allowCharacterDialogue || props.entry?.mode === "scene-interaction"
    ? props.entry
    : null;
  const title = props.title ?? "场景";
  const proseLines = (props.dynamicProse ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const sourceEvents = props.sceneEvents ?? [];
  let lastMovementIndex = -1;
  for (let index = 0; index < sourceEvents.length; index += 1) {
    if (isMovementNarration(sourceEvents[index]!)) lastMovementIndex = index;
  }
  const sceneEvents = sourceEvents
    .slice(lastMovementIndex + 1)
    .filter((event) =>
      (event.kind === "NARRATION" || event.kind === "DIALOGUE_LINE") &&
      event.presentation === "ambient" &&
      // The current time prose is projected from GameState by GameClient.
      // Even legacy saves must keep earlier band transitions in history only.
      !TIME_ZONE_TRANSITIONS.has(event.text) &&
      isPlayerVisibleEvent(event),
    )
    .slice(-DEFAULT_SCENE_EVENT_MAX);
  const sceneEventsRef = useRef<HTMLDivElement | null>(null);
  // Lines already present when an entry is first seen are shown whole; lines
  // that arrive afterwards type in.
  const seenEntry = useRef<{ requestId: string; count: number } | null>(null);
  if (entry && seenEntry.current?.requestId !== entry.requestId) {
    seenEntry.current = { requestId: entry.requestId, count: entry.complete ? entry.lines.length : 0 };
  }

  useEffect(() => {
    const element = sceneEventsRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [sceneEvents.length, proseLines.length]);

  return (
    <section
      className="text-game-ambient"
      data-testid="text-game-ambient"
      data-mode={entry?.mode ?? "empty"}
      data-complete={entry ? (entry.complete ? "true" : "false") : undefined}
      data-enabled={props.enabled ? "true" : "false"}
      aria-live="polite"
      aria-label={title}
    >
      <h2 className="text-game-panel__heading">{title}</h2>
      {proseLines.length > 0 && (
        <div className="text-game-ambient__scene-events text-game-ambient__dynamic-prose" data-testid="text-game-dynamic-prose" aria-label="当前场景动态地文">
          {proseLines.map((line, index) => (
            <p key={`prose:${index}`} className="text-game-ambient__scene-event">{line}</p>
          ))}
        </div>
      )}
      {sceneEvents.length > 0 && (
        <div className="text-game-ambient__scene-events" data-testid="text-game-scene-events" aria-label="当前场景动态描述" ref={sceneEventsRef}>
          {sceneEvents.map((event, index) => (
            <p
              key={`${event.timestamp}:${index}`}
              className="text-game-ambient__scene-event"
              data-event-kind={event.kind}
            >
              {event.kind === "DIALOGUE_LINE" && event.form !== "PRINTFORMDL" && event.form !== "PRINTFORMDW"
                ? `${props.state.charas[event.charaNum]?.callName ?? `角色${event.charaNum}`}：` : ""}
              {formatGameEvent(event, props.state)}
            </p>
          ))}
        </div>
      )}
      {entry && entry.lines.length > 0 && (
        <div className="text-game-ambient__lines">
          {entry.lines.map((line, index) => {
            const speaker = props.state.charas[line.participantId];
            const score = effects && line.form === "speech" && line.participantId > 0
              ? speechScore(line.text, line.performance) : undefined;
            const color = line.form === "speech"
              ? KOJO_COLORS[String(line.participantId)]
              : undefined;
            return (
              <p
                key={`${line.participantId}:${line.form}:${index}`}
                className={`text-game-ambient__line text-game-ambient__line--${line.form}`}
                style={color ? { color } : undefined}
              >
                {line.form === "speech" && (
                  <span className="text-game-ambient__speaker">
                    {speaker?.callName ?? `#${line.participantId}`}：
                  </span>
                )}
                <AsciiText
                  text={line.text}
                  pace={score?.pace}
                  openingBurst={score?.openingLength}
                  renderText={line.form === "speech" ? text => score
                    ? <KojoText state={props.state} text={line.text} performance={line.performance} speaker={line.participantId} shown={text.length} />
                    : kojoMentions(text, props.state, line.participantId) : undefined}
                  typingKey={`${entry.requestId}:${index}`}
                  animate={index >= (seenEntry.current?.count ?? 0) && index === entry.lines.length - 1}
                />
              </p>
            );
          })}
          {!entry.complete && <span className="text-game-ambient__streaming"><AsciiSpinner label="生成中" /></span>}
        </div>
      )}
    </section>
  );
}


function clock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** The memo never lists unaccepted offers, draft story nodes or future dialogue. */
export function SceneMemoPanel({ state, present, pursuit, director, onCommission, onStory,
  onStartStory, onCalendar, onAction, onMeetingReply, play, onPlayChoice, onPlayDismiss, canWalk = true, locked = false }: {
  state: Readonly<GameState>;
  present: readonly number[];
  pursuit: NarrativePursuitSummary | null;
  director?: NarrativeDirectorView | null;
  onCommission?: (id: number) => void;
  onStory: () => void;
  onStartStory?: () => void;
  onCalendar?: () => void;
  canWalk?: boolean;
  onAction?: (action: MemoAction) => void;
  onMeetingReply?: (actor: number, planId: string, reply: PersonalMeetingReply) => void;
  play?: LivePlayView;
  onPlayChoice?: (id: string, revision: number, ref: string) => void;
  onPlayDismiss?: (id: string, revision: number) => void;
  locked?: boolean;
}) {
  const plans = Object.values(state.personalPlans?.pending ?? {}).filter(p => p.disclosed && p.end > state.time.tickValue)
    .sort((a, b) => a.start - b.start);
  const requests = memoCommissions(state, present);
  const agenda = useMemo(() => {
    if (!state.worldEvents?.some(e => e.kind === "date-plan" || e.kind === "banquet")) return [];
    return projectCalendarAgenda(state, 2).flatMap(day => day.items
      .filter(item => item.kind === "date" || item.kind === "banquet")
      .map(item => ({ ...item, today: day.dayIndex === state.time.dayIndex })));
  }, [state]);
  const pending = nextPublicStoryWindow(state);
  const window = pending && pending.id === pursuit?.id &&
    (director?.state === "window-open" || director?.state === "window-soon") ? pending : null;
  const place = window?.locationIds.includes(state.master.location) ? state.master.location : window?.locationIds[0];
  const storyRoute = place && place !== state.master.location ? memoRoute(state, place) : undefined;
  const count = plans.length + requests.length + agenda.length + (pursuit && pursuit.state !== "missed" ? pursuit.count : 0)
    + (play?.status === "active" ? 1 : 0);
  const actionButton = (action?: MemoAction) => action && onAction &&
    <button type="button" className="memo-action" disabled={locked || (action.kind === "walk" && !canWalk)} onClick={() => onAction(action)}>
      [{action.label}]
    </button>;

  return (
    <section className="scene-memo" data-testid="scene-memo" aria-label="备忘">
      <h2 className="text-game-panel__heading">备忘 {count > 0 && <small>{count} 待办</small>}</h2>
      {!count && !pursuit && !play && <p className="scene-memo__empty">尚无待办</p>}
      {play && <article className="memo-entry memo-play" data-testid="life-play-active" data-play-status={play.status}>
        <header><strong>{play.location.split(":").at(-1)}</strong><span role="status">{play.statusLabel}</span></header>
        {play.text && <p>{play.text}</p>}
        <ul className="memo-play-milestones" aria-label="准备进展" aria-live="polite">
          {play.milestones.map((milestone, index) => <li key={index} data-done={milestone.done}>
            <span aria-hidden="true">{milestone.done ? "✓" : "◇"}</span>
            <span className="ascii-sr-only">{milestone.done ? "已完成" : "待完成"}</span>{milestone.label}
          </li>)}
        </ul>
        {!!play.recipeRecorded && <p className="memo-play-note">这套做法已经记在故事手记里了。</p>}
        {play.choices.length > 0 && <div className="memo-play-choices" role="group" aria-label="现在可以做的事">
          {play.choices.map(choice => <button key={choice.ref} type="button" disabled={locked || !onPlayChoice}
            onClick={() => onPlayChoice?.(play.id, play.revision, choice.ref)}>
            {choice.label}{choice.detail && <small>{choice.detail}</small>}
          </button>)}
        </div>}
        <footer>
          <button type="button" disabled={locked || !onPlayDismiss} onClick={() => onPlayDismiss?.(play.id, play.revision)}>
            {play.dismissLabel}
          </button>
        </footer>
      </article>}
      {plans.map(plan => {
        const route = plan.destination && plan.destination !== state.master.location ? memoRoute(state, plan.destination) : undefined;
        const meeting = plan.kind === "meet";
        const met = plan.status === "met";
        const confirmed = plan.acceptedAt !== undefined;
        const canAnswer = meeting && present.includes(plan.actor) && canReplyToPersonalMeeting(state, plan) && !!onMeetingReply;
        const replies: PersonalMeetingReply[] = confirmed ? ["withdraw"] : ["accept", "decline"];
        return <article className="memo-entry" key={plan.id}>
          <span className="memo-kind">{meeting ? met ? "已见面" : confirmed ? "已约好" : "邀约" : "行程"}</span>
          {state.charas[plan.actor]?.callName}
          <p>{describePlan(state, plan)}</p>
          {canAnswer && <div className="memo-play-choices" role="group" aria-label={`回应${state.charas[plan.actor]?.callName || "角色"}的邀约`}>
            {replies.map(reply => <button key={reply} type="button" disabled={locked}
              onClick={() => onMeetingReply?.(plan.actor, plan.id, reply)}>{personalMeetingReplyText(reply)}</button>)}
          </div>}
          {meeting && !met && !confirmed && !canAnswer && <p className="memo-next">还未答复，见面时再说。</p>}
          {route && <div className="memo-next">{route.action ? actionButton(route.action) : <span>{route.note}</span>}</div>}
        </article>;
      })}
      {requests.map(row => (
        <article className="memo-entry" key={row.key} data-urgent={row.deadline === 0 || undefined}>
          <details>
            <summary>
              <span className="memo-kind">{row.report ? "报告" : "委托"}</span>
              {row.name} · {row.title}
              <small>
                <span className="memo-due">{row.due}</span>
                {row.report ? commissionStatusTitle(row.status)
                  : row.reward && <span className="memo-reward">报酬　{row.reward}</span>}
              </small>
            </summary>
            <div className="memo-detail">
              {!row.report && <p>{commissionStatusTitle(row.status)}</p>}
              {row.details.map((line, index) => <p key={index}>{line}</p>)}
              {row.here && <button type="button" disabled={locked || !onCommission}
                onClick={() => onCommission?.(row.id)}>[与{row.name}确认委托]</button>}
            </div>
          </details>
          <div className="memo-next"><span>{row.step.note}</span>{actionButton(row.step.action)}</div>
        </article>
      ))}
      {agenda.map(item => {
        const partner = item.kind === "date" ? state.charas[item.participantIds[0]!] : undefined;
        const waiting = item.kind === "date" && state.worldEvents?.some(event =>
          event.kind === "date-plan" && event.id === item.worldEventId && event.phase === "waiting");
        const route = item.today && item.location ? memoRoute(state, item.location) : undefined;
        return (
          <article className="memo-entry" key={item.id}>
            <span className="memo-kind">{item.label}</span>
            {item.today ? "今天" : "明天"} {clock(item.startMinute ?? 0)}
            {partner && ` · ${partner.callName || partner.name}`}
            {waiting && " · 正在等你"}
            <p>{item.location}</p>
            <div className="memo-next">
              <button type="button" disabled={locked || !onCalendar} onClick={onCalendar}>[日历]</button>
              {route && route.note !== item.location && <span>{route.note}</span>}
              {actionButton(route?.action)}
            </div>
          </article>
        );
      })}
      {pursuit && <article className="memo-entry">
        <span className="memo-kind">故事</span>{pursuit.hint}
        {pursuit.count > 1 && <small>（共 {pursuit.count} 条）</small>}
        {window && <p>{director?.label}</p>}
        <div className="memo-next">
          <button type="button" className="scene-memo__story" disabled={locked} onClick={onStory}>[故事手记]</button>
          {onStartStory ? <button type="button" disabled={locked} onClick={onStartStory}>[开始剧情]</button>
            : storyRoute && (storyRoute.action ? actionButton(storyRoute.action) : <span>{storyRoute.note}</span>)}
        </div>
      </article>}
    </section>
  );
}
