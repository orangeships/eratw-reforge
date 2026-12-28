/**
 * move-to-shrine handler (COMF10701) — sample for local-model batch 02.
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

describe("command/handlers/move-to-shrine (COMF10701)", () => {
  it("moves master to 神社:参道 and advances time by 5", () => {
    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 10701);
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 0 };

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("ok");
    expect(result.state.master.location).toBe("神社:参道");
    expect(result.state.time.tickValue).toBe(5);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
  });
});
