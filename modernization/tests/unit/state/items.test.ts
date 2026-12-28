/**
 * Phase 7 (P1) — `runtime/state/items.ts` (ITEM namespace helpers).
 *
 * Pins the hasItem/itemCount/addItem/removeItem/buyItem contract against
 * `ERB/SHOP関連/SHOP_ITEM.ERB` (@SHOP_ASK / @ITEM_MATOMEGAI):
 *   - missing item / missing map reads as 0
 *   - addItem lazily creates the map; no-op on ≤0
 *   - removeItem floors at 0 and keeps the map sparse; no-op on ≤0
 *   - buyItem is atomic (money + item move together or not at all),
 *     applies discount per-unit with truncation before scaling by count
 */

import { describe, it, expect } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import {
  hasItem,
  itemCount,
  addItem,
  removeItem,
  buyItem,
} from "../../../runtime/state/items.js";

function withMoney(money: number) {
  const state = buildEmptyGameState();
  state.money = money;
  return state;
}

describe("state/items", () => {
  // -- readers --

  it("itemCount reads 0 when the map is unset", () => {
    const state = buildEmptyGameState();
    expect(state.items).toBeUndefined();
    expect(itemCount(state, 0)).toBe(0);
  });

  it("itemCount reads 0 for an absent id", () => {
    const state = buildEmptyGameState();
    state.items = { 5: 3 };
    expect(itemCount(state, 99)).toBe(0);
    expect(itemCount(state, 5)).toBe(3);
  });

  it("hasItem: true at min, false below; min<=0 trivially true", () => {
    const state = buildEmptyGameState();
    state.items = { 0: 2 };
    expect(hasItem(state, 0)).toBe(true);
    expect(hasItem(state, 0, 2)).toBe(true);
    expect(hasItem(state, 0, 3)).toBe(false);
    expect(hasItem(state, 0, 0)).toBe(true);
  });

  // -- addItem --

  it("addItem lazily creates the items map", () => {
    const state = buildEmptyGameState();
    expect(state.items).toBeUndefined();
    addItem(state, 12, 4);
    expect(state.items).toEqual({ 12: 4 });
  });

  it("addItem accumulates onto an existing count", () => {
    const state = withMoney(0);
    state.items = { 12: 4 };
    addItem(state, 12, 3);
    expect(state.items?.[12]).toBe(7);
  });

  it("addItem is a no-op on count <= 0", () => {
    const state = withMoney(0);
    addItem(state, 12, 0);
    addItem(state, 12, -5);
    expect(state.items).toBeUndefined();
  });

  // -- removeItem --

  it("removeItem decrements and keeps the map sparse (delete at 0)", () => {
    const state = withMoney(0);
    state.items = { 12: 5 };
    removeItem(state, 12, 3);
    expect(state.items?.[12]).toBe(2);
    removeItem(state, 12, 2);
    expect(state.items?.[12]).toBeUndefined(); // deleted, not 0
  });

  it("removeItem floors at 0 (never negative)", () => {
    const state = withMoney(0);
    state.items = { 12: 2 };
    removeItem(state, 12, 10);
    expect(state.items?.[12]).toBeUndefined();
  });

  it("removeItem is a no-op on count <= 0 and on an unset map", () => {
    const state = withMoney(0);
    state.items = { 12: 2 };
    removeItem(state, 12, 0);
    expect(state.items?.[12]).toBe(2);
    const bare = buildEmptyGameState();
    removeItem(bare, 12, 1); // no map → no-op, no creation
    expect(bare.items).toBeUndefined();
  });

  // -- buyItem (atomic money + item) --

  it("buyItem: affordable → money decremented, item added, returns true", () => {
    const state = withMoney(10000);
    const ok = buyItem(state, 0, 1, 3000);
    expect(ok).toBe(true);
    expect(state.money).toBe(7000);
    expect(itemCount(state, 0)).toBe(1);
  });

  it("buyItem: unaffordable → no change, returns false", () => {
    const state = withMoney(2999);
    const ok = buyItem(state, 0, 1, 3000);
    expect(ok).toBe(false);
    expect(state.money).toBe(2999);
    expect(itemCount(state, 0)).toBe(0);
  });

  it("buyItem: exact-afford succeeds (<=MONEY, matching @SHOP_ASK gate)", () => {
    const state = withMoney(3000);
    expect(buyItem(state, 0, 1, 3000)).toBe(true);
    expect(state.money).toBe(0);
    expect(itemCount(state, 0)).toBe(1);
  });

  it("buyItem: bulk multiplies the per-unit price by count", () => {
    const state = withMoney(10000);
    expect(buyItem(state, 1, 3, 3000)).toBe(true);
    expect(state.money).toBe(1000); // 10000 - 3000*3
    expect(itemCount(state, 1)).toBe(3);
  });

  it("buyItem: discount applies per-unit with truncation (era int division)", () => {
    // price 3000, discount 10% → unit = trunc(3000*90/100) = trunc(2700) = 2700
    const state = withMoney(10000);
    expect(buyItem(state, 0, 2, 3000, 10)).toBe(true);
    expect(state.money).toBe(10000 - 2700 * 2);
    // price 3333, discount 10% → unit = trunc(3333*90/100) = trunc(2999.7) = 2999
    const s2 = withMoney(10000);
    expect(buyItem(s2, 1, 1, 3333, 10)).toBe(true);
    expect(s2.money).toBe(10000 - 2999);
  });

  it("buyItem: discount truncation is per-unit, not on the lump sum", () => {
    // 3333 *90/100 = 2999.7 → per-unit trunc 2999; *3 = 8997.
    // (Lump-sum trunc of 3333*3*90/100 = trunc(89991/100)=8999 would differ.)
    const state = withMoney(10000);
    expect(buyItem(state, 1, 3, 3333, 10)).toBe(true);
    expect(state.money).toBe(10000 - 2999 * 3);
  });

  it("buyItem: count <= 0 is a no-op success (nothing changes)", () => {
    const state = withMoney(5000);
    expect(buyItem(state, 0, 0, 3000)).toBe(true);
    expect(state.money).toBe(5000);
    expect(itemCount(state, 0)).toBe(0);
  });

  it("buyItem: price <= 0 is a free add (no money failure)", () => {
    const state = withMoney(0);
    expect(buyItem(state, 47, 1, 0)).toBe(true); // 新鲜精液, price 0
    expect(state.money).toBe(0);
    expect(itemCount(state, 47)).toBe(1);
  });

  it("buyItem does not mutate the input's items when run on a clone", () => {
    const state = withMoney(10000);
    state.items = { 0: 1 };
    const clone = structuredClone(state);
    buyItem(clone, 0, 1, 3000);
    expect(itemCount(state, 0)).toBe(1); // original untouched
    expect(state.money).toBe(10000);
  });
});
