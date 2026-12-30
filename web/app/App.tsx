import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSpringView } from "./game/spring-view.js";
import SyncStatusPill from "./components/SyncStatusPill";
import ScreenRouter from "./ScreenRouter";
import { useProjectStore } from "./state/project-store";
import { useKojoSourceStore } from "./state/kojo-source-store";
import { useManifestStore } from "./state/manifest-store";
import { useGameStateStore } from "./state/game-state-store";
import type { SaveSlot } from "./ipc/tauri-bridge";
import { useSceneStore } from "./state/scene-store";
import { usePreGameStore } from "./state/pre-game-store";
import {
  ping,
  addKojoSourceScope,
  hasTauriRuntime,
  installSeedSaveIfEmpty,
  type SeedSavePayload,
} from "./ipc/tauri-bridge";
import {
  startWatch,
  stopWatch,
  onManifestRebuilt,
  onManifestError,
  getStudioKojoIndex,
} from "./ipc/tauri-studio-bridge";
import {
  configureIntent,
  createTrainMessageRouter,
  setRelationTable,
  setCharaDataTable,
  setCharaCstrTable,
  setTalentCatalog,
  setGiftCatalog,
  setFortuneCatalog,
  setItemExplanations,
} from "../../modernization/runtime";
import type {
  DialogueRouter,
  GameState,
  RelationTable,
  TrainMessageBundle,
} from "../../modernization/runtime";
import type { SharedCounterDialogueAssets } from "../../modernization/runtime/kojo/counter-dispatch.js";
import charasBundle from "./game/charas.bundle.json";
import relationBundle from "./game/relation.bundle.json";
import charaDataBundle from "./game/chara-data.bundle.json";
import giftCatalogBundle from "./game/gift-catalog.bundle.json";
import fortuneCatalogBundle from "./game/fortune-catalog.bundle.json";
import talentCatalogBundle from "./game/talent-catalog.bundle.json";
import itemExplanationsBundle from "./game/item-explanations.bundle.json";
import itemsBundle from "./game/items.bundle.json";
import charaMoveSpotsBundle from "./game/chara-move-spots.bundle.json";
import type { AgentIntent } from "../../modernization/schemas/types.js";
import { PLAYER_BUILD } from "./player-build.js";
import { seedRoomNeighbors } from "../../modernization/runtime/world/scheduler.js";
import { DevKojoPreloader } from "./game/dev-kojo-preloader.js";
import { DevCommandGate } from "./game/dev-command-gate.js";
import type { KojoCache } from "../../modernization/runtime/kojo/kojo-cache.js";
import type { KojoCommandIndex } from "../../modernization/runtime/kojo/types.js";
import { checkedStudioKojoIndex, sameStudioProject, studioKojoReloadBusy } from "./game/studio-kojo-index.js";
import { clearAuthoredVoiceSampleCache } from "./ai/kojo-runtime.js";
import { setCharaMoveSpotTable } from "../../modernization/runtime/world/chara-move-spots.js";
import { setDishMenu } from "../../modernization/runtime/state/dish-menu.js";
import { setStallItemNames } from "../../modernization/runtime/state/stall-performance.js";
import dishesBundle from "./game/dishes.bundle.json";
import scenesBundleImport from "./game/scenes.bundle.json";
import trainMessageBundle from "./game/train-message.bundle.json";
import sharedCounterBundle from "./game/shared-counter.native-dialogue.json";
import { BUNDLED_AI, hydrateAiSettings } from "./ai/store.js";
import KojoSourceSetup from "./game/pre/KojoSourceSetup.js";
import type { PlayerKojoChunkRuntime } from "./game/player-kojo-loader.js";

// Seed the multi-map roam engine with in-map exits from every built map
// so non-shrine residents actually move (Bug fix 2026-07-04).
seedRoomNeighbors(scenesBundleImport as ReadonlyArray<{ location: string; exits: ReadonlyArray<{ toLocation: string }> }>);

// Seed the per-chara ODEKAKE spot whitelist (CHARAMOVE_DATA_NN(7, P_ID) parse)
// so `encounter.ts::canAppearAtSpot` can filter out spots the upstream data
// forbids each chara from spawning at.
setCharaMoveSpotTable(charaMoveSpotsBundle as Parameters<typeof setCharaMoveSpotTable>[0]);

const NOOP_KOJO_ROUTER: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
  resolveIraiKojo: () => [],
};

const BROWSER_PLAYER_SAVE_KEY = "browser-player";
const PLAYER_SEED_SAVE_URL = "player-seed-save.json";

// 存档修复 (2026-07-02): the new-game wizard doesn't require selecting an eraTW
// project, so a player can play a full game with lastPath=null. When no project
// is selected we key the save file by this stable constant instead — otherwise
// there'd be no key to 存档 to and every relaunch forced 新游戏. (The Rust side
// hashes the key into a filename, so any non-empty string is a valid key.)
const DEFAULT_SAVE_KEY = "eratw-default-game";

// This is intentionally a development-only convenience for this checkout.
// `pnpm tauri dev` must have a Kojo source before the game can display any
// authored dialogue, but the player-facing source picker is not part of the
// studio dev shell. Keep the path out of player/production builds and let the
// normal project/source selection paths handle every other runtime.
const DEV_AUTO_PROJECT_ROOT = import.meta.env.DEV && !PLAYER_BUILD
  ? import.meta.env.VITE_DEV_PROJECT_ROOT ?? null
  : null;
const DEV_AUTO_KOJO_SOURCE = DEV_AUTO_PROJECT_ROOT ? DEV_AUTO_PROJECT_ROOT + "/ERB" : null;

/**
 * Routers memoized per source key (kojoRoot, or "bundle" for the embedded
 * kojo.bundle.json). The wiring effect below lists `gameState` and `screen`
 * among its deps, so it re-runs on essentially every game action — without
 * this memo it would re-fetch + re-parse the 12.4 MB index (or the 252 MiB
 * bundle) and swap in a fresh KojoCache with an EMPTY sourceCache each time,
 * which both wasted seconds per state change and made every ERB first touch
 * go through the blocking sync reader again (the night-settlement freeze).
 * A failed creation deletes its entry so a later effect run can retry.
 */
const memoizedKojoRouters = new Map<string, Promise<DialogueRouter>>();

function getMemoizedKojoRouter<T extends DialogueRouter>(key: string, create: () => Promise<T>): Promise<T> {
  const existing = memoizedKojoRouters.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const created = create();
  memoizedKojoRouters.set(key, created as Promise<DialogueRouter>);
  created.catch(() => {
    if (memoizedKojoRouters.get(key) === created) memoizedKojoRouters.delete(key);
  });
  return created;
}

function buildCallNames(): Record<number, string> {
  const charas = charasBundle as Record<string, { callName?: string }>;
  const callNames: Record<number, string> = {};
  for (const [num, c] of Object.entries(charas)) {
    if (c.callName) callNames[Number(num)] = c.callName;
  }
  return callNames;
}

/**
 * App — Phase 4.5F.
 *
 * The Game Client is now the default surface. Rendering is driven by
 * `scene-store.screen` (S1 / A1): title -> pre-game flow -> mainGame,
 * with the Mod Studio tools demoted to the `developerTools` screen.
 * `ScreenRouter` owns the screen→component map; this component owns the
 * IPC-bound effects (ping / watcher / load / save), unchanged from
 * Phase 2.4 + 4D.
 *
 * Project change resets the scene-store back to the title screen and
 * closes any open interaction box (those are UI-only, never persisted).
 */
export default function App() {
  const spring = useSpringView();
  const tauriRuntime = hasTauriRuntime();
  const { lastPath, validation } = useProjectStore();
  const hasValidProject = Boolean(lastPath && validation?.isValid);
  // The dev Kojo source is mounted independently of the project picker. Keep
  // the watcher/game gate on the same checkout root when no project was
  // persisted, but do not use that root as the save key (the fallback key is
  // where the default slots live).
  const autoDevProjectRoot =
    !PLAYER_BUILD && import.meta.env.DEV && tauriRuntime && !hasValidProject
      ? DEV_AUTO_PROJECT_ROOT
      : null;
  const activeProjectRoot = hasValidProject ? lastPath : autoDevProjectRoot;
  const loadInitialProject = useProjectStore((s) => s.loadInitial);
  const kojoSourceValidation = useKojoSourceStore((s) => s.validation);
  const loadInitialKojoSource = useKojoSourceStore((s) => s.loadInitial);
  const resetManifests = useManifestStore((s) => s.reset);
  const setStatus = useManifestStore((s) => s.setStatus);
  const onRebuilt = useManifestStore((s) => s.onRebuilt);
  const onError = useManifestStore((s) => s.onError);
  const gameState = useGameStateStore((s) => s.state);
  const loadGameState = useGameStateStore((s) => s.load);
  const restoreGameState = useGameStateStore((s) => s.restore);
  const saveGameState = useGameStateStore((s) => s.save);
  const applyIntentAction = useGameStateStore((s) => s.applyIntentAction);
  const walkPathAction = useGameStateStore((s) => s.walkPathAction);
  const resolveWalkEncounterAction = useGameStateStore((s) => s.resolveWalkEncounterAction);
  const finishSleepAction = useGameStateStore((s) => s.finishSleepAction);
  const resolveDailyEventPromptAction = useGameStateStore((s) => s.resolveDailyEventPromptAction);
  const recoverDailyEventSessionAction = useGameStateStore((s) => s.recoverDailyEventSessionAction);
  const openEyesAction = useGameStateStore((s) => s.openEyesAction);
  const buyCatalogItemAction = useGameStateStore((s) => s.buyCatalogItemAction);
  const buyCatalogBatchAction = useGameStateStore((s) => s.buyCatalogBatchAction);
  const useInventoryItemAction = useGameStateStore((s) => s.useInventoryItemAction);
  const setWakeMinuteAction = useGameStateStore((s) => s.setWakeMinuteAction);
  const setHomeLocationAction = useGameStateStore((s) => s.setHomeLocationAction);
  const resetCommissionsAction = useGameStateStore((s) => s.resetCommissionsAction);
  const resetClothesAction = useGameStateStore((s) => s.resetClothesAction);
  const releaseBugAction = useGameStateStore((s) => s.releaseBugAction);
  const materializeBugAction = useGameStateStore((s) => s.materializeBugAction);
  const toggleFilterAction = useGameStateStore((s) => s.toggleFilterAction);
  const togglePortraitKind = useGameStateStore((s) => s.togglePortraitKindAction);
  const setPortraitVariant = useGameStateStore((s) => s.setPortraitVariantAction);
  const togglePantyGapAuto = useGameStateStore((s) => s.togglePantyGapAutoAction);
  const claimPantyCollectionBonus = useGameStateStore((s) => s.claimPantyCollectionBonusAction);
  const readTutorialTopic = useGameStateStore((s) => s.readTutorialTopicAction);
  const sellPantyDuplicates = useGameStateStore((s) => s.sellPantyDuplicatesAction);
  const runNarrativeDirector = useGameStateStore((s) => s.runNarrativeDirectorAction);
  const lastSavedAt = useGameStateStore((s) => s.lastSavedAt);
  const saveSlots = useGameStateStore((s) => s.saveSlots);
  const refreshSaveSlots = useGameStateStore((s) => s.refreshSaveSlots);
  const resetGameState = useGameStateStore((s) => s.reset);
  const newGame = useGameStateStore((s) => s.newGame);
  const listNewGameKojoUpdatesAction = useGameStateStore((s) => s.listNewGameKojoUpdatesAction);
  const resolveNewGameKojoUpdateAction = useGameStateStore((s) => s.resolveNewGameKojoUpdateAction);
  const setScreen = useSceneStore((s) => s.setScreen);
  const screen = useSceneStore((s) => s.screen);
  const closeInteraction = useSceneStore((s) => s.closeInteraction);
  const playerKojoLoadStarted = useRef(false);
  const playerKojoRuntime = useRef<PlayerKojoChunkRuntime | null>(null);
  const playerKojoLoadPromise = useRef<Promise<PlayerKojoChunkRuntime> | null>(null);
  const [newGameKojoPreparation, setNewGameKojoPreparation] = useState<"loading" | "failed" | null>(null);
  // The dev/studio KojoCache, kept so the room-change effect can warm the
  // in-room characters' sources through its non-blocking async reader.
  const devKojoCache = useRef<KojoCache | null>(null);
  const devKojoProject = useRef<string | null>(null);
  const devKojoScope = useRef<AbortController | null>(null);
  const [pendingIndex, setPendingIndex] = useState<KojoCommandIndex | null>(null);
  const liveIndex = useKojoSourceStore(s => s.liveIndex);
  const kojoBusy = useGameStateStore(s => studioKojoReloadBusy(screen, s));
  const kojoSetupGate = useRef<Promise<void>>(Promise.resolve());
  const devKojoPreloader = useRef<DevKojoPreloader | null>(null);
  if (!devKojoPreloader.current) devKojoPreloader.current = new DevKojoPreloader();
  const [commandPreparing, setCommandPreparing] = useState(false);
  const devCommandGate = useRef<DevCommandGate | null>(null);
  if (!devCommandGate.current) devCommandGate.current = new DevCommandGate(setCommandPreparing, undefined, undefined,
    () => useGameStateStore.setState({ error: "准备期间游戏状态已变化，本次操作已取消，请重新操作。" }));
  useLayoutEffect(() => { devCommandGate.current?.notifyCommit(); });
  useLayoutEffect(() => {
    if (!commandPreparing) return;
    const blockKey = (event: KeyboardEvent): void => { event.preventDefault(); event.stopImmediatePropagation(); };
    window.addEventListener("keydown", blockKey, true);
    return () => window.removeEventListener("keydown", blockKey, true);
  }, [commandPreparing]);
  useEffect(() => () => devCommandGate.current?.cancel(), []);
  useEffect(() => {
    if (screen !== "mainGame") devCommandGate.current?.cancel();
  }, [screen]);
  // Keep the last successfully installed synchronous router alive across
  // screen/state-driven effect reruns. In development, replacing it with the
  // no-op router while the large bundle/KojoCache reloads creates a short
  // dialogue vacuum; night settlement can finish inside that window and lose
  // authored EVENT 21 fall-state lines permanently.
  const kojoRouterReady = useRef(false);

  const ensurePlayerKojo = useCallback(async (
    state?: Readonly<GameState>,
    locations?: readonly string[],
  ): Promise<void> => {
    if (!PLAYER_BUILD) return;
    // The opening wizard only needs the cross-room routes. Still warm
    // the actual starting room when the player reaches the morning menu.
    if (state) playerKojoLoadStarted.current = true;
    if (!playerKojoLoadPromise.current) {
      playerKojoLoadPromise.current = import("./game/player-kojo-loader.js")
        .then(({ createPlayerKojoChunkRuntime }) => createPlayerKojoChunkRuntime({ requireSharedRoutes: true }));
    }
    const pending = playerKojoLoadPromise.current;
    let runtime: PlayerKojoChunkRuntime;
    try {
      runtime = await pending;
    } catch (error) {
      if (playerKojoLoadPromise.current === pending) {
        playerKojoLoadPromise.current = null;
        playerKojoLoadStarted.current = false;
      }
      throw error;
    }
    playerKojoRuntime.current = runtime;
    if (state && locations) await runtime.preloadForLocations(state, locations);
    else if (state) await runtime.preloadForState(state);
    configureIntent({
      dialogueRouter: runtime.router,
      trainMessageRouter: createTrainMessageRouter(trainMessageBundle as TrainMessageBundle, {
        callNames: buildCallNames(),
      }),
      counterSharedAssets: sharedCounterBundle as SharedCounterDialogueAssets,
      counterEnabled: true,
      callNames: buildCallNames(),
    });
    kojoRouterReady.current = true;
  }, []);

  useEffect(() => {
    void hydrateAiSettings();
  }, []);

  // A Studio router may live across screen transitions, never across a
  // project change. Cancel reads and retire the old Worker even if the next
  // project has the same file names or the user immediately switches back.
  useEffect(() => {
    if (PLAYER_BUILD || !tauriRuntime) return;
    const scope = new AbortController();
    devKojoScope.current = scope;
    kojoRouterReady.current = false;
    setPendingIndex(null);
    return () => {
      scope.abort();
      memoizedKojoRouters.delete("project:" + activeProjectRoot);
      devKojoPreloader.current?.cancel();
      devCommandGate.current?.cancel();
      devKojoCache.current = null;
      devKojoProject.current = null;
      clearAuthoredVoiceSampleCache();
      useKojoSourceStore.setState({ liveIndex: null });
    };
  }, [activeProjectRoot, tauriRuntime]);

  // A release Studio without local build tools keeps the packaged tree.
  // A newly installed companion can publish its first checked index later.
  const useStudioSource = !PLAYER_BUILD && tauriRuntime && Boolean(activeProjectRoot && (
    import.meta.env.DEV || devKojoProject.current === activeProjectRoot ||
    (pendingIndex && sameStudioProject(pendingIndex.projectRoot, activeProjectRoot) && !kojoBusy && !commandPreparing)
  ));
  useEffect(() => {
    const callNames = buildCallNames();
    const trainMessageRouter = createTrainMessageRouter(
      trainMessageBundle as TrainMessageBundle,
      { callNames },
    );
    // 拠点来訪 来訪連鎖: inject the 相性 (RELATION) table once (static data).
    setRelationTable(relationBundle as RelationTable);
    // 角色情报看板硬骨头批: 5 个静态数据面一次性注入。
    //  - chara-data: キャラデータ 感性/料理 + CSTR (介绍文 + 工作情報)
    //  - gift-catalog: 187 本体 + 593 形容词 (REVIEW_GIFT + CREATE_GIFT)
    //  - talent-catalog: 181 素质名 + 5 类有序 id (素质6分类 + GET_TALENTNAME)
    setCharaDataTable(charaDataBundle as unknown as Record<number, never>);
    setCharaCstrTable(charasBundle as unknown as Record<number, { CSTR?: Record<string, string> }>);
    setTalentCatalog(
      talentCatalogBundle as unknown as { names: Record<string, string>; categories: Record<string, number[]> },
    );
    setGiftCatalog(
      giftCatalogBundle as unknown as {
        mains: Record<string, never>;
        adjects: Record<string, never>;
      },
    );
    setFortuneCatalog(fortuneCatalogBundle);
    // 採集、调合与背包共用原版动态说明、物品表译文和补写条目。
    setItemExplanations(
      itemExplanationsBundle as unknown as Parameters<typeof setItemExplanations>[0],
    );
    // 做饭 P1: inject the DISHDATA 料理 menu (179 通用菜) once (static data).
    setDishMenu(dishesBundle as unknown as Parameters<typeof setDishMenu>[0]);
    // COMF447 摆摊演出: inject the CSV/Item.csv names once (stallItemName).
    {
      const byId = (itemsBundle as { byId: Record<string, { id: number; name: string }> }).byId;
      const names: Record<number, string> = {};
      for (const entry of Object.values(byId)) names[entry.id] = entry.name;
      setStallItemNames(names);
    }
    let cancelled = false;

    const alreadyStarted = PLAYER_BUILD && playerKojoLoadStarted.current;
    if (!alreadyStarted && !kojoRouterReady.current) {
      configureIntent({
        dialogueRouter: NOOP_KOJO_ROUTER,
        trainMessageRouter,
        counterSharedAssets: sharedCounterBundle as SharedCounterDialogueAssets,
        counterEnabled: false,
        callNames,
      });
    }

    // The wizard awaits the shared routes on confirmation. Full character
    // chunks stay deferred until the room is actually needed.
    const playerKojoScreen = screen === "morningMenu" || screen === "mainGame";
    if (PLAYER_BUILD && (!playerKojoScreen || alreadyStarted)) {
      return () => { cancelled = true; };
    }

    const loadKojo = async (): Promise<void> => {
      if (PLAYER_BUILD) playerKojoLoadStarted.current = true;
      const autoDevKojoSource =
        !PLAYER_BUILD && import.meta.env.DEV && tauriRuntime && !validation?.isValid
          ? DEV_AUTO_KOJO_SOURCE
          : null;

      if (PLAYER_BUILD) {
        try {
          if (gameState) await ensurePlayerKojo(gameState);
          if (cancelled) return;
          console.log("[eraTW] chunked player kojo router wired");
        } catch (error) {
          if (!cancelled) {
            console.warn("[eraTW] player kojo chunks unavailable; dialogue remains disabled:", error);
          }
        }
        return;
      }

      // A selected Studio project must use its watched source tree. The
      // packaged player above and browsers without local access use assets.
      if (!useStudioSource) {
        try {
          const router = await getMemoizedKojoRouter("bundle", async () => {
            const { createBrowserKojoRouter } = await import("./game/kojo-router.js");
            const res = await fetch("kojo.bundle.json");
            if (!res.ok) throw new Error(`bundle fetch ${res.status}`);
            const bundle = await res.json() as Parameters<typeof createBrowserKojoRouter>[0];
            return createBrowserKojoRouter(bundle);
          });
          if (cancelled) return;
          configureIntent({
            dialogueRouter: router,
            trainMessageRouter,
            counterSharedAssets: sharedCounterBundle as SharedCounterDialogueAssets,
            counterEnabled: true,
            callNames,
          });
          kojoRouterReady.current = true;
          console.log(
            `[eraTW] bundled kojo router wired (${Object.keys(callNames).length} callNames)`,
          );
          return;
        } catch (e) {
          if (!cancelled) console.warn("[eraTW] no bundled kojo.bundle.json; falling back to local source:", e);
        }
      }

      const selectedSource = PLAYER_BUILD
        ? kojoSourceValidation?.kojoRoot
        : (autoDevKojoSource ?? (validation?.isValid ? lastPath : null));
      if (!tauriRuntime || !selectedSource) return;

      try {
        const signal = devKojoScope.current?.signal;
        const kojoRoot = await addKojoSourceScope(selectedSource);
        if (cancelled || signal?.aborted) return;
        // Memoized per kojoRoot: effect re-runs reuse the same KojoCache and
        // its sourceCache instead of re-parsing the 12.4 MB index cold. The
        // router also kicks off its night/morning source preload on first
        // creation (see tauri-kojo-cache.ts).
        const router = await getMemoizedKojoRouter("project:" + activeProjectRoot, async () => {
          const { createTauriKojoCacheRouter } = await import("./game/tauri-kojo-cache.js");
          return await createTauriKojoCacheRouter({ kojoRoot, projectRoot: activeProjectRoot ?? undefined, callNames, signal });
        });
        if (cancelled) return;
        if (devKojoCache.current !== router) {
          clearAuthoredVoiceSampleCache();
          devKojoCache.current = router;
          devKojoProject.current = activeProjectRoot;
          useKojoSourceStore.setState({ liveIndex: router.getIndex() });
        }
        configureIntent({
          dialogueRouter: router,
          trainMessageRouter,
          counterSharedAssets: sharedCounterBundle as SharedCounterDialogueAssets,
          counterEnabled: true,
          callNames,
        });
        kojoRouterReady.current = true;
        // The room effect may have run before this async router installation.
        // Start preparation here as well, rather than waiting for the first click.
        const liveState = useGameStateStore.getState().state;
        if (screen === "mainGame" && liveState) {
          void devKojoPreloader.current!.prepare(router, liveState).catch((error) => {
            console.warn("[eraTW] dev kojo preparation failed:", error);
          });
        }
        console.log(
          `[eraTW] local KojoCache wired (${kojoRoot}, ${Object.keys(callNames).length} callNames)`,
        );
      } catch (e2) {
        if (!cancelled) setStatus("error", { error: "本地口上读取失败，" + String(e2) });
      }
    };

    // Give the first main-game frame a chance to paint before the large JSON
    // parse starts.  This is a small responsiveness guard, not a replacement
    // for the native release build used by the Android package.
    const delayedStart = PLAYER_BUILD && screen === "mainGame" && typeof window !== "undefined";
    const beginLoadKojo = (): void => { kojoSetupGate.current = loadKojo(); };
    const timer = delayedStart
      ? window.setTimeout(beginLoadKojo, 800)
      : undefined;
    if (!delayedStart) beginLoadKojo();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [activeProjectRoot, ensurePlayerKojo, gameState, kojoSourceValidation?.kojoRoot, lastPath, screen,
    setStatus, tauriRuntime, useStudioSource, validation?.isValid]);

  // Preload a new room's character chunks after movement. The router itself
  // stays synchronous for the deterministic command pipeline; this effect
  // only fills its bounded in-memory bundle ahead of the next interaction.
  useEffect(() => {
    if (!PLAYER_BUILD || (screen !== "mainGame" && screen !== "danmakuBattle") || !gameState || !playerKojoRuntime.current) return;
    void playerKojoRuntime.current.preloadForState(gameState).catch((error) => {
      console.warn("[eraTW] player kojo room preload failed:", error);
    });
  }, [gameState, screen]);

  // Dev/studio: prepare only active variants and usable commands. Parsing yields
  // between functions and the coordinator cancels obsolete rooms without being
  // restarted by every world heartbeat or AI publication.
  useEffect(() => {
    if (PLAYER_BUILD || (screen !== "mainGame" && screen !== "danmakuBattle") || !gameState) {
      devKojoPreloader.current?.cancel();
      return;
    }
    const cache = devKojoCache.current;
    if (!cache) return;
    void devKojoPreloader.current!.prepare(cache, gameState).catch((error) => {
      console.warn("[eraTW] dev kojo preparation failed:", error);
    });
  }, [gameState, screen]);

  useEffect(() => () => devKojoPreloader.current?.cancel(), []);

  // Boot — rehydrate the last-selected eraTW project path from settings.json.
  // Without this, the game surface always started with lastPath=null (loadInitial
  // was only ever called from the dev-tools ProjectPicker route), which meant the
  // boot-load effect below never ran and 存档 had no key to write to → every
  // relaunch forced 新游戏 and 存档/继续游戏 silently no-op'd. The save file is
  // keyed by the project path, so restoring it is what makes 读档/继续游戏 work.
  useEffect(() => {
    if (PLAYER_BUILD) {
      if (tauriRuntime) void loadInitialKojoSource();
      return;
    }
    void loadInitialProject();
  }, [loadInitialKojoSource, loadInitialProject, tauriRuntime]);

  useEffect(() => {
    if (!tauriRuntime) {
      console.log("[eraTW] browser runtime: local filesystem integration disabled");
      return;
    }
    ping().then((reply) => {
      console.log("[eraTW] IPC ping reply:", reply);
    }).catch((e) => {
      console.warn("[eraTW] IPC ping skipped/failed:", e);
    });
  }, [tauriRuntime]);

  // Drop stale manifest + game state and return to the title whenever
  // the project changes or is cleared (scene/interaction are UI-only).
  useEffect(() => {
    resetManifests();
    resetGameState();
    closeInteraction();
    setScreen("title");
  }, [lastPath, resetManifests, resetGameState, closeInteraction, setScreen]);

  // Phase 4D – load the persisted GameState when validation flips valid.
  useEffect(() => {
    if (PLAYER_BUILD) {
      let cancelled = false;
      void (async () => {
        if (!BUNDLED_AI) try {
          const response = await fetch(PLAYER_SEED_SAVE_URL);
          if (!response.ok) throw new Error(`seed save fetch ${response.status}`);
          const seed = await response.json() as SeedSavePayload;
          if (seed === null || typeof seed !== "object" || !("state" in seed)) {
            throw new Error("seed save payload is missing state");
          }
          await installSeedSaveIfEmpty(BROWSER_PLAYER_SAVE_KEY, seed);
        } catch (error) {
          // A developer/browser build may intentionally omit the bundled seed.
          // The player still boots with an empty title screen in that case.
          console.warn("[eraTW] bundled starter save unavailable:", error);
        }
        if (!cancelled) await restoreGameState(BROWSER_PLAYER_SAVE_KEY);
      })();
      return () => { cancelled = true; };
    }
    if (!lastPath || !validation?.isValid) {
      // No project selected — the game is still fully playable. Restore the
      // fallback-keyed save so 继续游戏 works. `restore` (not `load`) keeps state
      // null when no save exists, so a genuine first run still shows 开始游戏
      // with 继续游戏 disabled.
      // An imported save can live in slot 2 or 3 even on the first launch.
      let cancelled = false;
      void restoreGameState(DEFAULT_SAVE_KEY).then(loaded => {
        if (!cancelled && !loaded) void refreshSaveSlots(DEFAULT_SAVE_KEY);
      });
      return () => { cancelled = true; };
    }
    void loadGameState(lastPath);
  }, [lastPath, validation?.isValid, loadGameState, restoreGameState, refreshSaveSlots]);

  // 存档/读档 (实玩反馈 2026-06-28): saving is now EXPLICIT — there is no
  // per-change autosave. This matches the original eraTW (manual SAVE/LOAD)
  // and is what makes 读档 meaningful: 存档 writes the file, 读档 restores it,
  // so the player can save a point, do something, and load back. The persisted
  // file is also what 继续游戏 (and the boot load below) reads.

  // Phase 2.4 — start/stop the fs watcher in lockstep with `lastPath`.
  useEffect(() => {
    if (PLAYER_BUILD) {
      setStatus("idle");
      return;
    }
    if (!activeProjectRoot) {
      stopWatch().catch(() => undefined);
      setStatus("idle");
      return;
    }
    startWatch(activeProjectRoot)
      .then(() => {
        setStatus("synced");
      })
      .catch((e) => {
        console.warn("[eraTW] startWatch failed:", e);
        setStatus("error", { error: String(e) });
      });
  }, [activeProjectRoot, setStatus]);

  // Phase 2.4 — subscribe to rebuild events. Unsub on unmount.
  useEffect(() => {
    if (PLAYER_BUILD || !tauriRuntime) return;
    let unlistenRebuilt: (() => void) | null = null;
    let unlistenError: (() => void) | null = null;
    let cancelled = false;
    let generation = 0;
    (async () => {
      unlistenRebuilt = await onManifestRebuilt(async (evt) => {
        if (cancelled || !activeProjectRoot || !sameStudioProject(evt.projectRoot, activeProjectRoot)) return;
        const request = ++generation;
        setPendingIndex(null);
        await onRebuilt(evt);
        if (cancelled || request !== generation) return;
        try {
          const index = checkedStudioKojoIndex(await getStudioKojoIndex(activeProjectRoot), activeProjectRoot);
          if (!cancelled && request === generation) setPendingIndex(index);
        } catch (error) {
          if (!cancelled && request === generation) setStatus("error", { error: String(error) });
        }
      });
      if (cancelled) { unlistenRebuilt(); return; }
      unlistenError = await onManifestError((evt) => {
        if (cancelled || !activeProjectRoot || !sameStudioProject(evt.projectRoot, activeProjectRoot)) return;
        generation++;
        setPendingIndex(null);
        onError(evt);
      });
      if (cancelled) unlistenError();
    })();
    return () => {
      cancelled = true;
      unlistenRebuilt?.();
      unlistenError?.();
    };
  }, [activeProjectRoot, onRebuilt, onError, tauriRuntime, setStatus]);

  // An authored answer replays the original function. Keep that router
  // generation pinned through the whole reader, including queued owners.
  useEffect(() => {
    const cache = devKojoCache.current;
    if (!pendingIndex || !cache || !liveIndex || kojoBusy || commandPreparing
        || !activeProjectRoot || devKojoProject.current !== activeProjectRoot
        || !sameStudioProject(pendingIndex.projectRoot, activeProjectRoot)) return;
    devKojoPreloader.current?.cancel();
    cache.replaceIndex(pendingIndex);
    clearAuthoredVoiceSampleCache();
    useKojoSourceStore.setState({ liveIndex: pendingIndex });
    setPendingIndex(null);
    void import("./game/tauri-kojo-cache.js").then(({ warmNightSources }) => warmNightSources(cache));
    const state = useGameStateStore.getState().state;
    if (state && screen === "mainGame") {
      void devKojoPreloader.current?.prepare(cache, state).catch(error => {
        console.warn("[eraTW] edited kojo preparation failed:", error);
      });
    }
  }, [pendingIndex, liveIndex, kojoBusy, commandPreparing, screen, activeProjectRoot]);

  const canBrowse = PLAYER_BUILD || hasValidProject;
  const canPlay = PLAYER_BUILD ? gameState !== null : activeProjectRoot !== null && gameState !== null;
  // Production player builds carry the static Kojo bundle. Only a player-mode
  // development window may ask for an external source when that bundle is
  // intentionally absent; packaged exe users must be able to click and play.
  const needsKojoSourceSetup =
    PLAYER_BUILD && import.meta.env.DEV && tauriRuntime && !kojoSourceValidation?.isValid;

  const handleCommand = (intent: AgentIntent): void | Promise<void> => {
    const cache = devKojoCache.current;
    if (PLAYER_BUILD || (!cache && !tauriRuntime) || intent.kind !== "ISSUE_COMMAND") {
      applyIntentAction(intent);
      return;
    }
    return devCommandGate.current!.run(intent.commandNo, intent.target,
      async (state) => {
        await kojoSetupGate.current;
        const liveCache = devKojoCache.current;
        if (liveCache) await devKojoPreloader.current!.prepareCommand(liveCache, state, intent);
      },
      () => applyIntentAction(intent), () => useGameStateStore.getState().state,
    ).then(() => undefined).catch((error) => {
      useGameStateStore.setState({ error: "操作未能完成，请重试。" });
      console.warn("[eraTW] dev command preparation failed:", error);
    });
  };

  const preparePlayerKojoForLocations = async (locations: readonly string[]): Promise<void> => {
    const state = useGameStateStore.getState().state;
    if (!state) return;
    if (!PLAYER_BUILD && tauriRuntime) await kojoSetupGate.current;
    const cache = devKojoCache.current;
    if (!PLAYER_BUILD && cache) await devKojoPreloader.current!.prepareLocations(cache, state, locations);
    else await ensurePlayerKojo(state, locations);
    if (useGameStateStore.getState().state !== state) throw new Error("移动准备期间状态已变化，请重新操作");
  };

  const handleWalkPath = async (rooms: string[]): Promise<void> => {
    if (!PLAYER_BUILD && tauriRuntime) {
      try {
        await devCommandGate.current!.run(-1, undefined,
          async (state) => {
            await kojoSetupGate.current;
            const cache = devKojoCache.current;
            if (cache) await devKojoPreloader.current!.prepareLocations(cache, state, rooms);
          },
          () => walkPathAction(rooms, true), () => useGameStateStore.getState().state);
      } catch (error) {
        useGameStateStore.setState({ error: "移动未能完成，请重试。" });
        console.warn("[eraTW] dev movement preparation failed:", error);
      }
    } else {
      await preparePlayerKojoForLocations(rooms);
      walkPathAction(rooms, true);
    }
  };

  const handleFinishSleep = async (): Promise<void> => {
    // A4 — the deterministic night settlement synchronously sweeps ~256 kojo
    // source files; cold ones go through the blocking sync reader and used to
    // freeze the settlement frame for seconds. Give the router's background
    // preload a bounded chance to finish first. On timeout or failure the
    // sync fallback runs exactly as before (best-effort, never blocks play).
    try {
      const { ensureNightSourcesPreloaded } = await import("./game/tauri-kojo-cache.js");
      await Promise.race([
        ensureNightSourcesPreloaded(),
        new Promise<void>((resolve) => setTimeout(resolve, 10_000)),
      ]);
    } catch {
      // Preload gate is best-effort only.
    }
    finishSleepAction();
  };

  const handleOpenEyes = async (): Promise<void> => {
    const store = useGameStateStore.getState();
    const state = store.state;
    // Day-break waits for the whole nightly AI barrier to settle (character
    // reflections / diaries / plans plus automatic L3). The morning
    // menu keeps rendering its progress while we wait; the [100] button is
    // disabled during the wait, so this await mostly covers the completion
    // race. `abandonNightCycleAction` (「不再等待」) settles it via cancel.
    await Promise.all([
      store.awaitNightCycle(),
      state ? ensurePlayerKojo(state) : Promise.resolve(),
    ]);
    openEyesAction();
  };

  const saveKey = PLAYER_BUILD ? BROWSER_PLAYER_SAVE_KEY : (lastPath ?? DEFAULT_SAVE_KEY);

  // SAVE/LOAD 页面 — three manual slots. Each handler targets a specific slot;
  // 读档 restores that slot, replacing the live state.
  const handleSaveSlot = async (slot: SaveSlot): Promise<boolean> => {
    if (!saveKey) return false;
    return await saveGameState(saveKey, slot);
  };
  const handleLoadSlot = async (slot: SaveSlot): Promise<boolean> => {
    if (!saveKey) return false;
    return await restoreGameState(saveKey, slot);
  };
  const handleRefreshSlots = async (): Promise<void> => {
    if (!saveKey) return;
    await refreshSaveSlots(saveKey);
  };

  // 开始游戏 — begin the new-game wizard (#13). Reset the draft to NEWGAME
  // defaults and enter 身份设定; the flow runs identity → 口上 → 居住地.
  const handleStartGame = (): void => {
    usePreGameStore.getState().resetDraft();
    setNewGameKojoPreparation(null);
    setScreen("newGameSetup");
  };

  // 就此开始吧 — commit the wizard draft into a fresh GameState (称呼/性別/
  // 居住地/开始前设定). After state creation, run the selected characters'
  // UPDATE_K initialization before entering morningMenu (= 原版 BEGIN SHOP).
  const handleEnterGame = async (): Promise<void> => {
    const draft = usePreGameStore.getState().draft;
    if (PLAYER_BUILD) {
      // Candidate discovery is synchronous. Wait before replacing the old
      // game or mounting a screen which could snapshot an empty/partial LRU.
      setNewGameKojoPreparation("loading");
      try {
        await ensurePlayerKojo();
      } catch (error) {
        console.warn("[eraTW] opening kojo preparation failed:", error);
        setNewGameKojoPreparation("failed");
        return;
      }
      setNewGameKojoPreparation(null);
      if (useSceneStore.getState().screen !== "newGameOptions" || usePreGameStore.getState().draft !== draft) return;
      playerKojoLoadStarted.current = false;
    }
    newGame(draft);
    setScreen("kojoUpdate");
  };

  // The main game is the full-screen surface — no app chrome (the "eraTW"
  // header is for the pre-game / tool screens only).
  const inGame =
    screen === "mainGame" ||
    screen === "danmakuBattle" ||
    screen === "fishingGame" ||
    screen === "stoneContest" ||
    screen === "nightSettlement" ||
    screen === "morningMenu";
  const inOpeningFlow =
    screen === "title" ||
    screen === "newGameSetup" ||
    screen === "kojoSelect" ||
    screen === "residenceSelect" ||
    screen === "newGameOptions" ||
    screen === "kojoUpdate";

  if (needsKojoSourceSetup) {
    return (
      <main className="container">
        <KojoSourceSetup />
      </main>
    );
  }

  return (
    <main aria-busy={commandPreparing}
      data-spring-ui={spring.enabled && (inGame || inOpeningFlow || screen === "farm") ? screen : undefined}
      onClickCapture={(event) => { if (commandPreparing) { event.preventDefault(); event.stopPropagation(); } }}
      onKeyDownCapture={(event) => { if (commandPreparing) { event.preventDefault(); event.stopPropagation(); } }}
      className={
      inGame
        ? "container ascii-ui container--fullscreen"
        : inOpeningFlow
          ? "container ascii-ui container--opening"
          : "container"
    }>
      {!inGame && (
        <header className="app-header">
          <h1>eraTW</h1>
          <SyncStatusPill />
        </header>
      )}

      {commandPreparing && (
        <div role="status" aria-live="polite" style={{ position: "fixed", top: "1rem", left: "50%",
          transform: "translateX(-50%)", zIndex: 10000, background: "#20262d", color: "#eee",
          padding: "0.5rem 1rem", border: "1px solid #7fb3d5", pointerEvents: "none" }}>
          正在准备…
        </div>
      )}

      <ScreenRouter
        gameState={gameState}
        onIntent={handleCommand}
        onWalkPath={handleWalkPath}
        automaticWalkEncounters
        onPrepareKojoForLocations={preparePlayerKojoForLocations}
        onResolveWalkEncounter={resolveWalkEncounterAction}
        onFinishSleep={handleFinishSleep}
        onResolveDailyEvent={resolveDailyEventPromptAction}
        onRecoverDailyEvent={recoverDailyEventSessionAction}
        onOpenEyes={handleOpenEyes}
        onSaveSlot={handleSaveSlot}
        onLoadSlot={handleLoadSlot}
        onRefreshSlots={handleRefreshSlots}
        saveSlots={saveSlots}
        onBuyCatalogItem={buyCatalogItemAction}
        onBuyCatalogBatch={buyCatalogBatchAction}
        onUseInventoryItem={useInventoryItemAction}
        onSetWakeMinute={setWakeMinuteAction}
        onSetHomeLocation={setHomeLocationAction}
        onResetCommissions={resetCommissionsAction}
        onResetClothes={resetClothesAction}
        onReleaseBug={releaseBugAction}
        onMaterializeBug={materializeBugAction}
        lastSavedAt={lastSavedAt}
        onToggleFilter={toggleFilterAction}
        onTogglePortraitKind={togglePortraitKind}
        onSetPortraitVariant={setPortraitVariant}
        onTogglePantyGapAuto={togglePantyGapAuto}
        onClaimPantyCollectionBonus={claimPantyCollectionBonus}
        onReadTutorialTopic={readTutorialTopic}
        onSellPantyDuplicates={sellPantyDuplicates}
        onTriggerManualNarrative={async (playerIntent) => {
          return await runNarrativeDirector({
            allowFree: true,
            playerIntent,
            manual: true,
          });
        }}
        onStartGame={handleStartGame}
        onEnterGame={handleEnterGame}
        newGameKojoPreparation={newGameKojoPreparation}
        onListNewGameKojoUpdates={listNewGameKojoUpdatesAction}
        onResolveNewGameKojoUpdate={resolveNewGameKojoUpdateAction}
        canPlay={canPlay}
        canBrowse={canBrowse}
        saveKey={saveKey}
      />
    </main>
  );
}
