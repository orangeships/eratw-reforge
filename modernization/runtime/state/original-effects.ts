import type { GameState } from "./game-state.js";

/**
 * The Web/Tauri AI switch is per installation. L2 also has a per-save
 * switch. Either owner is enough to protect the current gameplay rules.
 * Core commands, time costs, AI validators and modern events stay active.
 */
export function allowOriginalEffects(state: Readonly<GameState>): boolean {
  return !state.aiPresentationActive && state.agentRuntime?.settings?.masterEnabled !== true;
}

/** Make the mode explicit on an execution snapshot, even through structuredClone.
 * Passing false strips it for persistence. No provider, globals or settings I/O. */
export function withAiPresentation(state: GameState, enabled: boolean): GameState {
  if (enabled) return state.aiPresentationActive ? state : { ...state, aiPresentationActive: true };
  if (!("aiPresentationActive" in state)) return state;
  const { aiPresentationActive: _mode, ...gameplay } = state;
  return gameplay;
}
