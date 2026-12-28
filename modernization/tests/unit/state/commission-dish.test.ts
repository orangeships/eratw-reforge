/**
 * commission-dish.ts — 一般依頼17 味要求 / 一般依頼18 点单 / 味觉评分.
 *
 * The oracle is the upstream 依頼 objects:
 * `一般依頼17_あれがたべたい.ERB` (味設定 / ジャンル評価 / 実行時) and
 * `一般依頼18_おなかすいた.ERB` (点单 / 実行時).
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  DISH_RATING_FAIL,
  DISH_RATING_GREAT,
  dishOrderAffinity,
  dishScoreStars,
  generateTasteRequest,
  pickDishRequest,
  scoreDishCommission,
  tasteRequestMatchCount,
} from "../../../runtime/state/commission-dish.js";
import { setDishMenu, type DishEntry } from "../../../runtime/state/dish-menu.js";
import { createRng } from "../../../runtime/command/rng.js";
import { ABL_ID } from "../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";

const FIXTURE: Record<string, DishEntry> = {
  "101": {
    no: 101, name: "飯団", type: "軽食", skillLv: 0, time: 10, maxLimit: 120,
    taste: "和食/米/咸/", comment: "", ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }], uncookable: false,
  },
  "201": {
    no: 201, name: "盛飯", type: "主食", skillLv: 2, time: 40, maxLimit: 120,
    taste: "和食/米/夏物/", comment: "", ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }], uncookable: false,
  },
  "301": {
    no: 301, name: "小蛋糕", type: "甜点", skillLv: 3, time: 40, maxLimit: 120,
    taste: "洋食/蛋糕/中立温度/", comment: "", ingredientCategory: "草莓",
    ingredients: [{ id: 352, name: "草莓", rank: 3 }], uncookable: false,
  },
  "401": {
    no: 401, name: "红白馒头", type: "甜点", skillLv: 3, time: 40, maxLimit: 120,
    taste: "和食/饅頭/甜/", comment: "", ingredientCategory: "甜味料",
    ingredients: [{ id: 84, name: "甜味料", rank: 3 }], uncookable: false, spChara: 1,
  },
};

beforeEach(() => setDishMenu({ dishes: FIXTURE }));

function tagsOf(request: string): string[] {
  return request.split("/").filter(Boolean);
}

describe("generateTasteRequest — 一般依頼17 味設定", () => {
  it("is deterministic for a given seed", () => {
    const a = generateTasteRequest(1, createRng(12345));
    const b = generateTasteRequest(1, createRng(12345));
    expect(a).toBe(b);
    expect(a).not.toBe(generateTasteRequest(1, createRng(999)));
  });

  it("draws 5-9 random tags plus at most one cuisine and one genre tag", () => {
    for (let seed = 0; seed < 60; seed += 1) {
      const tags = tagsOf(generateTasteRequest(1, createRng(seed)));
      // 味 tags only; 縁起物/过季 is the 10% extra roll.
      const axis = tags.filter((t) => ["和食", "洋食", "中華"].includes(t)).length;
      const genre = tags.filter((t) =>
        ["肉料理", "魚料理", "麺類", "鍋物", "汁物", "蛋糕", "派", "下酒菜", "油炸食品", "煮物", "谜料理"].includes(t)).length;
      expect(axis).toBeLessThanOrEqual(1);
      expect(genre).toBeLessThanOrEqual(1);
      const extras = tags.filter((t) => t === "縁起物" || t === "过季").length;
      expect(extras).toBeLessThanOrEqual(1);
      expect(tags.length).toBeGreaterThanOrEqual(5);
      expect(tags.length).toBeLessThanOrEqual(12);
      // No duplicates from the without-replacement draw.
      const random = tags.filter((t) => !["縁起物", "过季"].includes(t));
      expect(new Set(random).size).toBe(random.length);
    }
  });

  it("keeps a cuisine and a genre mutually exclusive with each other", () => {
    // RAND:2 each — the same RNG call cannot be true twice for a single tag
    // axis, and 料理ジャンル is a separate 50% roll (upstream :228-267).
    for (let seed = 0; seed < 40; seed += 1) {
      const tags = tagsOf(generateTasteRequest(1, createRng(seed)));
      const cuisines = tags.filter((t) => ["和食", "洋食", "中華"].includes(t));
      expect(cuisines.length).toBeLessThanOrEqual(1);
    }
  });

  it("applies the per-client tag exclusions", () => {
    for (let seed = 0; seed < 60; seed += 1) {
      const mistia = tagsOf(generateTasteRequest(28, createRng(seed)));   // ミスティア
      expect(mistia).not.toContain("鳥肉");
      expect(mistia).not.toContain("卵");
      const suwako = tagsOf(generateTasteRequest(33, createRng(seed)));   // 諏訪子
      expect(suwako).not.toContain("青蛙");
      const wakasagi = tagsOf(generateTasteRequest(93, createRng(seed))); // わかさぎ姫
      expect(wakasagi).not.toContain("魚");
      expect(wakasagi).not.toContain("好吃的魚");
      const rinn = tagsOf(generateTasteRequest(27, createRng(seed)));    // リグル
      expect(rinn).not.toContain("虫肉");
    }
  });

  it("turns 好吃的魚 into 魚 two thirds of the time", () => {
    // The conversion REPLACES the tag in the pool, so 好吃的魚 can only ever
    // be drawn in the 1/3 branch that skips it — which is why 魚 must show up
    // far more often than 好吃的魚 across seeds.
    let plainFish = 0;
    let goodFish = 0;
    for (let seed = 0; seed < 400; seed += 1) {
      const tags = tagsOf(generateTasteRequest(1, createRng(seed)));
      if (tags.includes("魚")) plainFish += 1;
      if (tags.includes("好吃的魚")) goodFish += 1;
    }
    expect(goodFish).toBeGreaterThan(0);
    // Without the conversion both tags are drawn at the same rate (1:1);
    // with it, 魚 outnumbers 好吃的魚 roughly 2:1.
    expect(plainFish / goodFish).toBeGreaterThan(1.5);
  });
});

describe("tasteRequestMatchCount — ジャンル評価", () => {
  it("consumes one dish occurrence per hit", () => {
    // 料理味=甜/甜/咸, 要求味=甜/甜/冷 → 2 (the third 甜 is not in the request).
    expect(tasteRequestMatchCount("甜/甜/咸/", "甜/甜/冷/")).toBe(2);
  });
  it("returns 0 when nothing matches", () => {
    expect(tasteRequestMatchCount("洋食/黄瓜/", "甜/咸/")).toBe(0);
  });
  it("treats a missing request as no match (old saves)", () => {
    expect(tasteRequestMatchCount("洋食/黄瓜/", "")).toBe(0);
  });
});

describe("pickDishRequest — 一般依頼18 点单", () => {
  it("picks a generic 100-399 dish when the client is not close enough", () => {
    for (let seed = 0; seed < 30; seed += 1) {
      const order = pickDishRequest(1, 0, false, createRng(seed));
      expect(order).toBeDefined();
      expect(order!.isSp).toBe(false);
      expect(order!.no).toBeGreaterThanOrEqual(101);
      expect(order!.no).toBeLessThan(400);
    }
  });

  it("never promotes to a unique dish without 親密 >= 5 and a bringable client", () => {
    for (let seed = 0; seed < 30; seed += 1) {
      expect(pickDishRequest(1, 4, true, createRng(seed))!.isSp).toBe(false);
      expect(pickDishRequest(1, 5, false, createRng(seed))!.isSp).toBe(false);
    }
  });

  it("promotes to 400+CHARA for a close, bringable client", () => {
    const orders = Array.from({ length: 30 }, (_, seed) =>
      pickDishRequest(1, 5, true, createRng(seed)));
    const sp = orders.filter((o) => o!.isSp);
    expect(sp.length).toBeGreaterThan(0);
    for (const order of sp) {
      expect(order!.no).toBe(401);
      expect(order!.name).toBe("红白馒头");
    }
  });

  it("falls back to a generic order when the client has no unique dish row", () => {
    // Chara 2 has no 402 entry in the fixture.
    const orders = Array.from({ length: 30 }, (_, seed) =>
      pickDishRequest(2, 9, true, createRng(seed)));
    expect(orders.every((o) => o !== undefined && !o.isSp)).toBe(true);
  });

  it("returns undefined with no catalog injected (degrades, never throws)", () => {
    setDishMenu(null);
    expect(pickDishRequest(1, 9, true, createRng(1))).toBeUndefined();
  });
});

describe("dishOrderAffinity", () => {
  it("reads ABL:親密 of the client", () => {
    const state: GameState = buildSeededGameState();
    state.charas[3] = {
      charaNum: 3, callName: "角色3", location: "神社:居間", homeLocation: "神社:居間",
      state: emptyCharaSlotState(),
    };
    state.charas[3]!.state.ABL[ABL_ID.親密] = 6;
    expect(dishOrderAffinity(state, 3)).toBe(6);
    expect(dishOrderAffinity(state, 999)).toBe(0);
  });
});

describe("scoreDishCommission — 実行時 味覚評価", () => {
  const base = { evaluated: 1000, deliveredName: "料理" } as const;

  it("17: rates on 50% of the dish score plus 10 per matched tag", () => {
    // 評価基礎 = 1000 * 50 / 100 / 10 = 50, tag row aligned (rest 0).
    const hit = scoreDishCommission({
      ...base, localId: 17, dishTaste: "洋食/黄瓜/", tasteRequest: "洋食/黄瓜/冷/",
    });
    expect(hit.base).toBe(50);
    expect(hit.extra).toBe(20);
    expect(hit.total).toBe(70);
    expect(hit.outcome).toBe("success");

    const miss = scoreDishCommission({
      ...base, localId: 17, dishTaste: "洋食/黄瓜/", tasteRequest: "甜/咸/",
    });
    expect(miss.total).toBe(50);
    expect(miss.outcome).toBe("success");
    expect(miss.bonus).toBe(false);
  });

  it("17: aligns the remainder into the tag row (upstream :125-131)", () => {
    // 評価基礎 = 3 (evaluated 63) → rest 3 < 5 → タグ評価 += 3, 基礎 -= 3.
    const low = scoreDishCommission({
      localId: 17, evaluated: 63, dishTaste: "洋食/", tasteRequest: "冷/", deliveredName: "x",
    });
    expect(low.base).toBe(0);
    expect(low.extra).toBe(3);
    expect(low.outcome).toBe("failed");

    // 評価基礎 = 7 → rest 7 >= 5 → タグ評価 -= 3, 基礎 += 3.
    const high = scoreDishCommission({
      localId: 17, evaluated: 145, dishTaste: "洋食/", tasteRequest: "冷/", deliveredName: "x",
    });
    expect(high.base).toBe(10);
    expect(high.extra).toBe(-3);
  });

  it("17: crosses 大成功 at 75", () => {
    const great = scoreDishCommission({
      localId: 17, evaluated: 1000, dishTaste: "洋食/黄瓜/卵/", tasteRequest: "洋食/黄瓜/卵/",
      deliveredName: "x",
    });
    expect(great.total).toBeGreaterThanOrEqual(DISH_RATING_GREAT);
    expect(great.outcome).toBe("great");
    expect(great.bonus).toBe(true);
  });

  it("17: below 50 fails", () => {
    const bad = scoreDishCommission({
      localId: 17, evaluated: 100, dishTaste: "普通/", tasteRequest: "冷/", deliveredName: "x",
    });
    expect(bad.total).toBeLessThan(DISH_RATING_FAIL);
    expect(bad.outcome).toBe("failed");
  });

  it("18: rates on 75% of the dish score plus 30 for the ordered dish", () => {
    const ordered = scoreDishCommission({
      localId: 18, evaluated: 1000, dishTaste: "和食/米/", deliveredName: "小蛋糕",
      dishRequest: { no: 301, name: "小蛋糕", isSp: false },
    });
    expect(ordered.base).toBe(75);
    expect(ordered.extra).toBe(30);
    expect(ordered.outcome).toBe("great");

    const wrong = scoreDishCommission({
      localId: 18, evaluated: 1000, dishTaste: "和食/米/", deliveredName: "盛飯",
      dishRequest: { no: 301, name: "小蛋糕", isSp: false },
    });
    expect(wrong.extra).toBe(0);
    expect(wrong.total).toBe(75);
    expect(wrong.outcome).toBe("great");
  });

  it("18: a great dish with the wrong order still only succeeds", () => {
    const mid = scoreDishCommission({
      localId: 18, evaluated: 700, dishTaste: "和食/", deliveredName: "盛飯",
      dishRequest: { no: 301, name: "小蛋糕", isSp: false },
    });
    expect(mid.base).toBe(52); // 700 * 75 / 100 / 10
    expect(mid.outcome).toBe("success");
  });

  it("18: scores on dish quality alone when no order was stored (old saves)", () => {
    const legacy = scoreDishCommission({
      localId: 18, evaluated: 1000, dishTaste: "和食/", deliveredName: "盛飯",
    });
    expect(legacy.extra).toBe(0);
    expect(legacy.outcome).toBe("great");
  });
});

describe("dishScoreStars", () => {
  it("always renders ten slots and appends the match row", () => {
    expect(dishScoreStars(50, 0)).toBe("★★★★★☆☆☆☆☆");
    expect(dishScoreStars(0, -3)).toBe("☆☆☆☆☆☆☆☆☆☆");
    const withMatch = dishScoreStars(50, 20);
    const [baseRow, matchRow] = withMatch.split("（要求契合 ")!;
    expect(baseRow).toHaveLength(10);
    expect(baseRow!.startsWith("★★★★★")).toBe(true);
    expect(matchRow).toBe("★★" + "☆".repeat(8) + "）");
    expect(withMatch).not.toContain("（要求契合 " + "☆".repeat(10) + "）");
  });});
