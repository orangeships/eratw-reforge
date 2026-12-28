import { useEffect, useState } from "react";
import { isRealtimeDanmakuTarget } from "../../../modernization/runtime/index.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { hasPlace, PLACE_GARDEN } from "../../../modernization/runtime/world/place-flags.js";
import { placeFlagsOf } from "../../../modernization/runtime/world/location-predicates.js";
import { useSceneStore } from "../state/scene-store.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { dismissSceneAmbientForParticipant } from "../ai/ambient-runtime.js";

/** Keep activity transitions in the shell's hook sequence, after sleep routing.
 * A screen restored from a save skips the outgoing battle animation. */
export function useGameActivities(state: GameState, reducedMotion: boolean) {
  const closeInteraction = useSceneStore((s) => s.closeInteraction);
  const setScreen = useSceneStore((s) => s.setScreen);
  const battleReturn = useSceneStore((s) => s.battleReturn);
  const [departingBattle, setDepartingBattle] = useState<GameState["danmakuBattle"]>(null);
  const danmakuExit = !!departingBattle && departingBattle === state.danmakuBattle;
  const finishBattleReturn = useSceneStore((s) => s.finishBattleReturn);
  const farmScreenOpen = useGameStateStore((s) => s.farmScreenOpen);
  const setFarmScreenOpen = useGameStateStore((s) => s.setFarmScreenOpen);
  const startDanmakuBattle = useGameStateStore((s) => s.startDanmakuBattleAction);
  const [showBugCatchingMenu, setShowBugCatchingMenu] = useState(false);
  /**
   * COMF445 採集 pre-phase. Upstream shows five `采集中.`→`采集中.....` frames
   * (COMF445.ERB:81-84) before drawing. The resolver is synchronous, so the
   * command is not issued until the overlay finishes; this holds the pending
   * command number meanwhile.
   */
  const [gatheringProgress, setGatheringProgress] = useState<number | null>(null);

  // A persisted battle session resumes as its own surface after a save/load
  // just as a persisted sleep session resumes at nightly settlement.
  useEffect(() => {
    if (!state.danmakuBattle) return;
    closeInteraction();
    if (!danmakuExit || reducedMotion) {
      setScreen("danmakuBattle");
      return;
    }
    const timer = window.setTimeout(() => setScreen("danmakuBattle"), 300);
    return () => window.clearTimeout(timer);
  }, [state.danmakuBattle, danmakuExit, reducedMotion, closeInteraction, setScreen]);

  useEffect(() => {
    if (state.fishingGame) {
      closeInteraction();
      setScreen("fishingGame");
    }
  }, [state.fishingGame, closeInteraction, setScreen]);

  useEffect(() => {
    if (state.stoneContestSession) {
      closeInteraction();
      setScreen("stoneContest");
    }
  }, [state.stoneContestSession, closeInteraction, setScreen]);

  // P2-02 — open the dedicated 家庭菜園 surface when the store flipped the
  // farm flag (COM418 + PLACE_GARDEN). Close it explicitly when the player
  // walks away from the garden so the screen can't outlive its plot state.
  useEffect(() => {
    if (!farmScreenOpen) return;
    closeInteraction();
    setScreen("farm");
  }, [farmScreenOpen, closeInteraction, setScreen]);

  useEffect(() => {
    if (farmScreenOpen) {
      const flags = hasPlace(placeFlagsOf(state.master.location), PLACE_GARDEN);
      if (!flags) setFarmScreenOpen(false);
    }
  }, [farmScreenOpen, state.master.location, setFarmScreenOpen]);

  useEffect(() => {
    if (!battleReturn) return;
    const timer = window.setTimeout(finishBattleReturn, 560);
    return () => window.clearTimeout(timer);
  }, [battleReturn, finishBattleReturn]);

  /** True means the activity took over this click. Never also issue its command. */
  const beginActivity = (commandNo: number, actionTarget?: number): boolean => {
    if (commandNo === 411 || (commandNo === 480 && isRealtimeDanmakuTarget(actionTarget ?? 0))) {
      if (startDanmakuBattle(commandNo, actionTarget)) {
        if (actionTarget !== undefined) dismissSceneAmbientForParticipant(actionTarget);
        setDepartingBattle(useGameStateStore.getState().state?.danmakuBattle);
      }
      return true;
    }
    if (commandNo === 449) {
      setShowBugCatchingMenu(true);
      return true;
    }
    // COMF445 採集: run the upstream 采集中 dot frames (COMF445.ERB:81-84)
    // before the draw.
    if (commandNo === 445) {
      setGatheringProgress(commandNo);
      return true;
    }
    return false;
  };

  return {
    battleReturn, danmakuExit, setDepartingBattle, farmScreenOpen, beginActivity,
    showBugCatchingMenu, setShowBugCatchingMenu, gatheringProgress, setGatheringProgress,
  };
}
