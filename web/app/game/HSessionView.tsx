import { DialogueText } from "./KojoText.js";
import { useUiPreferences } from "../state/ui-preferences.js";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import type { TrainingSession } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { describeClothing } from "../../../modernization/runtime/state/clothing.js";
import { portraitForDynamicCharacter } from "../../../modernization/runtime/world/dynamic-portraits.js";
import type { SceneAsset } from "../../../modernization/runtime/scene/index.js";
import { isTimeStopped } from "../../../modernization/runtime/index.js";
import { useSceneBackgroundEnabled, setSceneBackgroundEnabled } from "../state/scene-display-settings.js";
import AsciiBackdrop from "./ascii/AsciiBackdrop.js";
import { sceneWeather } from "./ascii/scene-motion.js";
import CharacterFace from "./CharacterFace.js";
import PortraitSprite from "./PortraitSprite.js";
import MobPortrait from "./MobPortrait.js";
import CommandGrid, { type CommandGridAction } from "./CommandGrid.js";
import { HSessionStatus, HTrainingStats } from "./GameStatusBar.js";
import { formatGameEvent } from "./event-format.js";
import { isInteractionVisibleEvent, isMovementNarration } from "./player-visible-events.js";
import { KOJO_COLORS } from "./kojo-colors.js";
import { portraitForCommand } from "./portrait-expression.js";
import { resolveClassicPortrait } from "./portrait-display.js";
import { lookHSceneProse } from "../../../modernization/runtime/world/h-scene-prose.js";

export interface HSessionViewProps {
  state: GameState;
  scene?: Pick<SceneAsset, "id" | "displayName" | "location"> | null;
  tools?: ReactNode;
  session: Pick<TrainingSession, "target" | "mode" | "startedAtTick">;
  closing: boolean;
  actions: ReadonlyArray<CommandGridAction>;
  filters: ReadonlyArray<{ toggleId: number; label: string; on: boolean }>;
  exitControls: ReadonlyArray<{ commandNo: number; label: string; detail: string }>;
  onAction: (commandNo: number) => void;
  onToggleFilter?: (toggleId: number, target: number) => void;
  /** Completed command history followed by the current live transcript. */
  events: ReadonlyArray<ObservationEvent>;
  currentEvents?: ReadonlyArray<ObservationEvent>;
  onOpenAiSettings?: () => void;
  onClose?: () => void;
  commandNo: number | null;
  choices?: ReadonlyArray<{ label: string; disabled?: boolean }> | null;
  onPickChoice?: (index: number) => void;
  /** Pending prompt or asynchronous authoring work. A choice pause is handled separately. */
  reading: boolean;
}

/** The persisted training session owns H state; this component only presents its current result. */
export default function HSessionView(props: HSessionViewProps) {
  const { state, session } = props;
  const narrativeRef = useRef<HTMLDivElement>(null);
  const followTailRef = useRef(true);
  const [review, setReview] = useState(false);
  const effects = useUiPreferences(s => s.dialogueEffects);
  const [panel, setPanel] = useState<"scene" | "stats" | "status">("scene");
  const background = useSceneBackgroundEnabled();
  const scene = props.scene;
  const hasChoice = Boolean(props.choices?.length);
  // Bring a new decision into view on narrow screens, then allow checking stats.
  useLayoutEffect(() => {
    if (hasChoice || props.closing) setPanel("scene");
  }, [hasChoice, props.closing]);
  useLayoutEffect(() => {
    const viewport = narrativeRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followTailRef.current && viewport.clientHeight) viewport.scrollTop = viewport.scrollHeight;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const viewport = narrativeRef.current;
    if (viewport && followTailRef.current) viewport.scrollTop = viewport.scrollHeight;
  }, [props.events, props.choices, review, panel]);
  const toggleReview = () => {
    if (review) followTailRef.current = true;
    setReview(!review);
  };
  const resumeScene = () => {
    followTailRef.current = true;
    setReview(false);
    setPanel("scene");
  };
  const issue = (command: number) => {
    resumeScene();
    props.onAction(command);
  };
  const target = state.charas[session.target];
  const targetName = target?.callName ?? target?.name ?? `角色${session.target}`;
  const visibleEvents = props.events.filter((event) =>
    (event.kind === "NARRATION" && isInteractionVisibleEvent(event)) || event.kind === "DIALOGUE_LINE"
      || (event.kind === "STATUS_MESSAGE" && event.presentation === "command-feedback"),
  );
  const clothing = target ? describeClothing(target) : null;
  const { dimension, naked, sheet: outfitDimension, expression, crop: expressionPortrait } =
    resolveClassicPortrait(state, session.target);
  const commandImageEvent = [...(props.currentEvents ?? props.events)].reverse().find(
    (event): event is Extract<ObservationEvent, { kind: "KOJO_HOST_EVENT" }> =>
      event.kind === "KOJO_HOST_EVENT" && event.operation === "host-call" && event.name === "DISPLAY_COM_IMAGE",
  );
  // Upstream DISPLAY_COM_IMAGE receives SELECTCOM. Prefer that authored
  // presentation request, then the command which owns this transcript.
  const displayCommandNo = commandImageEvent?.args?.[0] ?? props.commandNo;
  const commandPortrait = displayCommandNo == null
    ? undefined
    : portraitForCommand(dimension, displayCommandNo, naked);
  // A matching authored pose is the normal fallback. When QOL has a state
  // expression crop for the active clothing, show it so desire/climax and
  // emotion continue to track the current H state instead of freezing on the
  // last command still.
  const hasStateExpression = expression !== "normal" && expressionPortrait !== outfitDimension;
  const portrait = hasStateExpression
    ? expressionPortrait
    : commandPortrait ?? expressionPortrait;
  const dynamicPortrait = portraitForDynamicCharacter(state, session.target);
  const clothingSummary = clothing?.naked
    ? "全裸"
    : clothing?.lines.length
      ? `${clothing.lines.slice(0, 2).map((line) => line.value).join(" · ")}${clothing.lines.length > 2 ? `等${clothing.lines.length}件` : ""}`
      : "衣着未记录";
  const commandsLocked = props.closing || props.reading || hasChoice;
  const bodyProse = props.closing ? [] : lookHSceneProse(state, session.target);

  return (
    <section className="h-session-view" data-testid="h-session-view" aria-label="H 会话"
      data-panel={panel} data-closing={props.closing}>
      <div className="h-session-view__mobile" role="group" aria-label="会话面板">
        {(["scene", "stats", "status"] as const).map((id, i) => (
          <button type="button" key={id} aria-pressed={panel === id}
            onClick={() => setPanel(id)}>{["场景", "人物", "状态"][i]}{id === "scene" && hasChoice && panel !== "scene" ? " · 待选" : ""}</button>
        ))}
        <span>{targetName}</span>
      </div>
      <div className="h-session-view__stage">
        <aside className="h-session-view__character" aria-label="当前对象">
          <div className="h-session-view__character-caption">
            <CharacterFace state={state} charaNum={session.target} size={56} />
            <div><strong>{targetName}</strong>
              <span data-testid="h-session-clothing">{clothingSummary}</span>
            </div>
          </div>
          <HTrainingStats state={state} target={session.target} />
        </aside>

        <main className="h-session-view__scene" data-testid="h-session-scene" data-review={review}>
          <header className="h-session-view__location">
            <strong>{scene?.displayName || state.master.location.replace(":", " · ")}</strong>
            <span className="h-session-view__phase">{props.closing ? "◇ 已结束" : "◆ 幽会"}</span>
            {scene && <button type="button" aria-pressed={background} data-testid="h-background"
              onClick={() => setSceneBackgroundEnabled(!background)}>[背景：{background ? "开" : "关"}]</button>}
            {!!visibleEvents.length && <button type="button" data-testid="h-review-toggle" aria-pressed={review}
              onClick={toggleReview}>{review ? "[回到最新]" : "[回看]"}</button>}
          </header>
          <div className="h-session-view__canvas">
            {background && scene && <AsciiBackdrop sceneId={scene.id}
              weather={sceneWeather(state, scene.location)} stopped={isTimeStopped(state)} />}
            <div className="h-session-view__portrait" data-testid="h-session-portrait" data-chara={session.target}>
              {dynamicPortrait ? (
                <MobPortrait className="h-session-view__portrait-image" portrait={dynamicPortrait} alt={targetName} testId="h-session-mob-portrait" />
              ) : (
                <PortraitSprite
                  state={state} charaNum={session.target} className="h-session-view__portrait-image"
                  source={portrait} alt={targetName} frameWidth={204} frameHeight={300} fit="contain"
                  cropTestId="h-session-portrait-crop" imageTestId="h-session-portrait-img"
                  fallback={<div className="h-session-view__portrait-fallback" role="img" aria-label={`${targetName}暂无立绘`}>{targetName}</div>}
                />
              )}
            </div>
            <div className="h-session-view__narrative" ref={narrativeRef} data-testid="h-session-narrative"
              aria-label="会话记录" tabIndex={0}
              onScroll={event => {
                const viewport = event.currentTarget;
                if (viewport.clientHeight) followTailRef.current = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 16;
              }}>
              {visibleEvents.map((event, index) => {
                const prose = event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.form === "PRINTFORMDL" && event.charaNum !== 0;
                const speaker = event.kind === "DIALOGUE_LINE" && !prose ? event.charaNum : undefined;
                const name = speaker === undefined ? undefined : speaker === 0 ? state.master.callName ?? "你"
                  : state.charas[speaker]?.callName || state.charas[speaker]?.name || `角色${speaker}`;
                return (
                  <p key={`${event.timestamp}:${event.kind}:${index}`}
                    className={`scene-view__line scene-view__line--${event.kind}${isMovementNarration(event) ? " scene-view__line--movement" : ""}${event.kind === "NARRATION" && event.surface !== undefined ? ` scene-view__line--${event.surface} scene-view__line--${event.surface}-${event.tone ?? "plain"}` : ""}`}
                    data-event-kind={event.kind} data-testid="h-session-event"
                    data-table-check={event.kind === "NARRATION" && event.tableCheck || undefined}>
                    {prose && <strong className="scene-dialogue__name">旁白</strong>}
                    {speaker !== undefined && <strong className="scene-dialogue__name"
                      style={{ color: KOJO_COLORS[speaker] ?? "var(--era-gold)" }}>{name}</strong>}
                    {event.kind === "STATUS_MESSAGE" ? event.text : <DialogueText event={event} state={state}
                      text={formatGameEvent(event, state)} enabled={effects && !review} />}
                  </p>
                );
              })}
            </div>
          </div>
          {hasChoice && (
            <div className="h-session-view__choices" role="group" aria-label="口上选项">
              {props.choices!.map((choice, index) => (
                <button key={`${index}:${choice.label}`} type="button" disabled={props.reading || props.closing || choice.disabled}
                  onClick={event => { if (event.detail < 2) { resumeScene(); props.onPickChoice?.(index); } }}>
                  [{choice.label}]
                </button>
              ))}
            </div>
          )}
        </main>

        <aside className="h-session-view__status" data-testid="h-session-state-panel">
          {props.onOpenAiSettings && <button type="button" className="h-session-view__settings" data-testid="h-ai-settings" onClick={props.onOpenAiSettings}>[AI 设置]</button>}
          {props.closing
            ? <p>会话已结束。衣着与装备按实际结果保留。</p>
            : <HSessionStatus state={state} focusedTarget={session.target} showGauges={false} />}
          {bodyProse.length > 0 && (
            <section className="h-session-view__body-prose" data-testid="h-session-body-prose" aria-label="当前身体状态">
              {bodyProse.map((section) => (
                <p key={section.id} data-testid={`h-scene-${section.id}`}>
                  <strong>【{section.title}】</strong>{section.text}
                </p>
              ))}
            </section>
          )}
        </aside>
      </div>

      <div className="game-controls">
        {props.closing ? (
          <div className="h-session-view__closing">
            <span>会话已结束</span>
            {props.onClose && <button type="button" data-testid="h-session-close" onClick={props.onClose}>[返回场景]</button>}
          </div>
        ) : (
          <div className="h-session-view__commands">
            <div className="h-session-view__command-top">
              <strong>◆ 行动</strong>
              <div className="h-exit-controls" data-testid="h-exit-controls" role="group" aria-label="H 会话控制">
                {props.exitControls.map((control) => (
                  <button key={control.commandNo} type="button" className="h-exit-controls__button" data-testid={`h-exit-${control.commandNo}`} data-command-no={control.commandNo} title={control.detail} disabled={commandsLocked} onClick={() => issue(control.commandNo)}>
                    [{control.label}]
                  </button>
                ))}
              </div>
              {props.filters.length > 0 && (
                <div className="command-filter-row" data-testid="command-filter-row">
                  <span className="command-filter-row__label">过滤</span>
                  {props.filters.map((filter) => (
                    <button key={filter.toggleId} type="button" className={`command-filter-row__btn${filter.on ? "" : " command-filter-row__btn--off"}`} data-testid="filter-toggle" data-toggle-id={filter.toggleId} data-on={filter.on} disabled={commandsLocked} onClick={() => props.onToggleFilter?.(filter.toggleId, session.target)}>
                      [{filter.label}]
                    </button>
                  ))}
                </div>
              )}
            </div>
            {props.actions.length > 0 ? (
              <CommandGrid
                exits={[]}
                actions={props.actions.map((action) => commandsLocked
                  ? { ...action, usable: false, reason: "请先完成当前对话" }
                  : action)}
                showExits={false}
                showActionGroupLabels={false}
                onExit={() => undefined}
                onAction={issue}
              />
            ) : <p className="h-session-view__empty">当前没有可用指令。可以结束会话。</p>}
          </div>
        )}
        {props.tools}
      </div>
    </section>
  );
}
