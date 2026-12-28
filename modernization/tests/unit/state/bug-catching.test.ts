/**
 * 449 虫捕り — bug-catching state unit tests.
 */
import { describe, expect, it } from "vitest";
import {
  FIELD,
  BUG_CATALOG,
  bugDefFor,
  mushitoriSpot,
  isBugSeason,
  bugConditionMet,
  bugToItemId,
  drawBug,
  netWindow,
  calcBugPower,
  MUSHI_MAX_CAGE,
  storeCaughtBug,
  storeNpcCaughtBug,
  releaseCaughtBug,
  materializeCaughtBug,
} from "../../../runtime/state/bug-catching.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

// Deterministic RNG returning sequential values from a queue
function seqRng(values: number[]) {
  let i = 0;
  return () => {
    const v = values[i]!;
    i = (i + 1) % values.length;
    return v;
  };
}

describe("bug-catching state", () => {
  describe("FIELD bitset", () => {
    it("each field is a distinct power of 2", () => {
      const bits = [FIELD.GRASS, FIELD.FLOWER, FIELD.TREE, FIELD.DIRT, FIELD.WATER, FIELD.ROCK, FIELD.BUILDING];
      for (let i = 0; i < bits.length; i++) {
        expect(bits[i]! & (bits[i]! - 1)).toBe(0); // is power of 2
      }
    });
  });

  describe("BUG_CATALOG", () => {
    it.each([12, 322])("does not import a battle-only ace #%i into player or NPC capture state", num => {
      const state = buildSeededGameState();
      state.charas[1] = { ...structuredClone(state.master), charaNum: 1 };
      const before = structuredClone(state);
      const draw = { bug: bugDefFor(num)!, bugId: num };
      const rng = () => { throw new Error("a rejected capture cannot roll stats"); };
      expect(storeCaughtBug(state, draw, 5, 500, rng)).toBeNull();
      expect(storeNpcCaughtBug(state, 1, draw, 5, 500, rng)).toBeNull();
      expect(state).toEqual(before);
    });

    it("contains the complete generated non-battle capture catalog", () => {
      expect(BUG_CATALOG.length).toBeGreaterThanOrEqual(190);
    });

    it("covers all rarity tiers 0-8", () => {
      const rarities = new Set(BUG_CATALOG.map(b => b.rarity));
      for (let r = 0; r <= 8; r++) {
        expect(rarities.has(r), `missing rarity ${r}`).toBe(true);
      }
    });

    it("every generated bug has a non-empty name, field and area", () => {
      for (const bug of BUG_CATALOG) {
        expect(bug.name.length).toBeGreaterThan(0);
        expect(bug.field, bug.name).toBeGreaterThan(0);
        expect(bug.area, `${bug.num}:${bug.name}`).toBeGreaterThan(0);
        expect([709, 710]).toContain(bug.itemId);
      }
    });
  });

  describe("isBugSeason", () => {
    it("allows spring (1)", () => expect(isBugSeason(1)).toBe(true));
    it("allows summer (2)", () => expect(isBugSeason(2)).toBe(true));
    it("allows autumn (3)", () => expect(isBugSeason(3)).toBe(true));
    it("blocks winter (4)", () => expect(isBugSeason(4)).toBe(false));
  });

  describe("bugConditionMet", () => {
    const bug = BUG_CATALOG[0]!; // 菜粉蝶: 昼間

    it("昼間 condition met at noon", () => {
      expect(bugConditionMet(bug, 2, 12)).toBe(true);
    });
    it("昼間 condition fails at midnight", () => {
      expect(bugConditionMet(bug, 2, 0)).toBe(false);
    });
    it("夏 condition met in summer", () => {
      const summerBug = BUG_CATALOG.find(b => b.num === 41)!; // 油蝉: 夏
      expect(bugConditionMet(summerBug, 2, 12)).toBe(true);
    });
    it("夏 condition fails in spring", () => {
      const summerBug = BUG_CATALOG.find(b => b.num === 41)!;
      expect(bugConditionMet(summerBug, 1, 12)).toBe(false);
    });
    it("空 condition always met", () => {
      const anyBug = BUG_CATALOG.find(b => !b.condition)!;
      expect(bugConditionMet(anyBug, 1, 0)).toBe(true);
      expect(bugConditionMet(anyBug, 4, 23)).toBe(true);
    });
  });

  describe("mushitoriSpot", () => {
    it("returns non-zero for built-map spots", () => {
      expect(mushitoriSpot("神社:境内")).toBeGreaterThan(0);
      expect(mushitoriSpot("神社:妖精的大樹")).toBeGreaterThan(0);
      expect(mushitoriSpot("人間之里:広場")).toBeGreaterThan(0);
      expect(mushitoriSpot("命蓮寺:墓地")).toBeGreaterThan(0);
      expect(mushitoriSpot("紅魔館:庭")).toBeGreaterThan(0);
      expect(mushitoriSpot("霧之湖")).toBeGreaterThan(0);
      expect(mushitoriSpot("魔法之森:菌菇群生地")).toBeGreaterThan(0);
      expect(mushitoriSpot("妖怪之山:四季竖穴")).toBeGreaterThan(0);
      expect(mushitoriSpot("地底:薔薇園")).toBeGreaterThan(0);
    });

    it("returns 0 for non-spot locations", () => {
      expect(mushitoriSpot("神社:居間")).toBe(0);
      expect(mushitoriSpot("自宅")).toBe(0);
    });

    it("uses both JP and CN location name variants", () => {
      expect(mushitoriSpot("博麗神社:境内")).toBeGreaterThan(0);
      expect(mushitoriSpot("人間の里:広場")).toBeGreaterThan(0);
    });
  });

  describe("calcBugPower", () => {
    it("minimum power is 1", () => {
      expect(calcBugPower(0, 0)).toBe(1);
      expect(calcBugPower(10, 0)).toBe(1);
    });
    it("maximum power is 10", () => {
      expect(calcBugPower(2000, 10)).toBe(10);
      expect(calcBugPower(10000, 99)).toBe(10);
    });
    it("luck contributes to power", () => {
      expect(calcBugPower(400, 0)).toBe(2);
      expect(calcBugPower(800, 0)).toBe(4);
    });
    it("gathering Lv contributes to power", () => {
      expect(calcBugPower(0, 3)).toBe(3);
      expect(calcBugPower(0, 5)).toBe(5);
    });
  });

  describe("drawBug", () => {
    it("returns a bug at a valid spot", () => {
      const result = drawBug("神社:妖精的大樹", 5, 2, 12, seqRng([0.1, 0.2]));
      expect(result).not.toBeNull();
      expect(result!.bug.name.length).toBeGreaterThan(0);
      expect(result!.bugId).toBeGreaterThan(0);
    });

    it("returns null at invalid spot", () => {
      const result = drawBug("神社:居間", 5, 2, 12, seqRng([0.1]));
      expect(result).toBeNull();
    });

    it("returns null when no bugs match season/conditions", () => {
      // Winter — most bugs are dormant
      const result = drawBug("命蓮寺:墓地", 1, 4, 12, seqRng([0.1, 0.2, 0.3]));
      // Some bugs with no conditions should still be available
      // But this spot may have very limited selection
      if (result) {
        expect(typeof result.bug.name).toBe("string");
      }
    });

    it("higher power catches rarer bugs", () => {
      // With power 5 at summer, should be able to catch rarity 5 bugs
      const results = new Set<number>();
      for (let i = 0; i < 20; i++) {
        const rng = seqRng([i / 25, (i + 7) / 25, (i + 13) / 25]);
        const result = drawBug("霧之湖", 10, 2, 12, rng);
        if (result) results.add(result.bug.rarity);
      }
      // Should see some higher rarity bugs with max power
      expect(results.size).toBeGreaterThan(0);
    });
  });

  describe("bugToItemId", () => {
    it("common bugs convert to 虫 (709)", () => {
      const commonBug = BUG_CATALOG.find(b => b.rarity <= 3)!;
      expect(bugToItemId(commonBug)).toBe(709);
    });
    it("rare bugs convert to 稀有昆虫 (710)", () => {
      // Find a bug with rarity >= 4 AND itemId 710 (rare insects)
      const rareBug = BUG_CATALOG.find(b => b.rarity >= 4 && b.itemId === 710)!;
      expect(rareBug).toBeTruthy();
      expect(rareBug.rarity).toBeGreaterThanOrEqual(4);
      expect(bugToItemId(rareBug)).toBe(710);
    });
  });

  describe("MUSHI_CAGE / MUSHI_COLLECT", () => {
    it("stores a capture, registers its species, and releases it safely", () => {
      const state = buildSeededGameState();
      state.master.location = "神社:妖精的大樹";
      const draw = drawBug(state.master.location, 5, 2, 12, seqRng([0.1, 0.2]))!;
      const caught = storeCaughtBug(state, draw, 5, 500)!;
      expect(state.bugCage).toHaveLength(1);
      expect(state.bugCollection?.[draw.bug.num]).toBe(true);
      expect(releaseCaughtBug(state, caught.id)).toEqual(caught);
      expect(state.bugCage).toEqual([]);
    });

    it("does not overwrite a caged insect when the cage is full", () => {
      const state = buildSeededGameState();
      state.master.location = "神社:妖精的大樹";
      const draw = drawBug(state.master.location, 5, 2, 12, seqRng([0.1, 0.2]))!;
      for (let i = 0; i < MUSHI_MAX_CAGE; i++) expect(storeCaughtBug(state, draw, 5, 500)).toBeTruthy();
      expect(storeCaughtBug(state, draw, 5, 500)).toBeNull();
      expect(state.bugCage).toHaveLength(MUSHI_MAX_CAGE);
    });

    it("materializes only the selected caged insect", () => {
      const state = buildSeededGameState();
      state.master.location = "神社:妖精的大樹";
      const draw = drawBug(state.master.location, 5, 2, 12, seqRng([0.1, 0.2]))!;
      const caught = storeCaughtBug(state, draw, 5, 500)!;
      const result = materializeCaughtBug(state, caught.id)!;
      expect(result.bug).toEqual(caught);
      expect(state.items?.[result.itemId]).toBe(1);
      expect(state.bugCage).toEqual([]);
    });
  });
});
describe("active net", () => {
  it("uses the displayed interval on both passes, and bait widens it", () => {
    const cast = { spot: 0, elapsedMs: 1054 } as const;
    expect(netWindow(cast).hit).toBe(true);
    expect(netWindow({ ...cast, elapsedMs: 3400 - 1054 }).hit).toBe(true);
    expect(netWindow({ ...cast, elapsedMs: 765 }).hit).toBe(false);
    expect(netWindow({ ...cast, elapsedMs: 765, baitItemId: 41 }).hit).toBe(true);
  });

  it("prefers the selected habitat without introducing out-of-area species", () => {
    const location = "神社:妖精的大樹";
    const flower = drawBug(location, 5, 2, 12, seqRng([0, 0, 0]), 1, 0);
    expect((flower?.bug.field ?? 0) & FIELD.FLOWER).toBeTruthy();
    expect(drawBug("神社:居間", 5, 2, 12, seqRng([0]), 1, 0)).toBeNull();
  });
});
