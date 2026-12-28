import { useMemo } from "react";
import type { DatePlanEvent, GameState, OutingChoiceValue } from "../../../modernization/runtime/state/game-state.js";
import { askYn, pickOne, type PromptSpec } from "../../../modernization/runtime/command/prompt.js";
import { datePlanScheduleLabel } from "../../../modernization/runtime/world/date-appointments.js";
import type { morningReplyView } from "../../../modernization/runtime/world/morning-reply.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { EventChoicePanel, EventResultLines } from "./EventChoicePanel.js";
import PromptMenu from "./PromptMenu.js";

/** Sentinel option value for "decline every offered situation". */
const DISMISS_SITUATIONS = "__dismiss__";

/** An invitation belongs to its partner, even if another character is selected. */
export function DateInvitationPanel({
  state, offeredDates, interactionOpen, onReply,
}: {
  state: GameState;
  offeredDates: readonly DatePlanEvent[];
  interactionOpen: boolean;
  onReply: (commandNo: 19989 | 19988, invitation: DatePlanEvent) => void;
}) {
  const offeredDate = offeredDates[0];
  const scheduledDate = (state.worldEvents ?? [])
    .filter((event): event is DatePlanEvent => event.kind === "date-plan" && ["scheduled", "waiting"].includes(event.phase) && event.scheduledStartTick != null)
    .sort((a, b) => (a.scheduledStartTick ?? Infinity) - (b.scheduledStartTick ?? Infinity) || a.partner - b.partner)[0];
  return (
    <>
      {offeredDate && !interactionOpen && (
        <section className="date-invitation-card" data-testid="date-invitation-card" role="dialog" aria-live="assertive" aria-labelledby="date-invitation-title">
          <div className="date-invitation-card__heading">约会邀约</div>
          <strong id="date-invitation-title">
            {state.charas[offeredDate.partner]?.callName ?? `#${offeredDate.partner}`}想和你约个时间一起出门。
          </strong>
          <p>提案：{datePlanScheduleLabel(offeredDate)}</p>
          {offeredDates.length > 1 && <p>另有 {offeredDates.length - 1} 份邀约，回应后会依次显示。</p>}
          <div className="date-invitation-card__actions">
            <button type="button" data-testid="accept-date-invitation" onClick={() => onReply(19989, offeredDate)}>
              [接受{state.charas[offeredDate.partner]?.callName ?? `#${offeredDate.partner}`}的邀约]
            </button>
            <button type="button" data-testid="decline-date-invitation" onClick={() => onReply(19988, offeredDate)}>
              [婉拒{state.charas[offeredDate.partner]?.callName ?? `#${offeredDate.partner}`}]
            </button>
          </div>
        </section>
      )}

      {scheduledDate && (
        <div className="date-appointment-status" data-testid="date-appointment-status" role="status">
          已预约：与{state.charas[scheduledDate.partner]?.callName ?? `#${scheduledDate.partner}`} · {datePlanScheduleLabel(scheduledDate)}
        </div>
      )}
    </>
  );
}

/** Keep the original event precedence and the separate choice and result owners. */
export function GameEventOverlays({
  state, morningReply, formalAmbientBlock, promptOpen, storyBusy,
}: {
  state: GameState;
  morningReply: ReturnType<typeof morningReplyView>;
  formalAmbientBlock: boolean;
  promptOpen: boolean;
  storyBusy: boolean;
}) {
  const resolveMobMeal = useGameStateStore((s) => s.resolveMobMealAction);
  const resolveMorningReply = useGameStateStore((s) => s.resolveMorningReplyAction);
  const resolveFestivalEvent = useGameStateStore((s) => s.resolveFestivalEventAction);
  const chooseNarrativeSituation = useGameStateStore((s) => s.chooseNarrativeSituationAction);
  const dismissNarrativeSituations = useGameStateStore((s) => s.dismissNarrativeSituationsAction);
  // The overnight situation menu, rendered only while a set is outstanding.
  // Option values are situation ids plus the DISMISS sentinel, so the pick
  // handler never has to infer intent from an index.
  const situationPrompt = useMemo<PromptSpec | null>(() => {
    const session = state.narrativeSituationSession;
    // A runtime-picked set is never a question for the player: it exists only
    // long enough for the runtime to open one of them.
    if (session?.autoSelect) return null;
    const situations = session?.situations;
    if (!situations || situations.length === 0) return null;
    return pickOne("今天想去看看哪件事？", [
      ...situations.map((situation) => ({ id: situation.id, label: [situation.locationIds[0], situation.premise].join(" · ") })),
      { id: DISMISS_SITUATIONS, label: "先不管" },
    ]);
  }, [state.narrativeSituationSession]);
  const resolveMobGirlMemory = useGameStateStore((s) => s.resolveMobGirlMemoryAction);
  const resolveOutingChoice = useGameStateStore((s) => s.resolveOutingChoiceAction);
  const cancelOutingChoice = useGameStateStore((s) => s.cancelOutingChoiceAction);
  const closeOutingChoiceResult = useGameStateStore((s) => s.closeOutingChoiceResultAction);

  return (
    <>
      {state.mobGirlMemorySession && !promptOpen && (() => {
        const current = state.charas[state.mobGirlMemorySession.charaNum];
        const remembered = Object.entries(state.dynamicCharacters ?? {})
          .filter(([, meta]) => meta.lifecycle === "remembered" && meta.rememberedSlot !== undefined)
          .sort(([, a], [, b]) => (a.rememberedSlot ?? 99) - (b.rememberedSlot ?? 99));
        const full = remembered.length >= 20;
        const spec = full
          ? pickOne(
              `路人档案已经满了。要忘掉谁，改为记住${current?.callName ?? "今天遇到的女孩"}？`,
              [
                ...remembered.map(([id, meta]) => ({
                  id: `slot:${meta.rememberedSlot}`,
                  label: state.charas[Number(id)]?.callName ?? `档案${meta.rememberedSlot! + 1}`,
                  detail: meta.encounterSummary,
                })),
                { id: "forget", label: "忘记今天遇到的女孩" },
              ],
            )
          : askYn(
              `要把今天遇到的${current?.callName ?? "那个女孩"}忘掉，还是记得很清楚？`,
              "记得很清楚",
              "忘记了",
            );
        return (
          <PromptMenu
            spec={spec}
            onPick={(answer) => {
              if (answer.kind === "ask_yn") resolveMobGirlMemory(answer.value);
              if (answer.kind === "pick_one") {
                if (answer.value === "forget") resolveMobGirlMemory(false);
                else if (typeof answer.value === "string" && answer.value.startsWith("slot:")) {
                  resolveMobGirlMemory(true, Number(answer.value.slice(5)));
                }
              }
            }}
          />
        );
      })()}

      {state.mobMealSession && !state.mobGirlMemorySession && !promptOpen && (
        <PromptMenu
          spec={askYn("被推荐了由哥布林制作的料理。要吃么？", "吃", "拒绝")}
          onPick={(answer) => {
            if (answer.kind === "ask_yn") resolveMobMeal(answer.value);
          }}
        />
      )}

      {state.festivalEventSession && !promptOpen && !state.mobGirlMemorySession && !state.mobMealSession && (
        <PromptMenu
          spec={state.festivalEventSession.prompt}
          onPick={(answer) => resolveFestivalEvent(answer)}
        />
      )}

      {morningReply && !formalAmbientBlock && !state.mobGirlMemorySession && !state.mobMealSession
        && !state.outingEventSession && !state.sleepSession && (
        <div className="outing-event-frame outing-event-frame--choice" data-testid="morning-reply">
          <div className="outing-event-frame__panel" role="dialog" aria-label="清晨的回应">
            <div className="outing-event-frame__title">清晨 · {state.charas[state.morningReply!.target]?.callName ?? "同伴"}</div>
            <EventChoicePanel prompt={morningReply} testId="morning-reply-options" onPick={resolveMorningReply} />
          </div>
        </div>
      )}

      {/* L3 局势菜单 — 夜间生成、醒来弹出。玩家选定后才生成引子与首幕；
          点「先不管」只是丢掉这组局势，不产生任何事件。 */}
      {situationPrompt && !morningReply && !promptOpen && !state.mobGirlMemorySession && !state.mobMealSession
        && !state.festivalEventSession && !state.outingEventSession && (
        <PromptMenu
          spec={situationPrompt}
          key={state.narrativeSituationSession?.id}
          storyBusy={storyBusy}
          onPremise={playerIntent => useGameStateStore.getState().runNarrativeDirectorAction({ manual: true, playerIntent })}
          onPick={(answer) => {
            if (answer.kind !== "pick_one") return;
            const picked = String(answer.value);
            if (picked === DISMISS_SITUATIONS) dismissNarrativeSituations();
            else void chooseNarrativeSituation(picked);
          }}
        />
      )}

      {/* 路途中遭遇的选择阶段 — 与结局阶段同一个黑色全屏 frame(实玩反馈:
        外出事件要从选择到结局都在独立黑框中完整呈现,不叠加在主场景之上)。
        因幡流动商贩(EV7)/妖怪狸(EV2)/陌生女人(EV5)/救助动物(EV6)/可疑男人(EV3)
        的选项直接在此结算;点击后由下面的 `outing-choice-result` 分支在同一
        frame 中呈现结局。背景不再透出主页面,点击分支后也不会突兀地蹦出新框。 */}
      {state.outingEventSession && state.outingEventSession.kind === "outing-choice" && !promptOpen && (() => {
        const session = state.outingEventSession;
        if (session.kind !== "outing-choice") return null;
        return (
          <div className="outing-event-frame outing-event-frame--choice" data-testid="outing-event-choice">
            <div className="outing-event-frame__panel" role="dialog" aria-label="路上遭遇">
              <div className="outing-event-frame__title">
                {session.eventId === 1 ? "道中 · 弹幕交锋" : session.channel === "outing-departure" ? "出门时遇到的遭遇" : "归途中遇到的遭遇"}
              </div>
              <EventChoicePanel
                prompt={session.prompt}
                testId="outing-event-choice-panel"
                openingTestId="outing-event-intro"
                className={session.eventId === 1 ? "event-choice-panel--outing event-choice-panel--duel" : "event-choice-panel--outing"}
                onPick={(value) => resolveOutingChoice(value as OutingChoiceValue)}
                buttonTestId={(value) => `outing-event-option-${String(value)}`}
              />
              {session.eventId !== 1 && <button
                type="button"
                className="outing-event-frame__btn"
                onClick={() => cancelOutingChoice()}
              >
                取消
              </button>}
            </div>
          </div>
        );
      })()}

      {/* 路途中遭遇的完整结局 — 黑色全屏 frame,所有事件行(玩家选的分支 + 后续旁白)
       都在这里完整呈现,只有点「继续」后才写入 eventLog 并关闭面板。
       实玩反馈: 这是「在路上遇到的遭遇」,不应叠加在主场景之上。 */}
      {state.outingEventSession?.kind === "outing-choice-result" && (() => {
        const session = state.outingEventSession;
        if (session.kind !== "outing-choice-result") return null;
        return (
          <div className="outing-event-frame" data-testid="outing-event-result">
            <div className="outing-event-frame__panel" role="dialog" aria-label="路上遭遇">
              <div className="outing-event-frame__title">
                {session.eventId === 1 ? "道中 · 弹幕交锋" : session.channel === "outing-departure" ? "出门时遇到的遭遇" : "归途中遇到的遭遇"}
              </div>
              {session.answer !== undefined && (
                <div className="outing-event-frame__answer" data-testid="outing-event-answer">
                  你的选择：{session.prompt.options.find((option) => option.id === session.answer)?.label ?? String(session.answer)}
                </div>
              )}
              <EventResultLines events={session.resultEvents} state={state} testId="outing-event-result-lines" />
              <button
                type="button"
                className="outing-event-frame__btn"
                onClick={() => closeOutingChoiceResult()}
                autoFocus
              >
                继续
              </button>
            </div>
          </div>
        );
      })()}
    </>
  );
}
