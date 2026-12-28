import type { PlayInstance } from "./types.js";
import type { PlayRecipeLibrary } from "./recipe-library.js";

/** Runtime-issued command capabilities. The rule can select a reference,
 * never change its command, target, room or receipt predicate. */
export type LivePlayCommand =
  | { kind: "clean"; target: number; limit: number; maxUses: number }
  | { kind: "cook"; target: 0; minutes: number }
  | { kind: "tea"; target: number; minutes: 30 }
  | { kind: "talk"; target: number; minutes: 10 }
  | { kind: "meal"; target: 0; minutes: 20 | 40 };

export interface LivePlayBinding {
  cause: string;
  window: string;
  location: string;
  day: number;
  startTick: number;
  deadlineTick: number;
  commands: Record<string, LivePlayCommand>;
}

export interface LivePlayEpisode {
  binding: LivePlayBinding;
  instance: PlayInstance;
  recipeRecorded?: number;
}

export interface LifePlayState {
  enabled: boolean;
  episode?: LivePlayEpisode;
  /** Remember causes even after the player leaves or dismisses a result. */
  considered: string[];
  library?: PlayRecipeLibrary;
}
