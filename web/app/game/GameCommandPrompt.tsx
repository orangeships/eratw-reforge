import { useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { NetCast } from "../../../modernization/runtime/state/bug-catching.js";
import { useSceneStore } from "../state/scene-store.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { dismissSceneAmbientForParticipant } from "../ai/ambient-runtime.js";
import { BugNet } from "./BugNet.js";
import PromptMenu from "./PromptMenu.js";

type PendingPrompt = NonNullable<ReturnType<typeof useGameStateStore.getState>["pendingPrompt"]>;

/** Only short, plain choices are eligible for the action slot.
 * The shell also checks whether a reader or another activity owns the screen. */
export function isInlineCommandPrompt(pendingPrompt: PendingPrompt) {
  return !pendingPrompt.staged
    && !pendingPrompt.spec.surface && ![366, 413, 444, 483, 497, 626].includes(pendingPrompt.commandNo)
    && (pendingPrompt.spec.kind === "ask_yn" || pendingPrompt.spec.kind === "pick_one")
    && pendingPrompt.spec.options.length <= 6;
}

export function GameCommandPrompt({
  state, pendingPrompt, inline, hasText, onBattleStart,
}: {
  state: GameState;
  pendingPrompt: PendingPrompt;
  inline: boolean;
  hasText: boolean;
  onBattleStart: (battle: NonNullable<GameState["danmakuBattle"]>) => void;
}) {
  const interaction = useSceneStore((s) => s.interaction);
  const closeInteraction = useSceneStore((s) => s.closeInteraction);
  const resolvePromptAnswer = useGameStateStore((s) => s.resolvePromptAnswer);
  const cancelPrompt = useGameStateStore((s) => s.cancelPrompt);
  return (
    <PromptMenu inline={inline}
      spec={pendingPrompt.spec}
      commandNo={pendingPrompt.commandNo}
      target={pendingPrompt.target}
      selections={pendingPrompt.selections}
      state={state}
      onPick={(answer) => {
        resolvePromptAnswer(answer);
        if (pendingPrompt.commandNo === 480) {
          const duel = useGameStateStore.getState().state?.danmakuBattle;
          if (duel) {
            dismissSceneAmbientForParticipant(duel.config.target);
            onBattleStart(duel);
          }
        }
      }}
      onCancel={() => {
        // A staged prompt (做饭 413 / 酿酒 450 / 菜園 418 / …) opens the
        // interaction box as an empty shell BEFORE the prompt intercepts
        // settlement. Cancel/点遮罩 must close BOTH the prompt and the
        // empty box so the player does not have to click 关闭 twice.
        cancelPrompt();
        if (interaction.open && !hasText) {
          closeInteraction();
        }
      }}
    />
  );
}

/** The 449 insect-catching menu also provides access to the shared trap
 * command. In hunting areas the same command has its own Act_COM entry. */
export function BugCatchingMenu({
  state,
  inline,
  canUseTrap,
  onCatch,
  onTrap,
  onClose,
}: {
  inline: boolean;
  canUseTrap: boolean;
  state: GameState;
  onCatch: (cast?: NetCast) => void;
  onTrap: () => void;
  onClose: () => void;
}) {
  const [active, setActive] = useState(false);
  return (
    <div className={inline ? "inline-choice" : "interaction-box__scrim"} data-testid="bug-catching-menu">
      <div className="prompt-menu" role={inline ? "group" : "dialog"} aria-label="捕虫">
        {active ? <BugNet state={state} onCast={onCatch} onBack={() => setActive(false)} /> : <>
        <div className="prompt-menu__question">捕虫</div>
        <div className="prompt-menu__options">
          <button type="button" className="prompt-menu__btn" onClick={() => setActive(true)}>
            <span className="prompt-menu__label">主动捕虫</span>
          </button>
          <button type="button" className="prompt-menu__btn" onClick={() => onCatch()}>
            <span className="prompt-menu__label">快速捕虫</span>
          </button>
          <button
            type="button"
            className="prompt-menu__btn"
            disabled={!canUseTrap}
            title={canUseTrap ? undefined : "当前无法设置或查看诱捕装置"}
            onClick={onTrap}
          >
            <span className="prompt-menu__label">诱捕装置</span>
          </button>
        </div>
        <button type="button" className="prompt-menu__btn prompt-menu__btn--cancel" onClick={onClose}>
          返回
        </button>
        </>}
      </div>
    </div>
  );
}
