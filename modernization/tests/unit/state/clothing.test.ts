/**
 * CLOTHES Phase 0 — clothing state model (S0).
 *
 * Pins the TEQUIP namespace + EQUIP_SLOT / TEQUIP_ID enums against
 * `CSV/Equip.csv` / `CSV/Tequip.csv`. The catalog / outfits / read API are
 * pinned in later slices (S1/S2) appended below.
 */
import { describe, it, expect } from "vitest";
import {
  cloneGameState,
  emptyCharaSlotState,
} from "../../../runtime/state/game-state.js";
import { EQUIP_SLOT, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { CHARA_OUTFITS, charaOutfit } from "../../../runtime/state/clothing-outfits.js";
import { CLOTHING_CATALOG, clothingIdByName, clothingName } from "../../../runtime/state/clothing-catalog.js";
import {
  showTop,
  showBottom,
  showUpperUnderwear,
  showLowerUnderwear,
  wornPieceName,
  lowerUnderwearCheck,
  upperUnderwearCheck,
  describeClothing,
} from "../../../runtime/state/clothing.js";
import { charaStatsToSlotState } from "../../../runtime/state/load-chara.js";
import { CONFIGURED_ROSTER_IDS } from "../../../runtime/world/configured-roster.js";
import type { CharaSlot, CharaSlotState } from "../../../runtime/state/game-state.js";

describe("clothing state model (S0)", () => {
  it("emptyCharaSlotState carries an empty TEQUIP namespace", () => {
    const st = emptyCharaSlotState();
    expect(st.TEQUIP).toEqual({});
    // EQUIP already existed (deferred namespace) — Phase 0 activates it.
    expect(st.EQUIP).toEqual({});
  });

  it("EQUIP_SLOT matches Equip.csv (part → slot id)", () => {
    expect(EQUIP_SLOT.帽子).toBe(2);
    expect(EQUIP_SLOT.下半身内衣１).toBe(5);
    expect(EQUIP_SLOT.下半身内衣２).toBe(6);
    expect(EQUIP_SLOT.上半身内衣１).toBe(7);
    expect(EQUIP_SLOT.裙子).toBe(15);
    expect(EQUIP_SLOT.上身衣服２).toBe(16);
    expect(EQUIP_SLOT.上身衣服１).toBe(17);
    expect(EQUIP_SLOT.腕部装束).toBe(22);
  });

  it("TEQUIP_ID: 0 = 下半身着衣状況, 1 = 上半身着衣状況", () => {
    expect(TEQUIP_ID.下半身着衣状況).toBe(0);
    expect(TEQUIP_ID.上半身着衣状況).toBe(1);
  });

  it("TEQUIP survives clone + diffs like the other namespaces", () => {
    const s = buildEmptyGameState();
    s.master.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = 6;
    s.master.state.EQUIP[EQUIP_SLOT.裙子] = 4;
    const c = cloneGameState(s);
    expect(c.master.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(6);
    expect(c.master.state.EQUIP[EQUIP_SLOT.裙子]).toBe(4);
    // structurally independent
    c.master.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = 0;
    expect(s.master.state.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(6);
  });
});

describe("clothing outfits (S1)", () => {
  it("covers every currently loadable roster character", () => {
    const outfitted = new Set(Object.keys(CHARA_OUTFITS).map(Number));
    expect([...CONFIGURED_ROSTER_IDS].filter((id) => !outfitted.has(id))).toEqual([]);
  });

  it("every wear slot is a valid EQUIP_SLOT part", () => {
    const validSlots = new Set(Object.keys(EQUIP_SLOT));
    for (const [num, outfit] of Object.entries(CHARA_OUTFITS)) {
      for (const slot of Object.keys(outfit.wear)) {
        expect(validSlots.has(slot), `chara ${num} slot ${slot}`).toBe(true);
      }
    }
  });

  it("every extracted garment resolves in the clothing catalog", () => {
    // Data-only coverage is not enough: a name that cannot be resolved into
    // EQUIP makes a character appear unclothed after the slot is initialized.
    for (const [num, outfit] of Object.entries(CHARA_OUTFITS)) {
      for (const [slot, name] of Object.entries(outfit.wear)) {
        const part = EQUIP_SLOT[slot as keyof typeof EQUIP_SLOT];
        expect(clothingIdByName(part, name), `chara ${num}: ${slot}=${name}`).toBeDefined();
      }
    }
  });

  it("every character declaring unique underwear keeps its descriptor", () => {
    for (const [num, outfit] of Object.entries(CHARA_OUTFITS)) {
      if (outfit.lowerUnderwear) {
        expect(outfit.underwearAdj, `chara ${num}`).toBeTruthy();
      }
    }
  });

  it("spot-checks: 霊夢 / 露米娅 / 魅魔 / 萃香(no bra) / 阿求(no bra)", () => {
    expect(charaOutfit(1)).toMatchObject({
      wear: { 上身衣服１: "博麗的巫女服", 裙子: "行灯袴", 帽子: "蝴蝶结" },
      lowerUnderwear: "前缎带胖次",
      upperUnderwear: "蝴蝶结胸罩",
    });
    // 萃香(10) / 阿求(80) have 固有上半身内衣 == 0 → no bra.
    expect(charaOutfit(10)!.upperUnderwear).toBeUndefined();
    expect(charaOutfit(10)!.lowerUnderwear).toBe("鬼之胖次");
    expect(charaOutfit(80)!.upperUnderwear).toBeUndefined();
    // 魅魔(4) wears a 披肩 over 女式衬衫.
    expect(charaOutfit(4)!.wear.外搭).toBe("披肩");
    expect(charaOutfit(4)!.wear.上身衣服２).toBe("女式衬衫");
    expect(charaOutfit(12)).toMatchObject({
      wear: { 上身衣服１: "无袖上衣", 上身衣服２: "女式衬衫", 裙子: "裙子" },
      lowerUnderwear: "漆黑胖次",
      upperUnderwear: "漆黑吊带衫",
    });
  });

  it("charaOutfit returns undefined for an unbundled chara", () => {
    expect(charaOutfit(999)).toBeUndefined();
  });
});

describe("clothing read API (S2)", () => {
  /** A CharaSlot for `charaNum` with a fresh state. */
  function slotOf(charaNum: number): CharaSlot {
    return { charaNum, location: "神社:居間", state: emptyCharaSlotState() };
  }

  it("霊夢: 巫女服 outer, 行灯袴 skirt, 固有 panties + bra", () => {
    const r = slotOf(1);
    expect(showTop(r)).toBe("博麗的巫女服"); // 上身衣服１ outermost upper
    expect(showBottom(r)).toBe("行灯袴"); // 裙子
    expect(showLowerUnderwear(r)).toBe("前缎带胖次");
    expect(showLowerUnderwear(r, true)).toBe("正中系着小蝴蝶结的前缎带胖次"); // 描写有
    expect(showUpperUnderwear(r)).toBe("蝴蝶结胸罩");
  });

  it("魅魔: 披肩 is the outermost upper over the 女式衬衫", () => {
    const m = slotOf(4);
    expect(showTop(m)).toBe("披肩"); // 外搭 wins the layering order
    expect(showBottom(m)).toBe("长裙");
  });

  it("露米娅: default shirt, skirt, and unique underwear are visible", () => {
    const r = slotOf(12);
    expect(showTop(r)).toBe("女式衬衫");
    expect(showBottom(r)).toBe("裙子");
    expect(showLowerUnderwear(r, true)).toBe("映着黑暗的漆黑胖次");
    expect(showUpperUnderwear(r)).toBe("漆黑吊带衫");
    expect(describeClothing(r).naked).toBe(false);
  });

  it("留琴: 連衣裙 covers both top and bottom", () => {
    const r = slotOf(2);
    expect(showTop(r)).toBe("围裙洋装"); // 連衣裙 in upper order
    expect(showBottom(r)).toBe("围裙洋装"); // and lower order
    expect(showLowerUnderwear(r)).toBe("纯白胖次");
  });

  it("萃香 / 阿求: no bra → upper underwear check false", () => {
    expect(showUpperUnderwear(slotOf(10))).toBe("");
    expect(upperUnderwearCheck(slotOf(10))).toBe(false);
    expect(showLowerUnderwear(slotOf(10))).toBe("鬼之胖次");
    expect(lowerUnderwearCheck(slotOf(10))).toBe(true);
    expect(showUpperUnderwear(slotOf(80))).toBe("");
  });

  it("諏訪子: 上身衣服２(はだけ可) is the outermost worn upper", () => {
    // Live SHOW_TOP is TEQUIP-independent (QoL _qol) → the outermost worn layer.
    // 諏訪子(33) wears 上身衣服２=女式衬衫 over 上身衣服１=无袖上衣.
    expect(showTop(slotOf(33))).toBe("女式衬衫");
  });

  it("wornPieceName reads a specific slot; unbundled chara → empty", () => {
    expect(wornPieceName(slotOf(1), "帽子")).toBe("蝴蝶结");
    expect(wornPieceName(slotOf(1), "裤子")).toBe(""); // 霊夢 wears a skirt
    expect(showTop(slotOf(999))).toBe(""); // unbundled → nothing
  });
});

describe("describeClothing — SHOW_CLOTHES per-slot listing", () => {
  function slotOf(charaNum: number): CharaSlot {
    return { charaNum, location: "神社:居間", state: emptyCharaSlotState() };
  }
  const lineFor = (d: ReturnType<typeof describeClothing>, label: string) =>
    d.lines.find((l) => l.label === label)?.value;

  it("霊夢: lists worn slots with faithful labels + 固有内裤形容詞", () => {
    const d = describeClothing(slotOf(1));
    expect(d.naked).toBe(false);
    expect(lineFor(d, "头饰")).toBe("蝴蝶结");
    expect(lineFor(d, "饰品")).toBe("袖");
    expect(lineFor(d, "上衣一")).toBe("博麗的巫女服");
    expect(lineFor(d, "裙子")).toBe("行灯袴");
    // 固有 panties carry the 描写有 prefix
    expect(lineFor(d, "内裤二")).toBe("正中系着小蝴蝶结的前缎带胖次");
    expect(lineFor(d, "内衣二")).toBe("蝴蝶结胸罩");
    expect(lineFor(d, "鞋")).toBe("雪駄");
    expect(lineFor(d, "袜子")).toBe("长筒袜"); // Chara_data_1 original default
  });

  it("萃香: no bra → no 内衣二 line, but has 固有 panties", () => {
    const d = describeClothing(slotOf(10));
    expect(lineFor(d, "内衣二")).toBeUndefined();
    expect(lineFor(d, "内裤二")).toBe("非常结实的鬼之胖次");
  });

  it("unbundled chara: naked, aggregate [没穿] lines only (upstream SHOW_CLOTHES)", () => {
    const d = describeClothing(slotOf(999));
    expect(d.naked).toBe(true);
    // Empty-EQUIP charas (master, dynamic residents) now flow through the
    // same path as bundled ones — the three cluster-bare aggregate lines
    // fire exactly as upstream PRINT_STATE_CLOTH prints them.
    expect(d.lines).toEqual([
      { label: "全上半身", value: "没穿" },
      { label: "全下半身", value: "没穿" },
      { label: "足部", value: "裸足" },
    ]);
  });

  it("stripped garments (EQUIP all 0) → aggregate 没穿/裸足 lines; 固有 underwear persists", () => {
    const s = slotOf(1);
    // Strip every generic slot the outfit would seed. In the Phase-0 model the
    // 固有 underwear is name-on-chara (EQUIP=0 special-cased to the outfit), so
    // it is NOT removed by clearing EQUIP — the chara is not "全裸" yet.
    for (let id = 0; id < 23; id++) s.state.EQUIP[id] = 0;
    const d = describeClothing(s);
    expect(d.naked).toBe(false); // 固有 panties + bra remain
    expect(lineFor(d, "内裤二")).toBe("正中系着小蝴蝶结的前缎带胖次");
    expect(lineFor(d, "全上半身")).toBe("没穿");
    expect(lineFor(d, "全下半身")).toBe("没穿");
    expect(lineFor(d, "足部")).toBe("裸足");
  });
});

// ---------------------------------------------------------------------------
// S5 — clothing catalog (subset, scheme A)
// ---------------------------------------------------------------------------

/**
 * Resolve a piece id dynamically from the full catalog. Tests can't
 * hardcode ids anymore — piece numbering matches upstream ERB files.
 */
function resolveId(slot: keyof typeof EQUIP_SLOT, name: string): number {
  const id = clothingIdByName(EQUIP_SLOT[slot], name);
  if (id === undefined) throw new Error(`piece "${name}" not found in slot "${slot}"`);
  return id;
}

describe("clothing catalog (P3 full catalog)", () => {
  it("CLOTHING_CATALOG contains the pieces worn by bundled charas", () => {
    const cats = Object.keys(CLOTHING_CATALOG);
    expect(cats.length).toBeGreaterThanOrEqual(14);
    for (const cat of cats) {
      expect(Object.keys(CLOTHING_CATALOG[cat]!).length).toBeGreaterThan(0);
    }
  });

  it("every category's pieces share the same slot (except catch-all 其他衣装)", () => {
    for (const [cat, byId] of Object.entries(CLOTHING_CATALOG)) {
      const slots = new Set(Object.values(byId).flatMap((p) => p.装備部位));
      if (cat === "其他衣装") {
        // Catch-all category — pieces span multiple slots. That's correct.
        expect(slots.size).toBeGreaterThanOrEqual(1);
      } else {
        expect(slots.size, `category ${cat}`).toBe(1);
      }
    }
  });

  it("clothingIdByName round-trips through clothingName", () => {
    for (const [name, slot] of [
      ["蝴蝶结", "帽子"] as const,
      ["鞋子", "靴"] as const,
      ["女式衬衫", "上身衣服２"] as const,
      ["行灯袴", "裙子"] as const,
      ["围裙洋装", "連衣裙"] as const,
    ]) {
      const part = EQUIP_SLOT[slot];
      const id = clothingIdByName(part, name);
      expect(id, `lookup ${name}`).toBeGreaterThan(0);
      expect(clothingName(part, id!), `name ${name}`).toBe(name);
    }
  });

  it("clothingIdByName returns undefined for unknown pieces", () => {
    expect(clothingIdByName(EQUIP_SLOT.帽子, "飞碟帽")).toBeUndefined();
  });

  it("clothingName(0) returns empty (faithful: EQUIP=0 = nothing)", () => {
    expect(clothingName(EQUIP_SLOT.裙子, 0)).toBe("");
  });
});

// ---------------------------------------------------------------------------
// S5 — state-bound seed (load-chara → state.EQUIP / TEQUIP)
// ---------------------------------------------------------------------------

describe("clothing seed (S5 state binding)", () => {
  /** Minimal `CharaStatsLike` for chara load. */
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

  it("霊夢 seeds EQUIP from the static outfit + lookup piece ids", () => {
    const st = charaStatsToSlotState(statsFor(1)) as CharaSlotState;
    // Use dynamic lookup — piece ids match upstream ERB numbering now.
    const hatId = resolveId("帽子", "蝴蝶结");
    const upper1Id = resolveId("上身衣服１", "博麗的巫女服");
    const skirtId = resolveId("裙子", "行灯袴");
    expect(st.EQUIP[EQUIP_SLOT.帽子]).toBe(hatId);
    expect(st.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(upper1Id);
    expect(st.EQUIP[EQUIP_SLOT.裙子]).toBe(skirtId);
    // TEQUIP:1 has bit 2 (はだけ不可) because 上身衣服１ is worn.
    expect(st.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBe(0b0010);
    // TEQUIP:0 has bit 1 (裙子) because she wears a 裙子.
    expect(st.TEQUIP[TEQUIP_ID.下半身着衣状況]).toBe(0b0001);
  });

  it("MEIRIN (chara 4) seeds 外搭=披肩 → catalog id resolves", () => {
    const st = charaStatsToSlotState(statsFor(4));
    const coatId = resolveId("外搭", "披肩");
    expect(st.EQUIP[EQUIP_SLOT.外搭]).toBe(coatId);
  });

  it("萃香 (chara 10) has no 上身衣服１ → TEQUIP:1 bit 2 cleared", () => {
    const st = charaStatsToSlotState(statsFor(10));
    // 萃香 wears 瓢箪 at 其他/飾品 but no 上身衣服１.
    expect(st.EQUIP[EQUIP_SLOT.上身衣服１]).toBeUndefined();
    expect(st.TEQUIP[TEQUIP_ID.上半身着衣状況]).toBeUndefined();
  });

  it("unbundled chara seeds an empty EQUIP/TEQUIP", () => {
    const st = charaStatsToSlotState(statsFor(999));
    expect(st.EQUIP).toEqual({});
    expect(st.TEQUIP).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// S5 — read API reads from state.EQUIP first, falls back to outfit
// ---------------------------------------------------------------------------

describe("clothing read API state-bound (S5)", () => {
  /** A CharaSlot with seeded EQUIP for `charaNum` (via load-chara). */
  function seededSlotOf(charaNum: number): CharaSlot {
    return {
      charaNum,
      location: "神社:居間",
      state: charaStatsToSlotState({
        id: charaNum,
        name: `chara${charaNum}`,
        callName: `chara${charaNum}`,
        BASE: {},
        ABL: {},
        TALENT: {},
        CFLAG: {},
        EXP: {},
      }),
    };
  }

  it("seeded slot reads the same answers as the static-outfit path", () => {
    // Compare seeded vs unseeded for the same chara — same display names.
    const unseeded: CharaSlot = { charaNum: 1, location: "x", state: emptyCharaSlotState() };
    const seeded = seededSlotOf(1);
    expect(showTop(seeded)).toBe(showTop(unseeded));
    expect(showBottom(seeded)).toBe(showBottom(unseeded));
    expect(showLowerUnderwear(seeded)).toBe(showLowerUnderwear(unseeded));
    expect(showUpperUnderwear(seeded)).toBe(showUpperUnderwear(unseeded));
  });

  it("mutating EQUIP changes the read API (脱衣 P1 entry point)", () => {
    const chara = seededSlotOf(1); // 霊夢
    // Sanity: top is 博麗的巫女服.
    expect(showTop(chara)).toBe("博麗的巫女服");
    // "脱衣" — set 上身衣服１ to 0. Without her main outer garment, the
    // COVER layering order walks outward-first down to the next worn slot.
    // 霊夢 has no 外搭/上身衣服２/和服/ボディースーツ but DOES have a
    // 固有上半身内衣=蝴蝶结胸罩, so cover lands on `上半身内衣２` →
    // showTop reads the bra (faithful to QoL SHOW_TOP returning the
    // outermost worn layer, even when that layer is underwear).
    chara.state.EQUIP[EQUIP_SLOT.上身衣服１] = 0;
    expect(showTop(chara)).toBe("蝴蝶结胸罩");
    // Strip EVERYTHING in UPPER_ORDER → showTop becomes "".
    chara.state.EQUIP[EQUIP_SLOT.上半身内衣１] = 0; // (absent already)
    chara.state.TEQUIP[TEQUIP_ID.上半身着衣状況] = 0;
    // No state.EQUIP entry for 上半身内衣２ — read layer falls back to
    // outfit (which has upperUnderwear). To really strip, the P1 undress
    // engine must delete/zero the slot OR mark the chara as topless. For
    // Phase 0 we just confirm showTop now reflects the bra as the top.
  });

  it("mutating EQUIP can REPLACE a piece (换装 P2 entry point)", () => {
    const chara = seededSlotOf(1);
    // Replace 帽子 "蝴蝶结" with generic "帽子" (id 1 in full ERB catalog).
    const bowId = resolveId("帽子", "蝴蝶结");
    const hatId = resolveId("帽子", "帽子");
    expect(chara.state.EQUIP[EQUIP_SLOT.帽子]).toBe(bowId);
    chara.state.EQUIP[EQUIP_SLOT.帽子] = hatId;
    expect(wornPieceName(chara, "帽子")).toBe("帽子");
  });

  it("read API falls back to outfit.wear when EQUIP is empty for a slot", () => {
    // Manually clear EQUIP[帽子] — read layer falls back to outfit.wear["帽子"].
    const chara = seededSlotOf(1);
    delete chara.state.EQUIP[EQUIP_SLOT.帽子];
    expect(wornPieceName(chara, "帽子")).toBe("蝴蝶结"); // from outfit
  });
});
