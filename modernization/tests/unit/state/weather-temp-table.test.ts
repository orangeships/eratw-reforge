/**
 * weather-temp-table data — sample for local-model batch 04.
 */
import { describe, it, expect } from "vitest";
import { TEMP_TABLE } from "../../../runtime/state/weather-temp-table.js";

describe("TEMP_TABLE structure", () => {
  it("has 4 seasons x 6 terms x 24 hours", () => {
    expect(Object.keys(TEMP_TABLE).sort()).toEqual(["1", "2", "3", "4"]);
    expect(Object.keys(TEMP_TABLE[1]).sort()).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(TEMP_TABLE[1][1]).toHaveLength(24);
  });
});

describe("TEMP_TABLE spot values", () => {
  it("spring term1 0h = 14, 12h = 65", () => {
    expect(TEMP_TABLE[1][1][0]).toBe(14);
    expect(TEMP_TABLE[1][1][12]).toBe(65);
  });
  it("summer term1 14h = 241", () => {
    expect(TEMP_TABLE[2][1][14]).toBe(241);
  });
  it("winter term6 14h = 53", () => {
    expect(TEMP_TABLE[4][6][14]).toBe(53);
  });
  it("autumn term4 0h = 109", () => {
    expect(TEMP_TABLE[3][4][0]).toBe(109);
  });
  it("winter nights go negative", () => {
    expect(TEMP_TABLE[4][3][5]).toBeLessThan(0);
  });
});
