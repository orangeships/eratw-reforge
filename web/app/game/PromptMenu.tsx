import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { freeTextAnswer, pickOneAnswer, yesNoAnswer, type PromptAnswer, type PromptOption, type PromptSpec } from "../../../modernization/runtime/command/prompt.js";
import { currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import { isGipsLevel, MAX_GIPS_LEVEL } from "../../../modernization/runtime/state/danmaku-loadout.js";
import type { GameState, OutingChoicePromptLine } from "../../../modernization/runtime/state/game-state.js";
import { mobGirlCandidateProfile } from "../../../modernization/runtime/world/dynamic-characters.js";
import { useAiStore } from "../ai/store.js";
import { cycleDialogTab } from "./dialog-focus.js";
import { BugDuel } from "./BugDuel.js";
import { CookingStation } from "./CookingStation.js";
import MobGirlCandidatePanel from "./MobGirlCandidatePanel.js";
import StoryReplyMenu from "./StoryReplyMenu.js";

/** B9 prompt menu — rendered by GameClient as a modal when a command needs
 *  player input (pick_one / ask_yn / pick_many). The player's answer is sent
 *  back to the store via `resolvePromptAnswer` which re-issues the intent WITH
 *  the promptAnswer; the handler then reads it via requirePickOne/requireYesNo. */
export default function PromptMenu({
  inline,
  spec,
  onPremise,
  storyBusy,
  intro,
  commandNo,
  target,
  selections,
  state,
  onPick,
  onCancel,
}: {
  inline?: boolean;
  spec: PromptSpec;
  onPremise?: (text: string) => Promise<boolean>;
  storyBusy?: boolean;
  intro?: readonly OutingChoicePromptLine[];
  commandNo?: number;
  target?: number;
  selections?: readonly (number | string)[];
  state?: GameState;
  onPick: (answer: PromptAnswer) => void;
  onCancel?: () => void;
}) {
  const souvenir = commandNo === 626;
  const shopSurface = spec.surface === "shop";
  const hasAuthoredCancel = spec.kind === "pick_one" && spec.options.some(
    (option) => option.id === "cancel" || option.id === -1 ||
      (commandNo === 428 && option.id === 100) ||
      (commandNo === 421 && option.id === 999) ||
      (commandNo === 434 && !selections?.length && option.id === 0),
  );
  const mobGirlAiSettings = useAiStore((aiState) => aiState.settings);
  const mobGirlCandidateIndex = selections?.filter((value) => value === "next").length ?? 0;
  const mobGirlCandidate = commandNo === 444 &&
    state !== undefined &&
    spec.kind === "pick_one" &&
    spec.options.some((option) => typeof option.id === "string" && option.id.startsWith("accept:"))
    ? mobGirlCandidateProfile(
        state,
        mobGirlCandidateIndex,
      )
    : null;
  const mobGirlAiRequested = Boolean(
    mobGirlCandidate &&
    mobGirlAiSettings.enabled &&
    mobGirlAiSettings.baseUrl.trim() &&
    mobGirlAiSettings.model.trim(),
  );
  const [mobGirlLoading, setMobGirlLoading] = useState(mobGirlAiRequested);
  const [promptText, setPromptText] = useState("");
  const members = spec.options.filter(o => o.rosterName !== undefined);
  const roster = members.length > 0;
  const searchRoster = members.length > 10;
  const dialog = useRef<HTMLDivElement>(null);
  const stagedPicker = !inline && (commandNo === 421 || commandNo === 422 || commandNo === 484);
  useLayoutEffect(() => {
    if (!stagedPicker) return;
    const previous = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [stagedPicker]);
  const searchInput = useRef<HTMLInputElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const query = searchRoster ? promptText.trim().normalize("NFKC").toLowerCase() : "";
  const matches = query ? members.filter(o => /^\d+$/.test(query)
    ? String(o.id) === String(Number(query))
    : o.rosterName!.normalize("NFKC").toLowerCase().includes(query)) : members;
  const toggleRoster = members.some(o => o.selected !== undefined);
  // A selection can change the invitation summary. Keep the name filter and
  // position until the player actually leaves that step.
  const inputScope = toggleRoster ? "participants" : spec.question;
  useLayoutEffect(() => setPromptText(""), [inputScope, commandNo]);
  useLayoutEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [inputScope, query, commandNo, spec.guidance]);
  const clearSearch = () => {
    setPromptText("");
    searchInput.current?.focus();
  };
  const numericLoad = commandNo === 480 && spec.kind === "free_text";
  const textValid = numericLoad ? /^\d+$/.test(promptText) && isGipsLevel(Number(promptText)) : Boolean(promptText.trim());
  useEffect(() => {
    setMobGirlLoading(mobGirlAiRequested);
  }, [mobGirlAiRequested, mobGirlCandidateIndex]);
  if (commandNo === 413 && state && spec.kind === "pick_one") {
    return <CookingStation state={state} target={target ?? 0} spec={spec} selections={selections ?? []} onPick={onPick} onCancel={onCancel} />;
  }
  if (state && ((commandNo === 483 && target) || commandNo === 497)) {
    return <BugDuel key={commandNo} state={state} target={target ?? 0} training={commandNo === 497}
      router={currentIntentDeps().router} onPick={onPick} onCancel={onCancel} />;
  }
  const opening = spec.guidance?.lines.map(line => ({ ...line, kind: "dialogue" })) ?? intro;
  const question = <div className="prompt-menu__question" aria-live={stagedPicker ? "polite" : undefined}>
    {spec.guidance?.summary ?? spec.question}
  </div>;
  const optionButton = (o: PromptOption, index: number) => (
    <button
      key={String(o.id)}
      type="button"
      className={`prompt-menu__btn${souvenir && o.id === -1 ? " prompt-menu__btn--souvenir-cancel" : ""}`}
      disabled={o.disabled}
      aria-pressed={o.selected}
      title={o.disabled ? o.detail ?? "当前条件不足" : undefined}
      onClick={() => onPick(pickOneAnswer(o.id))}
    >
      {onPremise && <span>{index + 1}.</span>}
      <span className="prompt-menu__label">{o.label}</span>
      {o.detail && (
        <span className="prompt-menu__detail">{o.detail}</span>
      )}
    </button>
  );
  return (
    <div
      className={inline ? "inline-choice" : "interaction-box__scrim interaction-box__scrim--prompt"}
      data-testid="prompt-menu"
      ref={dialog}
      tabIndex={stagedPicker ? -1 : undefined}
      aria-modal={stagedPicker || undefined}
      onKeyDown={stagedPicker ? event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        cycleDialogTab(event);
        if (event.key === "Enter" && event.repeat) event.preventDefault();
        if (event.key !== "Escape" || !onCancel) return;
        event.stopPropagation();
        event.preventDefault();
        if (event.repeat) return;
        if (searchRoster && promptText) clearSearch();
        else onCancel();
      } : undefined}
      role={inline ? "group" : "dialog"}
      aria-label={spec.guidance?.summary ?? spec.question}
      onClick={inline ? undefined : onCancel}
    >
      <div
        className={mobGirlCandidate
            ? "prompt-menu prompt-menu--mob-girl"
            : souvenir
              ? "prompt-menu prompt-menu--souvenir"
              : shopSurface
                ? "prompt-menu prompt-menu--shop-grid"
                : "prompt-menu"}
        data-picker={roster ? "roster" : spec.guidance ? "guidance" : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cooking-workbench__main" data-shrine-prompt={commandNo === 421 || commandNo === 434 || commandNo === 435 ? "" : undefined}>
          {mobGirlCandidate && (
            <MobGirlCandidatePanel profile={mobGirlCandidate} onLoadingChange={setMobGirlLoading} />
          )}
          {(!mobGirlCandidate || !mobGirlLoading) && (
            <>
              {spec.guidance && question}
              {opening && opening.length > 0 && (
                <div className="prompt-menu__intro" {...(spec.guidance
                  ? { ref: scrollArea, role: "region", "aria-label": "同伴指路", tabIndex: 0 }
                  : { "data-testid": "outing-event-intro" })}>
                  {opening.map((line, index) => (
                    <p
                      key={`${line.kind}-${index}`}
                      className={line.kind === "dialogue" ? "prompt-menu__intro-line prompt-menu__intro-line--dialogue" : "prompt-menu__intro-line"}
                    >
                      {line.speaker && <span className="prompt-menu__intro-speaker">{line.speaker}</span>}
                      {line.text}
                    </p>
                  ))}
                </div>
              )}
              {!spec.guidance && question}
              {searchRoster && (
                <div className="prompt-menu__search">
                  <input type="search" placeholder="输入角色名或编号" aria-label={commandNo === 421 ? "查找祈愿对象" : "查找角色"}
                    ref={searchInput} value={promptText} onChange={event => setPromptText(event.target.value)}
                    onKeyDown={event => {
                      if (!["Escape", "Tab"].includes(event.key)) event.stopPropagation();
                    }} />
                  <span role="status">{matches.length ? `${matches.length} / ${members.length} 人` : "没有匹配的角色"}</span>
                  {!matches.length && <button type="button" onClick={clearSearch}>清空搜索</button>}
                </div>
              )}
              {spec.kind === "pick_one" && (
                <div className="prompt-menu__options" ref={roster ? scrollArea : undefined}>
                  <StoryReplyMenu onReply={onPremise} pending={storyBusy} premise>
                    {(roster ? matches : spec.options).map(optionButton)}
                  </StoryReplyMenu>
                </div>
              )}
              {roster && <div className="prompt-menu__actions">
                {spec.options.filter(o => o.rosterName === undefined).map(optionButton)}
              </div>}
              {spec.kind === "ask_yn" && (
                <div className="prompt-menu__options">
                  <button
                    type="button"
                    className="prompt-menu__btn"
                    disabled={spec.options.find(o => o.id === 1)?.disabled}
                    onClick={() => onPick(yesNoAnswer(true))}
                  >
                    {spec.options.find((o) => o.id === 1)?.label ?? "是"}
                  </button>
                  <button
                    type="button"
                    className="prompt-menu__btn"
                    disabled={spec.options.find(o => o.id === 0)?.disabled}
                    onClick={() => onPick(yesNoAnswer(false))}
                  >
                    {spec.options.find((o) => o.id === 0)?.label ?? "否"}
                  </button>
                </div>
              )}
              {spec.kind === "free_text" && (
                <form className="prompt-menu__options" onSubmit={event => { event.preventDefault(); if (textValid) onPick(freeTextAnswer(promptText)); }}>
                  <input aria-label={numericLoad ? "特训负荷" : "输入内容"}
                    type={numericLoad ? "number" : "text"} min={numericLoad ? 0 : undefined}
                    max={numericLoad ? MAX_GIPS_LEVEL : undefined} step={numericLoad ? 1 : undefined}
                    value={promptText} onChange={event => setPromptText(event.target.value)} />
                  <button className="prompt-menu__btn" type="submit" disabled={!textValid}>确定</button>
                </form>
              )}
              {onCancel && !hasAuthoredCancel && (
                <button
                  type="button"
                  className="prompt-menu__btn prompt-menu__btn--cancel"
                  onClick={onCancel}
                >
                  取消
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
