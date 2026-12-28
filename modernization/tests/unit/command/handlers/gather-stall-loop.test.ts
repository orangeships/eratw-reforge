/**
 * Parity QA P-28 — the 采集→売→MONEY loop is CLOSED (not deferred).
 *
 * The two halves were built in separate slices (gathering.ts COMF445 in P3;
 * stall.ts COMF447 in §3C) and each tested in isolation, but the
 * checklist flagged "卖那半截 defer" because no test wired the OUTPUT of
 * gather (real 素材 ITEM ids) into the INPUT of stall (sellable lineup →
 * runStall → MONEY). This file pins that end-to-end chain:
 *
 *   gather (zeroRng → finds 普通菌菇 600, a SELLABLE 素材)
 *     → addItem(600, 1) lands in state.items
 *     → move to 人間之里:中央広場 (stall spot 3, no permission gate)
 *     → stall handler buildLineup picks 600 (itemSellable(600)=true)
 *     → runStall sells it → MONEY increases, ITEM 600 decreases to 0
 *
 * Faithful note: only a SUBSET of gathered 素材 are stall-sellable
 * (upstream `@ITEM_SELLABLE` CASE ranges: 600/611/616/626-629 among the
 * spot-1 pool); 601/602/607/608/612/619/621/622/636/665/666 are cooking
 * ingredients, NOT stall goods — that's correct upstream behavior, not a
 * bug. 600 is one of the sellable ones, so it exercises the real loop.
 */
import { describe, it, expect } from "vitest";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { gatheringHandlerEntry } from "../../../../runtime/command/handlers/gathering.js";
import { stallHandlerEntry } from "../../../../runtime/command/handlers/stall.js";
import { ABL_ID, BASE_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { itemCount } from "../../../../runtime/state/items.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

/** Gather RNG: int()→0 forces pattern 0 / start 600 / qty roll 0 → 普通菌菇(600) x1. */
const gatherRng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

/** Stall RNG: int(n)→n-1 (max valid) forces max 来客, a slot pick, and a sale. */
const stallRng: Rng = {
  next: () => 0,
  int: (n: number) => Math.max(0, n - 1),
  pick: <T,>(a: readonly T[]) => a[0]!,
};

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  commandNo: number,
  rng: Rng,
): CommandContext {
  return { state, actor: 0, target: 0, commandNo, rng, now: () => 0 };
}

/** Master qualified for BOTH gather (気力≥650/体力≥680) and stall (気力≥300/体力≥400),
 *  with 採集Lv=2/教養=3 → gather power 45 (finds price-100 600). */
function seed() {
  const s = buildEmptyGameState();
  s.master.state.BASE[BASE_ID.気力] = 1000;
  s.master.state.BASE[BASE_ID.体力] = 1000;
  s.master.state.ABL[ABL_ID.教養] = 3;
  s.master.state.TALENT[TALENT_ID.採集Lv] = 2;
  s.money = 5000;
  return s;
}

describe("P-28 gather→stall→money loop (COMF445 → COMF447)", () => {
  it("gathered sellable 素材 (600) sells at the stall for MONEY", () => {
    // 1. GATHER at 鎮守之森 → 普通菌菇(600) x1 lands in inventory.
    const s = seed();
    s.master.location = "鎮守之森";
    const gatherRes = gatheringHandlerEntry.handler(ctx(s, 445, gatherRng));
    expect(gatherRes.outcome).toBe("ok");
    expect(itemCount(gatherRes.state, 600)).toBe(1);
    expect(gatherRes.state.money).toBe(5000); // gather earns no money

    // 2. WALK to 人間之里:中央広場 (stall spot 3, no permission gate).
    gatherRes.state.master.location = "人間之里:中央広場";

    // Gather cost 気力 150 / 体力 120 → 850 / 880, still ≥ stall's 300/400.
    expect(stallHandlerEntry.execCheck!(ctx(gatherRes.state, 447, stallRng)).ok).toBe(true);

    // 3. STALL — the gathered 600 is sellable → buildLineup picks it → runStall sells.
    const moneyBefore = gatherRes.state.money;
    const stallRes = stallHandlerEntry.handler(ctx(gatherRes.state, 447, stallRng));
    expect(stallRes.outcome).toBe("ok");

    // MONEY increased; the 1 unit of 600 is sold out.
    expect(stallRes.state.money).toBeGreaterThan(moneyBefore);
    expect(itemCount(stallRes.state, 600)).toBe(0);
  });

  it("gathered NON-sellable 素材 (e.g. 601) is NOT picked up by the stall", () => {
    // 601 毒菌菇 is in the spot-1 pool but NOT in @ITEM_SELLABLE ranges —
    // a cooking ingredient, faithfully unsellable at a stall. Seed it
    // directly (simulating a prior gather) and confirm the stall lineup
    // is empty → "没有可卖的东西".
    const s = seed();
    s.master.location = "人間之里:中央広場";
    s.items = { 601: 5 }; // 毒菌菇 — not sellable
    const res = stallHandlerEntry.handler(ctx(s, 447, stallRng));
    expect(res.outcome).toBe("ok");
    // Nothing sold → money unchanged, item untouched.
    expect(res.state.money).toBe(5000);
    expect(itemCount(res.state, 601)).toBe(5);
  });
});
