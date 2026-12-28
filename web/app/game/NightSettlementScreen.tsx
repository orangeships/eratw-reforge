import { lifeTitles } from "../../../modernization/runtime/world/daily-life.js";
import { kagerouEvents } from "../../../modernization/runtime/world/daily-kagerou.js";
import { eventMentions } from "./kojo-mentions.js";
import { useEffect, useRef, useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { PromptAnswer } from "../../../modernization/runtime/command/prompt.js";
import { formatGameEvent } from "./event-format.js";
import { EventChoicePanel } from "./EventChoicePanel.js";
import { dailyEventPromptView } from "../../../modernization/runtime/world/daily-event.js";
import PortraitSprite from "./PortraitSprite.js";
import { portraitForExpression } from "./portrait-expression.js";
import { resolveClassicPortrait } from "./portrait-display.js";

interface Props {
  state: GameState;
  onSettleSleep: () => void;
  onResolveDailyEvent?: (answer: boolean | PromptAnswer) => void;
  onRecoverDailyEvent?: () => void;
  onContinue: () => void;
}

interface DisplayLine {
  text: React.ReactNode;
  kind: string;
}

/**
 * A per-character 小剧场 block, revealed one at a time. `charaNum` 0/undefined
 * marks global lines (night DAYEVENT, farm/brew results, day-end pay); everything
 * else is a single character's day-end block (呢喃 → 自慰 → 陷落事件 → 属性
 * 升级), grouped by `charaNum` from the runtime's night report. Blocks carry NO
 * added title text — every line shown is verbatim game/kojo output (each names
 * its own character; the 呢喃 keeps its upstream `▼〜的呢喃` header). Blocks are
 * only separated visually so a click reveals one character at a time.
 */
interface Block {
  key: string;
  charaNum: number;
  onanism: boolean;
  lines: DisplayLine[];
}

function clockText(state: GameState): string {
  const minuteOfDay = ((state.time.tickValue % 1440) + 1440) % 1440;
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const mm = String(minuteOfDay % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

type NightEvent = Extract<ObservationEvent, { kind: "NARRATION" | "DIALOGUE_LINE" }>;

function charaNumOf(e: NightEvent): number {
  // DIALOGUE_LINE always carries charaNum; NARRATION carries an optional one
  // (tagged by the ABLUP / ONANISM / fall-state producers). 0 = global.
  return "charaNum" in e && typeof e.charaNum === "number" ? e.charaNum : 0;
}

/**
 * Group the runtime's flat `nightReport` into ordered per-character blocks.
 * A run of global narration separates character scenes. Keep characters in
 * first-seen order within each scene, without pulling final RANK_POINT payouts
 * into the opening farm report or an earlier portrait into a later scene.
 */
function buildBlocks(state: GameState): Block[] {
  const blocks: Block[] = [];
  const byChara = new Map<number, Block>();
  for (const e of state.nightReport ?? []) {
    if (e.kind !== "NARRATION" && e.kind !== "DIALOGUE_LINE") continue;
    const text = formatGameEvent(e, state);
    if (text.trim().length === 0) continue;
    const charaNum = charaNumOf(e);
    const previous = blocks.at(-1);
    if (previous && (previous.charaNum === 0) !== (charaNum === 0)) byChara.clear();
    let block = byChara.get(charaNum);
    if (!block) {
      block = { key: `${charaNum}-${blocks.length}`, charaNum, onanism: false, lines: [] };
      byChara.set(charaNum, block);
      blocks.push(block);
    }
    if (e.portrait === "onanism") block.onanism = true;
    block.lines.push({ text: eventMentions(text, state, e), kind: e.kind });
  }
  return blocks;
}

export default function NightSettlementScreen({
  state,
  onSettleSleep,
  onResolveDailyEvent = () => undefined,
  onRecoverDailyEvent = () => undefined,
  onContinue,
}: Props) {
  const streamRef = useRef<HTMLDivElement | null>(null);
  const settledSessionKey = useRef<string | null>(null);
  // App-level store updates can recreate this callback while the sleep screen
  // is fading in. Keep the short settlement timer tied to the sleep session,
  // not to that render-only callback identity; otherwise each parent rerender
  // cancels and restarts it forever.
  const settleSleepRef = useRef(onSettleSleep);
  useEffect(() => {
    settleSleepRef.current = onSettleSleep;
  }, [onSettleSleep]);
  const pending = state.sleepSession ?? null;
  const dailyPrompt = state.dailyEventSession
    ? dailyEventPromptView(state, state.dailyEventSession)
    : null;
  const visit = kagerouEvents.find(event => event.id === state.dailyEventSession?.eventId);
  // Visit steps reuse numeric options. A repeated question can also have a
  // new opening, so reset the panel only when the actual step changes.
  const visitStep = visit && dailyPrompt
    ? JSON.stringify([visit.id, state.dailyEventSession?.data?.history, dailyPrompt.prompt])
    : undefined;
  const [settling, setSettling] = useState(pending !== null && dailyPrompt === null);
  const blocks = buildBlocks(state);
  const hasContent = blocks.length > 0;
  const [revealed, setRevealed] = useState(1);
  const shownCount = Math.min(revealed, Math.max(1, blocks.length));
  const more = !pending && shownCount < blocks.length;
  // A paused daily event interrupts the night; its choices must never read as
  // just another row of the subsequent deterministic settlement report.
  const stage = pending && state.dailyEventSession ? "event" : pending ? "transition" : "settlement";

  useEffect(() => {
    setRevealed(1);
  }, [pending, blocks.length]);

  useEffect(() => {
    if (!pending) {
      settledSessionKey.current = null;
      setSettling(false);
      return;
    }
    if (dailyPrompt) {
      setSettling(false);
      return;
    }
    // A malformed/obsolete persisted phase must be explicitly recovered;
    // calling the ordinary sleep callback would be rejected by the store and
    // leave this screen looking permanently busy.
    if (state.dailyEventSession) {
      setSettling(false);
      return;
    }
    const key = [
      pending.startedAtTick,
      pending.requestedWakeMinute ?? "",
      pending.forced ? 1 : 0,
    ].join(":");
    if (settledSessionKey.current === key) return;
    setSettling(true);
    // The state transition used to happen in the first effect frame, making
    // a voluntary sleep and an exhaustion collapse visually indistinguishable.
    // Mark the session only when the callback really fires. React StrictMode
    // intentionally mounts, cleans up and remounts effects in development;
    // marking before the timer fires would let the first cleanup cancel the
    // only timer while the second pass incorrectly believes work is complete.
    const timer = window.setTimeout(() => {
      settledSessionKey.current = key;
      settleSleepRef.current();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    pending?.startedAtTick,
    pending?.requestedWakeMinute,
    pending?.forced,
    state.dailyEventSession?.eventDay,
  ]);

  useEffect(() => {
    const el = streamRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shownCount]);

  const advance = (): void => {
    if (more) setRevealed((v) => v + 1);
  };

  return (
    <section
      className={`night-settlement night-settlement--${stage}${settling && stage === "transition" ? " night-settlement--settling" : ""}`}
      data-testid="screen-night-settlement"
      data-stage={stage}
    >
      <div className="night-settlement__fade" aria-hidden="true" />
      <div className="night-settlement__panel">
        <p className="night-settlement__eyebrow">
          {stage === "event"
            ? `第 ${state.time.dayIndex + 1} 日 · 夜间事件`
            : stage === "transition"
              ? `第 ${state.time.dayIndex + 1} 日 · ${clockText(state)}`
              : `第 ${state.time.dayIndex + 1} 日 · 清晨前`}
        </p>
        <h1>{stage === "event" ? (visit?.label ?? lifeTitles[state.dailyEventSession!.eventId] ?? "夜里发生了一件事")
          : pending ? "夜色落下" : "这一夜"}</h1>

        {pending ? (
          <div className="night-settlement__pending" data-testid="night-pending">
            {dailyPrompt ? (
              <EventChoicePanel
                key={visitStep}
                keyboardSession={visitStep}
                className={state.dailyEventSession?.eventId === 12 ? "event-choice-panel--duel" : ""}
                prompt={dailyPrompt.prompt}
                testId="daily-event-prompt"
                fallbackOpening={dailyPrompt.lines}
                onPick={(value, index) => onResolveDailyEvent(
                  state.dailyEventSession?.kind === "ev0-fairy-punishment"
                    ? value === 1 || index === 0
                    : { kind: "pick_one", value },
                )}
                buttonTestId={(value, index) => index === 0
                  ? "daily-event-yes"
                  : index === 1
                    ? "daily-event-no"
                    : `daily-event-option-${String(value)}`}
              />
            ) : state.dailyEventSession ? (
              <div className="night-settlement__recovery" data-testid="daily-event-recovery">
                <p>这段夜间事件已经无法从存档恢复。</p>
                <p>不会套用不确定的效果，可以安全跳过并继续结算。</p>
                <div className="night-settlement__actions">
                  <button type="button" data-testid="daily-event-recover" onClick={onRecoverDailyEvent}>
                    安全跳过
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p>
                  {pending.forced
                    ? "体力已经耗尽，你失去了意识。夜晚会替你完成余下的日替处理。"
                    : "你合上眼睛，夜色渐渐吞没了房间。"}
                </p>
                <small data-testid="night-settling-hint">正在结算今晚……</small>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="night-settlement__summary" data-testid="night-report-summary">
              一天结束了。
            </p>
            <div
              ref={streamRef}
              className="night-settlement__stream"
              data-testid="night-stream"
              onClick={advance}
              role={more ? "button" : undefined}
              title={more ? "点击继续" : undefined}
            >
              {!hasContent ? (
                <p
                  className="night-settlement__line night-settlement__line--empty"
                  data-event-kind="empty"
                >
                  今天平静无事，没有特别的变化。
                </p>
              ) : (
                blocks.slice(0, shownCount).map((block, blockIndex) => (
                  <div
                    key={block.key}
                    className={`night-settlement__block${
                      blockIndex === shownCount - 1
                        ? " night-settlement__block--entering"
                        : ""
                    }`}
                    data-testid="night-block"
                    data-chara={block.charaNum}
                  >
                    {block.charaNum > 0 && state.charas[block.charaNum] && (() => {
                      const { sheet, crop } = resolveClassicPortrait(state, block.charaNum, block.onanism ? "face" : undefined);
                      const portrait = block.onanism ? portraitForExpression(sheet, "lust") : crop;
                      return (
                        <PortraitSprite
                          faceOnly={block.onanism}
                          state={state}
                          charaNum={block.charaNum}
                          source={portrait}
                          alt={state.charas[block.charaNum]?.callName ?? `角色${block.charaNum}`}
                          className={`night-settlement__portrait${block.onanism ? " night-settlement__portrait--onanism" : ""}`}
                          frameWidth={112}
                          frameHeight={172}
                          cropTestId="night-block-portrait"
                        />
                      );
                    })()}
                    <div className="night-settlement__block-lines">
                      {block.lines.map((line, index) => (
                        <p
                          key={`${block.key}-${index}`}
                          className={`night-settlement__line night-settlement__line--${line.kind}`}
                          data-event-kind={line.kind}
                        >
                          {line.text}
                        </p>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="night-settlement__actions">
              {more ? (
                <button
                  type="button"
                  data-testid="night-more"
                  onClick={advance}
                >
                  ▼ 继续（{shownCount}/{blocks.length}）
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="night-continue-menu"
                  onClick={onContinue}
                >
                  前往起床前主菜单
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
