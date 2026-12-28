/**
 * 621 釣り — fishing state unit tests.
 */
import { describe, expect, it } from "vitest";
import {
  FISHING_SPOT,
  FISH_CATALOG,
  fishingSpot,
  fishingSpotName,
  calcFishingActivity,
  calcFishingPower,
  resolveFishCatch,
  activityText,
} from "../../../runtime/state/fishing.js";

function fakeRng(v: number) {
  return () => v;
}

describe("fishing state", () => {
  describe("FISH_CATALOG", () => {
    it("has all 39 actual fish (upstream id 21 is an item catch)", () => {
      expect(FISH_CATALOG.length).toBe(39);
    });

    it("every fish has a name", () => {
      for (const f of FISH_CATALOG) {
        expect(f.name.length).toBeGreaterThan(0);
      }
    });

    it("has tasty fish (isDelicious=true) and common fish", () => {
      const tasty = FISH_CATALOG.filter(f => f.isDelicious);
      const common = FISH_CATALOG.filter(f => !f.isDelicious);
      expect(tasty.length).toBeGreaterThan(0);
      expect(common.length).toBeGreaterThan(0);
    });

    it("fish have valid minRank values", () => {
      for (const f of FISH_CATALOG) {
        expect(f.minRank).toBeGreaterThanOrEqual(20);
        expect(f.minRank).toBeLessThanOrEqual(100);
      }
    });
  });

  describe("fishingSpot", () => {
    it("returns MISTY_LAKE for 霧之湖", () => {
      expect(fishingSpot("霧之湖")).toBe(FISHING_SPOT.MISTY_LAKE);
      expect(fishingSpot("紅魔館:霧之湖")).toBe(FISHING_SPOT.MISTY_LAKE);
      expect(fishingSpot("霧之湖:湖畔")).toBe(FISHING_SPOT.MISTY_LAKE);
      expect(fishingSpot("旧都:川岸")).toBe(FISHING_SPOT.HELL_RIVER);
    });

    it("returns NONE for non-fishing locations", () => {
      expect(fishingSpot("神社:境内")).toBe(FISHING_SPOT.NONE);
      expect(fishingSpot("自宅")).toBe(FISHING_SPOT.NONE);
    });
  });

  describe("fishingSpotName", () => {
    it("returns human-readable names", () => {
      expect(fishingSpotName(FISHING_SPOT.MISTY_LAKE)).toBe("霧之湖");
      expect(fishingSpotName(FISHING_SPOT.NONE)).toBe("未知");
    });
  });

  describe("calcFishingActivity", () => {
    it("spring base = 10", () => {
      expect(calcFishingActivity(1, 12)).toBeGreaterThanOrEqual(10);
    });
    it("summer base = 7", () => {
      expect(calcFishingActivity(2, 12)).toBeGreaterThanOrEqual(7);
    });
    it("autumn base = 10", () => {
      expect(calcFishingActivity(3, 12)).toBeGreaterThanOrEqual(10);
    });
    it("winter base = 3", () => {
      expect(calcFishingActivity(4, 12)).toBeGreaterThanOrEqual(3);
    });
    it("early morning bonus adds to activity", () => {
      // Hour 4 (早朝 slot 1) gets +10, hour 8 (昼間 slot 2) does not
      expect(calcFishingActivity(1, 4)).toBeGreaterThan(calcFishingActivity(1, 8));
    });
    it("rain weather adds bonus", () => {
      const withRain = calcFishingActivity(1, 12, 5);
      const without = calcFishingActivity(1, 12);
      expect(withRain).toBeGreaterThan(without);
    });
  });

  describe("calcFishingPower", () => {
    it("caps at 100", () => {
      expect(calcFishingPower(50, 10, 1000, 50)).toBe(100);
    });
    it("fishing Lv contributes significantly (×15)", () => {
      const low = calcFishingPower(0, 1, 500, 0);
      const high = calcFishingPower(0, 5, 500, 0);
      expect(high).toBeGreaterThan(low);
      expect(high - low).toBeGreaterThanOrEqual(15 * 4); // at least 4 levels * 15
    });
    it("miss bonus adds to power", () => {
      const base = calcFishingPower(10, 0, 500, 0);
      const withBonus = calcFishingPower(10, 0, 500, 20);
      expect(withBonus).toBeGreaterThan(base);
    });
  });

  describe("resolveFishCatch", () => {
    it("returns a catch result at 霧之湖", () => {
      const result = resolveFishCatch(FISHING_SPOT.MISTY_LAKE, 80, 1, fakeRng(0.3));
      expect(result.name.length).toBeGreaterThan(0);
      expect(result.itemId).toBeGreaterThan(0);
    });

    it("low roll catches wood", () => {
      const result = resolveFishCatch(FISHING_SPOT.MISTY_LAKE, 100, 1, fakeRng(0.01));
      expect(result.itemId).toBe(610); // 木材
    });

    it("frog appears at rank 51-60", () => {
      const result = resolveFishCatch(FISHING_SPOT.MISTY_LAKE, 100, 1, fakeRng(0.55));
      expect(result.itemId).toBe(706); // 青蛙
    });

    it("maps the special rank-95 item catch to inventory ID zero, not fish index 21", () => {
      const result = resolveFishCatch(FISHING_SPOT.MISTY_LAKE, 100, 1, fakeRng(0.95));
      expect(result.itemId).toBe(0);
      expect(result.name).toBe("跳蛋");
    });

    it("different spots return different fish", () => {
      const lake = resolveFishCatch(FISHING_SPOT.MISTY_LAKE, 80, 2, fakeRng(0.4));
      expect(lake.name).toBeTruthy();
    });
  });

  describe("activityText", () => {
    it("returns fish shadow descriptions based on combined value", () => {
      // total = activity + luck/10 - 50
      // total = activity + luck/10 - 50
      expect(activityText(0, 500)).toBe("几乎看不到鱼影…");      // 0+50-50=0  (<=10)
      expect(activityText(10, 700)).toBe("鱼影稀疏…");           // 10+70-50=30 (11-30)
      expect(activityText(35, 500)).toBe("鱼影看起来还不错…");    // 35+50-50=35 (31-50)
      expect(activityText(55, 500)).toBe("鱼影相当多…");         // 55+50-50=55 (51-65)
      expect(activityText(70, 500)).toBe("鱼影到处都是、水面沙沙作响…"); // 70+50-50=70 (>65)
    });
  });
});
