/**
 * Room-move handler `@MAP_CAN_MOVE_0` execCheck — pins that the player cannot
 * move into rooms barred to them by the entry-permission gate. The reported
 * bug was NPCs roaming into 虫籠; this covers the player-move side too.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type ResolverDeps,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { TALENT_ID } from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

function deps() {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);
  return { catalog: cat, now: () => 0 } satisfies ResolverDeps;
}

describe("room-move @MAP_CAN_MOVE_0 execCheck", () => {
  it("blocks master (non-小人) from moving into 小人の虫籠 (cmdNo 10754)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:居間"; // 虫籠 is a walkable neighbor of 居間
    // master 体型 unset → 0 > -5 → not 小人
    const intent = mockIssueCommandIntent(0, 10754);
    const r = resolveCommand(intent, state, deps());
    expect(r.outcome).toBe("blocked");
    expect(r.failReason?.kind).toBe("precondition");
    if (r.failReason?.kind === "precondition") {
      expect(r.failReason.message).toContain("进不去");
    }
    // State unchanged (handler never ran).
    expect(r.state.master.location).toBe("神社:居間");
  });

  it("allows master with 小人体质 (体型 -5) into 虫籠", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:居間";
    state.master.state.TALENT[TALENT_ID.体型] = -5; // 小人
    const intent = mockIssueCommandIntent(0, 10754);
    const r = resolveCommand(intent, state, deps());
    expect(r.outcome).toBe("ok");
    expect(r.state.master.location).toBe("神社:小人的虫籠");
  });

  it("allows an unrestricted move (居間 → 走廊, cmdNo 10753)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:居間";
    const intent = mockIssueCommandIntent(0, 10753);
    const r = resolveCommand(intent, state, deps());
    expect(r.outcome).toBe("ok");
    expect(r.state.master.location).toBe("神社:走廊");
  });
});
