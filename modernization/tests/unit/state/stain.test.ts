/**
 * STAIN subsystem tests (slice 1). Pins:
 *   - bit accessors (get/set/has/clear/clearAll)
 *   - V-insertion swap (virgin blood, condom-gate, mutual OR)
 *   - A-insertion swap (condom-gate, mutual OR, no blood)
 *   - display (gender-gated parts, 巧克力奶汁 combo)
 *   - clear wiring (bath clears all, water-drawing clears 口/手)
 */
import { describe, it, expect } from "vitest";
import {
  STAIN_PART,
  STAIN_BIT,
  getStain,
  hasStainBit,
  setStainBit,
  clearStain,
  clearAllStain,
  stainSwapInsertV,
  stainSwapInsertA,
  stainInfo,
} from "../../../runtime/state/stain.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { CharaSlot } from "../../../runtime/state/game-state.js";
import { TALENT_ID } from "../../../runtime/state/settlement.js";

function slot(charaNum: number, mutate?: (s: CharaSlot) => void): CharaSlot {
  const s: CharaSlot = {
    charaNum,
    callName: `#${charaNum}`,
    location: "神社:居間",
    homeLocation: "神社:居間",
    state: emptyCharaSlotState(),
  };
  mutate?.(s);
  return s;
}

const EQUIP_CONDOM = 35;

describe("STAIN — bit accessors", () => {
  it("getStain returns 0 for a clean part", () => {
    expect(getStain(slot(1), STAIN_PART.口)).toBe(0);
  });
  it("setStainBit ORs a bit onto a part", () => {
    const s = slot(1);
    setStainBit(s, STAIN_PART.口, STAIN_BIT.精液);
    expect(getStain(s, STAIN_PART.口)).toBe(4);
    setStainBit(s, STAIN_PART.口, STAIN_BIT.愛液);
    expect(getStain(s, STAIN_PART.口)).toBe(5); // 4 | 1
  });
  it("hasStainBit checks a specific bit", () => {
    const s = slot(1);
    setStainBit(s, STAIN_PART.手, STAIN_BIT.陰茎);
    expect(hasStainBit(s, STAIN_PART.手, STAIN_BIT.陰茎)).toBe(true);
    expect(hasStainBit(s, STAIN_PART.手, STAIN_BIT.精液)).toBe(false);
  });
  it("clearStain zeroes one part", () => {
    const s = slot(1);
    setStainBit(s, STAIN_PART.Ｖ, STAIN_BIT.愛液);
    clearStain(s, STAIN_PART.Ｖ);
    expect(getStain(s, STAIN_PART.Ｖ)).toBe(0);
  });
  it("clearAllStain zeroes every part", () => {
    const s = slot(1);
    setStainBit(s, STAIN_PART.口, STAIN_BIT.精液);
    setStainBit(s, STAIN_PART.手, STAIN_BIT.陰茎);
    setStainBit(s, STAIN_PART.Ｐ, STAIN_BIT.愛液);
    clearAllStain(s);
    for (let p = 0; p < 8; p++) expect(getStain(s, p)).toBe(0);
  });
});

describe("STAIN — V-insertion swap (@STAIN_膣内Ｐ挿入)", () => {
  it("adds 破瓜之血 to 膣内 if target is virgin (処女=1)", () => {
    const target = slot(1, (s) => { s.state.TALENT[TALENT_ID.処女] = 1; });
    const master = slot(0);
    master.state.TEQUIP[EQUIP_CONDOM] = 1; // condom → no swap, but blood still added
    stainSwapInsertV(target, master);
    expect(hasStainBit(target, STAIN_PART.膣内, STAIN_BIT.破瓜之血)).toBe(true);
  });
  it("adds 破瓜之血 for 処女=2 (half-broken) too", () => {
    const target = slot(1, (s) => { s.state.TALENT[TALENT_ID.処女] = 2; });
    const master = slot(0);
    master.state.TEQUIP[EQUIP_CONDOM] = 1;
    stainSwapInsertV(target, master);
    expect(hasStainBit(target, STAIN_PART.膣内, STAIN_BIT.破瓜之血)).toBe(true);
  });
  it("does NOT swap soil when master wears a condom", () => {
    const target = slot(1);
    const master = slot(0);
    setStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.陰茎);
    master.state.TEQUIP[EQUIP_CONDOM] = 1;
    stainSwapInsertV(target, master);
    // Target's V/膣内 stay clean (no transfer).
    expect(getStain(target, STAIN_PART.Ｖ)).toBe(0);
    expect(getStain(target, STAIN_PART.膣内)).toBe(0);
  });
  it("swaps soil mutually (master-Ｐ ⇔ target-Ｖ/膣内) without condom", () => {
    const target = slot(1);
    const master = slot(0);
    setStainBit(target, STAIN_PART.Ｖ, STAIN_BIT.愛液);
    setStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.陰茎);
    // No condom (EQUIP[35] unset = 0).
    stainSwapInsertV(target, master);
    // master-Ｐ gets target's 愛液 (| Ｖ | 膣内).
    expect(hasStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.愛液)).toBe(true);
    expect(hasStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.陰茎)).toBe(true);
    // target-Ｖ gets master-Ｐ soil (陰茎).
    expect(hasStainBit(target, STAIN_PART.Ｖ, STAIN_BIT.陰茎)).toBe(true);
    expect(hasStainBit(target, STAIN_PART.膣内, STAIN_BIT.陰茎)).toBe(true);
  });
});

describe("STAIN — A-insertion swap (@STAIN_肛門Ｐ挿入)", () => {
  it("does NOT swap when master wears a condom", () => {
    const target = slot(1);
    const master = slot(0);
    setStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.陰茎);
    master.state.TEQUIP[EQUIP_CONDOM] = 1;
    stainSwapInsertA(target, master);
    expect(getStain(target, STAIN_PART.Ａ)).toBe(0);
    expect(getStain(target, STAIN_PART.腸内)).toBe(0);
  });
  it("swaps soil mutually (master-Ｐ ⇔ target-Ａ/腸内) without condom", () => {
    const target = slot(1);
    const master = slot(0);
    setStainBit(target, STAIN_PART.Ａ, STAIN_BIT.肛門);
    setStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.陰茎);
    stainSwapInsertA(target, master);
    expect(hasStainBit(master, STAIN_PART.Ｐ, STAIN_BIT.肛門)).toBe(true);
    expect(hasStainBit(target, STAIN_PART.Ａ, STAIN_BIT.陰茎)).toBe(true);
    expect(hasStainBit(target, STAIN_PART.腸内, STAIN_BIT.陰茎)).toBe(true);
  });
  it("no virgin-blood arm for A insertion", () => {
    const target = slot(1, (s) => { s.state.TALENT[TALENT_ID.処女] = 1; });
    const master = slot(0);
    stainSwapInsertA(target, master);
    expect(hasStainBit(target, STAIN_PART.腸内, STAIN_BIT.破瓜之血)).toBe(false);
  });
});

describe("STAIN — display (stainInfo)", () => {
  it("returns empty for a clean chara", () => {
    expect(stainInfo(slot(1))).toBe("");
  });
  it("lists present soil tags per part", () => {
    const s = slot(1, (c) => {
      c.state.TALENT[TALENT_ID.性別] = 1; // female (has vagina, no penis)
      setStainBit(c, STAIN_PART.口, STAIN_BIT.精液);
      setStainBit(c, STAIN_PART.Ｖ, STAIN_BIT.愛液);
    });
    const info = stainInfo(s);
    expect(info).toContain("口：<精液>");
    expect(info).toContain("Ｖ：<爱液>");
  });
  it("gates Ｐ behind has-penis (bit1 of 性別)", () => {
    const s = slot(1, (c) => {
      c.state.TALENT[TALENT_ID.性別] = 1; // female → no Ｐ shown
      setStainBit(c, STAIN_PART.Ｐ, STAIN_BIT.陰茎);
    });
    expect(stainInfo(s)).not.toContain("Ｐ");
  });
  it("gates Ｖ/Ｂ behind has-vagina (bit0 of 性別)", () => {
    const s = slot(1, (c) => {
      c.state.TALENT[TALENT_ID.性別] = 2; // male → no Ｖ/Ｂ shown
      setStainBit(c, STAIN_PART.Ｖ, STAIN_BIT.愛液);
      setStainBit(c, STAIN_PART.Ｂ, STAIN_BIT.母乳);
    });
    expect(stainInfo(s)).not.toContain("Ｖ");
    expect(stainInfo(s)).not.toContain("Ｂ");
  });
  it("combines 巧克力 + 母乳 into 巧克力奶汁", () => {
    const s = slot(1, (c) => {
      c.state.TALENT[TALENT_ID.性別] = 1;
      setStainBit(c, STAIN_PART.Ｂ, STAIN_BIT.母乳);
      setStainBit(c, STAIN_PART.Ｂ, STAIN_BIT.巧克力);
    });
    expect(stainInfo(s)).toContain("巧克力奶汁");
    expect(stainInfo(s)).not.toContain("<母乳>");
    expect(stainInfo(s)).not.toContain("<巧克力>");
  });
});

describe("STAIN — clear wiring", () => {
  it("water-drawing (419) clears 口/手 STAIN on master", async () => {
    const { waterDrawingHandlerEntry } = await import("../../../runtime/command/handlers/water-drawing.js");
    const { buildEmptyGameState } = await import("../_helpers/build-game-state.js");
    const s = buildEmptyGameState();
    s.master.location = "神社:手水舎";
    setStainBit(s.master, STAIN_PART.口, STAIN_BIT.精液);
    setStainBit(s.master, STAIN_PART.手, STAIN_BIT.陰茎);
    setStainBit(s.master, STAIN_PART.Ｐ, STAIN_BIT.愛液); // should stay
    const r = waterDrawingHandlerEntry.handler({ state: s, actor: 0, target: 0, commandNo: 419, rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! }, now: () => 0 });
    expect(getStain(r.state.master, STAIN_PART.口)).toBe(0);
    expect(getStain(r.state.master, STAIN_PART.手)).toBe(0);
    expect(getStain(r.state.master, STAIN_PART.Ｐ)).not.toBe(0); // untouched
  });
});
