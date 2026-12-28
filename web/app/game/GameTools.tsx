import { useState, type RefObject } from "react";
import type { AgentIntent } from "../../../modernization/schemas/types.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { SceneExit } from "../../../modernization/runtime/scene/index.js";
import { canOpenWhereabouts } from "../../../modernization/runtime/world/whereabouts.js";
import { useSceneStore } from "../state/scene-store.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { PLAYER_BUILD } from "../player-build.js";
import ExComPanel, { type ExComTool } from "./ExComPanel.js";
import CommissionPopup from "./CommissionPopup.js";
import CharacterInfoPopup from "./CharacterInfoPopup.js";
import KojoDebugPopup from "./KojoDebugPopup.js";
import AiSettingsPopup from "../ai/AiSettingsPopup.js";
import OptionsDialog from "./OptionsDialog.js";
import FishingTackleShop from "./FishingTackleShop.js";

/** The shell retains this state across ordinary and training command surfaces.
 * Only an open panel, never the expanded tool row, owns the ambient lock. */
export function useGameTools() {
  // Parity QA P-1 — the Ex_COM utility row collapse (upstream `▼[－] Ex_COM`,
  // toggle id 3002). Expanded by default; holds the tool buttons (移动/变更
  // 对象/…), NOT settlement commands.
  const [showExCom, setShowExCom] = useState(true);
  // Commission popup state — clicking a portrait's "?" badge sets this to
  // the charaNum; the popup is rendered above the rest of the screen and
  // clears this on close.
  const [commissionPopupChara, setCommissionPopupChara] = useState<number | null>(null);
  // Ex_COM display tool currently open (能力显示/日历/污渍显示), or null. These
  // are read-only modals over the live GameState — see ExComPanel.
  const [excomPanel, setExcomPanel] = useState<ExComTool | null>(null);
  const [characterInfoChara, setCharacterInfoChara] = useState<number | null>(null);
  const [showKojoDebug, setShowKojoDebug] = useState(false);
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [showTackleShop, setShowTackleShop] = useState(false);
  const popupOpen = commissionPopupChara !== null || characterInfoChara !== null ||
    showKojoDebug || showAiSettings || showOptions || showTackleShop;

  return {
    showExCom, setShowExCom, excomPanel, setExcomPanel, popupOpen,
    commissionPopupChara, setCommissionPopupChara, characterInfoChara, setCharacterInfoChara,
    showKojoDebug, setShowKojoDebug, showAiSettings, setShowAiSettings,
    showOptions, setShowOptions, showTackleShop, setShowTackleShop,
  };
}

interface ToolProps {
  state: GameState;
  actionTarget?: number;
  tools: ReturnType<typeof useGameTools>;
}

interface TravelControls {
  hasMap: boolean;
  showMap: boolean;
  dateEntry: boolean;
  trainingMovementLocked: boolean;
  gridExits: readonly SceneExit[];
  toggleMap: () => void;
  openWorldMap: () => void;
  handleDateReturn: () => void;
  handleExit: (commandNo: number) => void;
}

export function ExComToolbar({
  state, actionTarget, tools, travel, aiEnabled, movementBlocked, menuOpen, blockedReason,
}: ToolProps & {
  travel: TravelControls;
  aiEnabled: boolean;
  movementBlocked: boolean;
  menuOpen: boolean;
  blockedReason?: string;
}) {
  const {
    showExCom, setShowExCom, setShowOptions, setExcomPanel, setCharacterInfoChara,
    setShowTackleShop, setShowAiSettings,
  } = tools;
  const {
    hasMap, showMap, dateEntry, trainingMovementLocked, gridExits,
    toggleMap, openWorldMap, handleDateReturn, handleExit,
  } = travel;
  const location = state.master.location;
  const whereaboutsGate = canOpenWhereabouts(state);
  // P1-2 (实玩反馈 #6): 外出 is always available in a built region (it opens
  // the global world map = @OTHERREGIONS, where the player picks another
  // region). Previously gated to the home region only, so the player in
  // 人間の里 couldn't find 外出. Now常驻 — the world map itself disables the
  // current region, so 外出 is always meaningful.
  const canUseGoOut = hasMap;
  // Ex_COM tool buttons (能力显示/日历/污渍/所在地/角色情报/道具/钓具).
  const excomToolButtons = (
    <>
      <span className="tool-line"><b>人物</b>
        {actionTarget !== undefined && (
          <button
            type="button"
            className="excom-row__btn"
            data-testid="excom-ability-target"
            onClick={() => setExcomPanel("ability-target")}
          >
            对象能力
          </button>
        )}
        <button
          type="button"
          className="excom-row__btn"
          data-testid="excom-ability-master"
          onClick={() => setExcomPanel("ability-master")}
        >
          主角能力
        </button>
        <button
          type="button"
          className={`excom-row__btn${actionTarget === undefined ? " excom-row__btn--disabled" : ""}`}
          disabled={actionTarget === undefined}
          title={actionTarget === undefined ? "请先选择目标角色" : `查看 ${state.charas[actionTarget]?.callName ?? actionTarget} 的详细情报`}
          data-testid="excom-char-info"
          onClick={() => { const t = actionTarget; if (t !== undefined) setCharacterInfoChara(t); }}
        >
          角色情报
        </button>
      </span>
      <span className="tool-line"><b>查阅</b>
        <button
          type="button"
          className="excom-row__btn"
          data-testid="excom-calendar"
          onClick={() => setExcomPanel("calendar")}
        >
          日历
        </button>
        <button
          type="button"
          className="excom-row__btn"
          data-testid="excom-yogore"
          onClick={() => setExcomPanel("yogore")}
        >
          污渍显示
        </button>
        <button
          type="button"
          className="excom-row__btn"
          data-testid="excom-items"
          onClick={() => setExcomPanel("living")}
        >
          道具确认
        </button>
        {location === "魔法之森:香霖堂" && (
          <button type="button" className="excom-row__btn" data-testid="kourindou-tackle" onClick={() => setShowTackleShop(true)}>
            钓具柜台
          </button>
        )}
      </span>
    </>
  );

  return (
    <div className="excom-row" data-testid="excom-row">
      <div className="tool-head">
        <button
          type="button"
          className="excom-row__collapse"
          data-testid="excom-collapse"
          aria-expanded={showExCom}
          onClick={() => setShowExCom((s) => !s)}
        >
          {showExCom ? "▾ 工具" : "▸ 工具"}
        </button>
        <button type="button" className="excom-row__btn" data-testid="excom-options" onClick={() => setShowOptions(true)}>[设置]</button>
        <button type="button" className="excom-row__btn" data-testid="excom-l3-status" onClick={() => setExcomPanel("l3-status")}>
          [故事手记]
        </button>
      </div>
      {showExCom && (
        <fieldset disabled={movementBlocked || menuOpen}
          className={"excom-row__tools" + (movementBlocked ? " excom-row__tools--blocked" : "")}
          data-testid="excom-tools"
          aria-disabled={movementBlocked ? "true" : undefined}
          title={blockedReason ?? (movementBlocked ? "移动遭遇处理完毕前无法使用其他指令" : undefined)}
        >
          <span className="tool-line"><b>出行</b>
            {hasMap && (
              <button
                type="button"
                className="excom-row__btn"
                data-testid="excom-move"
                disabled={trainingMovementLocked}
                title={trainingMovementLocked ? "H 进行中不能移动；信息与设置仍可使用" : undefined}
                onClick={toggleMap}
              >
                {showMap ? "返回场景" : "移动"}
              </button>
            )}
            {/* Region travel goes through the global map. Unnumbered exits stay below. */}
            {canUseGoOut && (
              <button
                type="button"
                className="excom-row__btn"
                data-testid="excom-go-out"
                disabled={trainingMovementLocked}
                title={trainingMovementLocked ? "H 进行中不能外出" : undefined}
                onClick={openWorldMap}
              >
                {dateEntry ? "约会" : "外出"}
              </button>
            )}
            {state.dateSession && (
              <button type="button" className="excom-row__btn" data-testid="date-return" disabled={trainingMovementLocked || movementBlocked} title={trainingMovementLocked ? "H 进行中不能离开" : undefined} onClick={handleDateReturn}>
                踏上归途
              </button>
            )}
            {gridExits.map((exit) => (
              <button
                key={exit.commandNo}
                type="button"
                className="excom-row__btn"
                data-testid="exit-button"
                data-command-no={exit.commandNo}
                disabled={trainingMovementLocked}
                title={trainingMovementLocked ? "H 进行中不能离开当前房间" : undefined}
                onClick={() => handleExit(exit.commandNo)}
              >
                {exit.label}
              </button>
            ))}
            <button
              type="button"
              className={`excom-row__btn${whereaboutsGate.ok ? "" : " excom-row__btn--disabled"}`}
              data-testid="excom-whereabouts"
              disabled={!whereaboutsGate.ok}
              title={whereaboutsGate.reason}
              onClick={() => setExcomPanel("whereabouts")}
            >
              所在地察觉
            </button>
          </span>
          {excomToolButtons}
          <span className="tool-line"><b>系统</b>
            <button
              type="button"
              className="excom-row__btn"
              data-testid="excom-ai-kojo"
              onClick={() => setShowAiSettings(true)}
            >
              AI 辅助{aiEnabled ? " 开" : " 关"}
            </button>
          </span>
        </fieldset>
      )}
    </div>
  );
}

export function GameToolPanels({
  state, actionTarget, tools, activityLocked, notesRef, onIntent, onTrackChara, onCancelAppointment,
}: ToolProps & {
  activityLocked: boolean;
  notesRef: RefObject<HTMLDivElement | null>;
  onIntent: (intent: AgentIntent) => void | Promise<void>;
  onTrackChara: (charaNum: number) => void;
  onCancelAppointment: (eventId: string) => void;
}) {
  const {
    commissionPopupChara, setCommissionPopupChara, excomPanel, setExcomPanel,
    characterInfoChara, setCharacterInfoChara, showKojoDebug, setShowKojoDebug,
    showAiSettings, setShowAiSettings, showOptions, setShowOptions, showTackleShop, setShowTackleShop,
  } = tools;
  const interaction = useSceneStore((s) => s.interaction);
  const openInteraction = useSceneStore((s) => s.openInteraction);
  const favoriteNarrativeEvent = useGameStateStore((s) => s.favoriteNarrativeEventAction);
  const setStoryArcStatus = useGameStateStore((s) => s.setStoryArcStatusAction);
  const updateAgentSettings = useGameStateStore((s) => s.updateAgentSettingsAction);
  // 问题3 — manual wipe of AI-generated persisted content.
  const clearAiGeneratedContent = useGameStateStore((s) => s.clearAiGeneratedContentAction);
  const prepareCharacterForEncounter = useGameStateStore((s) => s.prepareCharacterForEncounterAction);
  const cancelLazyMaterialization = useGameStateStore((s) => s.cancelLazyMaterializationAction);
  const startStoryProgram = useGameStateStore((s) => s.startStoryProgramAction);
  return (
    <>
      {commissionPopupChara !== null && (
        <CommissionPopup
          state={state}
          charaNum={commissionPopupChara}
          onIntent={(intent) => {
            if (intent.kind === "ISSUE_COMMAND" && !interaction.open) {
              openInteraction(intent.commandNo, state.eventLog.length);
            }
            onIntent(intent);
          }}
          onClose={() => setCommissionPopupChara(null)}
        />
      )}

      {excomPanel && (
        <ExComPanel
          state={state}
          tool={excomPanel}
          onStartPlay={activityLocked ? undefined : () => {
            setExcomPanel(null);
            // On narrow screens the notes sit below the stage. Reveal them
            // only on explicit acceptance, never on load or ordinary movement.
            window.requestAnimationFrame?.(() => notesRef.current?.querySelector(".memo-play")?.scrollIntoView?.({ block: "nearest" }));
          }}
          target={actionTarget}
          onClose={() => setExcomPanel(null)}
          onTrackChara={onTrackChara}
          onCancelAppointment={onCancelAppointment}
        />
      )}

      {characterInfoChara !== null && (
        <CharacterInfoPopup
          state={state}
          charaNum={characterInfoChara}
          onClose={() => setCharacterInfoChara(null)}
        />
      )}

      {/* 🐛 口上调试面板 — creator tool to check personal-dialogue coverage. */}
      {!PLAYER_BUILD && (
        <button
          type="button"
          className="kojo-debug__launch"
          title="口上调试面板"
          onClick={() => setShowKojoDebug(true)}
        >
          🐛
        </button>
      )}
      {!PLAYER_BUILD && showKojoDebug && (
        <KojoDebugPopup onClose={() => setShowKojoDebug(false)} />
      )}
      {showAiSettings && (
        <AiSettingsPopup
          state={state}
          currentCharaNum={actionTarget}
          onUpdateAgentSettings={updateAgentSettings}
          onPrepareCharacterForEncounter={(charaNum) => prepareCharacterForEncounter(charaNum, "debug")}
          onCancelLazyMaterialization={cancelLazyMaterialization}
          onStartStoryProgram={startStoryProgram}
          onSetStoryArcStatus={setStoryArcStatus}
          onFavoriteNarrativeEvent={favoriteNarrativeEvent}
          onClearAiGeneratedContent={clearAiGeneratedContent}
          onClose={() => setShowAiSettings(false)}
        />
      )}
      {showOptions && <OptionsDialog state={state} onClose={() => setShowOptions(false)} onTogglePortraitKind={() => useGameStateStore.getState().togglePortraitKindAction()} />}
      {showTackleShop && <FishingTackleShop state={state} onClose={() => setShowTackleShop(false)} />}
    </>
  );
}
