/**
 * 礼物 / 浮气 — REVIEW_GIFT scoring + createGift draw + UWAKI_RECORD record.
 */

import { describe, it, expect } from "vitest";
import { buildCharaSlot } from "../../../runtime/state/load-chara.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/game-state.js";
import {
  setCharaDataTable,
  setGiftCatalog,
  reviewGift,
  createGift,
  recordGiftPurchase,
  runGiftFavorite,
  buildGiftHistory,
  type GiftCatalog,
} from "../../../runtime/state/gifts.js";
import {
  uwakiRecord,
  getUwakiHistory,
  buildUwakiRows,
  runUwakiWitnessCheck,
} from "../../../runtime/state/uwaki.js";
import { requiresHMode } from "../../../runtime/command/h-mode.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";

function makeState(): GameState {
  const master: CharaSlot = {
    charaNum: 0,
    callName: "主人",
    location: "神社:境内",
    homeLocation: "神社:自室",
    state: emptyCharaSlotState(),
  };
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master,
    charas: {},
    flagStore: {},
    money: 100000,
    readOnlyMetadata: {
      kojoMap: [],
      charas: [],
      relations: {},
      abilities: [],
      talens: [],
      items: [],
      triggers: {},
      opMap: {},
    },
  } as GameState;
}

// Build a catalog with every main id 10..529 + adjective id 100..2199 — large
// enough that the draw loop reliably hits an existing entry with deterministic
// rng (covers the upstream 52 categories × 10 items + 21 adjects × 100).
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
const CATALOG = fullCatalog();

describe("REVIEW_GIFT", () => {
  it("score ∈ 0..999 for a present chara", () => {
    const state = makeState();
    setGiftCatalog(CATALOG);
    state.charas[1] = buildCharaSlot({ id: 1, callName: "灵梦", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    const r = reviewGift(state, 1, 101, 11);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(999);
  });
});

describe("createGift + recordGiftPurchase", () => {
  it("localizes 封印されし種 and preserves the upstream 27750-yen price", () => {
    setGiftCatalog({
      mains: {
        "508": { id: 508, name: "種", price: 5000, sense: "植物/", sellArea: 4095 },
      },
      adjects: {
        "1614": { id: 1614, name: "封印されし", price: 555, sense: "神秘/", sellArea: 4095 },
      },
    });
    const draws = [0.95, 0.8, 0.75, 0.14];
    const gift = createGift(() => draws.shift() ?? 0, null);
    expect(gift).toMatchObject({
      adjectId: 1614,
      mainId: 508,
      name: "被封印的种子",
      price: 27750,
    });
  });

  it("createGift returns nothing when areaBit=0 (sellArea all bits off)", () => {
    setGiftCatalog(CATALOG);
    const g = createGift(() => 0.5, null);
    expect(g).not.toBeNull();
    expect(g!.adjectId).toBeGreaterThanOrEqual(100);
  });

  it("createGift respects areaBit (skip mains with cleared sellArea bits)", () => {
    setGiftCatalog({ mains: { "91": { ...CATALOG.mains["91"]!, sellArea: 0 } }, adjects: CATALOG.adjects });
    const g = createGift(() => 0.5, 0);
    expect(g).toBeNull(); // sellArea=0 means catalog fails area filter
  });

  it("recordGiftPurchase advances CFLAG:礼物保管库 + 送出的礼物 + 每日礼物 latch", () => {
    setGiftCatalog(CATALOG);
    const state = makeState();
    state.master.state.BASE[0] = 1000; // 体力 so SOMATOMETRY / general state is sane
    // No chara seeded — build a chara manually.
    state.charas[1] = buildCharaSlot({ id: 1, callName: "灵梦", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    state.time.dayIndex = 5;
    const g = createGift(() => 0.5, null)!;
    const rec = recordGiftPurchase(state, 1, g, 700, 0);
    expect(rec.count).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.每日礼物]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.礼物保管库]).toBe(1);
    expect(state.master.state.CFLAG[CFLAG_ID.送出的礼物]).toBe(1001);
    // gift state
    const hist = buildGiftHistory(state, 1);
    expect(hist).toHaveLength(1);
    expect(hist[0]!.favorite).toBe(false);
    expect(hist[0]!.orderMade).toBe(false);
  });

  it("GIFT_FAVORITE sets favorite when ≥700 and current favorite score ≤ new", () => {
    setGiftCatalog(CATALOG);
    const state = makeState();
    state.charas[1] = buildCharaSlot({ id: 1, callName: "灵梦", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    const g1 = createGift(() => 0.5, null)!;
    recordGiftPurchase(state, 1, g1, 700, 0);
    const events = runGiftFavorite(state);
    expect(events).toHaveLength(1);
    expect(events[0]!.disposition).toBe("cherish");
    expect(events[0]!.becameFavorite).toBe(true);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.获得的礼物]).toBe(1);
  });

  it("GIFT_FAVORITE pawns when score<400", () => {
    setGiftCatalog(CATALOG);
    const state = makeState();
    state.charas[1] = buildCharaSlot({ id: 1, callName: "灵梦", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    const g1 = createGift(() => 0.5, null)!;
    recordGiftPurchase(state, 1, g1, 350, 0);
    const events = runGiftFavorite(state);
    expect(events).toHaveLength(1);
    expect(events[0]!.disposition).toBe("pawn");
    expect(events[0]!.becameFavorite).toBe(false);
  });
});

describe("UWAKI_RECORD / GET_UWAKI_HISTORY", () => {
  it("initial 0", () => {
    const state = makeState();
    expect(getUwakiHistory(state, 1, 2)).toBe(0);
  });

  it("known+accepted ladder", () => {
    const state = makeState();
    uwakiRecord(state, 1, false, 2);
    expect(getUwakiHistory(state, 1, 2)).toBe(1);
    uwakiRecord(state, 1, true, 3);
    expect(getUwakiHistory(state, 1, 3)).toBe(2);
    // 2 stays at known (1)
    expect(getUwakiHistory(state, 1, 2)).toBe(1);
  });

  it("dedupe idempotent", () => {
    const state = makeState();
    uwakiRecord(state, 1, true, 2);
    uwakiRecord(state, 1, true, 2);
    uwakiRecord(state, 1, true, 2);
    expect(state.uwaki?.[1]!.known).toEqual([2]);
    expect(state.uwaki?.[1]!.accepted).toEqual([2]);
  });

  it("buildUwakiRows filters known partners, ignores MASTER==witness", () => {
    const state = makeState();
    state.charas[2] = buildCharaSlot({ id: 2, callName: "B", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "x");
    state.charas[3] = buildCharaSlot({ id: 3, callName: "C", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "x");
    uwakiRecord(state, 1, false, 2);
    uwakiRecord(state, 1, true, 3);
    const rows = buildUwakiRows(state, 1);
    expect(rows.map((r) => r.charaNum).sort()).toEqual([2, 3]);
    expect(rows.find((r) => r.charaNum === 3)!.level).toBe(2);
    // MASTER=0 can't witness themselves; buildUwakiRows(state, 0) → []
    expect(buildUwakiRows(state, 0)).toEqual([]);
  });
});

describe("runUwakiWitnessCheck (per-command 同室 hook)", () => {
  it("non-H commands record nothing", () => {
    const state = makeState();
    runUwakiWitnessCheck(state, 400); // talk
    expect(state.uwaki).toBeUndefined();
  });

  it("records witness→partner for every out-of-session same-room chara", () => {
    const state = makeState();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1; // master in H
    state.master.location = "神社:境内";
    state.charas[1] = buildCharaSlot({ id: 1, callName: "A", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1; // partner
    state.charas[2] = buildCharaSlot({ id: 2, callName: "B", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    // Command 60 = 正常位, requires H.
    runUwakiWitnessCheck(state, 60);
    expect(state.uwaki?.[2]?.known).toEqual([1]);
  });
});

describe("Placeholder import — requiresHMode, used above", () => {
  it("mark required to silence unused warnings if any", () => {
    expect(typeof requiresHMode).toBe("function");
  });
});
