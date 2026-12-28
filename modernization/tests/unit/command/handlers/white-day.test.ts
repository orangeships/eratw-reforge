import { describe, expect, it } from "vitest";
import type { CharaSlot } from "../../../../runtime/state/game-state.js";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { whiteDayHandlerEntry } from "../../../../runtime/command/handlers/white-day.js";
import { BASE_ID, CFLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

function context(state: ReturnType<typeof buildEmptyGameState>, values: string[], target = 0): CommandContext {
  const rng: Rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
  return { state, actor: 0, target, commandNo: 491, rng, now: () => 0, promptAnswer: { kind: "pick_sequence", values } };
}

function seed(target = true) {
  const state = buildEmptyGameState();
  state.time.season = 1;
  state.time.date = 14;
  state.time.tickValue = 600;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  if (target) {
    const slot: CharaSlot = { charaNum: 1, callName: "灵梦", location: "神社:厨房", state: emptyCharaSlotState() };
    slot.state.CFLAG[CFLAG_ID.バレンタイン] = 1;
    state.charas[1] = slot;
  }
  return state;
}

describe("COMF491 白色情人节", () => {
  it("registers as a real command", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(catalog.has(491)).toBe(true);
  });

  it("gives a return gift only to a conscious Valentine recipient", () => {
    const state = seed();
    state.items = { [ITEM_ID.WD巧克力]: 1 };
    const result = whiteDayHandlerEntry.handler(context(state, ["mode:gift", "gift:124"], 1));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[ITEM_ID.WD巧克力]).toBeUndefined();
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.バレンタイン]).toBe(101);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(25);
    expect(result.state.time.tickValue).toBe(610);
  });

  it("creates a cookie batch from five sweeteners", () => {
    const state = seed(false);
    state.master.location = "神社:厨房";
    state.items = { 84: 5 };
    const result = whiteDayHandlerEntry.handler(context(state, ["mode:cook", "recipe:cookie"]));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[84]).toBeUndefined();
    expect(result.state.items?.[ITEM_ID.手制巧克力曲奇]).toBe(10);
    expect(result.state.master.state.EXP[76]).toBe(3);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(700);
  });

  it("high-tier return gifts improve mood and leave relationship talents to the fall-state authority", () => {
    const state = seed();
    state.items = { [ITEM_ID.WD布丁]: 1 };
    const result = whiteDayHandlerEntry.handler(context(state, ["mode:gift", "gift:125"], 1));
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(1);
    expect(result.state.charas[1]!.state.TALENT[TALENT_ID.恋慕] ?? 0).toBe(0);
  });

  it("revalidates the gifting date and cake eligibility before consuming a gift", () => {
    const state = seed();
    state.items = { 124: 1, 128: 1 };
    state.time.date = 13;
    state.master.location = "神社:厨房";
    let result = whiteDayHandlerEntry.handler(context(state, ["mode:gift", "gift:124"], 1));
    expect(result.outcome).toBe("blocked");
    expect(result.state.items).toEqual(state.items);
    state.time.date = 14;
    result = whiteDayHandlerEntry.handler(context(state, ["mode:gift", "gift:128"], 1));
    expect(result.outcome).toBe("blocked");
    expect(result.state.items).toEqual(state.items);
    state.charas[1]!.state.CFLAG[CFLAG_ID.バレンタイン] = 4;
    result = whiteDayHandlerEntry.handler(context(state, ["mode:gift", "gift:128"], 1));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[128]).toBeUndefined();
  });

  it("requires a real kitchen even on the holiday itself", () => {
    const state = seed(false);
    state.master.location = "神社:境内";
    state.items = { 84: 5 };
    const result = whiteDayHandlerEntry.handler(context(state, ["mode:cook", "recipe:cookie"]));
    expect(result.outcome).toBe("blocked");
    expect(result.state.items).toEqual(state.items);
  });
});
