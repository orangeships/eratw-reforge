/**
 * CLOTHES Phase 1 (P1-a) — write-side engine tests.
 *
 * Pins the P1 strip / recompute / partial-strip API against the same
 * hand-computed numbers Phase 0 used (S5 read API). The read-side
 * assertions here are the integration check: after `stripBottom(state,
 * 1, 0)` (full undress) `showTop/Bottom/UpperUnderwear/LowerUnderwear`
 * must reflect the new state automatically (Phase 0 already wired the
 * `EQUIP=0 → read-layer fallback` contract; P1 just exercises it).
 *
 * Coverage:
 *   - datuiOptimizeBottom (3 cases)
 *   - recomputeExposure (22-slot derivation + half-undress override)
 *   - stripBottom (3 modes × 5 representative charas)
 *   - stripTop (2 modes × master/target side)
 *   - stripShoes (boot / boot+sock)
 *   - stripPartialTop (gate + write)
 *   - pantyGet (EQUIP clear + CFLAG marker)
 *   - isNaked / isTopless / isBottomless predicates
 *   - Integration: stripBottom → showTop/Bottom shifts correctly
 */
import { describe, it, expect } from "vitest";
import {
  cloneGameState,
  emptyCharaSlotState,
} from "../../../runtime/state/game-state.js";
import {
  CFLAG_ID,
  EQUIP_SLOT,
  TEQUIP_ID,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { charaStatsToSlotState } from "../../../runtime/state/load-chara.js";
import {
  datuiOptimizeBottom,
  recomputeExposure,
  stripBottom,
  stripTop,
  stripShoes,
  stripPartialTop,
  canHalfStrip,
  isHalfDressed,
  isNaked,
  isTopless,
  isBottomless,
  pantyGet,
  setEquip,
  getEquip,
  changeClothes,
  okigaeRestore,
  equipUnderwear,
  saveCoordinate,
  loadCoordinate,
  clearCoordinate,
  type CharaSlot,
  type BottomStripMode,
} from "../../../runtime/state/clothing-write.js";
import { getPantsTemp } from "../../../runtime/state/panty-collection.js";
import {
  showTop,
  showBottom,
  showUpperUnderwear,
  showLowerUnderwear,
} from "../../../runtime/state/clothing.js";

// TEQUIP bit constants (mirror clothing-write.ts)
const T0_SKIRT = 0b0001;
const T0_ZURASHI_OK = 0b0010;
const T0_ZURASHI_NG = 0b0100;
const T0_PANTS_NG = 0b1000;
const T0_TSUKKOMI_NG = 0b10000;
const T1_HADAKAKE_OK = 0b0001;
const T1_HADAKAKE_NG = 0b0010;
const T1_TSUKKOMI_NG = 0b0100;

/** Minimal stats for `charaStatsToSlotState`. */
function statsFor(charaNum: number) {
  return {
    id: charaNum,
    name: `chara${charaNum}`,
    callName: `chara${charaNum}`,
    BASE: {},
    ABL: {},
    TALENT: {},
    CFLAG: {},
    EXP: {},
  };
}

/** Build a fully-seeded chara slot (state-bound EQUIP from Phase 0 S5). */
function seededChara(charaNum: number, location = "神社:居間"): CharaSlot {
  return {
    charaNum,
    location,
    state: charaStatsToSlotState(statsFor(charaNum)),
  };
}

/** Insert a chara into a game state at `key=charaNum`. */
function withChara(state: ReturnType<typeof buildEmptyGameState>, chara: CharaSlot): typeof state {
  const next = cloneGameState(state);
  next.charas[chara.charaNum] = chara;
  return next;
}

// ---------------------------------------------------------------------------
// datuiOptimizeBottom
// ---------------------------------------------------------------------------

describe("clothing write: datuiOptimizeBottom", () => {
  it("mode 0 always stays 0", () => {
    const c = seededChara(1);
    expect(datuiOptimizeBottom(c, 0)).toBe(0);
  });

  it("mode 1 (内衣脱) + TEQUIP:0 & 8 (裤子) → upgrade to 0", () => {
    // 靈夢 wears 裙子, no 裤子 — set TEQUIP:0 manually with 裤子 bit
    const c = seededChara(1);
    c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = T0_ZURASHI_OK | T0_PANTS_NG;
    expect(datuiOptimizeBottom(c, 1)).toBe(0);
  });

  it("mode 1 + no underwear (TEQUIP:0 & 6 == 0) → upgrade to 0", () => {
    const c = seededChara(1);
    // Set only skirt + outer (no underwear bits)
    c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = T0_SKIRT;
    expect(datuiOptimizeBottom(c, 1)).toBe(0);
  });

  it("mode 1 with proper underwear → stays 1", () => {
    const c = seededChara(1);
    // Default TEQUIP:0 after seed for 灵梦 = skirt + pants? No, 灵梦 no pants.
    // Seeded TEQUIP:0 = 0b0001 (skirt) only → that's "no underwear" case
    // → use a chara with both underwear + skirt: chara 2 留琴 has 围裙洋装 (連衣裙)
    // Let's manually set: skirt + underwear (no pants)
    c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = T0_SKIRT | T0_ZURASHI_OK;
    expect(datuiOptimizeBottom(c, 1)).toBe(1);
  });

  it("mode 2 (外套脱) + no outer (TEQUIP:0 & 9 == 0) → upgrade to 0", () => {
    const c = seededChara(1);
    c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = T0_ZURASHI_OK; // only underwear, no outer
    expect(datuiOptimizeBottom(c, 2)).toBe(0);
  });

  it("mode 2 with skirt + underwear → stays 2", () => {
    const c = seededChara(1);
    c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = T0_SKIRT | T0_ZURASHI_OK;
    expect(datuiOptimizeBottom(c, 2)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// recomputeExposure — derive TEQUIP:0/1 from EQUIP
// ---------------------------------------------------------------------------

describe("clothing write: recomputeExposure", () => {
  it("empty EQUIP → TEQUIP:0/1 = 0", () => {
    const c = seededChara(1);
    for (const s of [
      EQUIP_SLOT.下半身内衣１, EQUIP_SLOT.下半身内衣２,
      EQUIP_SLOT.裤子, EQUIP_SLOT.下身衣服, EQUIP_SLOT.裙子,
      EQUIP_SLOT.上半身内衣１, EQUIP_SLOT.上半身内衣２,
      EQUIP_SLOT.上身衣服１, EQUIP_SLOT.上身衣服２,
      EQUIP_SLOT.ボディースーツ, EQUIP_SLOT.連衣裙, EQUIP_SLOT.和服,
      EQUIP_SLOT.レオタード,
    ]) c.state.EQUIP[s] = 0;
    recomputeExposure(c);
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0);
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBe(0);
  });

  it("灵梦's seeded state → TEQUIP:0 = skirt bit + TEQUIP:1 = bit1+2 (上身衣服1)", () => {
    const c = seededChara(1);
    recomputeExposure(c);
    // 灵梦 wears: 裙子 (行灯袴) + 上身衣服1 (博麗的巫女服).
    // NOTE: 灵梦's 蝴蝶结胸罩 is 固有 (name-on-chara, lives in outfit.upperUnderwear
    // — Phase 0 S5 decision; EQUIP[上半身内衣２] stays 0). So TEQUIP:1 has no
    // bit0 (はだけ可). Only 上身衣服1 contributes bits 1+2.
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(T0_SKIRT); // 0b0001
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBe(
      T1_HADAKAKE_NG | T1_TSUKKOMI_NG,
    ); // 0b0110
  });

  it("半脱 override (TEQUIP:3=1) clears TEQUIP:1 bit 1", () => {
    const c = seededChara(1);
    recomputeExposure(c);
    // Pre-half: bit 1 (はだけ不可) set by 上身衣服1
    const pre = c.state.TEQUIP[TEQUIP_ID.上半身着衣状況] ?? 0;
    expect(pre & T1_HADAKAKE_NG).toBeTruthy();
    c.state.TEQUIP[TEQUIP_ID.上半身裸露状態] = 1;
    recomputeExposure(c);
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & T1_HADAKAKE_NG).toBe(0);
    // Other bits preserved (bit 2 突っ込み不可 from 上身衣服1 stays)
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & T1_TSUKKOMI_NG).toBeTruthy();
  });

  it("BodySuit (id=1 hypothetical) → TEQUIP:0 bit 4 突っ込み不可", () => {
    const c = seededChara(1);
    c.state.EQUIP[EQUIP_SLOT.ボディースーツ] = 1;
    recomputeExposure(c);
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & T0_TSUKKOMI_NG).toBeTruthy();
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & T0_ZURASHI_NG).toBeTruthy();
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & T0_PANTS_NG).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// stripBottom — 3 modes × representative charas
// ---------------------------------------------------------------------------

describe("clothing write: stripBottom", () => {
  it("mode 0 (全脱) → all 9 bottom slots cleared, TEQUIP:0 = 0", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripBottom(state, 1, 0 as BottomStripMode);
    const c = next.charas[1]!;
    for (const s of [
      EQUIP_SLOT.下半身内衣１, EQUIP_SLOT.下半身内衣２,
      EQUIP_SLOT.裤子, EQUIP_SLOT.下身衣服, EQUIP_SLOT.裙子,
      EQUIP_SLOT.ボディースーツ, EQUIP_SLOT.連衣裙, EQUIP_SLOT.和服,
      EQUIP_SLOT.レオタード,
    ]) {
      expect(c.state.EQUIP[s] ?? 0).toBe(0);
    }
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0);
  });

  it("mode 1 (内衣脱) keeps skirt + one-piece, clears underwear", () => {
    // Build a synthetic chara that has both 裙子 + 下半内衣 so optimize doesn't
    // collapse to 全脱 (灵梦 has no 下半内衣 in EQUIP — Phase 0 S5 decision;
    // her 蝴蝶结胸罩 is 固有 in outfit, not in EQUIP).
    const c: CharaSlot = {
      charaNum: 1,
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    setEquip(c, "裙子", 1);   // 行灯袴
    setEquip(c, "下半身内衣１", 1); // any id (catalog-unused for this test)
    recomputeExposure(c);
    const state = withChara(buildEmptyGameState(), c);
    const next = stripBottom(state, 1, 1 as BottomStripMode);
    const out = next.charas[1]!;
    expect(out.state.EQUIP[EQUIP_SLOT.下半身内衣１]).toBe(0);
    expect(out.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(0);
    // 裙子 should be preserved
    expect(out.state.EQUIP[EQUIP_SLOT.裙子]).not.toBe(0);
    // TEQUIP:0 should retain skirt bit (bit 0)
    expect(out.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & T0_SKIRT).toBeTruthy();
  });

  it("mode 2 (外套脱) keeps underwear, clears skirt/pants/etc", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripBottom(state, 1, 2 as BottomStripMode);
    const c = next.charas[1]!;
    expect(c.state.EQUIP[EQUIP_SLOT.裙子]).toBe(0);
    expect(c.state.EQUIP[EQUIP_SLOT.裤子]).toBe(0);
    // 靈夢 no underwear → after strip underwear still 0
    // TEQUIP:0 should NOT have skirt bit
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & T0_SKIRT).toBe(0);
  });

  it("auto-collapses mode 1 → 0 when chara has no underwear", () => {
    // Strip 灵梦's skirt first, then strip mode=1 → optimize kicks in (no underwear)
    let state = withChara(buildEmptyGameState(), seededChara(1));
    state = stripBottom(state, 1, 2 as BottomStripMode); // strip outer first
    // Now TEQUIP:0 = 0; optimize mode=1 → 0
    const next = stripBottom(state, 1, 1 as BottomStripMode);
    // All bottom slots zeroed
    const c = next.charas[1]!;
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0);
  });

  it("returns input state unchanged if charaNum not present", () => {
    const state = buildEmptyGameState();
    const next = stripBottom(state, 999, 0 as BottomStripMode);
    expect(next).toBe(state);
  });

  it("魅魔 (4): mode 0 clears all — she has 长裙 + 女式衬衫 + 披肩 + 上身衣服2", () => {
    const state = withChara(buildEmptyGameState(), seededChara(4));
    const next = stripBottom(state, 4, 0 as BottomStripMode);
    expect(next.charas[4]!.state.EQUIP[EQUIP_SLOT.裙子]).toBe(0);
    expect(next.charas[4]!.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0);
  });

  it("留琴 (2): 連衣裙 counts as outer — mode 2 clears it", () => {
    const state = withChara(buildEmptyGameState(), seededChara(2));
    // Verify pre-state
    expect(state.charas[2]!.state.EQUIP[EQUIP_SLOT.連衣裙]).not.toBe(0);
    const next = stripBottom(state, 2, 2 as BottomStripMode);
    expect(next.charas[2]!.state.EQUIP[EQUIP_SLOT.連衣裙]).toBe(0);
    expect(next.charas[2]!.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & T0_SKIRT).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// stripTop
// ---------------------------------------------------------------------------

describe("clothing write: stripTop", () => {
  it("mode 0 (全脱) clears all 8 top slots, TEQUIP:1 = 0", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripTop(state, 1, 0);
    const c = next.charas[1]!;
    for (const s of [
      EQUIP_SLOT.上半身内衣１, EQUIP_SLOT.上半身内衣２,
      EQUIP_SLOT.上身衣服１, EQUIP_SLOT.上身衣服２,
      EQUIP_SLOT.ボディースーツ, EQUIP_SLOT.連衣裙, EQUIP_SLOT.和服,
      EQUIP_SLOT.レオタード,
    ]) {
      expect(c.state.EQUIP[s] ?? 0).toBe(0);
    }
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBe(0);
  });

  it("mode 1 (はだけ) clears はだけ不可 (上身衣服1), keeps はだけ可 (上身衣服2 if present)", () => {
    // 灵梦 wears 上身衣服1 (はだけ不可) but no 上身衣服2
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripTop(state, 1, 1);
    const c = next.charas[1]!;
    expect(c.state.EQUIP[EQUIP_SLOT.上半身内衣１]).toBe(0);
    expect(c.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(0);
    // No upper-2 on 灵梦, but no expectation on it (was 0 already)
  });

  it("targetSide='target' sets TEQUIP:5 (上衣脱衣完毕)", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripTop(state, 1, 0, "target");
    expect(next.charas[1]!.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
  });

  it("targetSide='master' does NOT set TEQUIP:5", () => {
    const state = withChara(buildEmptyGameState(), seededChara(0));
    state.master.location = "神社:居間";
    state.master.state.EQUIP[EQUIP_SLOT.上身衣服１] = 1;
    const next = stripTop(state, 0, 0, "master");
    expect(next.master.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕] ?? 0).toBe(0);
  });

  it("returns input state unchanged if charaNum not present", () => {
    const state = buildEmptyGameState();
    const next = stripTop(state, 999, 0);
    expect(next).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// stripShoes
// ---------------------------------------------------------------------------

describe("clothing write: stripShoes", () => {
  it("withSocks=false clears 靴 only", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1)); // 灵梦: 雪駄 + 足袋
    const next = stripShoes(state, 1, false);
    const c = next.charas[1]!;
    expect(c.state.EQUIP[EQUIP_SLOT.靴]).toBe(0);
    expect(c.state.EQUIP[EQUIP_SLOT.襪子]).not.toBe(0);
  });

  it("withSocks=true clears both 靴 and 襪子", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripShoes(state, 1, true);
    const c = next.charas[1]!;
    expect(c.state.EQUIP[EQUIP_SLOT.靴]).toBe(0);
    expect(c.state.EQUIP[EQUIP_SLOT.襪子]).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// canHalfStrip / stripPartialTop / isHalfDressed
// ---------------------------------------------------------------------------

describe("clothing write: half-strip (半脱)", () => {
  it("canHalfStrip: 灵梦 wears 上身衣服1 (はだけ不可) → false", () => {
    const c = seededChara(1);
    expect(canHalfStrip(c)).toBe(false);
  });

  it("canHalfStrip: chara with upper-2 only → true (after upper-1 cleared)", () => {
    // 諏訪子 (33) wears 上身衣服2 (女式衬衫) over 上身衣服1 (无袖上衣)
    // Set up a synthetic chara: upper-2 only, no upper-1
    const c: CharaSlot = {
      charaNum: 33,
      location: "神社:本堂",
      state: emptyCharaSlotState(),
    };
    setEquip(c, "上身衣服２", 1);
    expect(canHalfStrip(c)).toBe(true);
  });

  it("canHalfStrip: 全裸 chara → false (no upper at all)", () => {
    const c: CharaSlot = {
      charaNum: 1,
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    expect(canHalfStrip(c)).toBe(false);
  });

  it("canHalfStrip: 上衣脱衣完毕=1 → false", () => {
    const c: CharaSlot = {
      charaNum: 33,
      location: "神社:本堂",
      state: emptyCharaSlotState(),
    };
    setEquip(c, "上身衣服２", 1);
    c.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕] = 1;
    expect(canHalfStrip(c)).toBe(false);
  });

  it("stripPartialTop: clears 上半身内衣１ + sets TEQUIP:3 + drops 裤子 if worn", () => {
    const c: CharaSlot = {
      charaNum: 33,
      location: "神社:本堂",
      state: emptyCharaSlotState(),
    };
    setEquip(c, "上身衣服２", 1);
    setEquip(c, "上半身内衣１", 1);
    setEquip(c, "裤子", 1);
    const state = withChara(buildEmptyGameState(), c);
    const next = stripPartialTop(state, 33);
    const out = next.charas[33]!;
    expect(out.state.EQUIP[EQUIP_SLOT.上半身内衣１]).toBe(0);
    expect(out.state.EQUIP[EQUIP_SLOT.裤子]).toBe(0);
    expect(out.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(1);
    // Upper-2 kept
    expect(out.state.EQUIP[EQUIP_SLOT.上身衣服２]).not.toBe(0);
  });

  it("stripPartialTop: no-ops if CAN_半脱 fails (returns input state)", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripPartialTop(state, 1); // 灵梦 fails CAN_半脱
    expect(next).toBe(state);
  });

  it("isHalfDressed (strict) reflects TEQUIP:3", () => {
    const c: CharaSlot = {
      charaNum: 33,
      location: "神社:本堂",
      state: emptyCharaSlotState(),
    };
    expect(isHalfDressed(c, true)).toBe(false);
    c.state.TEQUIP[TEQUIP_ID.上半身裸露状態] = 1;
    expect(isHalfDressed(c, true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// pantyGet
// ---------------------------------------------------------------------------

describe("clothing write: pantyGet", () => {
  it("clears EQUIP[下半身内衣２] + sets CFLAG[291] + recomputes TEQUIP:0", () => {
    // 灵梦 has unique lower underwear (前缎带胖次) — EQUIP[下半身内衣２] is 0 in S5 state-bound
    // (Phase 0 decision: 固有 underwear is name-on-chara, EQUIP stays 0).
    // So pantyGet mainly: sets the canonical no-panties marker CFLAG[291] = 1.
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = pantyGet(state, 1, "drop");
    const c = next.charas[1]!;
    expect(c.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(1);
    expect(c.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(0);
  });

  it("works on chara with a cataloged lower underwear (e.g. if any)", () => {
    // Add a hypothetical catalog piece in 下半身内衣２
    const state = withChara(buildEmptyGameState(), seededChara(1));
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;
    const next = pantyGet(state, 1, "collect");
    expect(next.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(0);
    // Legacy "collect" mode keeps the upstream gifted marker semantics.
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(2);
  });

  it("collects authored underwear even when its piece id is zero", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = pantyGet(state, 1, "collect");
    expect(getPantsTemp(next, 1, 0)).toBe(1);
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Predicates: isNaked / isTopless / isBottomless
// ---------------------------------------------------------------------------

describe("clothing write: predicates", () => {
  it("isNaked: 灵梦 default (with clothes) → false", () => {
    expect(isNaked(seededChara(1))).toBe(false);
  });

  it("isTopless after stripTop mode 0", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripTop(state, 1, 0);
    expect(isTopless(next.charas[1]!)).toBe(true);
  });

  it("isBottomless after stripBottom mode 0", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripBottom(state, 1, 0 as BottomStripMode);
    expect(isBottomless(next.charas[1]!)).toBe(true);
  });

  it("isNaked true after both top + bottom full strip", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    state = stripBottom(state, 1, 0 as BottomStripMode);
    state = stripTop(state, 1, 0);
    expect(isNaked(state.charas[1]!)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// setEquip / getEquip accessor pair
// ---------------------------------------------------------------------------

describe("clothing write: setEquip/getEquip accessors", () => {
  it("setEquip writes EQUIP[slotId], getEquip reads it back", () => {
    const c = seededChara(1);
    // Seeded 霊夢 wears 博麗的巫女服 — get its current id dynamically.
    const preUpper = getEquip(c, "上身衣服１");
    expect(preUpper).toBeGreaterThan(0);
    setEquip(c, "上身衣服１", 0);
    expect(getEquip(c, "上身衣服１")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Integration: strip → read API reflects new state automatically
// ---------------------------------------------------------------------------

describe("clothing write: integration with read API", () => {
  it("stripBottom mode 0 removes 固有 lower underwear from the read API", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    // Pre-strip: 巫女服 + 行灯袴 + 固有 前缎带胖次 + 固有 蝴蝶结胸罩
    expect(showTop(state.charas[1]!)).toBe("博麗的巫女服");
    expect(showBottom(state.charas[1]!)).toBe("行灯袴");
    expect(showLowerUnderwear(state.charas[1]!)).toBe("前缎带胖次");

    const next = stripBottom(state, 1, 0 as BottomStripMode);
    // Top remains dressed; DATUI clears the lower slots and the canonical
    // no-panties marker suppresses the authored underwear fallback.
    expect(showTop(next.charas[1]!)).toBe("博麗的巫女服");
    expect(showBottom(next.charas[1]!)).toBe("");
    expect(showLowerUnderwear(next.charas[1]!)).toBe("");
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(1);
  });

  it("stripTop mode 0 removes 固有 upper underwear from the read API", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripTop(state, 1, 0);
    expect(showTop(next.charas[1]!)).toBe("");
    expect(showUpperUnderwear(next.charas[1]!)).toBe("");
    expect(next.charas[1]!.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
    expect(next.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(0);
  });

  it("stripTop mode 1 keeps 固有 upper underwear visible", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const next = stripTop(state, 1, 1);
    expect(next.charas[1]!.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
    expect(next.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(1);
    expect(showUpperUnderwear(next.charas[1]!)).toBe("蝴蝶结胸罩");
  });

  it("full undress (top+bottom mode 0) hides both 固有 underwear fallbacks", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    state = stripBottom(state, 1, 0 as BottomStripMode);
    state = stripTop(state, 1, 0);
    const c = state.charas[1]!;
    // TEQUIP bits all 0 (no EQUIP → no exposure bits)
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0);
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBe(0);
    expect(showLowerUnderwear(c)).toBe("");
    expect(showUpperUnderwear(c)).toBe("");
    expect(c.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(1);
    expect(c.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// P2: changeClothes / okigaeRestore / equipUnderwear
// ---------------------------------------------------------------------------

describe("P2-a changeClothes", () => {
  it("changes one slot to 0 and recomputes TEQUIP", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    const preUpper = getEquip(state.charas[1]!, "上身衣服１");
    expect(preUpper).toBeGreaterThan(0);
    state = changeClothes(state, 1, "上身衣服１", 0);
    const c = state.charas[1]!;
    expect(getEquip(c, "上身衣服１")).toBe(0);
    expect(c.state.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBeDefined();
  });

  it("does not mutate input state", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const preUpper = getEquip(state.charas[1]!, "上身衣服１");
    changeClothes(state, 1, "上身衣服１", 0);
    expect(getEquip(state.charas[1]!, "上身衣服１")).toBe(preUpper);
  });

  it("no-ops for missing chara", () => {
    const state = buildEmptyGameState();
    const result = changeClothes(state, 99, "裙子", 1);
    expect(result).toBe(state);
  });
});

describe("P2-b okigaeRestore", () => {
  it("restores default outfit after stripping", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    state = stripBottom(state, 1, 0);
    state = stripTop(state, 1, 0);
    expect(getEquip(state.charas[1]!, "上身衣服１")).toBe(0);
    state = okigaeRestore(state, 1);
    const c = state.charas[1]!;
    expect(getEquip(c, "上身衣服１")).toBeGreaterThan(0);
    expect(getEquip(c, "裙子")).toBeGreaterThan(0);
    expect(showLowerUnderwear(c)).toBe("前缎带胖次");
    expect(showUpperUnderwear(c)).toBe("蝴蝶结胸罩");
    expect(c.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(0);
    expect(c.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(0);
  });

  it("no-ops for unbundled chara", () => {
    const state = buildEmptyGameState();
    const result = okigaeRestore(state, 999);
    expect(result).toBe(state);
  });

  it("does not mutate input", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    state = stripBottom(state, 1, 0);
    const preUpper = getEquip(state.charas[1]!, "上身衣服１");
    okigaeRestore(state, 1);
    expect(getEquip(state.charas[1]!, "上身衣服１")).toBe(preUpper);
  });
});

describe("P2-c equipUnderwear", () => {
  it("strips outerwear (裙子/上身衣服), leaves underwear slots untouched", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    // Verify outerwear exists pre-strip
    expect(getEquip(state.charas[1]!, "裙子")).toBeGreaterThan(0);
    state = equipUnderwear(state, 1);
    const c = state.charas[1]!;
    // Outerwear zeroed
    expect(getEquip(c, "上身衣服１")).toBe(0);
    expect(getEquip(c, "裙子")).toBe(0);
    // Underwear slots NOT zeroed by equipUnderwear (not in OUTERWEAR_SLOTS)
  });

  it("no-ops for missing chara", () => {
    const state = buildEmptyGameState();
    const result = equipUnderwear(state, 99);
    expect(result).toBe(state);
  });

  it("does not mutate input", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const preSkirt = getEquip(state.charas[1]!, "裙子");
    equipUnderwear(state, 1);
    expect(getEquip(state.charas[1]!, "裙子")).toBe(preSkirt);
  });

  it("restores unique underwear after a full strip", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    state = stripBottom(state, 1, 0);
    state = stripTop(state, 1, 0);
    expect(showLowerUnderwear(state.charas[1]!)).toBe("");
    expect(showUpperUnderwear(state.charas[1]!)).toBe("");

    state = equipUnderwear(state, 1);
    const c = state.charas[1]!;
    expect(showLowerUnderwear(c)).toBe("前缎带胖次");
    expect(showUpperUnderwear(c)).toBe("蝴蝶结胸罩");
    expect(c.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(0);
    expect(c.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(0);
    expect(c.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// P2-d: Coordinate outfit presets
// ---------------------------------------------------------------------------

describe("P2-d coordinate save/load/clear", () => {
  it("saveCoordinate stores current EQUIP, loadCoordinate restores it", () => {
    let state = withChara(buildEmptyGameState(), seededChara(1));
    const preUpper = getEquip(state.charas[1]!, "上身衣服１");
    const preSkirt = getEquip(state.charas[1]!, "裙子");
    expect(preUpper).toBeGreaterThan(0);
    expect(preSkirt).toBeGreaterThan(0);

    // Save current outfit
    state = saveCoordinate(state, 1, 1);
    // Strip everything
    state = stripBottom(state, 1, 0);
    state = stripTop(state, 1, 0);
    expect(getEquip(state.charas[1]!, "上身衣服１")).toBe(0);

    // Restore from coordinate
    state = loadCoordinate(state, 1, 1);
    expect(getEquip(state.charas[1]!, "上身衣服１")).toBe(preUpper);
    expect(getEquip(state.charas[1]!, "裙子")).toBe(preSkirt);
  });

  it("loadCoordinate on empty slot no-ops", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const preUpper = getEquip(state.charas[1]!, "上身衣服１");
    const result = loadCoordinate(state, 1, 99);
    expect(getEquip(result.charas[1]!, "上身衣服１")).toBe(preUpper);
  });

  it("clearCoordinate removes a saved slot", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const state2 = saveCoordinate(state, 1, 1);
    // Verify it was saved
    const os = (state2 as any).outfitSets as any;
    expect(os[1][1]).toBeDefined();
    // Clear it
    const state3 = clearCoordinate(state2, 1, 1);
    const os2 = (state3 as any).outfitSets as any;
    expect(os2[1][1]).toBeUndefined();
  });

  it("saveCoordinate rejects out-of-range slots", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    expect(saveCoordinate(state, 1, 0)).toBe(state);
    expect(saveCoordinate(state, 1, 100)).toBe(state);
  });

  it("does not mutate input state", () => {
    const state = withChara(buildEmptyGameState(), seededChara(1));
    const preUpper = getEquip(state.charas[1]!, "上身衣服１");
    const out = saveCoordinate(state, 1, 1);
    // Input unchanged
    expect(getEquip(state.charas[1]!, "上身衣服１")).toBe(preUpper);
    // Output is different object
    expect(out).not.toBe(state);
  });
});

describe("clothing write: master DATUI target", () => {
  it("strips master's lower clothing and refreshes exposure", () => {
    const state = buildEmptyGameState();
    state.master.state.EQUIP[EQUIP_SLOT.裙子] = 1;
    recomputeExposure(state.master);

    const next = stripBottom(state, 0, 0);

    expect(state.master.state.EQUIP[EQUIP_SLOT.裙子]).toBe(1);
    expect(next.master.state.EQUIP[EQUIP_SLOT.裙子]).toBe(0);
    expect(next.master.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0);
  });

  it("strips master's upper clothing without setting the target-only marker", () => {
    const state = buildEmptyGameState();
    state.master.state.EQUIP[EQUIP_SLOT.上身衣服１] = 1;
    recomputeExposure(state.master);

    const next = stripTop(state, 0, 0, "master");

    expect(state.master.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(1);
    expect(next.master.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(0);
    expect(next.master.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕] ?? 0).toBe(0);
  });
});
