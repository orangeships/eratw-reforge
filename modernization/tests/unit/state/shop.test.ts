/**
 * Phase 7 (P4) — `runtime/state/shop.ts` tests.
 *
 * Pins the shop buy mechanics + stock model, faithful to:
 *   - `@ITEMSTOCK` (COMMON.ERB:10-25): the 5-code gate + order.
 *   - `@SHOP_ASK` (SHOP_ITEM.ERB:223-240) + `@ITEM_MATOMEGAI` (251-287):
 *     per-unit discount trunc, bulk money/cap gates, atomic move, stock
 *     update by SALES kind.
 *   - `@お店に入荷` (SHOP_ITEM.ERB:436-446): restock clamp.
 *
 * Catalog subset (消耗品 infinite / 食材 limited / 素質 unique) covers all
 * three SALES kinds + both buy paths. Numbers hand-computed from the ERB
 * + `CSV/Item.csv`. Conditional-sealing predicates + the rest of the
 * catalog + @ITEM_CARTON + day-end restock wiring are deferred (see
 * shop.ts header) — not tested here.
 */

import { describe, it, expect } from "vitest";
import {
  SHOP_CATALOG,
  VILLAGE_SHOPS,
  ITEM_STOCK_CODE,
  catalogEntry,
  itemStock,
  maxShopBuyQuantity,
  quoteShopBuy,
  shopBuy,
  shopBuyBatch,
  restock,
} from "../../../runtime/state/shop.js";
import { itemCount } from "../../../runtime/state/items.js";
import { ABL_ID, EXP_ID, PALAM_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

/** A state with `money` yen and an optional pre-seeded item/stock map. */
function seedState(opts: { money?: number; items?: Record<number, number>; itemSales?: Record<number, number> } = {}) {
  const s = buildEmptyGameState();
  s.money = opts.money ?? 99999;
  if (opts.items) s.items = { ...opts.items };
  if (opts.itemSales) s.itemSales = { ...opts.itemSales };
  return s;
}

describe("gap shop purchase limits and mixed orders", () => {
  it("quotes only quantities that fit current funds, stock, hold space and exchanges", () => {
    const state = seedState({ money: 999, itemSales: { 81: 2 }, items: { 990: 2 } });
    expect(maxShopBuyQuantity(state, 40)).toBe(3);
    expect(quoteShopBuy(state, 40, 3)).toMatchObject({ ok: true, total: 900 });
    expect(state.money).toBe(999);
    expect(maxShopBuyQuantity(state, 81)).toBe(2);
    expect(maxShopBuyQuantity(state, 991)).toBe(0);
    state.money = 100000;
    expect(maxShopBuyQuantity(state, 991)).toBe(2);
    expect(maxShopBuyQuantity(state, 25)).toBe(1);
    expect(maxShopBuyQuantity(state, 63)).toBe(1);
    expect(maxShopBuyQuantity(state, 40)).toBe(99);
    state.items![40] = 998;
    expect(maxShopBuyQuantity(state, 40)).toBe(1);
    state.items![40] = 999;
    expect(maxShopBuyQuantity(state, 40)).toBe(0);
  });

  it("charges the combined order once and preserves the original snapshot", () => {
    const state = seedState({ money: 10000, itemSales: { 81: 2 } });
    const order = shopBuyBatch(state, [{ itemId: 40, qty: 7 }, { itemId: 81, qty: 2 }, { itemId: 25, qty: 1 }]);
    expect(order.result).toEqual({ ok: true, total: 9700, qty: 10 });
    expect(order.state.money).toBe(300);
    expect(order.state.items).toMatchObject({ 40: 7, 81: 2, 25: 1 });
    expect(order.state.itemSales).toMatchObject({ 81: -1, 25: -1 });
    expect(state.money).toBe(10000);
    expect(itemCount(state, 40)).toBe(0);
  });

  it("rolls back service effects and debits when a later line is unaffordable or invalid", () => {
    const state = seedState({ money: 5200 });
    const original = state.master.state.ABL[ABL_ID.技巧];
    for (const line of [
      { itemId: 40, qty: 1 }, { itemId: 45, qty: 0 }, { itemId: 45, qty: 1.5 },
      { itemId: 63, qty: 1 }, { itemId: -1, qty: 1 },
    ]) {
      const order = shopBuyBatch(state, [{ itemId: 63, qty: 1 }, line]);
      expect(order.result).toMatchObject({ ok: false, itemId: line.itemId });
      expect(order.state).toBe(state);
      expect(state.money).toBe(5200);
      expect(state.master.state.ABL[ABL_ID.技巧]).toBe(original);
    }
    expect(shopBuyBatch(state, []).result.ok).toBe(false);
  });
});

describe("state/shop — catalog (ITEMDATA 通信販売 subset)", () => {
  it("requires one empty bottle per milk refill and never charges a failed bulk exchange", () => {
    const state = seedState({ money: 10000, items: { 990: 2 } });
    expect(shopBuy(state, 991, 3).code).toBe(ITEM_STOCK_CODE.SEALED);
    expect(state.money).toBe(10000);
    expect(itemCount(state, 990)).toBe(2);
    expect(shopBuy(state, 991, 2).ok).toBe(true);
    expect(state.money).toBe(5000);
    expect(itemCount(state, 990)).toBe(0);
    expect(itemCount(state, 991)).toBe(2);
  });
  it("sells the two retail White Day gifts only during spring preparations", () => {
    const state = seedState();
    state.time.season = 1;
    state.time.date = 13;
    const money = state.money;
    expect(shopBuy(state, 124, 1).ok).toBe(true);
    expect(shopBuy(state, 125, 1).ok).toBe(true);
    expect(state.money).toBe(money - 4000);
    expect(itemCount(state, 124)).toBe(1);
    expect(itemCount(state, 125)).toBe(1);
    state.time.date = 15;
    expect(shopBuy(state, 124, 1).code).toBe(ITEM_STOCK_CODE.SEALED);
    state.time.date = 1;
    state.time.season = 2;
    expect(shopBuy(state, 125, 1).code).toBe(ITEM_STOCK_CODE.SEALED);
    expect(state.money).toBe(money - 4000);
  });
  it("covers physical stock and immediate stat services", () => {
    const kinds = new Set(SHOP_CATALOG.map((e) => e.sales));
    expect(kinds).toEqual(new Set(["infinite", "unique", "limited", "service"]));
  });
  it("catalogEntry returns the entry by id, undefined otherwise", () => {
    expect(catalogEntry(25)).toMatchObject({
      name: "昆虫采集套装",
      price: 7000,
      sales: "unique",
      category: "日用品",
    });
    expect(catalogEntry(40)?.name).toBe("潤滑液");
    expect(catalogEntry(37)).toMatchObject({
      name: "钓鱼竿",
      price: 3000,
      sales: "unique",
      category: "日用品",
    });
    expect(catalogEntry(63)?.sales).toBe("service");
    expect(catalogEntry(9999)).toBeUndefined();
  });
  it("prices match CSV/Item.csv", () => {
    expect(catalogEntry(25)!.price).toBe(7000); // 昆虫採集套装
    expect(catalogEntry(40)!.price).toBe(300); // 潤滑液
    expect(catalogEntry(83)!.price).toBe(7500); // 高级食材
    expect(catalogEntry(63)!.price).toBe(5000); // 【技巧UP】
  });
});

describe("state/shop — itemStock (@ITEMSTOCK, 5-code gate + order)", () => {
  it("NO_ITEM for a non-catalog id (ERB 15: !ITEMNAME)", () => {
    expect(itemStock(seedState(), 9999, 100)).toBe(ITEM_STOCK_CODE.NO_ITEM);
  });
  it("SEALED when ITEMSALES == -2 (ERB 17)", () => {
    const s = seedState({ itemSales: { 81: -2 } });
    expect(itemStock(s, 81, 100)).toBe(ITEM_STOCK_CODE.SEALED);
  });
  it("SOLD_OUT when ITEMSALES == -1 (ERB 19)", () => {
    const s = seedState({ itemSales: { 81: -1 } });
    expect(itemStock(s, 81, 100)).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("NO_MONEY when MONEY < unitPrice (ERB 21)", () => {
    const s = seedState({ money: 50 });
    expect(itemStock(s, 40, 300)).toBe(ITEM_STOCK_CODE.NO_MONEY); // 50 < 300
  });
  it("AT_CAP when ITEM >= 999 (ERB 23)", () => {
    const s = seedState({ items: { 40: 999 } });
    expect(itemStock(s, 40, 300)).toBe(ITEM_STOCK_CODE.AT_CAP);
  });
  it("OK for a normal purchasable item", () => {
    expect(itemStock(seedState({ money: 1000 }), 40, 300)).toBe(ITEM_STOCK_CODE.OK);
  });
  it("sealed beats sold-out beats money beats cap (era order)", () => {
    // -2 checked before -1 before money before cap.
    expect(itemStock(seedState({ money: 0, itemSales: { 81: -2 } }), 81, 300)).toBe(ITEM_STOCK_CODE.SEALED);
    expect(itemStock(seedState({ money: 0, itemSales: { 81: -1 } }), 81, 300)).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("refreshes unlimited stock from catalog rules for legacy sold-out items", () => {
    const state = seedState({ itemSales: { 215: -1 } });
    expect(shopBuy(state, 215, 1).ok).toBe(true);
    expect(itemCount(state, 215)).toBe(1);
  });
});

describe("state/shop — shopBuy infinite (消耗品, @ITEM_MATOMEGAI bulk)", () => {
  it("uses the active souvenir sale for both affordability and debit", () => {
    const s = seedState({ money: 150, items: {}, itemSales: {} });
    s.master.location = "人間之里:小料理屋";
    // `FLAG:土産屋特価売り` holds `100 + MAIN_MAP` after the daily reset
    // (`DAIRY_EV27 半額セール.ERB:22-23` compares `% 100` against `MAIN_MAP`),
    // and 人間之里 is map 2.
    s.flagStore[872] = 102;
    const r = shopBuy(s, 40, 1);
    expect(r.ok).toBe(true);
    expect(r.unitPrice).toBe(150);
    expect(r.total).toBe(150);
    expect(s.money).toBe(0);
  });

  it("buys 3 潤滑液: money -900, items +3, itemSales unchanged (infinite)", () => {
    const s = seedState({ money: 10000 });
    const r = shopBuy(s, 40, 3);
    expect(r.ok).toBe(true);
    expect(r.unitPrice).toBe(300);
    expect(r.total).toBe(900);
    expect(s.money).toBe(9100);
    expect(itemCount(s, 40)).toBe(3);
    expect(s.itemSales ?? {}).toEqual({}); // infinite → not persisted
  });
  it("applies per-unit discount BEFORE ×qty (era truncation point)", () => {
    // 潤滑液 300, discount 10 → unitPrice trunc(300*90/100)=270; 3 → 810.
    const s = seedState({ money: 10000 });
    const r = shopBuy(s, 40, 3, 10);
    expect(r.unitPrice).toBe(270);
    expect(r.total).toBe(810);
    expect(s.money).toBe(9190);
  });
  it("NO_MONEY when bulk total exceeds money (after per-unit gate passes)", () => {
    // Per-unit: money 500 ≥ unitPrice 300 → OK. Bulk 3: 900 > 500 → NO_MONEY.
    const s = seedState({ money: 500 });
    const r = shopBuy(s, 40, 3);
    expect(r.ok).toBe(false);
    expect(r.code).toBe(ITEM_STOCK_CODE.NO_MONEY);
    expect(s.money).toBe(500); // unchanged
    expect(itemCount(s, 40)).toBe(0);
  });
});

describe("state/shop — shopBuy limited (食材, stock decrements)", () => {
  it("buys 3 平价食材: stock 10 → 7, money -900, items +3", () => {
    const s = seedState({ money: 10000, itemSales: { 81: 10 } });
    const r = shopBuy(s, 81, 3);
    expect(r.ok).toBe(true);
    expect(r.total).toBe(900);
    expect(s.itemSales![81]).toBe(7);
    expect(itemCount(s, 81)).toBe(3);
  });
  it("depleted limited item → ITEMSALES = -1 (mirrors SALES refresh)", () => {
    const s = seedState({ money: 10000, itemSales: { 81: 3 } });
    const r = shopBuy(s, 81, 3);
    expect(r.ok).toBe(true);
    expect(s.itemSales![81]).toBe(-1); // 3 - 3 = 0 → -1
    // Next stock check → SOLD_OUT.
    expect(itemStock(s, 81, 300)).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("a depleted limited item can't be bought again", () => {
    const s = seedState({ money: 10000, itemSales: { 81: -1 } });
    const r = shopBuy(s, 81, 1);
    expect(r.ok).toBe(false);
    expect(r.code).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
});

describe("state/shop — shopBuy unique (素質, @SHOP_ASK single)", () => {
  it("buys 昆虫采集套装 once: money -7000, items +1, ITEMSALES = -1", () => {
    const s = seedState({ money: 10000 });
    const r = shopBuy(s, 25, 1);
    expect(r.ok).toBe(true);
    expect(r.total).toBe(7000);
    expect(s.money).toBe(3000);
    expect(itemCount(s, 25)).toBe(1);
    expect(s.itemSales![25]).toBe(-1);
    expect(shopBuy(s, 25, 1).code).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("buys 【技巧UP】 repeatedly until the stat cap, without granting an inventory item", () => {
    const s = seedState({ money: 15000, itemSales: { 63: -1 } });
    s.master.state.ABL[ABL_ID.技巧] = 3;
    const r = shopBuy(s, 63, 1);
    expect(r.ok).toBe(true);
    expect(r.total).toBe(5000);
    expect(s.money).toBe(10000);
    expect(itemCount(s, 63)).toBe(0);
    expect(s.master.state.ABL[ABL_ID.技巧]).toBe(4);
    expect(shopBuy(s, 63, 1).ok).toBe(true);
    expect(s.master.state.ABL[ABL_ID.技巧]).toBe(5);
    expect(shopBuy(s, 63, 1).code).toBe(ITEM_STOCK_CODE.SEALED);
    expect(s.money).toBe(5000);
  });
  it("buys the upstream fishing rod once so COM621 can initialize fishing gear", () => {
    const s = seedState({ money: 5000 });
    const r = shopBuy(s, 37, 1);
    expect(r.ok).toBe(true);
    expect(r.total).toBe(3000);
    expect(itemCount(s, 37)).toBe(1);
    expect(s.itemSales![37]).toBe(-1);
    expect(shopBuy(s, 37, 1).code).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("a unique item already bought is SOLD_OUT", () => {
    const s = seedState({ money: 10000, items: { 25: 1 } });
    expect(shopBuy(s, 25, 1).code).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("reopens consumed single-purchase gifts and umbrellas but rejects bulk orders", () => {
    const s = seedState({ money: 99999, items: { 140: 2 }, itemSales: { 36: -1, 94: -1 } });
    expect(shopBuy(s, 36, 2).ok).toBe(false);
    expect(itemCount(s, 140)).toBe(2);
    expect(shopBuy(s, 36, 1).ok).toBe(true);
    expect(itemCount(s, 36)).toBe(1);
    expect(itemCount(s, 140)).toBe(0);
    expect(shopBuy(s, 94, 1).ok).toBe(true);
  });
  it("rejects limited-stock overbuy without taking money", () => {
    const s = seedState({ money: 10000, itemSales: { 81: 2 } });
    expect(shopBuy(s, 81, 3).code).toBe(ITEM_STOCK_CODE.SOLD_OUT);
    expect(s.money).toBe(10000);
    expect(itemCount(s, 81)).toBe(0);
    expect(s.itemSales![81]).toBe(2);
  });
});

describe("state/shop — shopBuy gates (cap, no-item, no-op)", () => {
  it("AT_CAP when ITEM + qty > 999 (ERB 277, reject — not partial-clamp)", () => {
    // @ITEM_CARTON's partial-clamp is deferred; @ITEM_MATOMEGAI rejects.
    const s = seedState({ money: 999999, items: { 40: 998 } });
    const r = shopBuy(s, 40, 5); // 998 + 5 = 1003 > 999
    expect(r.ok).toBe(false);
    expect(r.code).toBe(ITEM_STOCK_CODE.AT_CAP);
    expect(itemCount(s, 40)).toBe(998); // unchanged
    expect(s.money).toBe(999999);
  });
  it("buying exactly to the cap (998 + 1) succeeds", () => {
    const s = seedState({ money: 999999, items: { 40: 998 } });
    const r = shopBuy(s, 40, 1);
    expect(r.ok).toBe(true);
    expect(itemCount(s, 40)).toBe(999);
  });
  it("NO_ITEM for a non-catalog id", () => {
    const s = seedState();
    expect(shopBuy(s, 9999, 1).code).toBe(ITEM_STOCK_CODE.NO_ITEM);
  });
  it("qty <= 0 is a no-op success", () => {
    const s = seedState({ money: 1000 });
    const r = shopBuy(s, 40, 0);
    expect(r.ok).toBe(true);
    expect(r.total).toBe(0);
    expect(s.money).toBe(1000);
  });
});

describe("state/shop — restock (@お店に入荷)", () => {
  it("fresh stock: -1 or 0 → amount", () => {
    const s1 = seedState({ itemSales: { 81: 0 } });
    restock(s1, 81, 10, 20);
    expect(s1.itemSales![81]).toBe(10);
    const s2 = seedState({ itemSales: { 81: -1 } });
    restock(s2, 81, 10, 20);
    expect(s2.itemSales![81]).toBe(10);
  });
  it("clamps to maxStock: min(cur + amount, max)", () => {
    const s = seedState({ itemSales: { 81: 5 } });
    restock(s, 81, 7, 10); // 5 + 7 = 12 → min(12, 10) = 10
    expect(s.itemSales![81]).toBe(10);
  });
  it("over-stock: cur >= maxStock → no-op", () => {
    const s = seedState({ itemSales: { 81: 10 } });
    restock(s, 81, 5, 10);
    expect(s.itemSales![81]).toBe(10);
  });
  it("seeds a missing itemSales map lazily", () => {
    const s = seedState(); // no itemSales
    restock(s, 81, 10, 20);
    expect(s.itemSales![81]).toBe(10);
  });
});

describe("state/shop — purity", () => {
  it("shopBuy does not mutate a state the caller kept pristine (clone first)", () => {
    const original = seedState({ money: 10000 });
    const snap = JSON.stringify(original);
    const work = JSON.parse(snap) as typeof original;
    shopBuy(work, 40, 3);
    expect(JSON.stringify(original)).toBe(snap); // original untouched
    expect(itemCount(work, 40)).toBe(3); // work mutated
  });
});

describe("state/shop — 恢复药/食品/其他 catalog (COMF490 acquire→consume loop)", () => {
  it("every COMF490-modelled consumable is purchasable (acquire path exists)", () => {
    const ids = new Set(SHOP_CATALOG.map((e) => e.id));
    // COMF490 MASTER_CONSUMABLES 30 个（甜点6 + 恢复药12 + 食品果物 + 其他）.
    for (const id of [
      120, 121, 122, 123, 212, 213, // 甜点
      500, 501, 502, 503, 505, 506, 507, 508, 509, 510, 511, 512, // 恢复药
      352, 364, 550, 576, 626, 628, 630, 665, 669, // 食品果物
      215, 216, 514, 721, // 其他
    ]) {
      expect(ids, `item ${id} should be buyable`).toContain(id);
    }
  });
  it("恢复药 prices match CSV/Item.csv", () => {
    expect(catalogEntry(500)!.price).toBe(100); // 青汁
    expect(catalogEntry(502)!.price).toBe(10000); // 精力剤
    expect(catalogEntry(503)!.price).toBe(5000); // 大回復薬
    expect(catalogEntry(505)!.price).toBe(15000); // 流星群Ｘ
    expect(catalogEntry(511)!.price).toBe(30000); // 万能药
    expect(catalogEntry(512)!.price).toBe(50000); // 仙丹
  });
  it("甜点 120-123/212/213 now have a purchase path (solves use-without-acquire)", () => {
    for (const id of [120, 121, 122, 123, 212, 213]) {
      expect(catalogEntry(id), `item ${id} purchasable`).toBeDefined();
    }
  });
});

describe("state/shop — 素質 conditional gate + post-buy side effects (ITEMDATA 購入)", () => {
  it("63 技巧UP: +1 ABL技巧; sealed once 技巧 >= 5", () => {
    const s = seedState();
    expect(shopBuy(s, 63, 1).ok).toBe(true);
    expect(s.master.state.ABL[ABL_ID.技巧]).toBe(1);
    s.master.state.ABL[ABL_ID.技巧] = 5;
    expect(itemStock(s, 63, 5000)).toBe(ITEM_STOCK_CODE.SEALED);
  });
  it("62 禁断的知識: grants TALENT 144; re-buy sold out", () => {
    const s = seedState({ money: 100000 });
    expect(shopBuy(s, 62, 1).ok).toBe(true);
    expect(s.master.state.TALENT[TALENT_ID.禁断的知識]).toBe(1);
    expect(itemStock(s, 62, 80000)).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("64 技巧DOWN: -1 ABL技巧; sealed when 技巧 == 0", () => {
    const s = seedState();
    s.master.state.ABL[ABL_ID.技巧] = 2;
    expect(shopBuy(s, 64, 1).ok).toBe(true);
    expect(s.master.state.ABL[ABL_ID.技巧]).toBe(1);
    s.master.state.ABL[ABL_ID.技巧] = 0;
    expect(itemStock(s, 64, 0)).toBe(ITEM_STOCK_CODE.SEALED);
  });
  it("66 汚臭耐性UP +1 TALENT; 67 DOWN -1", () => {
    const s = seedState();
    shopBuy(s, 66, 1);
    expect(s.master.state.TALENT[TALENT_ID.汚臭耐性]).toBe(1);
    shopBuy(s, 67, 1);
    expect(s.master.state.TALENT[TALENT_ID.汚臭耐性]).toBe(0);
  });
  it("68 施虐狂DOWN: -1 施虐属性 + JUEL 優越 reset + EXP penalty (200)", () => {
    const s = seedState();
    s.master.state.ABL[ABL_ID.施虐属性] = 3;
    s.master.state.JUEL[PALAM_ID.優越] = 500;
    s.master.state.EXP[EXP_ID.嗜虐快楽経験] = 300;
    expect(shopBuy(s, 68, 1).ok).toBe(true);
    expect(s.master.state.ABL[ABL_ID.施虐属性]).toBe(2);
    expect(s.master.state.JUEL[PALAM_ID.優越]).toBe(0);
    expect(s.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(100);
  });
  it("69 受虐狂DOWN: -1 受虐属性", () => {
    const s = seedState();
    s.master.state.ABL[ABL_ID.受虐属性] = 1;
    expect(shopBuy(s, 69, 1).ok).toBe(true);
    expect(s.master.state.ABL[ABL_ID.受虐属性]).toBe(0);
  });
});

describe("state/shop — 调教道具 (河童道具屋)", () => {
  it("catalog covers 装备型(0-27+补充) + 消耗型(40/41/42/91/250/252)", () => {
    for (const id of [0, 1, 2, 3, 4, 5, 10, 11, 12, 15, 16, 20, 23, 27]) {
      expect(catalogEntry(id), `装备 item ${id}`).toBeDefined();
    }
    for (const id of [40, 41, 42, 250, 252]) {
      expect(catalogEntry(id), `消耗 item ${id}`).toBeDefined();
    }
    // 6/17/21/22/91 为闭合 46/106/184/186/192 环入店 (Item.csv 注释项, 现代化偏差).
    for (const id of [6, 17, 21, 22, 91]) {
      expect(catalogEntry(id), `补充 item ${id}`).toBeDefined();
    }
    // 46 蜡烛 / 43 录像带 原版未实装 — 不在此.
    expect(catalogEntry(46)).toBeUndefined();
    expect(catalogEntry(43)).toBeUndefined();
  });
  it("装备型 dynamic gate: 已有 → SOLD_OUT; 用掉后可再买 (ITEMDATA IF ITEM RETURN -1)", () => {
    const owned = seedState({ items: { 0: 1 } });
    expect(itemStock(owned, 0, 3000)).toBe(ITEM_STOCK_CODE.SOLD_OUT);
    const fresh = seedState();
    expect(itemStock(fresh, 0, 3000)).toBe(ITEM_STOCK_CODE.OK);
    expect(shopBuy(fresh, 0, 1).ok).toBe(true);
    expect(itemCount(fresh, 0)).toBe(1);
    // 再次购买 → 已有 → SOLD_OUT (salesGate).
    expect(itemStock(fresh, 0, 3000)).toBe(ITEM_STOCK_CODE.SOLD_OUT);
  });
  it("媚薬/利尿剤 gated by 教養 >= 2 (原版 SALES 条件)", () => {
    const s = seedState();
    expect(itemStock(s, 41, 3000)).toBe(ITEM_STOCK_CODE.SEALED);
    expect(itemStock(s, 42, 3000)).toBe(ITEM_STOCK_CODE.SEALED);
    s.master.state.ABL[ABL_ID.教養] = 2;
    expect(itemStock(s, 41, 3000)).toBe(ITEM_STOCK_CODE.OK);
    expect(itemStock(s, 42, 3000)).toBe(ITEM_STOCK_CODE.OK);
  });
  it("调教道具价格 match Item.csv", () => {
    expect(catalogEntry(0)!.price).toBe(3000); // 跳蛋
    expect(catalogEntry(1)!.price).toBe(9000); // 電動按摩棒
    expect(catalogEntry(12)!.price).toBe(20000); // 穿戴式假陰茎
    expect(catalogEntry(15)!.price).toBe(15000); // 眼罩
    expect(catalogEntry(40)!.price).toBe(300); // 潤滑液
    expect(catalogEntry(250)!.price).toBe(5000); // 催情薬
    expect(catalogEntry(252)!.price).toBe(3000); // 睡眠薬
    expect(catalogEntry(6)!.price).toBe(4500); // 後庭拉珠
    expect(catalogEntry(17)!.price).toBe(15000); // 口球
    expect(catalogEntry(21)!.price).toBe(15000); // 大鏡
    expect(catalogEntry(22)!.price).toBe(6000); // 项圈
    expect(catalogEntry(91)!.price).toBe(50000); // 排卵誘発剤
  });
});

describe("state/shop — 料理原料补生产 (Slice 4)", () => {
  it("事件料 701/712/923 入食料品店 614 + catalog", () => {
    for (const id of [701, 712, 923]) {
      expect(catalogEntry(id), `catalog ${id}`).toBeDefined();
    }
    const food = VILLAGE_SHOPS.find((v) => v.commandNo === 614)!;
    for (const id of [701, 712, 923]) {
      expect(food.itemIds).toContain(id);
    }
  });
});
