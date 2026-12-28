import { describe, expect, it } from "vitest";
import { acceptEventRanking, compileEventOpportunitySet, consumeEventRanking } from "../../../runtime/world/event-ranking.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const candidates = [
  { id: 1, name: "one", source: "upstream" as const, safety: ["deterministic"] as const },
  { id: 2, name: "two", source: "upstream" as const, safety: ["fail-closed"] as const },
];

describe("event opportunity ranking", () => {
  it("rejects incomplete, duplicate and stale proposals", () => {
    const state = buildEmptyGameState();
    const opportunity = compileEventOpportunitySet({ channel: "daily", dayIndex: 0, contextKey: "home", candidates });
    expect(acceptEventRanking(state, opportunity, { setId: opportunity.setId, contextHash: opportunity.contextHash, rankedCandidateIds: [1] }).accepted).toBe(false);
    expect(acceptEventRanking(state, opportunity, { setId: opportunity.setId, contextHash: "bad", rankedCandidateIds: [1, 2] }).accepted).toBe(false);
  });
  it("persists and consumes a complete ordering exactly once", () => {
    const state = buildEmptyGameState();
    const opportunity = compileEventOpportunitySet({ channel: "banquet", dayIndex: 0, contextKey: "x", candidates });
    const accepted = acceptEventRanking(state, opportunity, { setId: opportunity.setId, contextHash: opportunity.contextHash, rankedCandidateIds: [2, 1] });
    expect(accepted.accepted).toBe(true);
    expect(consumeEventRanking(state, opportunity)).toEqual([2, 1]);
    expect(consumeEventRanking(state, opportunity)).toBeUndefined();
  });
});
