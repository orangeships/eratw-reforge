/**
 * `@VISIT` activity-window model (`COMMON.ERB:868`) + `@BETWEENTIME`
 * (`COMMON.ERB:847`). Pins the half-open interval semantics, the midnight
 * wrap, and the CSV 来訪時間/帰宅時間 lookup.
 */
import { describe, it, expect } from "vitest";
import { betweenTime, isInVisitWindow } from "../../../runtime/world/work/visit.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import type { CharaSlot } from "../../../runtime/state/game-state.js";

function chara(cflag: Partial<Record<number, number>>): CharaSlot {
  const state = emptyCharaSlotState();
  for (const [k, v] of Object.entries(cflag)) state.CFLAG[Number(k)] = v!;
  return { charaNum: 1, location: "神社:居間", state };
}

describe("betweenTime (@BETWEENTIME)", () => {
  it("half-open [a,b) when a < b", () => {
    expect(betweenTime(540, 1140, 540)).toBe(true); // 9:00 inclusive
    expect(betweenTime(540, 1140, 1139)).toBe(true);
    expect(betweenTime(540, 1140, 1140)).toBe(false); // 19:00 exclusive
    expect(betweenTime(540, 1140, 0)).toBe(false);
  });

  it("midnight-wrapping when a >= b (t >= a || t < b)", () => {
    // 来訪1080(18:00) 帰宅120(2:00) — night owl, wraps midnight.
    expect(betweenTime(1080, 120, 1080)).toBe(true);
    expect(betweenTime(1080, 120, 0)).toBe(true); // midnight
    expect(betweenTime(1080, 120, 119)).toBe(true);
    expect(betweenTime(1080, 120, 120)).toBe(false); // 2:00 exclusive
    expect(betweenTime(1080, 120, 600)).toBe(false); // 10:00 outside
  });
});

describe("isInVisitWindow (@VISIT main arm)", () => {
  it("霊夢: 来訪540(9:00) 帰宅1140(19:00) — daytime window", () => {
    const reimu = chara({
      [CFLAG_ID.来訪時間]: 540,
      [CFLAG_ID.帰宅時間]: 1140,
    });
    expect(isInVisitWindow(reimu, 540)).toBe(true);
    expect(isInVisitWindow(reimu, 900)).toBe(true);
    expect(isInVisitWindow(reimu, 1140)).toBe(false);
    expect(isInVisitWindow(reimu, 0)).toBe(false);
  });

  it("蛮奇: 来訪1020(17:00) 帰宅120(2:00) — wraps midnight", () => {
    const c = chara({
      [CFLAG_ID.来訪時間]: 1020,
      [CFLAG_ID.帰宅時間]: 120,
    });
    expect(isInVisitWindow(c, 1020)).toBe(true);
    expect(isInVisitWindow(c, 0)).toBe(true);
    expect(isInVisitWindow(c, 119)).toBe(true);
    expect(isInVisitWindow(c, 120)).toBe(false);
    expect(isInVisitWindow(c, 600)).toBe(false);
  });

  it("returns false when the window is unset (0)", () => {
    const c = chara({}); // no 来訪/帰宅
    expect(isInVisitWindow(c, 540)).toBe(false);
  });
});
