/**
 * COMF620 鈴奈庵 — book-rental tests. Pins the pickOne lineup (available vs
 * held vs out-by-others), the execCheck location gate, the borrow commit
 * (money/item/bit/deadline), the 1-book limit (return-on-borrow), extend, and
 * the can't-afford / cancel arms.
 */
import { describe, it, expect } from "vitest";
import { CommandCatalog, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { CFLAG_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { itemCount, addItem } from "../../../../runtime/state/items.js";
import { bookRental620HandlerEntry } from "../../../../runtime/command/handlers/book-rental.js";
import { bookItemId, isBookOut } from "../../../../runtime/state/book-rental.js";
import { progressBookRentals } from "../../../../runtime/state/book-rental.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 620, rng: zeroRng, now: () => 0, promptAnswer };
}

function atShop() {
  const state = buildSeededGameState();
  state.master.location = "人間之里:鈴奈庵";
  return state;
}

describe("book-rental (COMF620) — registration + prompt", () => {
  it("registers 620", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(620)).toBe(true);
  });

  it("lists 10 titles at 3000 円 when nothing is out", () => {
    const spec = bookRental620HandlerEntry.prompt!(ctx(atShop()));
    expect(spec!.options).toHaveLength(10);
    expect(spec!.options[0]!.detail).toBe("3000 円");
  });

  it("hides a title that is out by others (FLAG:借书借出 bit)", () => {
    const state = atShop();
    state.flagStore[FLAG_ID.借书借出] = 1 << 3; // book 3 checked out
    const spec = bookRental620HandlerEntry.prompt!(ctx(state));
    expect(spec!.options.map((o) => o.id)).not.toContain(3);
    expect(spec!.options).toHaveLength(9);
  });

  it("marks the held book as 续借", () => {
    const state = atShop();
    addItem(state, bookItemId(1), 1);
    const spec = bookRental620HandlerEntry.prompt!(ctx(state));
    const held = spec!.options.find((o) => o.id === 1);
    expect(held!.label).toContain("续借");
  });
});

describe("book-rental (COMF620) — execCheck", () => {
  it("blocks when not at 鈴奈庵 / sleeping / time-stopped", () => {
    const away = buildSeededGameState();
    away.master.location = "神社:境内";
    expect(bookRental620HandlerEntry.execCheck!(ctx(away)).ok).toBe(false);

    const sleeping = atShop();
    sleeping.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(bookRental620HandlerEntry.execCheck!(ctx(sleeping)).ok).toBe(false);

    const frozen = atShop();
    frozen.flagStore[FLAG_ID.時間停止] = 1;
    expect(bookRental620HandlerEntry.execCheck!(ctx(frozen)).ok).toBe(false);

    expect(bookRental620HandlerEntry.execCheck!(ctx(atShop())).ok).toBe(true);
  });
});

describe("book-rental (COMF620) — borrow / limit / extend", () => {
  it("ticks down seven days and returns a paid loan at real day end", () => {
    const state = bookRental620HandlerEntry.handler(ctx(atShop(), pickOneAnswer(6))).state;
    for (let day = 1; day < 7; day++) {
      state.time.dayIndex = day;
      runDayEnd(state);
      expect(itemCount(state, bookItemId(6))).toBe(1);
      expect(state.flagStore[FLAG_ID.借书返还期限]).toBe(8 - day);
    }
    state.time.dayIndex = 7;
    const { events } = runDayEnd(state);
    expect(itemCount(state, bookItemId(6))).toBe(0);
    expect(isBookOut(state, 6)).toBe(false);
    expect(events.some(event => event.kind === "NARRATION" && event.text.includes("归还了《紙芝居》"))).toBe(true);
    expect(progressBookRentals(state, zeroRng)).toEqual([]);
    expect(isBookOut(state, 6)).toBe(false);
  });

  it("circulates only unheld titles and leaves paper theatre out of NPC circulation", () => {
    const state = bookRental620HandlerEntry.handler(ctx(atShop(), pickOneAnswer(4))).state;
    progressBookRentals(state, zeroRng);
    expect(isBookOut(state, 4)).toBe(true);
    expect(isBookOut(state, 1)).toBe(true);
    expect(isBookOut(state, 6)).toBe(false);
    progressBookRentals(state, zeroRng);
    expect(isBookOut(state, 1)).toBe(false);
    expect(isBookOut(state, 4)).toBe(true);
  });
  it("borrows a book: −3000, grants item, sets bit + deadline, TIME +30", () => {
    const state = atShop();
    const money0 = state.money;
    const res = bookRental620HandlerEntry.handler(ctx(state, pickOneAnswer(4)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, bookItemId(4))).toBe(1);
    expect(res.state.money).toBe(money0 - 3000);
    expect(isBookOut(res.state, 4)).toBe(true);
    expect(res.state.flagStore[FLAG_ID.借书返还期限]).toBe(8);
    expect(res.state.time.tickValue).toBe(30);
  });

  it("1-book limit: borrowing a 2nd returns the 1st (item gone, bit cleared)", () => {
    // A state that already holds book 1 (borrowed earlier).
    const held1 = atShop();
    addItem(held1, bookItemId(1), 1);
    held1.flagStore[FLAG_ID.借书借出] = 1 << 1;
    const res = bookRental620HandlerEntry.handler(ctx(held1, pickOneAnswer(2)));
    expect(itemCount(res.state, bookItemId(1))).toBe(0); // returned
    expect(isBookOut(res.state, 1)).toBe(false);
    expect(itemCount(res.state, bookItemId(2))).toBe(1); // now holds 2
    expect(isBookOut(res.state, 2)).toBe(true);
  });

  it("extends the held book's loan when its deadline is below 8", () => {
    const state = atShop();
    addItem(state, bookItemId(1), 1);
    state.flagStore[FLAG_ID.借书借出] = 1 << 1;
    state.flagStore[FLAG_ID.借书返还期限] = 3; // partway through the loan
    const money0 = state.money;
    const res = bookRental620HandlerEntry.handler(ctx(state, pickOneAnswer(1)));
    expect(res.outcome).toBe("ok");
    expect(res.state.money).toBe(money0 - 3000);
    expect(res.state.flagStore[FLAG_ID.借书返还期限]).toBe(8);
  });

  it("refuses to extend when already at the max deadline (no charge)", () => {
    const state = atShop();
    addItem(state, bookItemId(1), 1);
    state.flagStore[FLAG_ID.借书借出] = 1 << 1;
    state.flagStore[FLAG_ID.借书返还期限] = 8;
    const money0 = state.money;
    const res = bookRental620HandlerEntry.handler(ctx(state, pickOneAnswer(1)));
    expect(res.outcome).toBe("noop");
    expect(res.state.money).toBe(money0);
  });

  it("can't afford → noop, no item, no money change", () => {
    const state = atShop();
    state.money = 100;
    const res = bookRental620HandlerEntry.handler(ctx(state, pickOneAnswer(4)));
    expect(res.outcome).toBe("noop");
    expect(itemCount(res.state, bookItemId(4))).toBe(0);
    expect(res.state.money).toBe(100);
  });

  it("cancel (no pick) → noop, no TIME", () => {
    const state = atShop();
    const res = bookRental620HandlerEntry.handler(ctx(state));
    expect(res.outcome).toBe("noop");
    expect(res.state.time.tickValue).toBe(0);
  });
});
