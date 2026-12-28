import type { GameState } from "../state/game-state.js";
import { advancePlayTime } from "./instance.js";

/** Clock-only reconciliation. A command ending at the deadline is folded
 * from its pre-command episode by the authoritative command adapter. */
export function advanceLivePlayClock(state: GameState): void {
  const episode = state.lifePlay?.episode;
  if (!episode || episode.instance.status !== "active") return;
  const tick = state.time.dayIndex > episode.binding.day
    ? episode.binding.deadlineTick : state.time.tickValue;
  episode.instance = advancePlayTime(episode.instance, tick);
}
