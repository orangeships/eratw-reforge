/**
 * `runtime/state/stall-performance.ts` — COMF447 来客演出 text tables,
 * pinned against `COMF447 露店を開く.ERB`:
 *   - greeting  (ERB 362-375, six-way)
 *   - no-sale   (ERB 408-419, eight-way)
 *   - SHOPPER_COME (ERB 1320-1374, rate tiers 80-150/151-200/CASEELSE with
 *     the 80..300 clamp; each RAND:5)
 *   - sold line (ERB 559-561 template)
 */
import { describe, expect, it } from "vitest";
import {
  STALL_GREETINGS,
  STALL_NO_SALE_LINES,
  formatStallSoldText,
  setStallItemNames,
  stallGreetingText,
  stallNoSaleText,
  stallShopperComeText,
} from "../../../runtime/state/stall-performance.js";
import type { StallRng } from "../../../runtime/state/stall.js";

/** `int(n)` returns `min(k, n-1)` — same stub convention as stall.test.ts. */
function constRng(k: number): StallRng {
  return { int: (n) => (n <= 0 ? 0 : Math.min(k, n - 1)) };
}

describe("state/stall-performance — text tables", () => {
  it("greeting picks from the six upstream lines (ERB 362-375)", () => {
    expect(STALL_GREETINGS).toHaveLength(6);
    expect(stallGreetingText(constRng(0))).toBe("经商中.....");
    expect(stallGreetingText(constRng(1))).toBe("欢迎光临————");
    expect(stallGreetingText(constRng(5))).toBe("这位小姐、现在正便宜着呢ー");
  });

  it("no-sale picks from the eight upstream gray lines (ERB 408-419)", () => {
    expect(STALL_NO_SALE_LINES).toHaveLength(8);
    expect(stallNoSaleText(constRng(0))).toContain("能再便宜点吗？");
    expect(stallNoSaleText(constRng(6))).toBe("　被无视了…");
  });

  it("SHOPPER_COME tiers on the rate with the 80..300 clamp (ERB 1326-1372)", () => {
    // Tier 80-150.
    expect(stallShopperComeText(constRng(0), 100)).toBe("对方点点头付钱：「嗯…也不算贵啦。」");
    expect(stallShopperComeText(constRng(4), 100)).toBe("「哈？才这价钱？买了赚到。」对方笑得有点坏。");
    // Tier 151-200.
    expect(stallShopperComeText(constRng(0), 180)).toBe("顾客笑笑说：「虽然有点贵…但感觉你说得有道理～」");
    // CASEELSE tier (201-300).
    expect(stallShopperComeText(constRng(0), 250)).toBe("用些话术，翻倍卖出！");
    // Clamps: 50 → 80 (tier 1), 400 → 300 (CASEELSE).
    expect(stallShopperComeText(constRng(1), 50)).toBe("「刚好今天家里要用，就买这个吧～」");
    expect(stallShopperComeText(constRng(1), 400)).toBe("神秘顾客出现：「我喜欢你的摊位，这点小钱不用找了。」");
  });

  it("sold line follows the ERB 559-561 template with the injected item name", () => {
    setStallItemNames({ 600: "普通的菌菇" });
    try {
      expect(formatStallSoldText(600, 3, 195)).toBe("普通的菌菇3个、以195元卖出去了！");
    } finally {
      setStallItemNames(null);
    }
    expect(formatStallSoldText(600, 1, 10)).toContain("道具#600");
  });
});
