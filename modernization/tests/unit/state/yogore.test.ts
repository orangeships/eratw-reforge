/**
 * Phase 7 — `yogore.ts` cleaning/dirt subsystem unit tests.
 *
 * Pinned against `COMF410 掃除.ERB`:
 *   - @SWEEP_POWER_CALC (277-301), @OSOUJI_LIMIT (304-319),
 *   - dirt removal (67-68), 散らかり bracket (28-37).
 * Expected numbers hand-computed from the ERB formula.
 */

import { describe, it, expect } from "vitest";
import type { CharaSlot } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { ABL_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  dirtSeverity,
  getYogore,
  osoujiLimit,
  setYogore,
  sweepAmount,
  sweepPower,
} from "../../../runtime/state/yogore.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function mkSlot(): CharaSlot {
  return { charaNum: 0, location: "x", state: emptyCharaSlotState() };
}

describe("getYogore / setYogore", () => {
  it("missing location reads as 0", () => {
    expect(getYogore(buildEmptyGameState(), "神社:本堂")).toBe(0);
  });
  it("setYogore writes + clamps ≥ 0", () => {
    const s = buildEmptyGameState();
    setYogore(s, "神社:本堂", 1234);
    expect(getYogore(s, "神社:本堂")).toBe(1234);
    setYogore(s, "神社:本堂", -50);
    expect(getYogore(s, "神社:本堂")).toBe(0);
  });
});

describe("sweepPower (@SWEEP_POWER_CALC ERB 277-301)", () => {
  it("base: 2 + 清掃技能 + 3*清掃中毒, 汚臭=0 → ×1", () => {
    const m = mkSlot();
    m.state.ABL[ABL_ID.清扫技能] = 3;
    // 2 + 3 + 0 = 5; ×(5-0)/5 = 5; MAX(5,1) = 5
    expect(sweepPower(m)).toBe(5);
  });

  it("清掃中毒 adds +3 each", () => {
    const m = mkSlot();
    m.state.ABL[ABL_ID.清扫技能] = 1;
    m.state.TALENT[TALENT_ID.清掃中毒] = 2;
    // 2 + 1 + 6 = 9; ×1 = 9
    expect(sweepPower(m)).toBe(9);
  });

  it("汚臭耐性 1 → ×(5-1)/5 = ×0.8 (trunc)", () => {
    const m = mkSlot();
    m.state.ABL[ABL_ID.清扫技能] = 3; // base 5
    m.state.TALENT[TALENT_ID.汚臭耐性] = 1;
    // trunc(5 * 4 / 5) = trunc(4.0) = 4
    expect(sweepPower(m)).toBe(4);
  });

  it("小人 (体型 -5) → /5", () => {
    const m = mkSlot();
    m.state.ABL[ABL_ID.清扫技能] = 8; // base 10
    m.state.TALENT[TALENT_ID.体型] = -5;
    // 10, ×1, /5 = 2
    expect(sweepPower(m)).toBe(2);
  });

  it("helper adds its 清掃技能", () => {
    const m = mkSlot();
    m.state.ABL[ABL_ID.清扫技能] = 3; // base 5
    const helper = mkSlot();
    helper.state.ABL[ABL_ID.清扫技能] = 4;
    expect(sweepPower(m, helper)).toBe(9); // 5 + 4
  });

  it("floors at 1", () => {
    const m = mkSlot();
    m.state.TALENT[TALENT_ID.体型] = -5; // base 2 → /5 = 0 → MAX(_,1)
    expect(sweepPower(m)).toBe(1);
  });
});

describe("osoujiLimit (@OSOUJI_LIMIT ERB 304-319)", () => {
  it("default → 300", () => {
    expect(osoujiLimit(mkSlot())).toBe(300);
  });
  it("ズボラ (懒散) → ×10 = 3000", () => {
    const s = mkSlot();
    s.state.TALENT[TALENT_ID.ズボラ] = 1;
    expect(osoujiLimit(s)).toBe(3000);
  });
  it("汚臭耐性 -1 → ×(3-1)/3 = ×2/3 → trunc(200) = 200", () => {
    const s = mkSlot();
    s.state.TALENT[TALENT_ID.汚臭耐性] = -1;
    expect(osoujiLimit(s)).toBe(200);
  });
  it("献身的 → /2 = 150", () => {
    const s = mkSlot();
    s.state.TALENT[TALENT_ID.献身的] = 1;
    expect(osoujiLimit(s)).toBe(150);
  });
  it("清掃中毒 → /10 = 30", () => {
    const s = mkSlot();
    s.state.TALENT[TALENT_ID.清掃中毒] = 1;
    expect(osoujiLimit(s)).toBe(30);
  });
});

describe("sweepAmount (ERB 67-68)", () => {
  it("dirt - trunc(dirt/power)", () => {
    // 1000 - trunc(1000/5) = 1000 - 200 = 800
    expect(sweepAmount(1000, 5)).toBe(800);
    // 1000 - trunc(1000/1) = 0 left? no: 1000 - 1000 = 0 removed... wait
    // power 1 → removes 1000-1000=0. (a power-1 sweep barely helps)
    expect(sweepAmount(1000, 1)).toBe(0);
    // 999 - trunc(999/2)=999-499=500
    expect(sweepAmount(999, 2)).toBe(500);
  });
});

describe("dirtSeverity (TFLAG:194 bracket, ERB 28-37)", () => {
  it("< 500 → 0, < 2000 → 1, < 5000 → 2, else 3", () => {
    expect(dirtSeverity(0)).toBe(0);
    expect(dirtSeverity(499)).toBe(0);
    expect(dirtSeverity(500)).toBe(1);
    expect(dirtSeverity(1999)).toBe(1);
    expect(dirtSeverity(2000)).toBe(2);
    expect(dirtSeverity(4999)).toBe(2);
    expect(dirtSeverity(5000)).toBe(3);
  });
});
