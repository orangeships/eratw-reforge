/**
 * Phase 8 — `runtime/state/day-end.ts` (`runDayEnd`).
 *
 * Pins the day-end SETTLEMENT + RESET halves (the clock authority
 * `advanceClock` fires this once per crossed midnight):
 *   1. Settle: TCVAR:315 wage credit → MONEY (RANK_POINT, ERB 331/339),
 *      then clear the credit; EX:今日的掃除回数 / 10 → MONEY, then clear.
 *   3. 1/day reset: FLAG:祈願内容=0, FLAG:精力強化回数=0,
 *      CLEARBIT FLAG:おみくじ bit1 (BEFORETRAIN:523 + AFTERTRA:52).
 *
 * `runDayEnd` does NOT advance `dayIndex` (the clock owns that) and does
 * NOT do sleep recovery (the sleep command owns that) — those moved out
 * of the old `advanceDay` in Phase 8. `runDayEnd` is a void mutator
 * (caller clones); these tests clone first.
 */

import { describe, it, expect } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { runDayEnd } from "../../../runtime/state/day-end.js";
import { ITEM_ID, itemCount } from "../../../runtime/state/items.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import { CFLAG_ID, EX_ID, FLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../runtime/state/tflag.js";

function seed() {
  const state = buildEmptyGameState();
  state.money = 1000;
  state.time.dayIndex = 5;
  return state;
}

describe("state/day-end runDayEnd", () => {
  it.each([true, false])("settles the winter cleaning bonus at home once, AI %s", (ai) => {
    const state = withAiPresentation(seed(), ai);
    state.homeLocation = "神社:居間";
    state.master.location = "紅魔館:厨房";
    state.master.state.EX[EX_ID.今日的掃除回数] = 6009;
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 10;
    state.time.season = 4;
    state.time.date = 31;
    for (const charaNum of [1, 16]) state.charas[charaNum] = { charaNum, location: "神社:境内", state: emptyCharaSlotState() };
    runDayEnd(state);
    runDayEnd(state);
    expect(state.money).toBe(ai ? 1610 : 2210);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(ai ? 0 : 6);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(ai ? 0 : 3);
    expect(state.charas[16]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(itemCount(state, ITEM_ID.平价食材)).toBe(ai ? 0 : 1);
  });

  it("caps the food award, home owner tier and daily favor chip payout", () => {
    const state = seed();
    state.homeLocation = "人間之里:鈴奈庵";
    state.charas[80] = { charaNum: 80, location: state.homeLocation, state: emptyCharaSlotState() };
    state.items = { [ITEM_ID.平价食材]: 998 };
    state.master.state.EX[EX_ID.今日的掃除回数] = 40000;
    state.flagStore[FLAG_ID.本日の累計好感度上昇量] = 1000;
    state.flagStore[FLAG_ID.会員ランク] = 1;
    state.casinoChips = 498;
    runDayEnd(state);
    expect(state.charas[80]!.state.CFLAG[CFLAG_ID.好感度]).toBe(20);
    expect(itemCount(state, ITEM_ID.平价食材)).toBe(999);
    expect(state.casinoChips).toBe(500);
    expect(state.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(0);
  });

  // -- 1. Settle wages --

  it("cashes out TCVAR:315 wage credit into MONEY (ERB 331/339)", () => {
    const state = seed();
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 750;
    runDayEnd(state);
    expect(state.money).toBe(1000 + 750);
  });

  it("clears TCVAR:315 after cashing out (no double-pay next day)", () => {
    const state = seed();
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 750;
    runDayEnd(state);
    expect(state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
  });

  it("emits a wage narration when wages > 0", () => {
    const state = seed();
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 750;
    const { events } = runDayEnd(state);
    expect(events).toHaveLength(1);
    expect(events[0]?.kind).toBe("NARRATION");
    expect(JSON.stringify(events[0])).toMatch(/750|帮忙/);
  });

  it("no wage narration when credit is 0 (clean day)", () => {
    const state = seed();
    const { events } = runDayEnd(state);
    expect(events).toHaveLength(0);
    expect(state.money).toBe(1000); // unchanged
  });

  // -- 1a. Settle cleaning reward (RANK_POINT, ERB 309) --

  it("cashes out EX:今日的掃除回数 / 10 into MONEY (ERB 309, trunc)", () => {
    const state = seed();
    state.master.state.EX[EX_ID.今日的掃除回数] = 837;
    runDayEnd(state);
    // trunc(837/10) = 83. Seed money 1000 + 83 = 1083.
    expect(state.money).toBe(1000 + 83);
  });

  it("clears EX:今日的掃除回数 after cashing out (no double-pay next day)", () => {
    const state = seed();
    state.master.state.EX[EX_ID.今日的掃除回数] = 837;
    runDayEnd(state);
    expect(state.master.state.EX[EX_ID.今日的掃除回数]).toBe(0);
  });

  it("emits a cleaning-reward narration when reward > 0", () => {
    const state = seed();
    state.master.state.EX[EX_ID.今日的掃除回数] = 500; // reward 50
    const { events } = runDayEnd(state);
    expect(JSON.stringify(events)).toMatch(/清扫|50/);
  });

  it("EX < 10 → reward 0 (no narration, no MONEY) but EX still cleared", () => {
    const state = seed();
    state.master.state.EX[EX_ID.今日的掃除回数] = 5; // trunc(5/10) = 0
    const { events } = runDayEnd(state);
    expect(state.money).toBe(1000); // unchanged
    expect(events).toHaveLength(0);
    expect(state.master.state.EX[EX_ID.今日的掃除回数]).toBe(0); // cleared anyway
  });

  it("cleaning reward + wage both pay out (ERB 309 + 331, order-independent)", () => {
    const state = seed();
    state.master.state.EX[EX_ID.今日的掃除回数] = 837; // reward 83
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 750; // wages 750
    runDayEnd(state);
    expect(state.money).toBe(1000 + 83 + 750);
  });

  // -- dayIndex / tickValue ownership --

  it("runDayEnd does NOT touch tickValue (the clock authority owns time)", () => {
    const state = seed();
    state.time.tickValue = 600;
    runDayEnd(state);
    expect(state.time.tickValue).toBe(600);
  });

  it("runDayEnd does NOT advance dayIndex (the clock authority owns that)", () => {
    const state = seed();
    runDayEnd(state);
    expect(state.time.dayIndex).toBe(5); // unchanged
  });

  // -- 3. 1/day reset --

  it("resets FLAG:祈願内容 = 0 (BEFORETRAIN:523)", () => {
    const state = seed();
    state.flagStore[FLAG_ID.祈願内容] = 201;
    runDayEnd(state);
    expect(state.flagStore[FLAG_ID.祈願内容]).toBe(0);
  });

  it("resets FLAG:精力強化回数 = 0 (BEFORETRAIN:524)", () => {
    const state = seed();
    state.flagStore[FLAG_ID.精力強化回数] = 3;
    runDayEnd(state);
    expect(state.flagStore[FLAG_ID.精力強化回数]).toBe(0);
  });

  it("clears FLAG:おみくじ bit1 (AFTERTRA:52) but preserves other bits", () => {
    const state = seed();
    // bit0 (告示既読) + bit1 (今日已抽) + bit10 (当たり) all set.
    state.flagStore[FLAG_ID.おみくじ] = (1 << 0) | (1 << 1) | (1 << 10);
    runDayEnd(state);
    // bit1 cleared; bit0 + bit10 preserved.
    expect(state.flagStore[FLAG_ID.おみくじ] & (1 << 1)).toBe(0);
    expect(state.flagStore[FLAG_ID.おみくじ] & (1 << 0)).toBe(1 << 0);
    expect(state.flagStore[FLAG_ID.おみくじ] & (1 << 10)).toBe(1 << 10);
  });

  it("clears every day TFLAG while preserving session and persistent lifecycles", () => {
    const state = seed();
    setTflag(state, TFLAG_ID.昼寝, 90);
    setTflag(state, TFLAG_ID.一日一回, 0b1010);
    setTflag(state, TFLAG_ID.大衆浴場FLAG, 4);
    setTflag(state, TFLAG_ID.大衆浴場時限入湯回数, 3);
    setTflag(state, TFLAG_ID.约会道中, 20);
    setTflag(state, TFLAG_ID.あなた起床, 480);

    runDayEnd(state);

    expect(getTflag(state, TFLAG_ID.昼寝)).toBe(0);
    expect(getTflag(state, TFLAG_ID.一日一回)).toBe(0);
    expect(getTflag(state, TFLAG_ID.大衆浴場FLAG)).toBe(0);
    expect(getTflag(state, TFLAG_ID.大衆浴場時限入湯回数)).toBe(0);
    expect(getTflag(state, TFLAG_ID.约会道中)).toBe(20);
    expect(getTflag(state, TFLAG_ID.あなた起床)).toBe(480);
  });

  it("replenishes limited shop stock once at day-end, including sold-out items", () => {
    const state = seed();
    state.itemSales = { 81: 2, 362: -1, 701: -1 };

    runDayEnd(state);

    expect(state.itemSales[81]).toBe(12); // +10, capped at 20
    expect(state.itemSales[701]).toBe(5); // sold out -> fresh daily amount
    expect(state.itemSales[362]).toBe(0); // SHOP_ITEM: vegetable shipment RAND:2, seed day 5 yields no shipment
  });

  // -- end-to-end: closes the MONEY loop --

  it("end-to-end: 304 credit → MONEY + 421/434 gates refreshed next day", () => {
    const state = seed();
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 2000;
    state.flagStore[FLAG_ID.祈願内容] = 201; // 421 used today
    state.flagStore[FLAG_ID.おみくじ] = 0b10; // 434 used today
    state.money = 500;

    runDayEnd(state);

    // Wage cashed out.
    expect(state.money).toBe(2500);
    expect(state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
    // Next day: 421/434 gates open again.
    expect(state.flagStore[FLAG_ID.祈願内容]).toBe(0);
    expect(state.flagStore[FLAG_ID.おみくじ] & 0b10).toBe(0);
    // runDayEnd does not advance dayIndex (the clock does, on the cross).
    expect(state.time.dayIndex).toBe(5);
  });

  it("does not mutate the input's money when run on a clone", () => {
    const state = seed();
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    const clone = structuredClone(state);
    runDayEnd(clone);
    // Original untouched.
    expect(state.money).toBe(1000);
    expect(state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(500);
  });
});
