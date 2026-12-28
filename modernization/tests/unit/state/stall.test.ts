/**
 * Phase 7.5 (§3C) — `runtime/state/stall.ts` pure-mechanics tests.
 *
 * Pins the base-algorithm port of `COMF447 露店を開く.ERB`'s sell half:
 *   - `itemSellable` (ERB 2-11): the CASE ranges.
 *   - `itemPrice`: real `CSV/Item.csv` prices for sellable ids, 0 default.
 *   - `stallSpot` (ERB 793-882): 神社境内→1, 人里中央広場→3, else 0.
 *   - `merchantPower` (ERB 345): 話術*25 + 教養*10 (幸運/assistant deferred).
 *   - `stallShopperBase` (ERB 891-986): per-spot base roll (spot 1 / 3).
 *   - `stallPriceSet` (ERB 1065-1179): 利率 + 補正価格 + flat adds + spot bonus,
 *     `購入額 = trunc(補正*qty*利率/100)`.
 *   - `runStall` (ERB 360-671): the 来客 sale loop + money/item/time/downbase/exp
 *     settlement, with a constant-RNG hand-traced fixture.
 *   - `shopSell`: atomic item→money primitive (reverse of shopBuy).
 *
 * Numbers hand-computed from the ERB. Calendar/weather/festival corrections,
 * 酒类招呼, 贩售事件, assistant, interactive picker are deferred (see stall.ts
 * header) — not tested here.
 */

import { describe, it, expect } from "vitest";
import {
  itemSellable,
  itemPrice,
  stallSpot,
  merchantPower,
  stallShopperBase,
  stallPriceSet,
  runStall,
  shopSell,
  type StallRng,
  type StallLineupEntry,
} from "../../../runtime/state/stall.js";
import { ABL_ID } from "../../../runtime/state/settlement.js";
import { setStallItemNames } from "../../../runtime/state/stall-performance.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

/**
 * Constant RNG: `int(n)` always returns `min(k, n-1)` (clamped into [0,n)).
 * Deterministic + fully traceable — every `RAND:n` in the port returns the
 * same value, so hand-computation is closed-form per call.
 */
function constRng(k: number): StallRng {
  return { int: (n) => (n <= 0 ? 0 : Math.min(k, n - 1)) };
}

/** Master at `人間之里:中央広場` (stall spot 3) with 話術/教養 → merchantPower. */
function seedStallState(talk: number, kyo: number) {
  const s = buildEmptyGameState();
  s.master.location = "人間之里:中央広場";
  s.master.state.ABL[ABL_ID.話術技能] = talk;
  s.master.state.ABL[ABL_ID.教養] = kyo;
  return s;
}

// ---------------------------------------------------------------------------
// itemSellable (ERB 2-11)
// ---------------------------------------------------------------------------

describe("state/stall — itemSellable (ERB 2-11)", () => {
  it("271-276 (触媒/符咒) sellable", () => {
    for (let id = 271; id <= 276; id++) expect(itemSellable(id)).toBe(true);
  });
  it("351-398 (野菜) sellable", () => {
    expect(itemSellable(351)).toBe(true);
    expect(itemSellable(398)).toBe(true);
  });
  it("500-512 (薬水/飲料) sellable", () => {
    expect(itemSellable(500)).toBe(true);
    expect(itemSellable(512)).toBe(true);
  });
  it("600/611/616 (菌菇/山菜/山芋) sellable", () => {
    expect(itemSellable(600)).toBe(true);
    expect(itemSellable(611)).toBe(true);
    expect(itemSellable(616)).toBe(true);
  });
  it("626-629 (树莓/蜂蜜/木通果/竹笋) sellable", () => {
    for (let id = 626; id <= 629; id++) expect(itemSellable(id)).toBe(true);
  });
  it("700-708 (肉/魚) sellable", () => {
    expect(itemSellable(700)).toBe(true);
    expect(itemSellable(708)).toBe(true);
  });
  it("non-sellable ids return false", () => {
    expect(itemSellable(0)).toBe(false); // 跳蛋 (toy)
    expect(itemSellable(40)).toBe(false); // 潤滑液 (消耗品, shop-only)
    expect(itemSellable(81)).toBe(false); // 平价食材
    expect(itemSellable(599)).toBe(false); // gap before 600
    expect(itemSellable(630)).toBe(false); // gap after 629
    expect(itemSellable(709)).toBe(false); // gap after 708
  });
});

// ---------------------------------------------------------------------------
// itemPrice (CSV/Item.csv)
// ---------------------------------------------------------------------------

describe("state/stall — itemPrice (CSV/Item.csv)", () => {
  it("known prices for sellable items", () => {
    expect(itemPrice(600)).toBe(100); // 普通的菌菇
    expect(itemPrice(611)).toBe(10); // 山菜
    expect(itemPrice(500)).toBe(100); // 青汁
    expect(itemPrice(512)).toBe(50000); // 仙丹
    expect(itemPrice(276)).toBe(50); // 符咒
    expect(itemPrice(708)).toBe(200); // 好吃的魚
  });
  it("unknown / non-Item.csv ids read 0 (era ITEMPRICE default)", () => {
    expect(itemPrice(700)).toBe(0); // in sellable range but absent from Item.csv
    expect(itemPrice(704)).toBe(0); // gap
    expect(itemPrice(9999)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// stallSpot (ERB 793-882)
// ---------------------------------------------------------------------------

describe("state/stall — stallSpot (ERB 793-882)", () => {
  it("神社:境内 → 1 (博麗神社境内)", () => {
    expect(stallSpot("神社:境内")).toBe(1);
  });
  it("人間之里:中央広場 → 3 (人里中央広場)", () => {
    expect(stallSpot("人間之里:中央広場")).toBe(3);
  });
  it("non-stall locations → 0 (spots 2/4-14 defer with their maps)", () => {
    expect(stallSpot("神社:居間")).toBe(0);
    expect(stallSpot("人間之里")).toBe(0); // 門, not 広場
    expect(stallSpot("鎮守之森")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// merchantPower (ERB 345-354)
// ---------------------------------------------------------------------------

describe("state/stall — merchantPower (ERB 345)", () => {
  it("話術*25 + 教養*10 (solo; 幸運補正*10 deferred → 0)", () => {
    expect(merchantPower(seedStallState(2, 0))).toBe(50);
    expect(merchantPower(seedStallState(0, 4))).toBe(40);
    expect(merchantPower(seedStallState(3, 3))).toBe(75 + 30); // 105
  });
  it("0 at 話術0/教養0 (assistant combine deferred)", () => {
    expect(merchantPower(seedStallState(0, 0))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// stallShopperBase (ERB 891-986) — per-spot base roll, no corrections
// ---------------------------------------------------------------------------

describe("state/stall — stallShopperBase (ERB 891-986)", () => {
  it("spot 1 (神社): RAND:5 → 0..4 (constRng floors it)", () => {
    expect(stallShopperBase(1, constRng(0))).toBe(0);
    expect(stallShopperBase(1, constRng(4))).toBe(4);
  });
  it("spot 3 (人里): MAX(RAND:35, 10) → floored at 10", () => {
    expect(stallShopperBase(3, constRng(0))).toBe(10); // max(0,10)
    expect(stallShopperBase(3, constRng(5))).toBe(10); // max(5,10)
    expect(stallShopperBase(3, constRng(20))).toBe(20); // max(20,10)
  });
  it("unmapped spot → 0", () => {
    expect(stallShopperBase(2, constRng(20))).toBe(0);
    expect(stallShopperBase(0, constRng(20))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// stallPriceSet (ERB 1065-1179)
// ---------------------------------------------------------------------------

describe("state/stall — stallPriceSet (ERB 1065-1179)", () => {
  // Hand-computed: power=50, item 500 (price 100), spot 1 (no bonus).
  //   補正 = trunc(100/2) = 50; flat +150 → 200; spot 1 no bonus.
  //   利率 = MAX(RAND:50, trunc(50/2)=25); constRng(1) → MAX(1,25)=25.
  //   購入額 = trunc(200 * 1 * 25 / 100) = 50.
  it("item 500 qty 1 spot 1: flat +150, 利率 25 → 50", () => {
    const r = stallPriceSet(50, 500, 1, 1, constRng(1));
    expect(r.rate).toBe(25);
    expect(r.total).toBe(50);
  });

  // Hand-computed: power=50, item 600 (price 100), spot 3 (人里, mountain +30%).
  //   補正 = 50; flat +150 → 200; spot 3 mountain(600) → trunc(200*1.3)=260.
  //   利率 = 25 (as above).
  //   購入額 = trunc(260 * 1 * 25 / 100) = 65.
  it("item 600 qty 1 spot 3: flat +150 + mountain×1.3, 利率 25 → 65", () => {
    const r = stallPriceSet(50, 600, 1, 3, constRng(1));
    expect(r.total).toBe(65);
  });

  // Hand-computed: power=50, item 600, qty 2, spot 3.
  //   購入額 = trunc(260 * 2 * 25 / 100) = trunc(13000/100) = 130.
  it("item 600 qty 2 spot 3 → 130 (scales with qty)", () => {
    expect(stallPriceSet(50, 600, 2, 3, constRng(1)).total).toBe(130);
  });

  // 利率 high-roll: power=50, constRng(40) → MAX(40, 25)=40.
  //   購入額 = trunc(200 * 1 * 40 / 100) = 80.
  it("利率 high-roll raises 購入額 (power 50, int→40 → 利率 40)", () => {
    expect(stallPriceSet(50, 500, 1, 1, constRng(40)).total).toBe(80);
  });

  // power>200 branch: 利率 = MAX(RAND:power, power/3).
  //   power=300, constRng(0) → MAX(0, 100)=100.
  //   補正 item 500 = 200; 購入額 = trunc(200*1*100/100)=200.
  it("power>200 利率 branch: MAX(RAND:power, power/3)", () => {
    expect(stallPriceSet(300, 500, 1, 1, constRng(0)).rate).toBe(100);
    expect(stallPriceSet(300, 500, 1, 1, constRng(0)).total).toBe(200);
  });

  it("power floored at 1 (利率 MAX(RAND:1, 0)=0 → 購入額 0)", () => {
    expect(stallPriceSet(0, 500, 1, 1, constRng(0)).total).toBe(0);
  });

  // spot 8 (玄武之澤): きゅうり(361) ×2.5, 魚(707/708) ×0.5.
  //   item 361 price 3000: 補正=1500, no flat add for 361, ×2.5 → 3750.
  //   利率 25, qty 1 → trunc(3750*25/100)=trunc(93750/100)=937.
  it("spot 8 location bonus: 361 ×2.5", () => {
    expect(stallPriceSet(50, 361, 1, 8, constRng(1)).total).toBe(937);
  });
  //   item 708 price 200: 補正=100, flat +350 → 450, ×0.5 → 225.
  //   利率 25 → trunc(225*25/100)=trunc(5625/100)=56.
  it("spot 8 location penalty: 708 ×0.5 (after flat +350)", () => {
    expect(stallPriceSet(50, 708, 1, 8, constRng(1)).total).toBe(56);
  });
});

// ---------------------------------------------------------------------------
// runStall (ERB 360-671) — full sale loop + settlement
// ---------------------------------------------------------------------------

describe("state/stall — runStall (ERB 360-671)", () => {
  // Hand-traced fixture (constRng(1), power=50, spot 3, item 600 ×5):
  //   visitors = MAX(int(35)=1, 10) = 10.
  //   Per-visitor (pickSlot→slot 1, batch=max(int5+int5,1)=2, 利率=25,
  //   購入額/trunc(260*batch*25/100)=130 for batch 2, 65 for batch 1):
  //     v0: batch 2 → sold 2, +130
  //     v1: batch 2 → sold 4, +130
  //     v2: batch 2 clamped to remaining 1 → sold 5, +65
  //     v3: allSoldOut → break
  //   totalYen = 130+130+65 = 325.
  //   Settlement: MONEY += 325; ITEM[600] -= 5 (removed); TIME += 10;
  //   DOWNBASE 体力 = MAX(150,150)=150, 気力 = MAX(200,200)=200;
  //   EXP:会話経験 += min(10,60)=10; 教養0≤3 → 学習経験 += 1.
  it("sells out item 600 ×5 over 3 visitors, settles money/item/time/exp", () => {
    const s = seedStallState(2, 0); // power 50
    s.items = { 600: 5 };
    s.money = 1000;
    s.master.state.BASE[0] = 2000; // 体力
    s.master.state.BASE[1] = 2000; // 気力

    const lineup: StallLineupEntry[] = [{ id: 600, qty: 5 }];
    const r = runStall(s, lineup, 3, constRng(1));

    expect(r.visitors).toBe(10);
    expect(r.slots).toHaveLength(1);
    expect(r.slots[0]!.sold).toBe(5);
    expect(r.totalYen).toBe(325);
    expect(r.success).toBe(1);
    expect(r.yenFlag).toBe(325);
    // Settlement.
    expect(s.money).toBe(1000 + 325);
    expect(s.items[600] ?? 0).toBe(0); // removeItem deletes the key at 0
    expect(s.time.tickValue).toBe(10); // TIME += 来客数
    expect(s.master.state.BASE[0]).toBe(2000 - 150); // 体力
    expect(s.master.state.BASE[1]).toBe(2000 - 200); // 気力
    expect(s.master.state.EXP[71] ?? 0).toBe(10); // 会話経験
    expect(s.master.state.EXP[75] ?? 0).toBe(1); // 学習経験 (教養0≤3)
  });

  it("no sellable stock → 0 yen, success 0, but still pays time/downbase", () => {
    const s = seedStallState(2, 0);
    s.money = 1000;
    s.master.state.BASE[0] = 2000;
    s.master.state.BASE[1] = 2000;
    const r = runStall(s, [], 3, constRng(1));
    expect(r.totalYen).toBe(0);
    expect(r.success).toBe(0);
    expect(r.visitors).toBe(10); // 来客数 still rolled
    expect(s.money).toBe(1000); // no money change
    expect(s.time.tickValue).toBe(10); // TIME still advances
    expect(s.master.state.BASE[0]).toBe(2000 - 150); // downbase still applies
  });

  it("filters non-sellable + zero-qty entries from the lineup", () => {
    const s = seedStallState(2, 0);
    s.items = { 600: 3, 40: 2, 611: 0 }; // 40 not sellable, 611 qty 0
    const r = runStall(s, [
      { id: 600, qty: 3 },
      { id: 40, qty: 2 }, // dropped (not sellable)
      { id: 611, qty: 0 }, // dropped (qty 0)
    ], 3, constRng(1));
    expect(r.slots).toHaveLength(1);
    expect(r.slots[0]!.id).toBe(600);
  });

  it("caps the lineup at 9 slots (ERB GoodsID:1-9)", () => {
    const s = seedStallState(2, 0);
    s.items = {};
    const lineup: StallLineupEntry[] = [];
    for (let id = 500; id < 520; id++) {
      s.items[id] = 1;
      lineup.push({ id, qty: 1 });
    }
    const r = runStall(s, lineup, 3, constRng(1));
    expect(r.slots.length).toBeLessThanOrEqual(9);
  });
});

// ---------------------------------------------------------------------------
// shopSell — atomic item→money primitive
// ---------------------------------------------------------------------------

describe("state/stall — shopSell (reverse of shopBuy)", () => {
  it("sells qty of a sellable item at the stall price", () => {
    const s = seedStallState(2, 0); // power 50
    s.items = { 600: 10 };
    s.money = 1000;
    // stallPriceSet(50, 600, 3, 3): 補正 200→260 (mountain), 利率 25
    //   → trunc(260*3*25/100) = trunc(19500/100) = 195.
    const r = shopSell(s, 600, 3, 3, constRng(1));
    expect(r.ok).toBe(true);
    expect(r.total).toBe(195);
    expect(r.qty).toBe(3);
    expect(s.money).toBe(1000 + 195);
    expect(s.items[600]).toBe(7);
  });

  it("clamps qty to owned stock", () => {
    const s = seedStallState(2, 0);
    s.items = { 600: 2 };
    s.money = 1000;
    const r = shopSell(s, 600, 10, 3, constRng(1));
    expect(r.ok).toBe(true);
    expect(r.qty).toBe(2);
    expect(s.items[600] ?? 0).toBe(0);
  });

  it("fails on no_spot (stallSpot 0)", () => {
    const s = seedStallState(2, 0);
    s.items = { 600: 5 };
    const r = shopSell(s, 600, 1, 0, constRng(1));
    expect(r.ok).toBe(false);
    expect(r.code).toBe("no_spot");
  });

  it("fails on not_sellable", () => {
    const s = seedStallState(2, 0);
    s.items = { 40: 5 }; // 潤滑液, not sellable
    const r = shopSell(s, 40, 1, 3, constRng(1));
    expect(r.ok).toBe(false);
    expect(r.code).toBe("not_sellable");
  });

  it("fails on no_stock", () => {
    const s = seedStallState(2, 0);
    s.items = {};
    const r = shopSell(s, 600, 1, 3, constRng(1));
    expect(r.ok).toBe(false);
    expect(r.code).toBe("no_stock");
  });

  it("qty <= 0 is a no-op success", () => {
    const s = seedStallState(2, 0);
    s.items = { 600: 5 };
    s.money = 1000;
    const r = shopSell(s, 600, 0, 3, constRng(1));
    expect(r.ok).toBe(true);
    expect(r.code).toBe("noop");
    expect(r.total).toBe(0);
    expect(s.money).toBe(1000);
    expect(s.items[600]).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// runStall — 来客演出 (performance beats; presentation-only RNG)
// ---------------------------------------------------------------------------

describe("state/stall — performance beats (stall-performance seam)", () => {
  it("performance is opt-in: the settlement result is identical with and without a performance RNG", () => {
    const lineup: StallLineupEntry[] = [{ id: 600, qty: 5 }, { id: 611, qty: 8 }];
    const withFlavor = runStall(seedStallState(2, 0), lineup, 3, constRng(1), constRng(2));
    const withoutFlavor = runStall(seedStallState(2, 0), lineup, 3, constRng(1));
    expect(withoutFlavor.performance).toEqual([]);
    expect({
      visitors: withFlavor.visitors,
      totalYen: withFlavor.totalYen,
      slots: withFlavor.slots,
      success: withFlavor.success,
      yenFlag: withFlavor.yenFlag,
    }).toEqual({
      visitors: withoutFlavor.visitors,
      totalYen: withoutFlavor.totalYen,
      slots: withoutFlavor.slots,
      success: withoutFlavor.success,
      yenFlag: withoutFlavor.yenFlag,
    });
  });

  it("emits the ERB beat sequence: greeting → (noSale | shopperCome+sold) → closing → summary", () => {
    setStallItemNames({ 600: "普通的菌菇", 611: "山菜" });
    try {
      // constRng(1): visitors = MAX(RAND:35=1, 10) = 10; pickSlot RAND:7=1 →
      // slot 1; batch bands hit constRng(1) → 1; rate RAND:power=1.
      const result = runStall(
        seedStallState(2, 0),
        [{ id: 600, qty: 5 }, { id: 611, qty: 8 }],
        3,
        constRng(1),
        constRng(0),
      );
      expect(result.performance.length).toBeGreaterThan(0);
      expect(result.performance[0]).toMatchObject({ kind: "greeting" });
      // Every beat is one of the known kinds, closing/summary come last.
      const kinds = result.performance.map((beat) => beat.kind);
      expect(kinds).toContain("closing");
      expect(kinds.lastIndexOf("greeting")).toBeLessThan(kinds.indexOf("closing"));
      expect(result.performance.at(-1)).toMatchObject({ kind: "summary" });
      expect(result.performance.filter((b) => b.kind === "summary").map((b) => b.text))
        .toContain("这次摆摊的成果…");
      // Sale beats carry structured fields.
      const sold = result.performance.find((beat) => beat.kind === "sold");
      if (sold) {
        expect(sold.itemId).toBe(600);
        expect(sold.yen).toBeGreaterThan(0);
        expect(sold.text).toContain("个、以");
      }
    } finally {
      setStallItemNames(null);
    }
  });

  it("summary names slots and closes with the money line (ERB 593-624)", () => {
    setStallItemNames({ 600: "普通的菌菇" });
    try {
      // constRng with 0 int everywhere: visitors 10, pickSlot RAND:7 → 0 =
      // no sale for every visitor → all noSale, nothing sold.
      const result = runStall(
        seedStallState(2, 0),
        [{ id: 600, qty: 5 }],
        3,
        { int: () => 0 },
        { int: () => 0 },
      );
      expect(result.totalYen).toBe(0);
      const texts = result.performance.map((beat) => beat.text);
      expect(texts).toContain("　普通的菌菇完全卖不出去…");
      expect(texts).toContain("完全没赚到钱…");
      expect(texts).toContain("差不多也该收摊了");
    } finally {
      setStallItemNames(null);
    }
  });
});
