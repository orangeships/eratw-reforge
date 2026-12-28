/**
 * Phase 7 — `mood.ts` subsystem unit tests.
 *
 * Pinned against `COMF303 謝る.ERB` (lines 60-108) + `COMF333 愚痴を聞く.ERB`
 * (lines 54-77). Each `it` traces to one ERA decision branch — the expected
 * numbers are hand-computed from the ERB formula, not from the code.
 */

import { describe, expect, it } from "vitest";
import type { CharaSlot } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID } from "../../../runtime/state/settlement.js";
import { apologySubjugation, clearAnger, isAngry } from "../../../runtime/state/mood.js";

function mkSlot(): CharaSlot {
  return { charaNum: 1, location: "x", state: emptyCharaSlotState() };
}

describe("isAngry (COMF303 @COM_ABLE303 line 145)", () => {
  it("false when 勃然大怒 unset", () => {
    expect(isAngry(mkSlot())).toBe(false);
  });
  it("true when 勃然大怒 = 1", () => {
    const t = mkSlot();
    t.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(isAngry(t)).toBe(true);
  });
});

describe("clearAnger (COMF303 lines 96-108)", () => {
  it("plain success (great=false): 勃然大怒=0, 不機嫌=0, 憤怒 /= 2 (trunc)", () => {
    const t = mkSlot();
    t.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    t.state.CFLAG[CFLAG_ID.不機嫌] = 1;
    t.state.BASE[BASE_ID.憤怒] = 101;
    clearAnger(t, false);
    expect(t.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(0);
    expect(t.state.CFLAG[CFLAG_ID.不機嫌]).toBe(0);
    expect(t.state.BASE[BASE_ID.憤怒]).toBe(50); // trunc(101/2)
  });

  it("great success (great=true): 憤怒 = 0", () => {
    const t = mkSlot();
    t.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    t.state.BASE[BASE_ID.憤怒] = 999;
    clearAnger(t, true);
    expect(t.state.BASE[BASE_ID.憤怒]).toBe(0);
  });

  it("憤怒 clamped ≥ 0 (ERB 107-108)", () => {
    const t = mkSlot();
    t.state.BASE[BASE_ID.憤怒] = -4; // pathological
    clearAnger(t, false);
    expect(t.state.BASE[BASE_ID.憤怒]).toBe(0); // max(0, trunc(-4/2)=-2)
  });
});

describe("apologySubjugation (COMF303 lines 60-93)", () => {
  // base 400 + 従順 bracket - 親密 bracket, clamped ≥ 0.
  it("従順 0, 親密 0 → 400 + (2000 - 0) - 0 = 2400", () => {
    expect(apologySubjugation(0, 0)).toBe(2400);
  });

  it("従順 1, 親密 1 → 400 + (2000-30) - (1*60) = 2310", () => {
    // 従順≤1: +2000-30=1970; 親密≤1: -60 → 400+1970-60 = 2310
    expect(apologySubjugation(1, 1)).toBe(2310);
  });

  it("従順 4, 親密 4 → 400 + (750-160) - (4*40 ... wait 親密≤5 = *60)", () => {
    // 従順 4 → ≤5 arm: +750 - 4*40 = 750-160 = 590
    // 親密 4 → ≤5 arm: -4*60 = -240
    // 400 + 590 - 240 = 750
    expect(apologySubjugation(4, 4)).toBe(750);
  });

  it("従順 10, 親密 10 → 400 + (200-200) - (10*40) = 0 (clamped)", () => {
    // 従順 10 → ≤11 arm: +200 - 10*20 = 0
    // 親密 10 → ≤11 arm: -10*40 = -400
    // 400 + 0 - 400 = 0
    expect(apologySubjugation(10, 10)).toBe(0);
  });

  it("high 親密 drives negative → clamped to 0", () => {
    // 従順 20 → else: +100 - 20*10 = -100
    // 親密 20 → else: -20*30 = -600
    // 400 - 100 - 600 = -300 → clamp 0
    expect(apologySubjugation(20, 20)).toBe(0);
  });
});
