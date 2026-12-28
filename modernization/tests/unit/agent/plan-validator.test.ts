import { describe, expect, it } from "vitest";
import { validatePlanSelection, filterValidSelections } from "../../../runtime/agent/plan-validator.js";
import type { AgentPlanCandidate, AgentPlanSelection } from "../../../runtime/agent/types.js";

function stubCandidates(): AgentPlanCandidate[] {
  return [
    { id: "stay", kind: "stay", windowStart: 480, windowEnd: 720, location: "神社:居間", label: "留在 神社:居間" },
    { id: "room:神社:境内", kind: "room", windowStart: 480, windowEnd: 720, location: "神社:境内", label: "去 神社:境内" },
    { id: "visit:2", kind: "visit", windowStart: 480, windowEnd: 720, location: "魔法之森:魔理沙的家", label: "拜访 魔理沙" },
  ];
}

describe("validatePlanSelection", () => {
  it("accepts valid selection", () => {
    const result = validatePlanSelection(
      { candidateId: "stay", windowStart: 480, windowEnd: 720 },
      stubCandidates(),
    );
    expect(result).toBeNull();
  });

  it("rejects unknown candidate id", () => {
    const result = validatePlanSelection(
      { candidateId: "room:unknown", windowStart: 480, windowEnd: 720 },
      stubCandidates(),
    );
    expect(result).not.toBeNull();
    expect(result).toContain("unknown");
  });

  it("rejects window mismatch", () => {
    // Candidate "stay" exists but with window 480-720, not 0-480
    const result = validatePlanSelection(
      { candidateId: "stay", windowStart: 0, windowEnd: 480 },
      stubCandidates(),
    );
    expect(result).not.toBeNull();
    expect(result).toContain("unknown"); // no candidate with window 0-480
  });
});

describe("filterValidSelections", () => {
  it("separates valid and invalid selections", () => {
    const selections: AgentPlanSelection[] = [
      { candidateId: "stay", windowStart: 480, windowEnd: 720 },
      { candidateId: "bad", windowStart: 480, windowEnd: 720 },
      { candidateId: "room:神社:境内", windowStart: 480, windowEnd: 720 },
    ];
    const { valid, dropped } = filterValidSelections(selections, stubCandidates());
    expect(valid).toHaveLength(1);
    expect(dropped).toHaveLength(2);
    expect(dropped.some((entry) => entry.includes("multiple selections"))).toBe(true);
  });

  it("returns empty when all invalid", () => {
    const selections: AgentPlanSelection[] = [
      { candidateId: "bad1", windowStart: 0, windowEnd: 1 },
      { candidateId: "bad2", windowStart: 0, windowEnd: 2 },
    ];
    const { valid, dropped } = filterValidSelections(selections, stubCandidates());
    expect(valid).toEqual([]);
    expect(dropped).toHaveLength(2);
  });

  it("drops windows that already started", () => {
    const { valid, dropped } = filterValidSelections(
      [{ candidateId: "stay", windowStart: 480, windowEnd: 720 }],
      stubCandidates(),
      { notBeforeMinute: 500 },
    );
    expect(valid).toEqual([]);
    expect(dropped[0]).toContain("already started");
  });
});
