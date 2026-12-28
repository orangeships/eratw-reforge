/**
 * Phase 7 — `runtime/state/money.ts` (MONEY namespace helpers).
 *
 * Pins the pay/grant/lose/canAfford/formatMoney contract against
 * `COMMON.ERB:2864-2930` (floor-0 spend, no-op on ≤0, ¥-prefixed format).
 */

import { describe, it, expect } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { canAfford, formatMoney, grant, lose, pay } from "../../../runtime/state/money.js";

function withMoney(money: number) {
  const state = buildEmptyGameState();
  state.money = money;
  return state;
}

describe("state/money", () => {
  // -- canAfford --

  it("canAfford: true when balance ≥ cost", () => {
    expect(canAfford(withMoney(3000), 3000)).toBe(true);
    expect(canAfford(withMoney(99999), 200)).toBe(true);
  });

  it("canAfford: false when balance < cost", () => {
    expect(canAfford(withMoney(2999), 3000)).toBe(false);
    expect(canAfford(withMoney(0), 200)).toBe(false);
  });

  it("canAfford: cost ≤ 0 is always affordable (ERB early-out)", () => {
    expect(canAfford(withMoney(0), 0)).toBe(true);
    expect(canAfford(withMoney(0), -100)).toBe(true);
  });

  // -- pay / lose (floor-0, ERB PAY/LOST_MONEY_YEN) --

  it("pay: subtracts cost", () => {
    const s = withMoney(99999);
    pay(s, 3000);
    expect(s.money).toBe(96999);
  });

  it("pay: floors at 0 (MAX(0, MONEY-VALUE))", () => {
    const s = withMoney(100);
    pay(s, 3000);
    expect(s.money).toBe(0);
  });

  it("pay: no-op when cost ≤ 0", () => {
    const s = withMoney(500);
    pay(s, 0);
    pay(s, -50);
    expect(s.money).toBe(500);
  });

  it("lose: synonym for pay (same floor-0 subtract)", () => {
    const a = withMoney(99999);
    const b = withMoney(99999);
    pay(a, 200);
    lose(b, 200);
    expect(b.money).toBe(a.money);
  });

  it("lose: floors at 0 too", () => {
    const s = withMoney(50);
    lose(s, 200);
    expect(s.money).toBe(0);
  });

  // -- grant (GET_MONEY_YEN base; 黄金律 +30% deferred) --

  it("grant: adds amount", () => {
    const s = withMoney(0);
    grant(s, 99999);
    expect(s.money).toBe(99999);
  });

  it("grant: no-op when amount ≤ 0 (ERB early-out)", () => {
    const s = withMoney(500);
    grant(s, 0);
    grant(s, -100);
    expect(s.money).toBe(500);
  });

  it("grant: does NOT apply 黄金律 +30% (MAGIC_DLC, deferred)", () => {
    const s = withMoney(0);
    grant(s, 1000);
    expect(s.money).toBe(1000); // not 1300
  });

  // -- formatMoney (金額表示: MONEYSTR #,##0 + ¥) --

  it("formatMoney: thousands-separated ¥ prefix", () => {
    expect(formatMoney(0)).toBe("¥0");
    expect(formatMoney(200)).toBe("¥200");
    expect(formatMoney(1000)).toBe("¥1,000");
    expect(formatMoney(3000)).toBe("¥3,000");
    expect(formatMoney(99999)).toBe("¥99,999");
    expect(formatMoney(1000000)).toBe("¥1,000,000");
  });

  it("formatMoney: renders negatives (safety; pay floors prevent them)", () => {
    expect(formatMoney(-200)).toBe("¥-200");
  });
});
