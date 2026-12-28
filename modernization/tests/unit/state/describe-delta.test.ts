/**
 * describe-delta pure function — sample for local-model batch 04.
 */
import { describe, it, expect } from "vitest";
import { describeStateDelta } from "../../../runtime/state/describe-delta.js";

const ev = (fields: Array<{ namespace: "BASE" | "CFLAG" | "PALAM"; id: number; delta: number }>) => ({
  kind: "STATE_DELTA" as const,
  timestamp: 0,
  subject: 1,
  fields,
});

describe("describeStateDelta", () => {
  it("empty fields → empty string", () => {
    expect(describeStateDelta(ev([]))).toBe("");
  });
  it("single negative BASE delta", () => {
    expect(describeStateDelta(ev([{ namespace: "BASE", id: 0, delta: -50 }]))).toBe("体力-50");
  });
  it("positive delta gets a + sign", () => {
    expect(describeStateDelta(ev([{ namespace: "BASE", id: 1, delta: 10 }]))).toBe("気力+10");
  });
  it("multiple fields joined by space", () => {
    expect(
      describeStateDelta(ev([
        { namespace: "BASE", id: 0, delta: -50 },
        { namespace: "BASE", id: 1, delta: 10 },
      ])),
    ).toBe("体力-50 気力+10");
  });
  it("zero deltas are dropped", () => {
    expect(describeStateDelta(ev([{ namespace: "BASE", id: 0, delta: 0 }]))).toBe("");
  });
  it("unknown id renders as NS[id]", () => {
    expect(describeStateDelta(ev([{ namespace: "BASE", id: 99, delta: 5 }]))).toBe("BASE[99]+5");
  });
  it("PALAM and CFLAG named ids", () => {
    expect(describeStateDelta(ev([{ namespace: "PALAM", id: 10, delta: 852 }]))).toBe("恭顺+852");
    expect(describeStateDelta(ev([{ namespace: "CFLAG", id: 2, delta: 5 }]))).toBe("好感度+5");
  });
});
