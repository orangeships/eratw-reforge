import type { GameState } from "./game-state.js";
import { ABL_ID, BASE_ID } from "./settlement.js";
import { isDanmakuTimeAssist, validDanmakuLoadout, type DanmakuLoadout } from "./danmaku-loadout.js";
import { hasItem, ITEM_ID } from "./items.js";
import {
  isRealtimeDanmakuTarget,
  patternForTarget,
  type DanmakuBattleConfig,
  type DanmakuBattleState,
} from "./danmaku-game.js";

type Phase = DanmakuBattleState["phase"];

export function isDanmakuPhase(value: unknown): value is Phase {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** Commit only from a replayed duel. A defeat still unlocks the phase reached. */
export function recordDanmakuPhase(state: GameState, target: number, phase: Phase): void {
  if (!isRealtimeDanmakuTarget(target) || !isDanmakuPhase(phase)) return;
  const best = state.danmakuBestPhase ??= {};
  if (phase > (best[target] ?? 0)) best[target] = phase;
}

/** Freeze damage and the practice checkpoint at entry so a save replays identically. */
export function danmakuConfigForCommand(
  state: GameState, commandNo: 411 | 480, target: number, loadout?: DanmakuLoadout,
): DanmakuBattleConfig | null {
  const mode = commandNo === 411 ? "training" : "duel";
  const opponent = state.charas[target];
  if (target !== 0 && (!opponent || opponent.location !== state.master.location)) return null;
  const supported = isRealtimeDanmakuTarget(target);
  if (mode === "duel" && !supported) return null;
  if (loadout && (mode !== "duel" || !validDanmakuLoadout(state, loadout))) return null;
  const level = state.master.state.ABL[ABL_ID.战斗能力] ?? 0;
  const attackPower = 6 + Math.max(0, Math.min(10, Number.isFinite(level) ? Math.trunc(level) : 0));
  return {
    mode, target, targetName: target === 0 ? "训练弹幕" : opponent?.callName || opponent?.name || `角色${target}`,
    pattern: patternForTarget(target, mode),
    seed: commandNo * 100003 + state.time.tickValue,
    attackPower,
    ...(mode === "duel" && hasItem(state, ITEM_ID.三粒の天滴) ? { bombBoost: true } : {}),
    ...(loadout && (loadout.gipsLevel > 0 || loadout.assistItem !== undefined) ? { loadout: { ...loadout } } : {}),
    ...(isDanmakuTimeAssist(loadout?.assistItem) ? {
      assistTsp: Math.max(0, Math.trunc(state.master.state.BASE[BASE_ID.TSP] ?? 0)),
      assistOpponentAbility: Math.max(0, Math.trunc(opponent?.state.ABL[ABL_ID.战斗能力] ?? 0)),
    } : {}),
    ...(mode === "training" && supported ? { trainingPhase: state.danmakuBestPhase?.[target] ?? 1 } : {}),
  };
}
