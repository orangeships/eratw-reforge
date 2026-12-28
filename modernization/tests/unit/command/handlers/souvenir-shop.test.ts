import { describe, it, expect } from "vitest";
import { CommandCatalog, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  drawShelf,
  effectiveGiftPrice,
  giftShopAt,
  souvenirShop626HandlerEntry,
} from "../../../../runtime/command/handlers/souvenir-shop.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { setGiftCatalog, type GiftCatalog } from "../../../../runtime/state/gifts.js";
import { CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { RINNOSUKE_HOME, RINNOSUKE_ROLE } from "../../../../runtime/world/dynamic-characters.js";
import giftCatalogBundle from "../../../../../web/app/game/gift-catalog.bundle.json";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function fullCatalog(): GiftCatalog {
  const mains: Record<string, GiftCatalog["mains"][string]> = {};
  for (let c = 1; c <= 52; c++) {
    for (let r = 0; r < 10; r++) {
      const id = c * 10 + r;
      mains[String(id)] = { id, name: `本体${id}`, price: 600, sense: "握住/布製/装飾/", sellArea: 4095 };
    }
  }
  const adjects: Record<string, GiftCatalog["adjects"][string]> = {};
  for (let c = 1; c <= 21; c++) {
    for (let r = 0; r < 100; r++) {
      const id = c * 100 + r;
      adjects[String(id)] = { id, name: `形容词${id}`, price: 100, sense: "シンプル/別緻/", sellArea: 4095 };
    }
  }
  return { mains, adjects };
}

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 1, commandNo: 626, rng: zeroRng, now: () => 0, promptAnswer };
}

function withTarget(location: string) {
  const state = buildSeededGameState();
  state.master.location = location;
  state.charas[1] = { charaNum: 1, callName: "相手", location, state: emptyCharaSlotState() };
  return state;
}

describe("souvenir shop (COMF626) — expanded-map locations", () => {
  it("ships every generated souvenir atom without Japanese kana or の/な display suffixes", () => {
    const names = [
      ...Object.values(giftCatalogBundle.mains).map((item) => item.name),
      ...Object.values(giftCatalogBundle.adjects).map((item) => item.name),
    ];
    expect(names).toHaveLength(780);
    expect(names.filter((name) => /[ぁ-ゖァ-ヺ]/u.test(name))).toEqual([]);
    expect(names.filter((name) => /(?:の|な)$/u.test(name))).toEqual([]);
  });

  it("registers 626", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(626)).toBe(true);
  });

  it("maps all built original gift-shop arms to AREA_SETBIT ids", () => {
    expect(giftShopAt("魔法之森:香霖堂")).toEqual({ areaBit: 5, areaId: 5 });
    expect(giftShopAt("彼岸")).toEqual({ areaBit: 6, areaId: 6 });
    expect(giftShopAt("妖怪之山・山麓:山道・通往沼澤之道")).toEqual({ areaBit: 7, areaId: 7 });
    expect(giftShopAt("守矢神社:境内")).toEqual({ areaBit: 8, areaId: 8 });
    expect(giftShopAt("旧都:大街")).toEqual({ areaBit: 9, areaId: 9 });
    expect(giftShopAt("月之世界:玉兎街")).toEqual({ areaBit: 10, areaId: 10 });
  });

  it("is executable at 香霖堂 and draws a nonempty shelf", () => {
    setGiftCatalog(fullCatalog());
    const state = withTarget("魔法之森:香霖堂");
    expect(souvenirShop626HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
    expect(souvenirShop626HandlerEntry.displayCheck!(ctx(state)).labelOverride).toBe("香霖堂");
    expect(drawShelf(state).length).toBeGreaterThan(0);
  });

  it("purchase at 香霖堂 records forest area and marks today's gift", () => {
    setGiftCatalog(fullCatalog());
    const state = withTarget("魔法之森:香霖堂");
    const gift = drawShelf(state)[0]!;
    const money0 = state.money;
    const res = souvenirShop626HandlerEntry.handler(ctx(state, pickOneAnswer(0)));
    expect(res.outcome).toBe("ok");
    expect(res.state.money).toBe(money0 - gift.price);
    expect(res.state.time.tickValue).toBe(10);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.每日礼物]).toBe(1);
    expect(res.state.gifts?.[1]?.records[0]?.area).toBe(5);
  });

  it("uses the same EV27 half price in prompt affordability and final payment", () => {
    setGiftCatalog(fullCatalog());
    const state = withTarget("魔法之森:香霖堂");
    state.flagStore[872] = 105; // 100 + region 5
    const gift = drawShelf(state)[0]!;
    const price = effectiveGiftPrice(state, gift);
    expect(price).toBe(Math.trunc(gift.price / 2));
    state.money = price;
    const prompt = souvenirShop626HandlerEntry.prompt!(ctx(state))!;
    expect(prompt.options[0]?.disabled).toBe(false);
    const res = souvenirShop626HandlerEntry.handler(ctx(state, pickOneAnswer(0)));
    expect(res.outcome).toBe("ok");
    expect(res.state.money).toBe(0);
  });

  it("replaces the ordinary shelf with all 20 EV33 market gifts", () => {
    const state = withTarget("魔法之森:香霖堂");
    state.flagStore[874] = 10;
    state.marketGifts = Array.from({ length: 20 }, (_, index) => ({
      adjectId: 100 + index,
      mainId: 200 + index,
      name: `市场礼物${index}`,
      price: 1000 + index,
    }));
    expect(drawShelf(state)).toEqual(state.marketGifts);
    expect(souvenirShop626HandlerEntry.prompt!(ctx(state))?.options).toHaveLength(21);
  });

  it("does not let the shopkeeper receive a souvenir bought in his own shop", () => {
    setGiftCatalog(fullCatalog());
    const state = withTarget(RINNOSUKE_HOME);
    state.charas[1]!.location = RINNOSUKE_HOME;
    state.dynamicCharacters = {
      1: { origin: "authored", role: RINNOSUKE_ROLE },
    };
    expect(souvenirShop626HandlerEntry.execCheck!(ctx(state))).toMatchObject({
      ok: false,
      reason: { kind: "precondition" },
    });
  });
});
