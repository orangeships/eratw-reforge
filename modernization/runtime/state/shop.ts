/**
 * ITEMDATA / SHOP_ITEM — the shared purchase catalog and deterministic stock.
 * Normal mail-order and village shops use actual Item.csv ids and prices.
 * Some event food and medicine entries also remain available through the
 * modern gap shop so existing acquisition paths stay playable.
 *
 * Single-purchase goods refresh from possession, stat services refresh from
 * their ability/talent gate, and bulk stock checks precede every debit. Daily
 * restocking covers food, seedlings and vegetables; wood and magic DLC are
 * outside the current catalog scope.
 */

import { cloneGameState, type GameState } from "./game-state.js";
import { addItem, ITEM_ID, itemCount, removeItem } from "./items.js";
import { ABL_ID, EXP_ID, PALAM_ID, TALENT_ID } from "./settlement-ids.js";
import { createRng } from "../command/rng.js";
import { dateOf, SEASON_SPRING, seasonOf } from "../world/calendar.js";
import { hasMarriageCommitment } from "./engagement.js";

// ---------------------------------------------------------------------------
// Catalog — hand-transcribed faithful subset of ITEMDATA.ERB 通信販売.
// ---------------------------------------------------------------------------

/** How an item's shop stock (`ITEMSALES`) behaves — `ITEMDATA "SALES"`. */
export type SalesKind = "infinite" | "unique" | "limited" | "service";

function whiteDaySalesGate(state: Readonly<GameState>): -2 | undefined {
  return seasonOf(state.time) !== SEASON_SPRING || dateOf(state.time) > 14 ? -2 : undefined;
}

export interface ShopCatalogEntry {
  id: number;
  name: string;
  /** `ITEMPRICE` from `CSV/Item.csv`. */
  price: number;
  sales: SalesKind;
  /** `ITEMDATA "TYPE:"` category (消耗品/食材/素質/…). */
  category: string;
  /** One empty container exchanged for each filled item purchased. */
  exchangeItemId?: number;
  /**
   * Conditional purchase effects, run by `shopBuy` as part of settlement,
   * mirroring `ITEMDATA "購入"` (ERB 460-547).
   *  E.g. 【技巧UP】→ `ABL:技巧++`, 【禁断的知識】→ `TALENT=1`.
   */
  onBuy?: (state: GameState) => void;
  /**
   * `ITEMDATA "SALES"` conditional gate evaluated against live state:
   *  - `-2` → SEALED (条件不満, e.g. 技巧 already ≥ cap),
   *  - `-1` → SOLD_OUT (already owned, e.g. 禁断的知識),
   *  - `undefined` → fall back to `itemSales`.
   */
  salesGate?: (state: Readonly<GameState>) => -2 | -1 | undefined;
}

/**
 * Common purchasable items with prices from `CSV/Item.csv`. Includes the
 * non-DLC mail-order inventory and the additional shared merchant goods.
 */
export const SHOP_CATALOG: readonly ShopCatalogEntry[] = [
  // 消耗品 — infinite stock (ITEMDATA "SALES" returns 99).
  { id: 40, name: "潤滑液", price: 300, sales: "infinite", category: "消耗品" },
  { id: 45, name: "避孕套", price: 100, sales: "infinite", category: "消耗品" },
  { id: 49, name: "口服避孕薬", price: 2000, sales: "infinite", category: "消耗品" },
  { id: 520, name: "绷帯", price: 1000, sales: "infinite", category: "消耗品" },
  { id: ITEM_ID.即時結界, name: "即时结界", price: 10000, sales: "infinite", category: "消耗品" },
  { id: 501, name: "营养饮料", price: 3000, sales: "infinite", category: "消耗品" },
  // 食材 — limited stock, restocked at day-end (SHOP_EVENTTURNEND).
  { id: 81, name: "平价食材", price: 300, sales: "limited", category: "食材" },
  { id: 82, name: "优质食材", price: 1500, sales: "limited", category: "食材" },
  { id: 83, name: "高级食材", price: 7500, sales: "limited", category: "食材" },
  { id: 84, name: "甜味料", price: 3000, sales: "limited", category: "食材" },
  // Unique 日用品/素質 — buy-once (ITEMDATA "SALES": 0 if !owned, -1 if owned).
  { id: 25, name: "昆虫采集套装", price: 7000, sales: "unique", category: "日用品" },
  { id: 37, name: "钓鱼竿", price: 3000, sales: "unique", category: "日用品" },
  { id: 19, name: "测定仪", price: 30000, sales: "unique", category: "日用品" },
  { id: ITEM_ID.結婚指輪, name: "结婚戒指", price: 1000000, sales: "unique", category: "特殊", salesGate: state => hasMarriageCommitment(state) ? -1 : undefined },
  { id: ITEM_ID.防音墙, name: "防音墙", price: 9999, sales: "unique", category: "家具" },
  { id: ITEM_ID.女僕服, name: "女仆服", price: 5000, sales: "unique", category: "服装" },
  { id: ITEM_ID.護士服, name: "护士服", price: 5000, sales: "unique", category: "服装" },
  { id: ITEM_ID.聖誕服, name: "圣诞服", price: 5000, sales: "unique", category: "服装" },
  { id: 28, name: "角虫养成外骨骼", price: 10000, sales: "unique", category: "日用品" },
  { id: 29, name: "調合用品一式", price: 40000, sales: "unique", category: "日用品" },
  { id: 30, name: "電子琴", price: 30000, sales: "unique", category: "日用品" },
  { id: 31, name: "鋼琴", price: 90000, sales: "unique", category: "日用品" },
  { id: 32, name: "吉他", price: 6000, sales: "unique", category: "日用品" },
  { id: 33, name: "小號", price: 30000, sales: "unique", category: "日用品" },
  { id: 34, name: "小提琴", price: 60000, sales: "unique", category: "日用品" },
  { id: 35, name: "保温壺", price: 5000, sales: "unique", category: "日用品" },
  { id: 36, name: "折畳傘", price: 1200, sales: "unique", category: "日用品",
    onBuy: (s) => removeItem(s, 140, s.items?.[140] ?? 0) },
  { id: 38, name: "簡易泳池", price: 5000, sales: "unique", category: "日用品" },
  { id: 39, name: "攪拌機", price: 10000, sales: "unique", category: "日用品" },
  { id: 94, name: "圣诞节禮物", price: 50000, sales: "unique", category: "日用品" },
  { id: 95, name: "點心盒", price: 10000, sales: "unique", category: "日用品" },
  { id: 132, name: "罠猟用品【小型】", price: 2500, sales: "infinite", category: "消耗品" },
  { id: 133, name: "罠猟用品【中型】", price: 8000, sales: "infinite", category: "消耗品" },
  { id: 134, name: "罠猟用品【大型】", price: 20000, sales: "infinite", category: "消耗品" },
  // The upstream fromEN add-on defines the following utilities and their
  // prices but has no ordinary award or merchant route in this data set.
  { id: 993, name: "钓具箱", price: 9999, sales: "unique", category: "日用品" },
  { id: 994, name: "雨衣", price: 9999, sales: "unique", category: "日用品" },
  { id: 995, name: "天气预报", price: 9999, sales: "infinite", category: "消耗品" },
  { id: 998, name: "永久冻土碎片", price: 99999, sales: "unique", category: "日用品" },
  { id: 63, name: "【技巧UP】", price: 5000, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.ABL[ABL_ID.技巧] ?? 0) >= 5 ? -2 : undefined,
    onBuy: (state) => { state.master.state.ABL[ABL_ID.技巧] = (state.master.state.ABL[ABL_ID.技巧] ?? 0) + 1; } },
  // --- Wave 3b village-shop produce/food (TYPE-categorized buy-shops) ---
  // 食料品店 extras (お肉/卵) — limited, restocked. Prices from CSV/Item.csv.
  { id: 702, name: "獣肉", price: 4500, sales: "limited", category: "お肉" },
  { id: 703, name: "鳥肉", price: 4500, sales: "limited", category: "お肉" },
  { id: 711, name: "卵", price: 2000, sales: "limited", category: "食材" },
  { id: ITEM_ID.ミルク瓶, name: "瓶装牛奶", price: 2500, sales: "infinite", category: "食品", exchangeItemId: ITEM_ID.瓶 },
  // 事件料 (701/712/923) — 原版非卖品/口上给, 为闭合料理原料缺料入食料品店
  // (现代化偏差, 见 DEBUG-BOARD). Prices from CSV/Item.csv.
  { id: 701, name: "野雞肉", price: 100, sales: "limited", category: "お肉" },
  { id: 712, name: "奇妙な卵", price: 500, sales: "limited", category: "食材" },
  { id: 923, name: "少女の卵", price: 300, sales: "limited", category: "食材" },
  // 八百屋 野菜 — limited, restocked. (harvest-grade vegetables, id 381-383/362.)
  { id: 362, name: "番茄", price: 3000, sales: "limited", category: "野菜" },
  { id: 351, name: "卷心菜", price: 3000, sales: "limited", category: "野菜" },
  { id: 353, name: "芜菁", price: 3000, sales: "limited", category: "野菜" },
  { id: 361, name: "黄瓜", price: 3000, sales: "limited", category: "野菜" },
  { id: 363, name: "洋葱", price: 3000, sales: "limited", category: "野菜" },
  { id: 371, name: "茄子", price: 3000, sales: "limited", category: "野菜" },
  { id: 372, name: "马铃薯", price: 3000, sales: "limited", category: "野菜" },
  { id: 373, name: "南瓜", price: 3000, sales: "limited", category: "野菜" },
  { id: 374, name: "大麦", price: 3000, sales: "limited", category: "野菜" },
  { id: 381, name: "白菜", price: 3000, sales: "limited", category: "野菜" },
  { id: 382, name: "胡萝卜", price: 3000, sales: "limited", category: "野菜" },
  { id: 383, name: "葱", price: 3000, sales: "limited", category: "野菜" },
  // 花屋 園芸 — full 苗 lineup + 肥料 + 園芸用品一式 (unique kit). Faithful to
  // `ITEMDATA.ERB:259-286` (SHOP:花屋 membership) + `COMF618 花屋.ERB` (LIST_ITEM
  // 跳蛋/野菜/園芸用品). Upstream the 苗/肥料 are ITEMSALES limited-stock
  // (restocked via `お店に入荷`); modern keeps them `infinite` (always buyable)
  // — the limited-stock「卖完了」nuance stays deferred, as
  // for 619 酒. Prices from CSV/Item.csv (苗 50円 / 跳蛋苗 5000 / 肥料 1500).
  { id: 151, name: "卷心菜苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 152, name: "草莓苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 153, name: "芜菁苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 161, name: "黄瓜苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 162, name: "番茄苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 163, name: "洋葱苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 164, name: "西瓜苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 171, name: "茄子苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 172, name: "马铃薯苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 173, name: "南瓜苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 174, name: "大麦の苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 181, name: "白菜苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 182, name: "胡萝卜苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 183, name: "葱苗", price: 50, sales: "limited", category: "園芸用品" },
  { id: 190, name: "跳蛋苗", price: 5000, sales: "limited", category: "園芸用品" },
  { id: 191, name: "肥料", price: 1500, sales: "limited", category: "園芸用品" },
  { id: 150, name: "園芸用品一式", price: 10000, sales: "unique", category: "園芸用品" },
  // 酒屋 (619) 酒 — the 4 items the 酒購入 menu lists (COMF619:96-99). Prices
  // from CSV/Item.csv. Treated as infinite stock (a liquor store staple); the
  // upstream ITEMSALES limited-stock「卖完了」nuance is deferred.
  { id: 51, name: "浊酒", price: 3000, sales: "infinite", category: "酒" },
  { id: 52, name: "清酒", price: 10000, sales: "infinite", category: "酒" },
  { id: 53, name: "鬼杀酒", price: 15000, sales: "infinite", category: "酒" },
  { id: 56, name: "甜酒", price: 500, sales: "infinite", category: "酒" },
  // --- 恢复药 (COMF490 usable) — 原版うさぎ薬品/掉落聚合到隙间商店 (catalog plan) ---
  { id: 500, name: "青汁", price: 100, sales: "infinite", category: "回復薬" },
  { id: 502, name: "精力剤", price: 10000, sales: "infinite", category: "回復薬" },
  { id: 503, name: "大回復薬", price: 5000, sales: "infinite", category: "回復薬" },
  { id: 505, name: "流星群Ｘ", price: 15000, sales: "infinite", category: "回復薬" },
  { id: 506, name: "精力剤『天元凸破』", price: 20000, sales: "infinite", category: "回復薬" },
  { id: 507, name: "薬水", price: 3000, sales: "infinite", category: "回復薬" },
  { id: 508, name: "魔法薬水", price: 5000, sales: "infinite", category: "回復薬" },
  { id: 509, name: "破眠薬水", price: 4000, sales: "infinite", category: "回復薬" },
  { id: 510, name: "姜黄飲料", price: 500, sales: "infinite", category: "回復薬" },
  { id: 511, name: "万能药", price: 30000, sales: "infinite", category: "回復薬" },
  { id: 512, name: "仙丹", price: 50000, sales: "infinite", category: "回復薬" },
  // --- 甜点 / 食品 / 果物 (COMF490 usable) ---
  // 巧克力 120-123 原版为非卖品 (ITEMDATA 仅 TYPE:巧克力), 现代聚合到隙间商店
  // 以闭合 COMF490 获得途径 (catalog plan).
  { id: 120, name: "黑雷神巧克力", price: 30, sales: "infinite", category: "食品" },
  { id: 121, name: "巧克力", price: 1000, sales: "infinite", category: "食品" },
  { id: 122, name: "高級巧克力", price: 3000, sales: "infinite", category: "食品" },
  { id: 123, name: "本命巧克力", price: 1000, sales: "infinite", category: "食品" },
  // Gift selection is authored in COM491; Item.csv supplies retail prices,
  // but the upstream ITEMDATA catalog does not offer these two return gifts.
  { id: 124, name: "WD巧克力", price: 1000, sales: "infinite", category: "食品", salesGate: whiteDaySalesGate },
  { id: 125, name: "WD布丁", price: 3000, sales: "infinite", category: "食品", salesGate: whiteDaySalesGate },
  { id: 212, name: "槲葉糕", price: 500, sales: "infinite", category: "食品" },
  { id: 213, name: "冰淇淋", price: 500, sales: "infinite", category: "食品" },
  { id: 352, name: "草莓", price: 3000, sales: "limited", category: "果物" },
  { id: 364, name: "西瓜", price: 3000, sales: "limited", category: "果物" },
  { id: 550, name: "八目鰻烤串", price: 2500, sales: "infinite", category: "食品" },
  { id: 576, name: "灰汁卷", price: 5000, sales: "infinite", category: "食品" },
  { id: 626, name: "树莓", price: 50, sales: "infinite", category: "果物" },
  { id: 628, name: "木通果", price: 500, sales: "infinite", category: "果物" },
  { id: 630, name: "仙桃", price: 12000, sales: "infinite", category: "果物" },
  { id: 665, name: "山葡萄", price: 50, sales: "infinite", category: "果物" },
  { id: 669, name: "墨西哥卷饼", price: 6000, sales: "infinite", category: "食品" },
  // --- 其他 COMF490-usable (部分消费方 deferred, catalog plan) ---
  { id: 215, name: "紅茶", price: 500, sales: "infinite", category: "其他" },
  { id: 216, name: "糖", price: 500, sales: "infinite", category: "其他" },
  { id: 514, name: "仙香玉兎", price: 45000, sales: "infinite", category: "其他" },
  { id: 721, name: "神奇蘑菇", price: 10000, sales: "infinite", category: "其他" },
  // --- 素質 (buy-once; ITEMDATA "SALES" conditional + post-buy stat mutations) ---
  { id: 62, name: "【禁断的知識】", price: 80000, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.TALENT[TALENT_ID.禁断的知識] ?? 0) !== 0 ? -1 : undefined,
    onBuy: (state) => { state.master.state.TALENT[TALENT_ID.禁断的知識] = 1; } },
  { id: 64, name: "【技巧DOWN】", price: 0, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.ABL[ABL_ID.技巧] ?? 0) <= 0 ? -2 : undefined,
    onBuy: (state) => { state.master.state.ABL[ABL_ID.技巧] = (state.master.state.ABL[ABL_ID.技巧] ?? 0) - 1; } },
  { id: 66, name: "【汚臭耐性UP】", price: 5000, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.TALENT[TALENT_ID.汚臭耐性] ?? 0) >= 2 ? -2 : undefined,
    onBuy: (state) => { state.master.state.TALENT[TALENT_ID.汚臭耐性] = (state.master.state.TALENT[TALENT_ID.汚臭耐性] ?? 0) + 1; } },
  { id: 67, name: "【汚臭耐性DOWN】", price: 5000, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.TALENT[TALENT_ID.汚臭耐性] ?? 0) <= -2 ? -2 : undefined,
    onBuy: (state) => { state.master.state.TALENT[TALENT_ID.汚臭耐性] = (state.master.state.TALENT[TALENT_ID.汚臭耐性] ?? 0) - 1; } },
  { id: 68, name: "【施虐狂DOWN】", price: 3000, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.ABL[ABL_ID.施虐属性] ?? 0) <= 0 ? -2 : undefined,
    onBuy: (state) => {
      state.master.state.ABL[ABL_ID.施虐属性] = (state.master.state.ABL[ABL_ID.施虐属性] ?? 0) - 1;
      state.master.state.JUEL[PALAM_ID.優越] = 0;
      state.master.state.EXP[EXP_ID.嗜虐快楽経験] = Math.max(0, (state.master.state.EXP[EXP_ID.嗜虐快楽経験] ?? 0) - 200);
    } },
  { id: 69, name: "【受虐狂DOWN】", price: 3000, sales: "service", category: "素質",
    salesGate: (s) => (s.master.state.ABL[ABL_ID.受虐属性] ?? 0) <= 0 ? -2 : undefined,
    onBuy: (state) => { state.master.state.ABL[ABL_ID.受虐属性] = (state.master.state.ABL[ABL_ID.受虐属性] ?? 0) - 1; } },
  // --- 调教道具 (河童道具屋/通信販売) ---
  // 装备型 (SHOP_ASK 买1, 已有即不可再买 — ITEMDATA "SALES": IF ITEM RETURN -1).
  { id: 0, name: "跳蛋", price: 3000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[0] ?? 0) > 0 ? -1 : undefined },
  { id: 1, name: "電動按摩棒", price: 9000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[1] ?? 0) > 0 ? -1 : undefined },
  { id: 2, name: "陰蒂夾", price: 3000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[2] ?? 0) > 0 ? -1 : undefined },
  { id: 3, name: "飛機杯", price: 12000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[3] ?? 0) > 0 ? -1 : undefined },
  { id: 4, name: "振動棒", price: 4500, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[4] ?? 0) > 0 ? -1 : undefined },
  { id: 5, name: "肛用振動棒", price: 4500, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[5] ?? 0) > 0 ? -1 : undefined },
  { id: 10, name: "乳頭夾", price: 3000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[10] ?? 0) > 0 ? -1 : undefined },
  { id: 11, name: "搾乳器", price: 4500, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[11] ?? 0) > 0 ? -1 : undefined },
  { id: 12, name: "穿戴式假陰茎", price: 20000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[12] ?? 0) > 0 ? -1 : undefined },
  { id: 15, name: "眼罩", price: 15000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[15] ?? 0) > 0 ? -1 : undefined },
  { id: 16, name: "縄", price: 15000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[16] ?? 0) > 0 ? -1 : undefined },
  { id: 20, name: "塑料地墊", price: 6000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[20] ?? 0) > 0 ? -1 : undefined },
  { id: 23, name: "圍裙", price: 15000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[23] ?? 0) > 0 ? -1 : undefined },
  { id: 27, name: "【捕縛技能】", price: 30000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[27] ?? 0) > 0 ? -1 : undefined },
  // 补充调教道具 — Item.csv 注释项 (原版未实装/无商店), 为闭合 46/106/184 装备环
  // 与 186/192 消耗环入店 (现代化有意偏差, 见 DEBUG-BOARD). 价格取 Item.csv.
  { id: 6, name: "後庭拉珠", price: 4500, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[6] ?? 0) > 0 ? -1 : undefined },
  { id: 17, name: "口球", price: 15000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[17] ?? 0) > 0 ? -1 : undefined },
  { id: 21, name: "大鏡", price: 15000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[21] ?? 0) > 0 ? -1 : undefined },
  { id: 22, name: "项圈", price: 6000, sales: "unique", category: "调教道具",
    salesGate: (s) => (s.items?.[22] ?? 0) > 0 ? -1 : undefined },
  { id: 91, name: "排卵誘発剤", price: 50000, sales: "infinite", category: "调教消耗" },
  // 消耗型 (infinite; 媚薬/利尿剤 原版需教養≥2 解锁).
  { id: 41, name: "媚薬", price: 3000, sales: "infinite", category: "调教消耗",
    salesGate: (s) => (s.master.state.ABL[ABL_ID.教養] ?? 0) < 2 ? -2 : undefined },
  { id: 42, name: "利尿剤", price: 3000, sales: "infinite", category: "调教消耗",
    salesGate: (s) => (s.master.state.ABL[ABL_ID.教養] ?? 0) < 2 ? -2 : undefined },
  { id: 250, name: "催情薬", price: 5000, sales: "infinite", category: "调教消耗" },
  { id: 252, name: "睡眠薬", price: 3000, sales: "infinite", category: "调教消耗" },
];

// ---------------------------------------------------------------------------
// Wave 3b — village shop lineups (per-shop ITEMDATA "SHOP:<店名>" catalogs)
// ---------------------------------------------------------------------------

/**
 * A village outdoor shop: its scene location string + the catalog item ids it
 * sells (ITEMDATA `SHOP:<店名>` membership) + a flat 割引 discount percent.
 * Faithful to each `COMF6xx`'s `ITEMDATA(LOCAL, "SHOP:<店名>")` enumeration —
 * transcribed as an explicit id list (the DISHDATA-style full TYPE scan is
 * deferred; these are the in-catalog, buyable members).
 */
export interface VillageShop {
  /** COMF command number (614/618/622). */
  commandNo: number;
  /** Display name (店名). */
  name: string;
  /** The modern scene location string that gates the shop (execCheck). */
  location: string;
  /** Catalog ids this shop lists (must each be in SHOP_CATALOG). */
  itemIds: readonly number[];
  /** Flat 割引 discount percent (0 = none). */
  discount: number;
}

/** 河童道具屋 lineup used by the target-aware COMF443 dispatcher. */
export const KAPPA_SHOP_ITEM_IDS = [
  0, 1, 2, 3, 4, 5, 6, 10, 11, 12, 15, 16, 17, 20, 21, 22, 23, 27,
  19, 25, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39,
  40, 41, 42, 91, 132, 133, 134, 250, 252, 993, 994,
] as const;

/**
 * The three clean TYPE-categorized produce/food buy-shops faithfully ported in
 * Wave 3b. Each `@COM6xx` does `ITEMDATA(LOCAL,"SHOP:<店名>")` to build its
 * lineup, `SHOW_SHOPPING` (a B9 picker), then `ITEMDATA "購入"` (= shopBuy).
 *
 * DEFER (complex shops, not here): 616 診察 (REMEDY + 調教 shop, 永遠亭 map
 * unbuilt), 623/624 材木/製材所 (lumber sell+craft economy), 625 家具屋
 * (furniture order/craft), 626 土産屋 (gift RNG, 香霖堂 map unbuilt), 627
 * 龍神の像 (weather oracle subsystem). 619 酒屋 buy and sell paths are here
 * (first-visit discount and cumulative-purchase gift deferred); 620 鈴奈庵 (rental) + 617 甘味処
 * (dessert date) use their own modules. 614's date-bonus arm is deferred too.
 */
export const VILLAGE_SHOPS: readonly VillageShop[] = [
  {
    commandNo: 614,
    name: "食料品店",
    location: "人間之里:食料品店",
    // 食材 (平价/优质/高级/甜味料) + お肉 (獣肉/鳥肉) + 卵. 701/712/923 为
    // 事件料 (原版非卖品/口上给), 补入以闭合料理原料 (现代化偏差).
    itemIds: [81, 82, 83, 84, 702, 703, 711, 701, 712, 923, ITEM_ID.ミルク瓶],
    discount: 30, // 通常 30% (特売日 60% — daily-event RNG deferred → 通常).
  },
  {
    commandNo: 618,
    name: "花屋",
    location: "人間之里:花屋",
    // 園芸 苗 (全 15 种含跳蛋苗) + 肥料 + 園芸用品一式. `SHOP:花屋` 全成员.
    itemIds: [
      151, 152, 153, 161, 162, 163, 164, 171, 172, 173, 174, 181, 182, 183,
      190, 191, 150,
    ],
    discount: 0,
  },
  {
    commandNo: 622,
    name: "八百屋",
    location: "人間之里:八百屋",
    itemIds: [351, 352, 353, 361, 362, 363, 364, 371, 372, 373, 374, 381, 382, 383],
    discount: 0,
  },
  {
    commandNo: 619,
    name: "酒屋",
    location: "人間之里:酒屋",
    // 酒購入 menu (COMF619:96-99): 浊酒/清酒/鬼杀酒/甜酒.
    itemIds: [51, 52, 53, 56],
    discount: 20, // 通常 20% (first-visit 40% deferred, like 614's 特売日).
  },
];

const VEGETABLE_SHOP_IDS = new Set(VILLAGE_SHOPS.find((shop) => shop.commandNo === 622)!.itemIds);

const CATALOG_BY_ID = new Map<number, ShopCatalogEntry>(
  SHOP_CATALOG.map((e) => [e.id, e]),
);

/** Look up a catalog entry by item id (`undefined` if not 通信販売-purchasable). */
export function catalogEntry(id: number): ShopCatalogEntry | undefined {
  return CATALOG_BY_ID.get(id);
}

// ---------------------------------------------------------------------------
// @ITEMSTOCK — buyability gate (COMMON.ERB:10-25)
// ---------------------------------------------------------------------------

/** `@ITEMSTOCK` result codes (COMMON.ERB:3-9). */
export const ITEM_STOCK_CODE = {
  OK: 0,
  NO_ITEM: 1,
  SOLD_OUT: 2,
  NO_MONEY: 3,
  SEALED: 4,
  AT_CAP: 5,
} as const;
export type ItemStockCode = (typeof ITEM_STOCK_CODE)[keyof typeof ITEM_STOCK_CODE];

/** era 所持数制限 — universal per-item hold cap (`@GET_ITEM` LIMIT 999). */
const HOLD_CAP = 999;

/**
 * `@ITEMSTOCK(ARG, 値段)` — the per-unit buyability gate, in era's exact
 * order. `unitPrice` is the per-unit discounted price
 * (`ITEMPRICE*(100-割引)/100`). Catalog membership proxies `!STRLENS
 * (ITEMNAME)` (only catalog items are 通信販売-purchasable). Mutates
 * nothing — pure read.
 */
export function itemStock(
  state: Readonly<GameState>,
  id: number,
  unitPrice: number,
): ItemStockCode {
  // ERB 15: SIF !STRLENS(ITEMNAME:ARG) RETURNF 1
  const entry = CATALOG_BY_ID.get(id);
  if (!entry) return ITEM_STOCK_CODE.NO_ITEM;
  // 素質 conditional SALES gate (ITEMDATA "SALES" 条件判定优先于 itemSales).
  const gate = entry.salesGate?.(state);
  if (gate === -2) return ITEM_STOCK_CODE.SEALED;
  if (gate === -1) return ITEM_STOCK_CODE.SOLD_OUT;
  if (entry.exchangeItemId !== undefined && itemCount(state, entry.exchangeItemId) <= 0) return ITEM_STOCK_CODE.SEALED;
  const stock = shopStockQuantity(state, id);
  // ITEMDATA refreshes single-purchase stock from possession or the current
  // skill gate. Imported -1 values must not permanently seal used-up gifts,
  // broken equipment or stat purchases from old saves.
  if (entry.sales === "unique" && (state.items?.[id] ?? 0) > 0) return ITEM_STOCK_CODE.SOLD_OUT;
  // ERB 17: SIF ITEMSALES:ARG == -2 RETURNF 4 (sealed / 条件不満)
  if (entry.sales === "limited" && stock === -2) return ITEM_STOCK_CODE.SEALED;
  // ERB 19: SIF ITEMSALES:ARG == -1 RETURNF 2 (sold out)
  if (entry.sales === "limited" && stock <= 0) return ITEM_STOCK_CODE.SOLD_OUT;
  // ERB 21: SIF MONEY < 値段 RETURNF 3 (can't afford even one)
  if (state.money < unitPrice) return ITEM_STOCK_CODE.NO_MONEY;
  // ERB 23: SIF ITEM:ARG >= 999 RETURNF 5 (at hold cap)
  if (entry.sales !== "service" && (state.items?.[id] ?? 0) >= HOLD_CAP) return ITEM_STOCK_CODE.AT_CAP;
  return ITEM_STOCK_CODE.OK;
}

// ---------------------------------------------------------------------------
// shopBuy — @SHOP_ASK (single) + @ITEM_MATOMEGAI (bulk), unified
// ---------------------------------------------------------------------------

export interface ShopBuyResult {
  ok: boolean;
  /** On failure, the `ITEMSTOCK`-style code explaining why. */
  code: ItemStockCode;
  /** Per-unit discounted price actually charged (0 if not purchasable). */
  unitPrice: number;
  /** Total yen charged (0 on failure / no-op). */
  total: number;
  /** Units granted (0 on failure / no-op). */
  qty: number;
}

function saleLimit(state: Readonly<GameState>, entry: ShopCatalogEntry): number {
  if (entry.sales === "limited") return shopStockQuantity(state, entry.id);
  return entry.sales === "infinite" ? 99 : 1;
}

/** Maximum payable order for one item, including bottles, discounts and held stock. */
export function maxShopBuyQuantity(state: Readonly<GameState>, id: number): number {
  const entry = catalogEntry(id);
  if (!entry) return 0;
  const price = shopUnitPrice(state, entry);
  if (itemStock(state, id, price) !== ITEM_STOCK_CODE.OK) return 0;
  let max = saleLimit(state, entry);
  if (price > 0) max = Math.min(max, Math.floor(state.money / price));
  if (entry.sales !== "service") max = Math.min(max, HOLD_CAP - itemCount(state, id));
  if (entry.exchangeItemId !== undefined) max = Math.min(max, itemCount(state, entry.exchangeItemId));
  return Math.max(0, max);
}

/**
 * Atomically buy `qty` of catalog item `id` at an optional `discount`
 * percent (0–100). Mirrors `@ITEM_MATOMEGAI` (bulk) for infinite/limited
 * items and `@SHOP_ASK` (single, qty=1) for unique items:
 *
 *   unitPrice = trunc(price * (100 - discount) / 100)   // era int div, per-unit
 *   gate per-unit ITEMSTOCK(itemStock)                   // can buy ≥1?
 *   gate bulk money: unitPrice * qty > MONEY  → NO_MONEY
 *   gate bulk cap:   ITEM + qty > 999        → AT_CAP
 *   apply: MONEY -= unitPrice * qty; ITEM += qty (addItem, 999 cap)
 *   stock: unique → ITEMSALES = -1; limited → max(cur - qty, …) → -1 if ≤0;
 *          infinite → unchanged.
 *
 * `qty <= 0` is a no-op success. Mutates `state` in place — callers pass a
 * cloned state. Returns the charged `total` + `unitPrice` for narration.
 */
export function shopBuy(
  state: GameState,
  id: number,
  qty: number,
  discount = 0,
): ShopBuyResult {
  const result = quoteShopBuy(state, id, qty, discount);
  if (!result.ok || qty <= 0) return result;
  const entry = CATALOG_BY_ID.get(id)!;

  state.money -= result.total;
  if (entry.exchangeItemId !== undefined) removeItem(state, entry.exchangeItemId, qty);
  if (entry.sales !== "service") addItem(state, id, qty, HOLD_CAP);
  // 素質/conditional post-buy mutations (ITEMDATA "購入" ERB 460-547).
  entry.onBuy?.(state);
  if (entry.sales === "unique") {
    (state.itemSales ??= {})[id] = -1;
  } else if (entry.sales === "limited") {
    const after = shopStockQuantity(state, id) - qty;
    (state.itemSales ??= {})[id] = after <= 0 ? -1 : after;
  } else if (entry.sales === "service" && state.itemSales) {
    delete state.itemSales[id];
  }
  return result;
}

/** Read-only price and gates shared by the shop display and final debit. */
export function quoteShopBuy(
  state: Readonly<GameState>,
  id: number,
  qty: number,
  discount = 0,
): ShopBuyResult {
  const entry = CATALOG_BY_ID.get(id);
  if (entry === undefined) {
    return { ok: false, code: ITEM_STOCK_CODE.NO_ITEM, unitPrice: 0, total: 0, qty };
  }
  if (qty <= 0) {
    return { ok: true, code: ITEM_STOCK_CODE.OK, unitPrice: 0, total: 0, qty };
  }
  const unitPrice = shopUnitPrice(state, entry, discount);

  // @SHOW_SHOPPING:102 — per-unit ITEMSTOCK gate (can buy ≥1?).
  const stockCode = itemStock(state, id, unitPrice);
  if (stockCode !== ITEM_STOCK_CODE.OK) {
    return { ok: false, code: stockCode, unitPrice, total: 0, qty };
  }
  if (!Number.isSafeInteger(qty) || qty > saleLimit(state, entry)) {
    return { ok: false, code: ITEM_STOCK_CODE.SOLD_OUT, unitPrice, total: 0, qty };
  }
  if (entry.exchangeItemId !== undefined && itemCount(state, entry.exchangeItemId) < qty) {
    return { ok: false, code: ITEM_STOCK_CODE.SEALED, unitPrice, total: 0, qty };
  }
  const total = unitPrice * qty;
  // @ITEM_MATOMEGAI:274 — bulk money gate.
  if (state.money < total) {
    return { ok: false, code: ITEM_STOCK_CODE.NO_MONEY, unitPrice, total, qty };
  }
  // @ITEM_MATOMEGAI:277 — bulk hold-cap gate (所持数制限 = 999).
  if (entry.sales !== "service" && (state.items?.[id] ?? 0) + qty > HOLD_CAP) {
    return { ok: false, code: ITEM_STOCK_CODE.AT_CAP, unitPrice, total, qty };
  }

  return { ok: true, code: ITEM_STOCK_CODE.OK, unitPrice, total, qty };
}

export interface ShopOrderLine { itemId: number; qty: number }
export type ShopBatchResult =
  | { ok: true; total: number; qty: number }
  | { ok: false; code: ItemStockCode; itemId?: number };

/** One line per item. Settle in selection order on a private copy so a later
 * failure also rolls back earlier stock, exchanges and immediate services. */
export function shopBuyBatch(
  state: GameState, lines: readonly ShopOrderLine[],
): { state: GameState; result: ShopBatchResult } {
  if (!lines.length || lines.length > CATALOG_BY_ID.size) {
    return { state, result: { ok: false, code: ITEM_STOCK_CODE.NO_ITEM } };
  }
  const next = cloneGameState(state);
  const seen = new Set<number>();
  let total = 0;
  let qty = 0;
  for (const line of lines) {
    if (seen.has(line.itemId) || !Number.isSafeInteger(line.qty) || line.qty < 1) {
      return { state, result: { ok: false, code: ITEM_STOCK_CODE.SOLD_OUT, itemId: line.itemId } };
    }
    const purchase = shopBuy(next, line.itemId, line.qty);
    if (!purchase.ok) return { state, result: { ok: false, code: purchase.code, itemId: line.itemId } };
    seen.add(line.itemId);
    total += purchase.total;
    qty += purchase.qty;
  }
  return { state: next, result: { ok: true, total, qty } };
}

function shopRegionForLocation(location: string): number {
  const regions: ReadonlyArray<readonly [number, readonly string[]]> = [
    [8, ["守矢神社", "妖怪之山・山頂"]],
    [7, ["妖怪之山・山麓"]],
    [0, ["神社"]],
    [1, ["命蓮寺", "霊廟"]],
    [2, ["人間之里"]],
    [3, ["紅魔館", "霧之湖"]],
    [4, ["永遠亭", "迷途竹林"]],
    [5, ["魔法之森", "魔法の森"]],
    [6, ["彼岸", "冥界"]],
    [9, ["旧都", "地底"]],
    [10, ["月之世界", "月都"]],
  ];
  return regions.find(([, prefixes]) => prefixes.some((prefix) => location.includes(prefix)))?.[0] ?? -1;
}

export function souvenirSaleDiscount(state: Readonly<GameState>): number {
  const sale = state.flagStore[872] ?? 0;
  if (sale < 100) return 0;
  const region = sale >= 1100 ? sale - 1100 : sale - 100;
  return region === shopRegionForLocation(state.master.location) ? 50 : 0;
}

export function shopUnitPrice(state: Readonly<GameState>, entry: ShopCatalogEntry, discount = 0): number {
  return Math.trunc(entry.price * (100 - (discount || souvenirSaleDiscount(state))) / 100);
}

// ---------------------------------------------------------------------------
// restock — @お店に入荷 (SHOP_ITEM.ERB:436-446)
// ---------------------------------------------------------------------------

export const SHOP_RESTOCK_RULES: Readonly<Record<number, { amount: number; max: number }>> = {
  81: { amount: 10, max: 20 },
  82: { amount: 7, max: 15 },
  83: { amount: 5, max: 10 },
  84: { amount: 5, max: 10 },
  151: { amount: 1, max: 3 }, 152: { amount: 1, max: 3 }, 153: { amount: 1, max: 3 },
  161: { amount: 1, max: 3 }, 162: { amount: 1, max: 3 }, 163: { amount: 1, max: 3 }, 164: { amount: 1, max: 3 },
  171: { amount: 1, max: 3 }, 172: { amount: 1, max: 3 }, 173: { amount: 1, max: 3 }, 174: { amount: 1, max: 3 },
  181: { amount: 1, max: 3 }, 182: { amount: 1, max: 3 }, 183: { amount: 1, max: 3 },
  190: { amount: 1, max: 3 }, 191: { amount: 1, max: 3 },
  701: { amount: 5, max: 10 },
  702: { amount: 5, max: 10 },
  703: { amount: 5, max: 10 },
  711: { amount: 5, max: 10 },
  712: { amount: 5, max: 10 },
  923: { amount: 5, max: 10 },
  362: { amount: 1, max: 5 },
  351: { amount: 1, max: 5 },
  352: { amount: 1, max: 5 },
  353: { amount: 1, max: 5 },
  361: { amount: 1, max: 5 },
  363: { amount: 1, max: 5 },
  364: { amount: 1, max: 5 },
  371: { amount: 1, max: 5 },
  372: { amount: 1, max: 5 },
  373: { amount: 1, max: 5 },
  374: { amount: 1, max: 5 },
  381: { amount: 1, max: 5 },
  382: { amount: 1, max: 5 },
  383: { amount: 1, max: 5 },
};

export function shopStockQuantity(state: Readonly<GameState>, id: number): number {
  return state.itemSales?.[id] ?? SHOP_RESTOCK_RULES[id]?.amount ?? 0;
}

/** Seed a shop's limited inventory once. Existing 0/-1/positive values are
 * authoritative and must survive reopening the shop. */
export function ensureShopStock(state: GameState, itemIds: readonly number[]): void {
  state.itemSales ??= {};
  for (const id of itemIds) {
    if (Object.prototype.hasOwnProperty.call(state.itemSales, id)) continue;
    const rule = SHOP_RESTOCK_RULES[id];
    if (rule) state.itemSales[id] = rule.amount;
  }
}

/** SHOP_EVENTTURNEND: replenish every modeled limited-stock item once/day. */
export function restockAllShopsAtDayEnd(state: GameState): void {
  const rng = createRng((state.time.dayIndex * 100003 + 622) | 0);
  for (const [idText, rule] of Object.entries(SHOP_RESTOCK_RULES)) {
    const id = Number(idText);
    restock(state, id, VEGETABLE_SHOP_IDS.has(id) ? rng.int(2) : rule.amount, rule.max);
  }
}

/**
 * `@お店に入荷(ARG, 入荷量, 最大在庫)` — day-end shop restock primitive
 * (also used by 酒屋 sell-back). Clamps to `maxStock`:
 *   - `cur >= maxStock` → no-op (過剰在庫).
 *   - `cur ∈ {-1, 0}`   → `cur = amount` (fresh stock).
 *   - else              → `cur = min(cur + amount, maxStock)`.
 * Mutates `state` in place.
 */
export function restock(
  state: GameState,
  id: number,
  amount: number,
  maxStock: number,
): void {
  if (state.itemSales == null) state.itemSales = {};
  const cur = state.itemSales[id] ?? 0;
  if (cur >= maxStock) return; // CASE IS >= 最大在庫 → no restock
  if (cur === -1 || cur === 0) {
    // CASE -1, 0 → 入荷量
    state.itemSales[id] = amount;
  } else {
    // CASEELSE → MIN(cur + amount, maxStock)
    state.itemSales[id] = Math.min(cur + amount, maxStock);
  }
}
