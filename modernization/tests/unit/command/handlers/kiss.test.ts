/**
 * kiss handler (COMF312 キスする) — simple-touch batch 03.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { kissHandlerEntry } from "../../../../runtime/command/handlers/kiss.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

describe("command/handlers/kiss (COMF312)", () => {
  it("registers in catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(312)).toBe(true);
  });

  it("time +10, 1 NARRATION using Chinese action prose, input not mutated", () => {
    const state = buildEmptyGameState();
    // seed a target at charas[1]:
    state.charas[1] = {
      charaNum: 1,
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 312,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };

    const res = kissHandlerEntry.handler(ctx);

    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(10);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]?.kind).toBe("NARRATION");
    if (res.events[0]?.kind === "NARRATION") {
      expect(res.events[0].text).toContain("亲吻了");
    }
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
  });
});
