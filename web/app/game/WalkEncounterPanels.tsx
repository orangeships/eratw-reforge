import type { GameState, WalkEncounter, WalkSession } from "../../../modernization/runtime/state/game-state.js";
import type { PrivateDoorView } from "../../../modernization/runtime/world/private-door.js";
import type { WalkChoice, WalkChoiceToken } from "../../../modernization/runtime/world/skip-move.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { WalkProgress } from "./AutomaticWalkEncounter.js";
import { EventChoicePanel } from "./EventChoicePanel.js";
import { eventMentions } from "./kojo-mentions.js";
import { kojoColor } from "./kojo-colors.js";
import { formatGameEvent } from "./event-format.js";
import MobPortrait from "./MobPortrait.js";
import PortraitSprite from "./PortraitSprite.js";
import { classicPortraitForDisplay } from "./portrait-display.js";
import { portraitForDynamicCharacter } from "../../../modernization/runtime/world/dynamic-portraits.js";

/** KEHAI → activity tag for the mid-walk encounter prompt (mirrors the
 *  SKIP_MOVE narration suffix; idle has no tag). */
const WALK_ACTIVITY: Record<number, string> = {
  2: "（工作中）",
  3: "（睡眠中）",
  4: "（自由行动中）",
};

export function PrivateDoorPanel({
  doorView, awaitingDoor, blocked, onResolve,
}: {
  doorView: PrivateDoorView;
  awaitingDoor: boolean;
  blocked: boolean;
  onResolve?: (choice: WalkChoice, expected?: WalkChoiceToken) => void;
}) {
  return (
    <div className="walk-encounter private-door" role="dialog" aria-label={`${doorView.room}门前`}>
      <div className="walk-encounter__body private-door__body">
        <div className="private-door__title"><span>{doorView.room}</span><span>门前</span></div>
        {doorView.check && <div className="private-door__check" role="status" data-testid="private-door-check"
          data-grade={doorView.check.grade}>
          <span className="private-door__die" role="img" aria-label={`骰点 ${doorView.check.roll}`}>
            <span>{doorView.check.roll}</span>
          </span>
          <div>
            <div className="private-door__score">
              <span>{doorView.check.grade === "failure" ? "强开失败" : "强开成功"}</span>
              <span>合计 {doorView.check.total} / 难度 {doorView.check.difficulty}</span>
            </div>
            {(doorView.check.ability !== 0 || doorView.check.situation !== 0) && <small>
              {doorView.check.ability !== 0 && `战斗能力 +${doorView.check.ability}`}
              {doorView.check.situation !== 0 && ` 情境 ${doorView.check.situation > 0 ? "+" : ""}${doorView.check.situation}`}
            </small>}
          </div>
        </div>}
        <EventChoicePanel prompt={{ kind: "pick_one", question: awaitingDoor ? "等候门内回应……" : doorView.text, options: doorView.options.map(option => ({ ...option,
          disabled: (awaitingDoor && option.id !== "door-leave") || blocked })) }} testId="private-door-actions"
          pinnedOptionId="door-leave" keyboardSession={doorView.id}
          buttonTestId={value => `private-${value}`}
          onPick={value => onResolve?.(String(value) as WalkChoice, { doorVisitId: doorView.id, revision: doorView.revision })} />
      </div>
    </div>
  );
}

export function LockedDoorPanel({
  state, lockedDoor, onChoice,
}: {
  state: GameState;
  lockedDoor: NonNullable<WalkSession["lockedDoor"]>;
  onChoice: (choice: WalkChoice) => void;
}) {
  return (
    <div className="walk-encounter" role="dialog" aria-label="上锁的房间">
      <div className="walk-encounter__portrait">
        {portraitForDynamicCharacter(state, lockedDoor.ownerCharaNum) ? (
          <MobPortrait
            className="walk-encounter__portrait-img walk-encounter__portrait-img--mob"
            portrait={portraitForDynamicCharacter(state, lockedDoor.ownerCharaNum)!}
            alt={lockedDoor.ownerName}
            testId="locked-door-mob-portrait"
          />
        ) : (
          <PortraitSprite
            state={state}
            charaNum={lockedDoor.ownerCharaNum}
            className="walk-encounter__portrait-img"
            source={classicPortraitForDisplay(state, lockedDoor.ownerCharaNum)}
            alt={lockedDoor.ownerName}
            frameWidth={112}
            frameHeight={172}
            fallback={<span className="walk-encounter__portrait-fallback" aria-hidden="true" />}
          />
        )}
        <span className="walk-encounter__name">{lockedDoor.ownerName}</span>
      </div>
      <div className="walk-encounter__body">
        <p className="walk-encounter__text">
          {lockedDoor.location.split(":").pop()}的门锁着，
          {lockedDoor.ownerName}似乎正在里面睡觉。
        </p>
        <p className="walk-encounter__hint">要潜入房间吗？</p>
        <div className="walk-encounter__choices">
          <button
            type="button"
            data-testid="locked-door-sneak"
            onClick={() => onChoice("sneak")}
          >
            潜入房间
          </button>
          <button
            type="button"
            data-testid="locked-door-giveup"
            onClick={() => onChoice("giveup")}
          >
            算了吧
          </button>
        </div>
      </div>
    </div>
  );
}

/** A result card keeps the previous encounter visible as the next one queues. */
export function WalkEncounterCard({
  state, encounter, route, resultPhase, kojoLines, onChoice, onAdvance,
}: {
  state: GameState;
  encounter: WalkEncounter;
  route: readonly string[];
  resultPhase?: "single" | "multi";
  kojoLines: readonly Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }>[];
  onChoice: (choice: WalkChoice) => void;
  onAdvance: () => void;
}) {
  const showWalkEncounterChoices = state.walkSession?.encounter !== undefined && !resultPhase;
  const walkEncounterChara = state.charas[encounter.charaNum];
  return (
    <div
      className={
        "walk-encounter-stack" +
        (resultPhase ? " walk-encounter-stack--result" : "")
      }
      data-testid="walk-encounter-stack"
    >
    {showWalkEncounterChoices && state.walkSession && <WalkProgress walk={state.walkSession} route={route} />}
    <div
      className={
        "walk-encounter" +
        (resultPhase
          ? " walk-encounter--advance"
          : "")
      }
      data-testid="walk-encounter"
      role="button"
      tabIndex={resultPhase ? 0 : undefined}
      aria-label={
        resultPhase === "multi"
          ? "下一个路过的人"
          : "移动中遭遇"
      }
      onClick={
        resultPhase
          ? onAdvance
          : undefined
      }
      onKeyDown={(event) => {
        if (!resultPhase) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onAdvance();
      }}
    >
      <div className="walk-encounter__portrait" data-testid="walk-encounter-portrait">
        {portraitForDynamicCharacter(state, encounter.charaNum) ? (
          <MobPortrait
            className="walk-encounter__portrait-img walk-encounter__portrait-img--mob"
            portrait={portraitForDynamicCharacter(state, encounter.charaNum)!}
            alt={encounter.name}
            testId="walk-encounter-mob-portrait"
          />
        ) : (
          <PortraitSprite
            state={state}
            charaNum={encounter.charaNum}
            className="walk-encounter__portrait-img"
            source={classicPortraitForDisplay(state, encounter.charaNum)}
            alt={encounter.name}
            frameWidth={112}
            frameHeight={172}
            cropTestId="walk-encounter-crop"
            imageTestId="walk-encounter-img"
            fallback={<span className="walk-encounter__portrait-fallback" aria-hidden="true" />}
          />
        )}
        <span className="walk-encounter__name">
          {walkEncounterChara?.callName ?? encounter.name}
        </span>
      </div>
      <div className="walk-encounter__body">
        <p className="walk-encounter__text">
          在{encounter.location.split(":").pop()}
          遇上了 {encounter.name}
          {WALK_ACTIVITY[encounter.kehai] ?? ""}。
        </p>
        {showWalkEncounterChoices && (
          <>
            <div className="walk-encounter__choices">
              <button
                type="button"
                data-testid="walk-ignore"
                onClick={() => onChoice("ignore")}
              >
                无视
              </button>
              <button
                type="button"
                data-testid="walk-greet"
                disabled={!encounter.canGreet}
                title={encounter.canGreet ? "" : "时间停止中无法打招呼"}
                onClick={() => onChoice("greet")}
              >
                打声招呼后继续
              </button>
              <button
                type="button"
                data-testid="walk-stop"
                onClick={() => onChoice("stop")}
              >
                停下来
              </button>
            </div>
          </>
        )}
        {/* 2026-07-07: the whole encounter card is clickable for BOTH
            single and multi — the last character no longer auto-
            fades. No on-screen hint text; cursor: pointer in CSS. */}
      </div>
    </div>
    {kojoLines.length > 0 && (
      <div className="walk-encounter__kojo" data-testid="walk-encounter-kojo">
        {kojoLines.map((event, i) => (
          <p
            key={i}
            className="walk-encounter__kojo-line"
            style={{ color: kojoColor(event.charaNum) }}
          >
            {eventMentions(formatGameEvent(event, state), state, event)}
          </p>
        ))}
      </div>
    )}
    </div>
  );
}
