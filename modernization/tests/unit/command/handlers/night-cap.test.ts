/**
 * night-cap handler (COMF334 杯を交わす) — simple-touch batch 03.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { nightCapHandlerEntry } from "../../../../runtime/command/handlers/night-cap.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

describe("command/handlers/night-cap (COMF334)", () => {
  it("registers in catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(334)).toBe(true);
  });

  it.each([[true, 10], [false, 30]] as const)("AI %s settles one toast in %i minutes", (ai, time) => {
    const state = buildEmptyGameState();
    state.aiPresentationActive = ai;
    state.charas[1] = {
      charaNum: 1,
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 334,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };

    const res = nightCapHandlerEntry.handler(ctx);

    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(time);
    expect(res.events.filter(e => e.kind === "NARRATION")).toHaveLength(1);
    expect(res.events[0]?.kind).toBe("NARRATION");
    if (res.events[0]?.kind === "NARRATION") {
      expect(res.events[0].text).toContain("碰了一杯");
    }
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
  });
});
