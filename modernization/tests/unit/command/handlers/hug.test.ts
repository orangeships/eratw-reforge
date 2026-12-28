/**
 * hug handler (COMF311 抱き付く) — sample for local-model batch 03.
 * Pins the makeSimpleComfHandler constants: commandNo 311, timeDelta 10,
 * and Chinese player-facing action prose.
 */
import { describe, it, expect } from "vitest";
import { type CommandContext } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { CommandCatalog } from "../../../../runtime/command/index.js";
import { hugHandlerEntry } from "../../../../runtime/command/handlers/hug.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

function ctxWithTarget(state: ReturnType<typeof buildEmptyGameState>): CommandContext {
  state.charas[1] = {
    charaNum: 1,
    location: "神社:居間",
    state: emptyCharaSlotState(),
  };
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 311,
    rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
    now: () => 0,
  };
}

describe("command/handlers/hug (COMF311)", () => {
  it("registers commandNo 311 in the catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(311)).toBe(true);
  });

  it("advances time by 10 and emits one Chinese action NARRATION", () => {
    const state = buildEmptyGameState();
    const res = hugHandlerEntry.handler(ctxWithTarget(state));

    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(10);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]?.kind).toBe("NARRATION");
    if (res.events[0]?.kind === "NARRATION") {
      expect(res.events[0].text).toContain("抱住了");
    }
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
  });
});
