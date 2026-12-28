import type { IssueCommandIntent } from "../../schemas/types.js";

/** Use the same participant for COMEND, observation history, AI and the UI.
 * This is idempotent. Gates and participant validation belong to the handler. */
export function withActivityTarget(intent: IssueCommandIntent): IssueCommandIntent {
  // COM337 selects a family record. A nearby NPC never owns the player's turn.
  if (intent.commandNo === 337) return intent.target === 0 ? intent : { ...intent, target: 0 };
  if (intent.commandNo === 497) {
    // VSNPC's synthetic trainer is never the NPC currently in focus.
    return intent.target === 0 ? intent : { ...intent, target: 0 };
  }
  if (intent.commandNo !== 484 || intent.promptAnswer?.kind !== "pick_sequence" ||
      !Array.isArray(intent.promptAnswer.values)) return intent;
  // COM484:67 TARGET = SUIKA_PLAYER:1. "all" always starts with TARGET.
  const guests = new Set<number>();
  for (const pick of intent.promptAnswer.values) {
    if (pick === "start") {
      const first = guests.values().next().value;
      return first === undefined || first === intent.target ? intent : { ...intent, target: first };
    }
    if (typeof pick !== "number" || !Number.isSafeInteger(pick) || pick <= 0) return intent;
    if (!guests.delete(pick)) guests.add(pick);
    if (guests.size > 8) return intent;
  }
  return intent;
}
