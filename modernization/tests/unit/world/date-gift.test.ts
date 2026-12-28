/**
 * `@GIFT_DATE_EVENT` / `@CREATE_GIFT_FROM_CHARA` — the post-date gift.
 *
 * The contract under test is the *window*, not a particular gift: upstream
 * redraws until `REVIEW_GIFT` lands in [701, 1000] and gives up (RESULT -1)
 * otherwise, which the caller turns into `SP_EVENT 3`.
 *
 * Every catalog entry here shares one sense string and one price, so the score
 * is identical no matter which pair `createGift` happens to draw — that is what
 * makes the window assertions deterministic. `REVIEW_GIFT` adds fixed tags
 * (`大炮弹/` to good, `粗悪/`×6 plus race/ability checks to bad), so the liked
 * set is sized to clear 701 rather than guessed at.
 */

import { afterEach, describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { setCharaDataTable } from "../../../runtime/state/chara-data.js";
import {
  buildGiftHistory,
  giftStateOf,
  setGiftCatalog,
  type GiftCatalog,
} from "../../../runtime/state/gifts.js";
import {
  createGiftFromChara,
  dateGiftNarration,
  recordCharaGift,
} from "../../../runtime/world/date-gift.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import type { Rng } from "../../../runtime/command/types.js";

/** Six tags the partner likes; `安物/` rides along because the price lands
 *  below the 1500 threshold and `REVIEW_GIFT` appends it. */
const GIFT_TAGS = ["握", "布制", "装饰", "小", "圆", "安物/"];

/** Deterministic `Rng` — the draw sequence is irrelevant, only the window is. */
const rng: Rng = { next: () => 0.42, int: (max) => Math.floor(0.42 * max), pick: (a) => a[0]! };

function catalog(): GiftCatalog {
  const mains: GiftCatalog["mains"][string] = {};
  for (let c = 1; c <= 52; c++) {
    for (let r = 0; r < 10; r++) {
      const id = c * 10 + r;
      // price 600 × 100 / 100 = 600 ⇒ below 1500 ⇒ "安物/" appended.
      mains[String(id)] = {
        id,
        name: `本体${id}`,
        price: 600,
        sense: GIFT_TAGS.slice(0, 5).map((t) => `${t}/`).join(""),
        sellArea: 4095,
      };
    }
  }
  const adjects: GiftCatalog["adjects"][string] = {};
  for (let c = 1; c <= 21; c++) {
    for (let r = 0; r < 100; r++) {
      const id = c * 100 + r;
      adjects[String(id)] = {
        id,
        name: `形容词${id}`,
        price: 100,
        sense: "",
        sellArea: 4095,
      };
    }
  }
  return { mains, adjects };
}

function withPartner(likes: string, dislikes: string): GameState {
  const state = buildSeededGameState();
  state.charas[1] = {
    charaNum: 1,
    callName: "小铃",
    location: "人間之里",
    homeLocation: "命蓮寺",
    state: emptyCharaSlotState(),
  };
  setGiftCatalog(catalog());
  setCharaDataTable({ 1: { senseLike: likes, senseDislike: dislikes } });
  return state;
}

afterEach(() => {
  setGiftCatalog(null);
  setCharaDataTable(null);
});

describe("CREATE_GIFT_FROM_CHARA", () => {
  it("returns a gift scored inside the 701..1000 window", () => {
    const state = withPartner("握/布制/装饰/小/圆/安物/", "");
    const gift = createGiftFromChara(state, 1, rng);
    expect(gift).not.toBeNull();
    expect(gift!.score).toBeGreaterThanOrEqual(701);
    expect(gift!.score).toBeLessThanOrEqual(1000);
    expect(gift!.name).not.toBe("");
    expect(gift!.sense).toContain("安物/");
  });

  it("gives up (upstream RESULT -1) when the window is unreachable", () => {
    // Likes nothing of what is on offer; dislikes all of it. The bounded retry
    // budget must terminate rather than spin like upstream's bare `RESTART`.
    const state = withPartner(
      "",
      "握/布制/装饰/小/圆/安物/粗悪/妖術/骨/血/毒/符卡/跳蛋/大炮弹/",
    );
    expect(createGiftFromChara(state, 1, rng)).toBeNull();
  });

  it("gives up when the gift catalog is not loaded", () => {
    const state = withPartner("握/布制/装饰/小/圆/安物/", "");
    setGiftCatalog(null);
    expect(createGiftFromChara(state, 1, rng)).toBeNull();
  });

  it("honours an explicit score range", () => {
    const state = withPartner("握/布制/装饰/小/圆/安物/", "");
    // 750-ish is outside [900, 1000], so it must retry out and give up.
    expect(createGiftFromChara(state, 1, rng, 900, 1000)).toBeNull();
  });
});

describe("recordCharaGift (chara → master direction)", () => {
  it("appends to `given` and mirrors CFLAG:送出的礼物 on the partner", () => {
    const state = withPartner("握/布制/装饰/小/圆/安物/", "");
    const gift = createGiftFromChara(state, 1, rng)!;
    // `onDate` = 0: upstream packs no location for this direction (the
    // `约会中 * 1e7` term is a flag), and 0 keeps it clear of the area 99
    // that `buildGiftHistory` reads as "order-made".
    const record = recordCharaGift(state, 1, gift, 7, 0);

    expect(record).not.toBeNull();
    expect(giftStateOf(state, 1).given).toHaveLength(1);
    expect(giftStateOf(state, 1).given![0]).toMatchObject({
      count: 1,
      day: 7,
      area: 0,
      name: gift.name,
    });
    // 回数*1000 + MASTER — the partner is the giver here, not the master.
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.送出的礼物]).toBe(1000 + 0);
    // The shop direction is untouched.
    expect(giftStateOf(state, 1).records).toHaveLength(0);
  });

  it("increments 回数 on a second gift", () => {
    const state = withPartner("握/布制/装饰/小/圆/安物/", "");
    recordCharaGift(state, 1, createGiftFromChara(state, 1, rng)!, 1, 0);
    recordCharaGift(state, 1, createGiftFromChara(state, 1, rng)!, 2, 0);
    expect(giftStateOf(state, 1).given!.map((g) => g.count)).toEqual([1, 2]);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.送出的礼物]).toBe(2000);
  });

  it("is not yet surfaced by buildGiftHistory (known gap, see DEBUG-BOARD)", () => {
    // `buildGiftHistory` walks `records` only, so the date-gift direction is
    // persisted but invisible. Pinned deliberately: when a reader is added for
    // `given`, this test must change with it rather than rot.
    const state = withPartner("握/布制/装饰/小/圆/安物/", "");
    recordCharaGift(state, 1, createGiftFromChara(state, 1, rng)!, 3, 0);

    expect(giftStateOf(state, 1).given).toHaveLength(1);
    expect(buildGiftHistory(state, 1)).toEqual([]);
  });
});

describe("dateGiftNarration", () => {
  const state = buildSeededGameState();
  const partner = {
    charaNum: 1,
    callName: "小铃",
    location: "人間之里",
    homeLocation: "命蓮寺",
    state: emptyCharaSlotState(),
  };

  it("picks a distinct opener per 性格傾向", () => {
    const lines = [0, 1, 2, 3, 4, 5].map((clique) => {
      partner.state.CFLAG[CFLAG_ID.性格傾向] = clique;
      return dateGiftNarration(partner);
    });
    expect(new Set(lines).size).toBe(6);
    for (const line of lines) expect(line).toContain("小铃");
  });
});
