import type { GameState } from "../state/game-state.js";
import type { DialoguePerformance } from "../../schemas/dialogue-performance.js";
import { tableCheck } from "./table-checks.js";
export { tableCheck, tableRoll, type TableCheck } from "./table-checks.js";

export const TABLE_EVENTS = ["交锋", "新去处", "人情", "心动", "悬疑", "怪事", "意外之财"] as const;
export type TableEvent = typeof TABLE_EVENTS[number];
export const TABLE_DICE = ["普通", "优势", "劣势"] as const;
export type TableDie = typeof TABLE_DICE[number];
export interface TableTurn {
  action: string;
  scene: string;
  event?: TableEvent;
  die?: TableDie;
  /** Ephemeral rendering rows. A conversation owner must verify them against
   * its own cast and scene. They are never evidence or part of a recap. */
  lines?: { speakerId?: number; text: string; performance?: DialoguePerformance }[];
}

export function validTableText(value: unknown, max: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= max
    && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
}

export const MAX_TABLE_TURNS = 12;
export const MAX_TABLE_SCENE = 460;
/** Only the selected variants are carried into a story. No directives, hidden
 * solutions, discarded drafts, dice supplied by AI, or out-of-character answers. */
export function tableRecap(turns: readonly TableTurn[], owner: string, state?: Readonly<GameState>): string[] | null {
  if (!Array.isArray(turns) || !turns.length || turns.length > MAX_TABLE_TURNS) return null;
  const result: string[] = [];
  for (const [i, turn] of turns.entries()) {
    if (!turn || Object.keys(turn).some(key => !["action", "scene", "event", "die", "lines"].includes(key))
      || !validTableText(turn.action, 200) || !validTableText(turn.scene, MAX_TABLE_SCENE)
      || (turn.event !== undefined && !TABLE_EVENTS.includes(turn.event))
      || (turn.die !== undefined && !TABLE_DICE.includes(turn.die))) return null;
    const check = tableCheck(state, owner, i, turn, turns);
    const receipt = check ? " · " + check.text : "";
    result.push("你尝试「" + turn.action + "」" + receipt, "主持叙述（仅本幕） " + turn.scene);
  }
  return result;
}

export function tableBeatOwner(program: { id: string; roundIndex?: number }, beatId: string, tick: number) {
  return JSON.stringify([program.id, program.roundIndex ?? 0, beatId, tick]);
}
