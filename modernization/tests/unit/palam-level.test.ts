/**
 * Phase 7.5 F-1b / F-1d-2 — pin the faithful ERB threshold functions.
 *
 * `cleanlinessLabel` mirrors DRAW_MAP.ERB:232-247 (yogore → 最高/高/较高/中/
 * 较低/低/垃圾山). `getPalamLv`/`palamLvBar` use the same game ladder as
 * Runtime settlement, menu gates, and orgasm checks: the non-DLC
 * `GETPALAMLV(value, 10)` thresholds from `初期設定.ERB:64-80`.
 */
import { describe, it, expect } from "vitest";
import {
  cleanlinessLabel,
  getYogore,
} from "../../runtime/state/yogore.js";
import {
  getPalamLv,
  palamLvBar,
  PALAMLV,
} from "../../runtime/state/palam-level.js";
import type { GameState } from "../../runtime/state/game-state.js";

describe("cleanlinessLabel (DRAW_MAP.ERB:232-247)", () => {
  const cases: Array<[number, string]> = [
    [0, "最高"],
    [99, "最高"],
    [100, "高"],
    [499, "高"],
    [500, "较高"],
    [999, "较高"],
    [1000, "中"],
    [1999, "中"],
    [2000, "较低"],
    [3499, "较低"],
    [3500, "低"],
    [4999, "低"],
    [5000, "垃圾山"],
    [9999, "垃圾山"],
  ];
  for (const [yogore, expected] of cases) {
    it(`yogore=${yogore} → ${expected}`, () => {
      expect(cleanlinessLabel(yogore)).toBe(expected);
    });
  }

  it("getYogore reads the per-location accumulator (default 0)", () => {
    const state = { yogore: { "神社:境内": 1234 } } as unknown as GameState;
    expect(getYogore(state, "神社:境内")).toBe(1234);
    expect(getYogore(state, "神社:参道")).toBe(0);
  });
});

describe("getPalamLv (game GETPALAMLV over PALAMLV)", () => {
  it("uses the upstream base-game thresholds", () => {
    // Index 1..10 — the 10 rungs GETPALAMLV(v,10) checks against.
    expect([...PALAMLV.slice(1, 11)]).toEqual([
      100, 500, 3000, 10000, 30000, 60000, 100000, 150000, 250000, 400000,
    ]);
  });

  const cases: Array<[number, number]> = [
    [0, 0],
    [99, 0],
    [100, 1], // meets rung 1 (100)
    [499, 1],
    [500, 2],
    [3000, 3],
    [10000, 4],
    [400000, 10], // meets all 10 rungs → clamped to 10
    [999999, 10], // over the top → still 10 (clamped)
  ];
  for (const [value, expected] of cases) {
    it(`getPalamLv(${value}) = ${expected}`, () => {
      expect(getPalamLv(value)).toBe(expected);
    });
  }
});

describe("palamLvBar", () => {
  it("level 0 at value 0, fill 0", () => {
    expect(palamLvBar(0)).toEqual({ level: 0, value: 0, fill01: 0 });
  });

  it("fills toward the next rung (value 300 = halfway between 100 and 500)", () => {
    // level 1 (≥100, <500); fill toward rung 2 (500): (300-100)/(500-100) = 0.5
    const bar = palamLvBar(300);
    expect(bar.level).toBe(1);
    expect(bar.fill01).toBeCloseTo(0.5, 5);
  });

  it("level 10 (maxed) pins fill to 1", () => {
    const bar = palamLvBar(400000);
    expect(bar.level).toBe(10);
    expect(bar.fill01).toBe(1);
  });
});
