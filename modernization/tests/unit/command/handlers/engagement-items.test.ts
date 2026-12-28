import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { itemUse490HandlerEntry } from "../../../../runtime/command/handlers/item-use.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, TALENT_ID, TCVAR_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { Qol_Dates, computePersonalHistory } from "../../../../runtime/state/chara-info-state.js";
import { ITEM_ID, itemCount } from "../../../../runtime/state/items.js";
import { shopBuy } from "../../../../runtime/state/shop.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function ready() {
  const state = buildSeededGameState();
  state.money = 2_000_000;
  state.master.location = "神社:自室";
  state.master.state.TALENT[TALENT_ID.恋人] = 1;
  const partner = { charaNum: 1, location: state.master.location, callName: "恋人", state: emptyCharaSlotState() };
  partner.state.TALENT[TALENT_ID.恋人] = 1;
  partner.state.TALENT[TALENT_ID.恋慕] = 2;
  partner.state.CFLAG[CFLAG_ID.好感度] = 40000;
  partner.state.CFLAG[CFLAG_ID.信頼度] = 5000;
  partner.state.ABL[ABL_ID.親密] = 20;
  state.charas[1] = partner;
  return state;
}

function ctx(state: ReturnType<typeof ready>, values: (string | number)[]): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 490, rng, now: () => 0, promptAnswer: { kind: "pick_sequence", values } };
}

describe("wedding ring acquisition and use", () => {
  it("buys one ring, consumes it only on a confirmed proposal and completes the marriage through the normal command resolver", () => {
    const state = ready();
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(shopBuy(state, ITEM_ID.結婚指輪, 1)).toMatchObject({ ok: true, total: 1_000_000 });
    expect(shopBuy(state, ITEM_ID.結婚指輪, 1).ok).toBe(false);
    const incomplete = itemUse490HandlerEntry.handler(ctx(state, ["use:989", "recipient:1"]));
    expect(incomplete.outcome).toBe("noop");
    expect(itemCount(incomplete.state, ITEM_ID.結婚指輪)).toBe(1);
    const intent = { ...mockIssueCommandIntent(0, 490, undefined, 0), promptAnswer: { kind: "pick_sequence" as const, values: ["use:989", "recipient:1", "confirm"] } };
    const result = resolveCommand(intent, state, { catalog, now: () => 1 });
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, ITEM_ID.結婚指輪)).toBe(0);
    expect(result.state.charas[1]!.state.TALENT[TALENT_ID.妻]).toBe(1);
    expect(result.state.master.state.TALENT[TALENT_ID.妻]).toBe(1);
    expect(computePersonalHistory(result.state, 1).some(entry => entry.category === Qol_Dates.Engagement)).toBe(true);
    expect(shopBuy(result.state, ITEM_ID.結婚指輪, 1).ok).toBe(false);
    expect(availableCommands(catalog, result.state, 1).find(command => command.commandNo === 352)).toMatchObject({ usable: true, labelOverride: "确认成婚" });
    const ceremony = resolveCommand({ ...mockIssueCommandIntent(0, 352, undefined, 1), promptAnswer: { kind: "ask_yn" as const, value: true } }, result.state, { catalog, now: () => 2 });
    expect(ceremony.outcome).toBe("ok");
    expect(ceremony.state.charas[1]!.state.TALENT[TALENT_ID.妻]).toBe(2);
    expect(ceremony.state.master.state.TALENT[TALENT_ID.妻]).toBe(2);
    expect(computePersonalHistory(ceremony.state, 1).some(entry => entry.category === Qol_Dates.Marriage)).toBe(true);
  });

  it("requires an established mutual relationship, privacy and an alert, uncoerced partner", () => {
    const state = ready();
    shopBuy(state, ITEM_ID.結婚指輪, 1);
    const partner = state.charas[1]!;
    for (const block of [
      () => { partner.state.TALENT[TALENT_ID.恋慕] = 1; },
      () => { partner.state.CFLAG[CFLAG_ID.弱み握り] = 1; },
      () => { partner.state.TCVAR[TCVAR_ID.泥酔] = 1; },
      () => { state.flagStore[FLAG_ID.時間停止] = 1; },
      () => { state.charas[2] = { ...structuredClone(partner), charaNum: 2 }; },
    ]) {
      block();
      const result = itemUse490HandlerEntry.handler(ctx(state, ["use:989", "recipient:1", "confirm"]));
      expect(result.outcome).toBe("noop");
      expect(itemCount(result.state, ITEM_ID.結婚指輪)).toBe(1);
      expect(result.state.master.state.TALENT[TALENT_ID.妻] ?? 0).toBe(0);
      partner.state.TALENT[TALENT_ID.恋慕] = 2;
      partner.state.CFLAG[CFLAG_ID.弱み握り] = 0;
      partner.state.TCVAR[TCVAR_ID.泥酔] = 0;
      state.flagStore[FLAG_ID.時間停止] = 0;
      delete state.charas[2];
    }
  });
});
