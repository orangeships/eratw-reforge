/**
 * Phase 7 (Wave 3b) — village produce/food shops (614/618/622) tests.
 *
 * Pins the B9 picker (pickOne over the shop lineup), the execCheck location
 * gate, one-time stock seeding, persistent depletion across reopen, the
 * shopBuy commit (money/item/stock), and the no-buy / can't-afford arms.
 */
import { describe, it, expect } from "vitest";
import { CommandCatalog, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { CFLAG_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { addItem, itemCount, ITEM_ID } from "../../../../runtime/state/items.js";
import {
  comf614HandlerEntry,
  comf618HandlerEntry,
  comf622HandlerEntry,
  comf619HandlerEntry,
} from "../../../../runtime/command/handlers/village-shop.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  commandNo: number,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 0, commandNo, rng: zeroRng, now: () => 0, promptAnswer };
}

/** Master standing at a shop location with money. */
function atShop(location: string) {
  const state = buildSeededGameState();
  state.master.location = location;
  return state;
}

// ===========================================================================
// registration + prompt
// ===========================================================================

describe("village-shop — registration", () => {
  it("registers 614 + 618 + 622 + 619", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(614)).toBe(true);
    expect(cat.has(618)).toBe(true);
    expect(cat.has(622)).toBe(true);
    expect(cat.has(619)).toBe(true);
  });
});

describe("village-shop — prompt (pickOne lineup)", () => {
  it("食料品店 lists 食材/お肉/卵 with discounted prices", () => {
    const state = atShop("人間之里:食料品店");
    const spec = comf614HandlerEntry.prompt!(ctx(state, 614));
    expect(spec!.kind).toBe("pick_one");
    // Includes the existing modern acquisition loop and milk-for-bottle exchange.
    expect(spec!.options.map((o) => o.id)).toEqual([
      81, 82, 83, 84, 702, 703, 711, 701, 712, 923, ITEM_ID.ミルク瓶,
    ]);
    // 平价食材 300 @ 30% off = 210.
    expect(spec!.options[0]!.detail).toBe("210 円");
  });
  it("八百屋 lists 野菜 at full price (no discount)", () => {
    const state = atShop("人間之里:八百屋");
    const spec = comf622HandlerEntry.prompt!(ctx(state, 622));
    expect(spec!.options.map((o) => o.id)).toEqual([351, 352, 353, 361, 362, 363, 364, 371, 372, 373, 374, 381, 382, 383]);
    expect(spec!.options[0]!.detail).toBe("3000 円");
  });
  it("酒屋 lists 浊酒/清酒/鬼杀酒/甜酒 at 20% off", () => {
    const state = atShop("人間之里:酒屋");
    const spec = comf619HandlerEntry.prompt!(ctx(state, 619));
    expect(spec!.options.map((o) => o.id)).toEqual([51, 52, 53, 56]);
    expect(spec!.options[0]!.detail).toBe("2400 円"); // 浊酒 3000 @20% off
  });
});

// ===========================================================================
// execCheck
// ===========================================================================

describe("village-shop — execCheck location gate", () => {
  it("blocks when not at the shop location", () => {
    const state = atShop("神社:境内");
    expect(comf614HandlerEntry.execCheck!(ctx(state, 614)).ok).toBe(false);
  });
  it("ok at the shop location", () => {
    const state = atShop("人間之里:食料品店");
    expect(comf614HandlerEntry.execCheck!(ctx(state, 614)).ok).toBe(true);
  });
  it("blocks under time-stop", () => {
    const state = atShop("人間之里:食料品店");
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf614HandlerEntry.execCheck!(ctx(state, 614)).ok).toBe(false);
  });
  it("blocks when sleeping", () => {
    const state = atShop("人間之里:花屋");
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(comf618HandlerEntry.execCheck!(ctx(state, 618)).ok).toBe(false);
  });
});

// ===========================================================================
// handler — buy / no-buy / can't-afford
// ===========================================================================

describe("village-shop — handler buy path", () => {
  it("keeps the milk exchange atomic and charges the existing village price", () => {
    const state = atShop("人間之里:食料品店");
    (state.items ??= {})[ITEM_ID.瓶] = 0;
    const buy = () => comf614HandlerEntry.handler(ctx(state, 614, pickOneAnswer(ITEM_ID.ミルク瓶))).state;
    const before = itemCount(state, ITEM_ID.ミルク瓶);
    const refused = buy();
    expect(refused.money).toBe(state.money);
    expect(itemCount(refused, ITEM_ID.ミルク瓶)).toBe(before);
    addItem(state, ITEM_ID.瓶, 1);
    const bought = buy();
    expect(bought.money).toBe(state.money - 1750);
    expect(itemCount(bought, ITEM_ID.瓶)).toBe(0);
    expect(itemCount(bought, ITEM_ID.ミルク瓶)).toBe(before + 1);
  });

  it("食料品店 buys 平价食材 (id 81) @210, grants item, deducts money, TIME +30", () => {
    const state = atShop("人間之里:食料品店");
    const money0 = state.money;
    const res = comf614HandlerEntry.handler(ctx(state, 614, pickOneAnswer(81)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 81)).toBe(1);
    expect(res.state.money).toBe(money0 - 210); // 300 @30% off
    expect(res.state.time.tickValue).toBe(30);
  });

  it("花屋 buys 番茄苗 (id 162) @50 (infinite, no discount), TIME +10", () => {
    const state = atShop("人間之里:花屋");
    const money0 = state.money;
    const res = comf618HandlerEntry.handler(ctx(state, 618, pickOneAnswer(162)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 162)).toBe(1);
    expect(res.state.money).toBe(money0 - 50);
    expect(res.state.time.tickValue).toBe(10);
  });

  it("花屋 stocks 肥料 (191) @1500 + the full 苗 lineup (FARM-BREW A4)", () => {
    const state = atShop("人間之里:花屋");
    const spec = comf618HandlerEntry.prompt!(ctx(state, 618));
    const ids = spec!.options.map((o) => o.id);
    // 肥料 + all 15 苗 (incl. 跳蛋苗 190) + 園芸用品一式 present.
    expect(ids).toContain(191);
    expect(ids).toContain(150);
    for (const seed of [151, 152, 153, 161, 162, 163, 164, 171, 172, 173, 174, 181, 182, 183, 190]) {
      expect(ids).toContain(seed);
    }
    const money0 = state.money;
    const res = comf618HandlerEntry.handler(ctx(state, 618, pickOneAnswer(191)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 191)).toBe(1);
    expect(res.state.money).toBe(money0 - 1500);
  });

  it("八百屋 seeds 番茄 stock on first visit and buys one @3000", () => {
    const state = atShop("人間之里:八百屋");
    const money0 = state.money;
    const res = comf622HandlerEntry.handler(ctx(state, 622, pickOneAnswer(362)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 362)).toBe(1);
    expect(res.state.money).toBe(money0 - 3000);
    expect(res.state.itemSales?.[362]).toBe(-1);
  });

  it("keeps limited-stock depletion when the shop is reopened", () => {
    const state = atShop("人間之里:八百屋");
    state.itemSales = { 362: 3 };
    const first = comf622HandlerEntry.handler(ctx(state, 622, pickOneAnswer(362)));
    const second = comf622HandlerEntry.handler(ctx(first.state, 622, pickOneAnswer(362)));

    expect(first.state.itemSales?.[362]).toBe(2);
    expect(second.outcome).toBe("ok");
    expect(second.state.itemSales?.[362]).toBe(1);
    expect(itemCount(second.state, 362)).toBe(2);
  });

  it("does not revive a sold-out item merely by reopening the shop", () => {
    const state = atShop("人間之里:八百屋");
    state.itemSales = { 362: -1 };

    const res = comf622HandlerEntry.handler(ctx(state, 622, pickOneAnswer(362)));

    expect(res.outcome).toBe("noop");
    expect(res.state.itemSales?.[362]).toBe(-1);
    expect(itemCount(res.state, 362)).toBe(0);
  });

  it("酒屋 buys 浊酒 (id 51) @2400 (3000 @20% off), grants item, TIME +10", () => {
    const state = atShop("人間之里:酒屋");
    const money0 = state.money;
    const res = comf619HandlerEntry.handler(ctx(state, 619, pickOneAnswer(51)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 51)).toBe(1);
    expect(res.state.money).toBe(money0 - 2400);
    expect(res.state.time.tickValue).toBe(10);
  });

  it("酒屋 buys player-brewed 优质陈酿红酒 at its original item price", () => {
    const state = atShop("人間之里:酒屋");
    addItem(state, 570, 2);
    const spec = comf619HandlerEntry.prompt!(ctx(state, 619));
    expect(spec?.options.find((option) => option.id === "sell:570:2")?.detail).toBe("+10000 円");
    const res = comf619HandlerEntry.handler(ctx(state, 619, pickOneAnswer("sell:570:2")));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 570)).toBe(0);
    expect(res.state.money).toBe(state.money + 10000);
  });

  it("EV3 酒屋買取強化 adds +20 points to the sell rate and settles inventory/money", () => {
    const state = atShop("人間之里:酒屋");
    addItem(state, 51, 3);
    state.flagStore[FLAG_ID.酒屋買取強化] = 2;
    const spec = comf619HandlerEntry.prompt!(ctx(state, 619));
    expect(spec?.options.map((option) => option.id)).toContain("sell:51:3");
    const before = state.money;
    const res = comf619HandlerEntry.handler(ctx(state, 619, pickOneAnswer("sell:51:3")));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 51)).toBe(0);
    expect(res.state.money).toBe(before + 2700); // 3000 * (10+20)% * 3
    expect(res.state.flagStore[FLAG_ID.最後に酒屋に訪れた日]).toBe(1);
    expect(res.state.time.tickValue).toBe(10);
  });

  it("no answer (返回) → noop; 622 still advances TIME +10, no purchase", () => {
    const state = atShop("人間之里:八百屋");
    const res = comf622HandlerEntry.handler(ctx(state, 622));
    expect(res.outcome).toBe("noop");
    expect(res.state.time.tickValue).toBe(10);
    expect(itemCount(res.state, 362)).toBe(0);
  });

  it("614 cancel → noop with NO TIME (bare RETURN -1)", () => {
    const state = atShop("人間之里:食料品店");
    const res = comf614HandlerEntry.handler(ctx(state, 614));
    expect(res.outcome).toBe("noop");
    expect(res.state.time.tickValue).toBe(0);
  });

  it("can't afford → noop, no item, no money change", () => {
    const state = atShop("人間之里:八百屋");
    state.money = 100; // < 3000
    const res = comf622HandlerEntry.handler(ctx(state, 622, pickOneAnswer(362)));
    expect(res.outcome).toBe("noop");
    expect(itemCount(res.state, 362)).toBe(0);
    expect(res.state.money).toBe(100);
  });
});
