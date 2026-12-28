/**
 * P4 — Panty collection system tests.
 *
 * Pins: PANTS_TEMP access, pantyGet integration, COMF401 transfer.
 */

import { describe, it, expect } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { charaStatsToSlotState } from "../../../runtime/state/load-chara.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  MAXPANTS,
  PANTS_MGMT_OFFSET,
  FLAG_PANTY_TRANSIT,
  FLAG_PANTY_SPECIES,
  addPantsTemp,
  getPantsTemp,
  hasPantsInTransit,
  getCollectionCount,
  transferPantsTemp,
  recountSpecies,
  commitPantsCollection,
  acquirePants,
  canSendPantsToGap,
  transferPantsToGap,
  replenishPantyGap,
  listPantyCollectionBonuses,
  claimPantyCollectionBonus,
  spendCollectionDuplicates,
} from "../../../runtime/state/panty-collection.js";
import { ITEM_ID, itemCount } from "../../../runtime/state/items.js";
import { pantyGet } from "../../../runtime/state/clothing-write.js";

function stateWithChara() {
  const s = buildEmptyGameState();
  const t = charaStatsToSlotState({
    id: 1, name: "test", callName: "test",
    BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {},
  });
  s.charas[1] = { charaNum: 1, callName: "test", location: "test", state: t };
  // Seed a panty on the chara
  s.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;
  return s;
}

describe("P4 pantsTemp accessors", () => {
  it("getPantsTemp returns 0 for empty state", () => {
    const s = buildEmptyGameState();
    expect(getPantsTemp(s, 1, 5)).toBe(0);
  });

  it("addPantsTemp increments and sets transit flag", () => {
    const s = buildEmptyGameState();
    const n = addPantsTemp(s, 1, 5);
    expect(n).toBe(1);
    expect(getPantsTemp(s, 1, 5)).toBe(1);
    expect(s.flagStore[FLAG_PANTY_TRANSIT]).toBe(1);
  });

  it("addPantsTemp accumulates multiple pieces", () => {
    const s = buildEmptyGameState();
    addPantsTemp(s, 1, 5);
    addPantsTemp(s, 1, 5);
    expect(getPantsTemp(s, 1, 5)).toBe(2);
  });

  it("hasPantsInTransit returns false when no transit flag", () => {
    const s = buildEmptyGameState();
    expect(hasPantsInTransit(s)).toBe(false);
  });

  it("hasPantsInTransit returns true after addPantsTemp", () => {
    const s = buildEmptyGameState();
    addPantsTemp(s, 1, 3);
    expect(hasPantsInTransit(s)).toBe(true);
  });
});

describe("P4 permanent collection", () => {
  it("getCollectionCount returns 0 for empty collection", () => {
    const s = stateWithChara();
    expect(getCollectionCount(s, 1, 5)).toBe(0);
  });

  it("transferPantsTemp moves temp to permanent", () => {
    const s = stateWithChara();
    addPantsTemp(s, 1, 5);
    const n = transferPantsTemp(s, 1, 5);
    expect(n).toBe(1);
    expect(getCollectionCount(s, 1, 5)).toBe(1);
    expect(getPantsTemp(s, 1, 5)).toBe(0); // cleared
  });

  it("transferPantsTemp returns 0 when temp is empty", () => {
    const s = stateWithChara();
    expect(transferPantsTemp(s, 1, 99)).toBe(0);
  });

  it("recountSpecies counts unique types across all charas", () => {
    const s = stateWithChara();
    s.charas[2] = { charaNum: 2, callName: "b", location: "test", state: charaStatsToSlotState({ id: 2, name: "b", callName: "b", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {} }) };
    // Manually set some collection counts
    s.charas[1]!.state.CFLAG[5 + PANTS_MGMT_OFFSET] = 3;
    s.charas[2]!.state.CFLAG[5 + PANTS_MGMT_OFFSET] = 1; // chara2's type 5 = separate species
    s.charas[2]!.state.CFLAG[7 + PANTS_MGMT_OFFSET] = 2; // chara2's type 7 = 3rd species
    const n = recountSpecies(s);
    expect(n).toBe(3); // 灵夢-type5 + ch2-type5 + ch2-type7
    expect(s.flagStore[FLAG_PANTY_SPECIES]).toBe(3);
  });

  it("commitPantsCollection transfers all temp + resets transit", () => {
    const s = stateWithChara();
    addPantsTemp(s, 1, 5);
    addPantsTemp(s, 1, 7);
    addPantsTemp(s, 1, 5); // 2x of type 5
    const lines = commitPantsCollection(s);
    expect(lines.length).toBeGreaterThanOrEqual(1);
    // All cleared from temp
    expect(getPantsTemp(s, 1, 5)).toBe(0);
    expect(getPantsTemp(s, 1, 7)).toBe(0);
    // In permanent collection
    expect(getCollectionCount(s, 1, 5)).toBe(2);
    expect(getCollectionCount(s, 1, 7)).toBe(1);
    // Transit flag cleared
    expect(s.flagStore[FLAG_PANTY_TRANSIT] ?? 0).toBe(0);
    // Species count
    expect(s.flagStore[FLAG_PANTY_SPECIES]).toBe(2);
  });
});

describe("P4 pantyGet integration", () => {
  it("pantyGet stolen stores in PANTS_TEMP without gift state", () => {
    const s = stateWithChara();
    // Verify chara has panties
    const prePanties = s.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２];
    expect(prePanties).toBe(5);

    const s2 = pantyGet(s, 1, "stolen");
    // Panties removed from EQUIP
    expect(s2.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0).toBe(0);
    // CFLAG:没穿内裤 = 1 (stolen; 2 is reserved for a real gift path)
    expect(s2.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(1);
    // In PANTS_TEMP
    expect(getPantsTemp(s2, 1, 5)).toBe(1);
    expect(hasPantsInTransit(s2)).toBe(true);
  });

  it("pantyGet drop does NOT store in PANTS_TEMP", () => {
    const s = stateWithChara();
    const s2 = pantyGet(s, 1, "drop");
    expect(getPantsTemp(s2, 1, 5)).toBe(0);
  });
});

describe("PANTS_SUKIMA portable gap", () => {
  it("auto acquisition transfers at home without consuming a charge", () => {
    const s = stateWithChara();
    s.homeLocation = "test";
    s.master.location = "test";
    s.items = { [ITEM_ID.收藏隙間]: 1 };
    s.flagStore[FLAG_ID.C隙間自動仕様] = 1;
    const result = acquirePants(s, 1, 5);
    expect(result.transferred).toBe(1);
    expect(getCollectionCount(s, 1, 5)).toBe(1);
    expect(getPantsTemp(s, 1, 5)).toBe(0);
    expect(itemCount(s, ITEM_ID.收藏隙間)).toBe(1);
  });

  it("does not auto-transfer when the original acquisition gate has no gap charge", () => {
    const s = stateWithChara();
    s.homeLocation = "test";
    s.master.location = "test";
    s.flagStore[FLAG_ID.C隙間自動仕様] = 1;
    const result = acquirePants(s, 1, 5);
    expect(result.transferred).toBe(0);
    expect(getPantsTemp(s, 1, 5)).toBe(1);
  });

  it("manual transfer away from home consumes one gap charge", () => {
    const s = stateWithChara();
    s.homeLocation = "home";
    s.master.location = "forest";
    s.items = { [ITEM_ID.收藏隙間]: 2 };
    addPantsTemp(s, 1, 5);
    expect(canSendPantsToGap(s)).toBe(true);
    expect(transferPantsToGap(s, 1, 5)).toBe(1);
    expect(itemCount(s, ITEM_ID.收藏隙間)).toBe(1);
    expect(s.flagStore[FLAG_PANTY_TRANSIT] ?? 0).toBe(0);
  });

  it("replenishes once per morning and follows the upstream date-marker formula", () => {
    const s = buildEmptyGameState();
    const first = replenishPantyGap(s);
    expect(first.amount).toBe(200);
    expect(first.bookAmount).toBe(20);
    expect(itemCount(s, ITEM_ID.收藏隙間)).toBe(200);
    expect(itemCount(s, ITEM_ID.易書)).toBe(20);
    expect(replenishPantyGap(s).amount).toBe(0);
    expect(itemCount(s, ITEM_ID.易書)).toBe(20);
    s.time.dayIndex = 3;
    s.flagStore[86] = 5;
    const catchUp = replenishPantyGap(s);
    expect(catchUp.amount).toBe(40);
    expect(catchUp.bookAmount).toBe(10);
    expect(itemCount(s, ITEM_ID.收藏隙間)).toBe(240);
    expect(itemCount(s, ITEM_ID.易書)).toBe(30);
    s.time.dayIndex++;
    s.items![ITEM_ID.易書] = 499;
    expect(replenishPantyGap(s).bookAmount).toBe(1);
    expect(itemCount(s, ITEM_ID.易書)).toBe(500);
  });
});

describe("SHOP_COLLECTION collection bonuses and duplicate sale", () => {
  it("retains one of each permanent species and pays 100 yen per duplicate", () => {
    const s = stateWithChara();
    s.charas[1]!.state.CFLAG[100 + 5] = 3;
    s.money = 0;
    expect(spendCollectionDuplicates(s)).toBe(2);
    expect(getCollectionCount(s, 1, 5)).toBe(1);
    expect(s.money).toBe(200);
    expect(s.flagStore[FLAG_PANTY_SPECIES]).toBe(1);
  });

  it("lists and claims the first two milestones with their upstream effects", () => {
    const s = stateWithChara();
    s.flagStore[FLAG_PANTY_SPECIES] = 30;
    s.money = 0;
    s.casinoChips = 0;
    expect(listPantyCollectionBonuses(s)[0]).toMatchObject({ threshold: 10, available: true, claimed: false });
    expect(claimPantyCollectionBonus(s, 1)).toMatchObject({ ok: true, id: 1 });
    expect(s.money).toBe(10_000);
    expect(s.casinoChips).toBe(200);
    expect(claimPantyCollectionBonus(s, 1).reason).toBe("already-claimed");
    expect(claimPantyCollectionBonus(s, 2)).toMatchObject({ ok: true, id: 2 });
    expect(s.master.state.TALENT[TALENT_ID.劣情察知] ?? 0).toBe(1);
  });

  it("applies altar and max-base rewards at later milestones", () => {
    const s = stateWithChara();
    s.flagStore[FLAG_PANTY_SPECIES] = 2_000;
    s.master.state.MAXBASE[BASE_ID.体力] = 1_000;
    s.master.state.MAXBASE[BASE_ID.TSP] = 100;
    expect(claimPantyCollectionBonus(s, 3).ok).toBe(true);
    expect(itemCount(s, ITEM_ID.祭壇)).toBe(1);
    expect(claimPantyCollectionBonus(s, 6).ok).toBe(true);
    expect(s.master.state.MAXBASE[BASE_ID.体力]).toBe(1_500);
    expect(claimPantyCollectionBonus(s, 8).ok).toBe(true);
    expect(s.master.state.MAXBASE[BASE_ID.TSP]).toBe(600);
  });
});
