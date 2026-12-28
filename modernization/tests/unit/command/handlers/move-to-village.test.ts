/**
 * move-to-village handler (COMF10702) — sample for local-model batch 02.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type ResolverDeps,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import { ABL_ID } from "../../../../runtime/state/settlement.js";

describe("command/handlers/move-to-village (COMF10702)", () => {
  it("moves master to 人間之里 and advances time by 5", () => {
    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 10702);
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 0 };

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("ok");
    expect(result.state.master.location).toBe("人間之里");
    expect(result.state.time.tickValue).toBe(5);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
  });

  it("fires the active pitfall arrival branch on a cross-map move", () => {
    const state = buildEmptyGameState();
    state.freeActionMeta = {
      pitfall: {
        dayIndex: state.time.dayIndex,
        initiator: 5,
        location: "人間之里",
        records: { 5: 2 },
      },
    };
    state.master.state.ABL[ABL_ID.战斗能力] = 10;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 10702), state, { catalog: cat, now: () => 0 });

    expect(result.outcome).toBe("ok");
    expect(result.events.some((event) => "text" in event && event.text.includes("落穴"))).toBe(true);
  });
});
