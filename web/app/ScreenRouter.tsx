import { useState } from "react";

/**
 * Phase 4.5F — ScreenRouter.
 *
 * Maps `scene-store.screen` to the surface that renders it. Pure of
 * IPC: it reads the screen from the store and dispatches navigation
 * through `setScreen`, but the game-state / project effects live in
 * `App.tsx`. Decoupling routing from those effects keeps this fully
 * testable in jsdom (no Tauri mocks needed).
 *
 * The A1 split (S1) shows here: navigation between screens is
 * `setScreen` (UI-only); only `mainGame` reads the GameState (whose
 * location changed through the intent stream).
 */

import { useSceneStore } from "./state/scene-store.js";
import { PLAYER_BUILD } from "./player-build.js";
import type { SaveSlot, SlotInfo } from "./ipc/tauri-bridge";
import ProjectPicker from "./routes/ProjectPicker.js";
import Index from "./routes/index.js";
import GameClient from "./game/GameClient.js";
import DeveloperTools from "./DeveloperTools.js";
import Title from "./game/pre/Title.js";
import NewGameSetup from "./game/pre/NewGameSetup.js";
import ResidenceSelect from "./game/pre/ResidenceSelect.js";
import KojoSelect from "./game/pre/KojoSelect.js";
import NewGameOptions from "./game/pre/NewGameOptions.js";
import NewGameKojoUpdate from "./game/pre/NewGameKojoUpdate.js";
import NightSettlementScreen from "./game/NightSettlementScreen.js";
import MorningMenuScreen from "./game/MorningMenuScreen.js";
import DanmakuBattleScreen from "./game/DanmakuBattleScreen.js";
import FishingGameScreen from "./game/FishingGameScreen.js";
import StoneContestScreen from "./game/StoneContestScreen.js";
import FarmScreen from "./game/FarmScreen.js";
import type { GameState } from "../../modernization/runtime/state/index.js";
import type { ShopBatchResult, ShopBuyResult, ShopOrderLine } from "../../modernization/runtime/state/shop.js";
import type { WalkChoice, WalkChoiceToken } from "../../modernization/runtime/world/skip-move.js";
import type { AgentIntent } from "../../modernization/schemas/types.js";
import type { PromptAnswer } from "../../modernization/runtime/command/prompt.js";
import type {
  NewGameKojoUpdateCandidate,
  NewGameKojoUpdateResult,
} from "../../modernization/runtime/index.js";

export interface ScreenRouterProps {
  gameState: GameState | null;
  onIntent: (intent: AgentIntent) => void | Promise<void>;
  /** Phase D (#9): walk a multi-hop map path (SKIP_MOVE) with pass-through
   *  encounters instead of teleporting. */
  onWalkPath?: (rooms: string[]) => void | Promise<void>;
  automaticWalkEncounters?: boolean;
  onPrepareKojoForLocations?: (locations: readonly string[]) => Promise<void>;
  /** Phase D slice 2: resolve the current mid-walk encounter (无视/打招呼/停下来). */
  onResolveWalkEncounter?: (choice: WalkChoice, expected?: WalkChoiceToken) => void;
  onFinishSleep?: () => void;
  onResolveDailyEvent?: (answer: boolean | PromptAnswer) => void;
  onRecoverDailyEvent?: () => void;
  onOpenEyes?: () => void | Promise<void>;
  /** SAVE/LOAD 页面 — 3 存档位. Save / load a specific slot; refresh reads all
   *  slots' metadata for the page. */
  onSaveSlot?: (slot: SaveSlot) => void | boolean | Promise<void | boolean>;
  onLoadSlot?: (slot: SaveSlot) => void | boolean | Promise<void | boolean>;
  onRefreshSlots?: () => void | Promise<void>;
  saveSlots?: SlotInfo[] | null;
  onBuyCatalogItem?: (itemId: number, qty?: number) => ShopBuyResult;
  onBuyCatalogBatch?: (lines: readonly ShopOrderLine[]) => ShopBatchResult;
  onUseInventoryItem?: (itemId: number) => { ok: boolean; message: string };
  onSetWakeMinute?: (minute: number) => void;
  onSetHomeLocation?: (homeLocation: string) => void;
  /** SHOP [160] 重置委托 — clears active slots + per-chara 委托状況/内容状态. */
  onResetCommissions?: () => { resetSlots: number; resetFlags: number };
  /** SHOP [161] 重置服装 — restore NPC defaults + clear coordinate 1-99 (master excluded). */
  onResetClothes?: () => { resetNpcs: number; resetCoords: number };
  onReleaseBug?: (id: string) => boolean;
  onMaterializeBug?: (id: string) => boolean;
  onTogglePortraitKind?: () => void;
  onSetPortraitVariant?: (charaNum: number, variantId: number) => void;
  onTogglePantyGapAuto?: () => void;
  onClaimPantyCollectionBonus?: (id: number) => boolean;
  onReadTutorialTopic?: (id: number) => import("../../modernization/runtime/state/tutorial.js").TutorialReadResult | null;
  onSellPantyDuplicates?: () => number;
  onTriggerManualNarrative?: (playerIntent?: string) => Promise<boolean>;
  lastSavedAt?: number | null;
  /** Toggle an Act_COM filter (Parity QA P-1) for the focused target. */
  onToggleFilter?: (toggleId: number, target: number) => void;
  /** 开始游戏 — begin the new-game wizard (#13): reset the draft and enter
   *  身份设定. (The faithful NEWGAME opening: identity → 口上 → 居住地.) */
  onStartGame: () => void;
  /** Commit the wizard draft into a fresh GameState and enter the main game
   *  (the residence step's 就此开始吧). */
  onEnterGame: () => void;
  /** Keep the draft intact until the selected opening scripts are available. */
  newGameKojoPreparation?: "loading" | "failed" | null;
  onListNewGameKojoUpdates?: () => NewGameKojoUpdateCandidate[];
  onResolveNewGameKojoUpdate?: (
    charaNum: number,
    choices?: readonly number[],
  ) => NewGameKojoUpdateResult | null;
  /** A valid project + a game state are available (gate 继续游戏 / mainGame). */
  canPlay: boolean;
  canBrowse: boolean;
  /** Same storage namespace as the title's load picker. */
  saveKey?: string;
}

export default function ScreenRouter(props: ScreenRouterProps) {
  const screen = useSceneStore((s) => s.screen);
  const setScreen = useSceneStore((s) => s.setScreen);
  const [identityPage, setIdentityPage] = useState<"profile" | "talent">("profile");
  const [morningInitialPanel, setMorningInitialPanel] = useState<"gap-shop" | null>(null);

  switch (screen) {
    case "title":
      return (
        <Title
          // 开始游戏 begins the new-game wizard (#13: identity → 口上 → 居住地).
          onStart={() => { setIdentityPage("profile"); props.onStartGame(); }}
          // SAVE/LOAD 都在「睁开眼睛前」主菜单进行（原版 morning SHOP），
          // 所以读档/继续游戏落到 morningMenu，而不是直接进 mainGame。
          // A first import can be the only slot, with no active game yet.
          // Title checks readable slots and only continues after a successful load.
          onContinue={props.canPlay || props.onLoadSlot ? () => setScreen("morningMenu") : undefined}
          saveKey={props.saveKey}
          onLoadSlot={props.onLoadSlot}
          onRefreshSlots={props.onRefreshSlots}
          saveSlots={props.saveSlots}
          // PLAYER_BUILD hides the developer-tools entry point (4.5H).
          onDev={PLAYER_BUILD ? undefined : () => setScreen("developerTools")}
        />
      );

    case "projectSelect":
      // The player release has no project browser or authoring surface. Keep
      // this branch compile-time unreachable so Rollup can omit creator UI.
      if (PLAYER_BUILD) return null;
      return (
        <div data-testid="screen-project">
          <ProjectPicker />
          <Index />
          <div className="pre-screen__menu">
            <button
              type="button"
              data-testid="project-continue"
              onClick={() => { setIdentityPage("profile"); setScreen("newGameSetup"); }}
              disabled={!props.canBrowse}
            >
              进入新游戏设定 →
            </button>
            <button type="button" onClick={() => setScreen("title")}>
              返回标题
            </button>
          </div>
        </div>
      );

    case "newGameSetup":
      return (
        <NewGameSetup
          initialPage={identityPage}
          onNext={() => setScreen("kojoSelect")}
          onBack={() => setScreen("title")}
        />
      );

    case "kojoSelect":
      return (
        <KojoSelect
          onNext={() => setScreen("residenceSelect")}
          onBack={() => { setIdentityPage("talent"); setScreen("newGameSetup"); }}
        />
      );

    case "residenceSelect":
      return (
        <ResidenceSelect
          onConfirm={() => setScreen("newGameOptions")}
          onBack={() => setScreen("kojoSelect")}
        />
      );

    case "newGameOptions":
      if (props.newGameKojoPreparation === "loading") {
        return <p role="status" data-testid="kojo-update-loading">正在准备角色剧本初始化…</p>;
      }
      return (
        <>
          {props.newGameKojoPreparation === "failed" && (
            <p role="alert" className="kojo-update__warning">角色剧本加载失败，开局设置已保留。请再次确认以重试。</p>
          )}
          <NewGameOptions
            onDone={props.onEnterGame}
            onEditIdentity={() => { setIdentityPage("profile"); setScreen("newGameSetup"); }}
            onEditResidence={() => setScreen("residenceSelect")}
            onBack={() => setScreen("residenceSelect")}
          />
        </>
      );

    case "kojoUpdate":
      return props.gameState ? (
        <NewGameKojoUpdate
          candidates={props.onListNewGameKojoUpdates?.() ?? []}
          onResolve={(charaNum, choices) =>
            props.onResolveNewGameKojoUpdate?.(charaNum, choices) ?? null}
          onDone={() => setScreen("morningMenu")}
        />
      ) : (
        <p data-testid="kojo-update-loading">正在准备角色剧本初始化…</p>
      );

    case "mainGame":
      return props.gameState ? (
        <GameClient
          state={props.gameState}
          sceneDialogue={import.meta.env.DEV && !PLAYER_BUILD}
          onIntent={props.onIntent}
          onWalkPath={props.onWalkPath}
          automaticWalkEncounters={props.automaticWalkEncounters}
          onPrepareKojoForLocations={props.onPrepareKojoForLocations}
          onResolveWalkEncounter={props.onResolveWalkEncounter}
          onToggleFilter={props.onToggleFilter}
        />
      ) : (
        <p data-testid="maingame-loading">正在加载游戏状态…</p>
      );

    case "danmakuBattle":
      return props.gameState?.danmakuBattle ? (
        <DanmakuBattleScreen key={props.gameState.danmakuBattle.id} state={props.gameState} />
      ) : (
        <p data-testid="danmaku-loading">正在准备弹幕战…</p>
      );

    case "fishingGame":
      return props.gameState?.fishingGame || props.gameState?.fishingSettlement ? (
        <FishingGameScreen state={props.gameState} />
      ) : (
        <p data-testid="fishing-loading">正在准备钓场…</p>
      );

    case "stoneContest":
      return props.gameState?.stoneContestSession ? (
        <StoneContestScreen state={props.gameState} />
      ) : (
        <p data-testid="stone-contest-loading">正在准备积石赛场…</p>
      );

    case "farm":
      return props.gameState ? (
        <FarmScreen state={props.gameState} />
      ) : (
        <p data-testid="farm-loading">正在准备菜园…</p>
      );

    case "nightSettlement":
      return props.gameState ? (
        <NightSettlementScreen
          state={props.gameState}
          onSettleSleep={props.onFinishSleep ?? (() => undefined)}
          onResolveDailyEvent={props.onResolveDailyEvent ?? (() => undefined)}
          onRecoverDailyEvent={props.onRecoverDailyEvent ?? (() => undefined)}
          onContinue={() => {
            setMorningInitialPanel("gap-shop");
            setScreen("morningMenu");
          }}
        />
      ) : (
        <p data-testid="night-loading">正在完成每日结算…</p>
      );

    case "morningMenu":
      return props.gameState ? (
        <MorningMenuScreen
          state={props.gameState}
          lastSavedAt={props.lastSavedAt}
          onSaveSlot={props.onSaveSlot}
          onLoadSlot={props.onLoadSlot}
          onRefreshSlots={props.onRefreshSlots}
          saveSlots={props.saveSlots}
          onBuyCatalogItem={props.onBuyCatalogItem}
          onBuyCatalogBatch={props.onBuyCatalogBatch}
          onUseInventoryItem={props.onUseInventoryItem}
          onSetWakeMinute={props.onSetWakeMinute}
          onSetHomeLocation={props.onSetHomeLocation}
          onResetCommissions={props.onResetCommissions}
          onResetClothes={props.onResetClothes}
          onReleaseBug={props.onReleaseBug}
          onMaterializeBug={props.onMaterializeBug}
          onTogglePortraitKind={props.onTogglePortraitKind}
          onSetPortraitVariant={props.onSetPortraitVariant}
          onTogglePantyGapAuto={props.onTogglePantyGapAuto}
          onClaimPantyCollectionBonus={props.onClaimPantyCollectionBonus}
          onReadTutorialTopic={props.onReadTutorialTopic}
          onSellPantyDuplicates={props.onSellPantyDuplicates}
          onTriggerManualNarrative={props.onTriggerManualNarrative}
          initialPanel={morningInitialPanel}
          onOpenEyes={async () => {
            setMorningInitialPanel(null);
            await props.onOpenEyes?.();
            // Screen navigation preserves the scene store. Drop only the old
            // presentation shell; GameClient will open the current morning
            // dialogue/choice from its authoritative owner-aware queue.
            useSceneStore.getState().closeInteraction();
            setScreen("mainGame");
          }}
        />
      ) : (
        <p data-testid="morning-loading">正在准备起床前主菜单…</p>
      );

    case "developerTools":
      // Unreachable in a PLAYER_BUILD (no entry point); guard anyway.
      if (PLAYER_BUILD) return null;
      return (
        <DeveloperTools
          key={props.saveKey}
          saveKey={props.saveKey}
          onRefreshSlots={props.onRefreshSlots}
          onBack={() => setScreen("title")}
        />
      );

    default: {
      const _exhaustive: never = screen;
      void _exhaustive;
      return null;
    }
  }
}
