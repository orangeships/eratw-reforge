/**
 * lap-pillow-receive handler (COMF305 膝枕してもらう) — simple-touch batch 03.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { lapPillowReceiveHandlerEntry } from "../../../../runtime/command/handlers/lap-pillow-receive.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

describe("command/handlers/lap-pillow-receive (COMF305)", () => {
  it("registers in catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(305)).toBe(true);
  });

  it.each([[true, 10], [false, 20]] as const)("AI %s uses %i minutes, Chinese action prose, input not mutated", (ai, time) => {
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
      commandNo: 305,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };

    const res = lapPillowReceiveHandlerEntry.handler(ctx);

    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(time);
    expect(res.events.filter(e => e.kind === "NARRATION")).toHaveLength(1);
    expect(res.events[0]?.kind).toBe("NARRATION");
    if (res.events[0]?.kind === "NARRATION") {
      expect(res.events[0].text).toContain("膝上");
    }
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
  });
});
