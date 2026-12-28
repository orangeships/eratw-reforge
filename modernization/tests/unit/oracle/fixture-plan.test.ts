import { describe, expect, it } from "vitest";
import { collectKojoPredicateInventory, planKojoFixtureLeaves } from "../../../oracle/fixture-plan.js";

describe("kojo trace fixture planning", () => {
  it("collects source-state predicates while excluding random selectors", () => {
    const inventory = collectKojoPredicateInventory({
      type: "seq",
      children: [{
        type: "if",
        arms: [
          { predicate: { kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 10 }, body: { type: "lines", lines: [] } },
          { predicate: { kind: "rand_eq", max: 2, value: 0 }, body: { type: "lines", lines: [] } },
          { predicate: { kind: "always" }, body: { type: "rand", cases: [{ type: "lines", lines: [] }] } },
        ],
      }],
    });

    expect(inventory).toEqual([{
      predicate: { kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 10 },
      occurrences: 1,
    }]);
  });

  it("constructs distinct state, random, and input fixtures for reachable AST leaves", () => {
    const plan = planKojoFixtureLeaves({
      type: "if",
      arms: [
        {
          predicate: { kind: "var_eq", ns: "TALENT", scope: "TARGET", id: 10, value: 1 },
          body: {
            type: "rand",
            cases: [
              { type: "lines", lines: [] },
              { type: "choice", line: 4, options: [
                { label: "yes", value: "1", body: { type: "lines", lines: [] } },
                { label: "no", value: "0", body: { type: "lines", lines: [] } },
              ] },
            ],
          },
        },
        { predicate: { kind: "always" }, body: { type: "lines", lines: [] } },
      ],
    });

    expect(plan.truncated).toBe(false);
    expect(plan.unreachable).toEqual([]);
    expect(plan.targets).toHaveLength(4);
    expect(plan.targets.map((target) => target.state)).toContainEqual([
      { namespace: "TALENT", scope: "TARGET", id: 10, value: 1 },
    ]);
    expect(plan.targets.map((target) => target.state)).toContainEqual([
      { namespace: "TALENT", scope: "TARGET", id: 10, value: 0 },
    ]);
    expect(plan.targets.some((target) => target.choices[0]?.value === "1")).toBe(true);
    expect(plan.targets.some((target) => target.choices[0]?.value === "0")).toBe(true);
    expect(plan.targets.some((target) => target.randomCases.some((choice) => choice.index === 0))).toBe(true);
  });

  it("marks contradictory paths unreachable and preserves uninjectable predicates for review", () => {
    const plan = planKojoFixtureLeaves({
      type: "if",
      arms: [
        {
          predicate: {
            kind: "and",
            parts: [
              { kind: "var_eq", ns: "CFLAG", scope: "TARGET", id: 2, value: 1 },
              { kind: "var_eq", ns: "CFLAG", scope: "TARGET", id: 2, value: 2 },
            ],
          },
          body: { type: "lines", lines: [] },
        },
        {
          predicate: { kind: "truthy", value: { kind: "is_drunk", subject: { kind: "subject", scope: "TARGET" } } },
          body: { type: "lines", lines: [] },
        },
      ],
    });

    expect(plan.unreachable).toEqual([expect.objectContaining({ reason: expect.stringContaining("CFLAG:TARGET:2") })]);
    expect(plan.targets.length).toBeGreaterThan(0);
    expect(plan.targets.some((target) => target.review.some((item) => item.includes("cannot inject")))).toBe(true);
  });
});
