import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { eventMentions } from "./kojo-mentions.js";
import type { EventPromptLine, EventPromptSpec } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import { formatGameEvent } from "./event-format.js";

export interface EventChoicePanelProps {
  prompt: EventPromptSpec;
  testId: string;
  openingTestId?: string;
  fallbackOpening?: ReadonlyArray<string>;
  onPick: (value: number | string, index: number) => void;
  buttonTestId?: (value: number | string, index: number) => string | undefined;
  /** A cancellation/leaving option stays reachable below a long choice list. */
  pinnedOptionId?: number | string;
  /** Opt in only for an event that owns the foreground while awaiting a reply. */
  keyboardSession?: string;
  className?: string;
}
function openingLines(prompt: EventPromptSpec, fallback: ReadonlyArray<string> | undefined): EventPromptLine[] {
  if (prompt.opening && prompt.opening.length > 0) return prompt.opening;
  return (fallback ?? []).map((text) => ({ kind: "narration" as const, text }));
}

/** Shared rendering for NIGHT and ODEKAKE event choices. */
export function EventChoicePanel({
  prompt,
  testId,
  openingTestId,
  fallbackOpening,
  onPick,
  buttonTestId,
  pinnedOptionId,
  keyboardSession,
  className = "",
}: EventChoicePanelProps) {
  const opening = openingLines(prompt, fallbackOpening);
  const choices = prompt.options.map((option, index) => ({ option, index }));
  const pinned = choices.find(({ option }) => option.id === pinnedOptionId);
  const panel = useRef<HTMLDivElement>(null);
  const firstEnabled = choices.find(({ option }) => !option.disabled)?.option.id;
  useLayoutEffect(() => {
    if (keyboardSession && firstEnabled !== undefined) {
      panel.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
      const list = panel.current?.querySelector(".event-choice-panel__options");
      if (list) list.scrollTop = 0;
    }
  }, [keyboardSession, firstEnabled]);
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
    // Holding Enter on "knock" must not also answer the new prompt.
    if (event.repeat && event.key === "Enter") {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape" && pinned && !pinned.option.disabled) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) onPick(pinned.option.id, pinned.index);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(event.key)) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
    const index = buttons.findIndex(button => button === event.target);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
    const adjacent = (index + direction + buttons.length) % buttons.length;
    // In a landscape grid, vertical arrows move between rows. Keep the
    // full-width leave action reachable at either end of the list.
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    const twoColumns = buttons.length > 1 && buttons[0]!.offsetTop === buttons[1]!.offsetTop
      && buttons[0]!.offsetLeft !== buttons[1]!.offsetLeft;
    const last = buttons.length - 1;
    const nextRow = index + direction * 2;
    buttons[vertical && twoColumns && index !== last
      ? nextRow < 0 ? last : Math.min(nextRow, last)
      : adjacent]?.focus();
  };
  const renderOption = ({ option, index }: typeof choices[number]) => (
    <button key={String(option.id)} type="button" className="event-choice-panel__option prompt-menu__btn"
      disabled={option.disabled} title={option.disabled ? option.detail : undefined} data-option-id={option.id}
      aria-keyshortcuts={keyboardSession && option.id === pinnedOptionId ? "Escape" : undefined}
      data-testid={buttonTestId?.(option.id, index)} onClick={() => onPick(option.id, index)}>
      <span className="prompt-menu__label">{option.label}</span>
      {option.detail && <span className="prompt-menu__detail">{option.detail}</span>}
    </button>
  );
  return (
    <div className={`event-choice-panel ${className}`.trim()} data-testid={testId}
      ref={panel} onKeyDown={keyboardSession ? navigate : undefined}>
      {opening.length > 0 && (
        <div className="event-choice-panel__opening" data-testid={openingTestId}>
          {opening.map((line, index) => (
            <p key={`${line.kind}-${index}`} className={`event-choice-panel__line event-choice-panel__line--${line.kind}`}>
              {line.speaker && <span className="event-choice-panel__speaker">{line.speaker}</span>}
              {line.text}
            </p>
          ))}
        </div>
      )}
      <div className="event-choice-panel__question" aria-live="polite">{prompt.question}</div>
      {prompt.options.length > 0 && (
        <div className="event-choice-panel__options">
          {choices.filter(entry => entry !== pinned).map(renderOption)}
        </div>
      )}
      {pinned && <div className="event-choice-panel__footer">{renderOption(pinned)}</div>}
    </div>
  );
}

interface EventResultLinesProps {
  events: ReadonlyArray<ObservationEvent>;
  state: Readonly<GameState>;
  testId?: string;
}

/** Render every visible result kind, including DIALOGUE_LINE. */
export function EventResultLines({ events, state, testId = "event-result-lines" }: EventResultLinesProps) {
  const lines = events
    .map((event, index) => ({ event, index, text: formatGameEvent(event, state) }))
    .filter((entry) => entry.text.trim().length > 0);
  return (
    <div className="event-result-lines" data-testid={testId}>
      {lines.length === 0 ? (
        <p className="event-result-lines__empty">这段事件没有可显示的内容。</p>
      ) : lines.map(({ event, index, text }) => (
        <p
          key={`${event.kind}-${index}`}
          className={`event-result-lines__line event-result-lines__line--${event.kind.toLowerCase()}`}
          data-event-kind={event.kind}
        >
          {eventMentions(text, state, event)}
        </p>
      ))}
    </div>
  );
}
