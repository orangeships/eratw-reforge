import { describe, expect, it } from "vitest";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  comf443HandlerEntry,
  UNIQUE_COMMAND_BRANCHES,
} from "../../../../runtime/command/handlers/unique-443.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import {
  COMMISSION_PROGRESS,
} from "../../../../runtime/state/commission.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { ITEM_ID, itemCount } from "../../../../runtime/state/items.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, beginTurnContext, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import type { GameState } from "../../../../runtime/state/game-state.js";

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(items: readonly T[]) => items[0]!,
};

function addChara(state: GameState, charaNum: number): void {
  state.charas[charaNum] = {
    charaNum,
    callName: `角色${charaNum}`,
    location: state.master.location,
    homeLocation: state.master.location,
    state: emptyCharaSlotState(),
  };
}

function ctx(
  state: GameState,
  target: number,
  values: readonly (number | string)[] = [],
): CommandContext {
  return {
    state,
    actor: 0,
    target,
    commandNo: 443,
    rng,
    now: () => 9,
    promptAnswer: { kind: "pick_sequence", values: [...values] },
  };
}

describe("COMF443 target-aware unique-command dispatcher", () => {
  it("sells empty bottles from the medicine counter at the original possession-based price", () => {
    const state = buildSeededGameState();
    addChara(state, 52);
    state.money = 20000;
    const purchased = comf443HandlerEntry.handler(ctx(state, 52, ["medicine:990"]));
    expect(purchased.state.money).toBe(15000);
    expect(itemCount(purchased.state, 990)).toBe(1);
    const second = comf443HandlerEntry.handler(ctx(purchased.state, 52, ["medicine:990"]));
    expect(second.state.money).toBe(8000);
    expect(itemCount(second.state, 990)).toBe(2);
  });
  it("recycles each held special preparation only once at the medicine counter", () => {
    const state = buildSeededGameState();
    addChara(state, 52);
    addChara(state, 53);
    state.money = 0;
    state.items = { [ITEM_ID.毒气花园]: 1, [ITEM_ID.劇毒身軀]: 1 };
    const options = comf443HandlerEntry.prompt!(ctx(state, 52))?.options;
    expect(options?.find(option => option.id === "recycle:516")?.detail).toContain("17,500");
    const first = comf443HandlerEntry.handler(ctx(state, 52, ["recycle:516"]));
    expect(first.outcome).toBe("ok");
    expect(first.state.money).toBe(17500);
    expect(itemCount(first.state, ITEM_ID.毒气花园)).toBe(0);
    const unavailable = comf443HandlerEntry.handler(ctx(first.state, 52, ["recycle:516"]));
    expect(unavailable.state.money).toBe(17500);
    const second = comf443HandlerEntry.handler(ctx(first.state, 53, ["recycle:517"]));
    expect(second.outcome).toBe("ok");
    expect(second.state.money).toBe(37500);
    expect(itemCount(second.state, ITEM_ID.劇毒身軀)).toBe(0);
  });
  it("offers the fortune charm only from Tewi and charges the original escalating prices", () => {
    const state = buildSeededGameState();
    addChara(state, 52);
    addChara(state, 53);
    state.money = 50000;
    const optionId = `medicine:${ITEM_ID.開運大紋}`;
    expect(comf443HandlerEntry.prompt!(ctx(state, 52))?.options.some(option => option.id === optionId)).toBe(false);
    expect(comf443HandlerEntry.prompt!(ctx(state, 53))?.options.find(option => option.id === optionId)?.disabled).toBe(false);
    const bought = comf443HandlerEntry.handler(ctx(state, 53, [optionId]));
    expect(itemCount(bought.state, ITEM_ID.開運大紋)).toBe(1);
    expect(bought.state.money).toBe(49000);
    expect(bought.state.flagStore[FLAG_ID.開運大紋購入回数]).toBe(1);
    expect(comf443HandlerEntry.handler(ctx(bought.state, 53, [optionId])).state.money).toBe(49000);
    delete bought.state.items![ITEM_ID.開運大紋];
    const again = comf443HandlerEntry.handler(ctx(bought.state, 53, [optionId]));
    expect(again.state.money).toBe(39000);
    expect(again.state.flagStore[FLAG_ID.開運大紋購入回数]).toBe(2);
  });
  it("registers all default-data branches while keeping DLC-only branches hidden", () => {
    expect([...new Set(UNIQUE_COMMAND_BRANCHES.flatMap((branch) => branch.targets))].sort((a, b) => a - b))
      .toEqual([1, 7, 11, 14, 15, 27, 28, 29, 34, 39, 40, 51, 52, 53, 65, 72, 127, 128, 140, 159]);
    expect(UNIQUE_COMMAND_BRANCHES.flatMap((branch) => branch.targets)).not.toContain(22);
  });

  it("returns a branch-specific display name and shop prompt surface", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    addChara(state, 51);

    expect(comf443HandlerEntry.displayCheck!(ctx(state, 1)).labelOverride).toBe("神签契约");
    expect(comf443HandlerEntry.displayCheck!(ctx(state, 51)).labelOverride).toBe("购买道具");
    expect(comf443HandlerEntry.prompt!(ctx(state, 51))).toMatchObject({ surface: "shop" });
  });

  it("propagates the dynamic name through the real available-command menu", () => {
    const state = buildSeededGameState();
    addChara(state, 51);
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);

    const shop = availableCommands(catalog, state, 51).find((entry) => entry.commandNo === 443);
    expect(shop).toMatchObject({ usable: true, gateStatus: "complete", labelOverride: "购买道具" });
  });

  it("does not silently settle red-mansion service before the payment choice", () => {
    const state = buildSeededGameState();
    addChara(state, 15);
    state.money = 5000;

    const first = comf443HandlerEntry.prompt!(ctx(state, 15));
    expect(first?.options.map((option) => option.id)).toContain("clean");
    const payment = comf443HandlerEntry.prompt!(ctx(state, 15, ["clean"]));
    expect(payment?.options.map((option) => option.id)).toContain("pay:yen");

    const result = comf443HandlerEntry.handler(ctx(state, 15, ["clean", "pay:yen"]));
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(2000);
    expect(result.state.flagStore[FLAG_ID.上门清扫]).toBe(1);
  });

  it("starts Wriggle's paid contract and stores the next collection day", () => {
    const state = buildSeededGameState();
    addChara(state, 27);
    const result = comf443HandlerEntry.handler(ctx(state, 27, ["pay:yen", "region:0"]));

    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(84999);
    expect(result.state.insectForaging).toMatchObject({
      region: 0,
      fee: 15000,
      startedDay: 0,
      nextCollectionDay: 1,
    });
  });

  it("returns the Naszrin dowsing branch only for an active search commission", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    addChara(state, 39);
    state.charas[1]!.state.CFLAG[CFLAG_ID.依頼状況] = COMMISSION_PROGRESS.Active;
    state.commissions = {
      slots: [{
        iraiId: 1009,
        clientId: 1,
        localId: 9,
        kind: "common",
        task: "deliver_person",
        deadlineDay: 3,
        acceptedDay: 0,
        targetCharaNum: 39,
        searchReveal: "hidden",
      }],
      offers: {},
    };
    state.money = 5000;

    expect(comf443HandlerEntry.displayCheck!(ctx(state, 39)).labelOverride).toBe("灵摆查找");
    const result = comf443HandlerEntry.handler(ctx(state, 39, ["slot:1", "pay:yen"]));

    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(4000);
    expect(result.state.commissions?.slots[0]?.searchReveal).toBe("person");
  });

  it("keeps the shop branch on the normal purchase path", () => {
    const state = buildSeededGameState();
    addChara(state, 51);
    const spec = comf443HandlerEntry.prompt!(ctx(state, 51));
    const itemOption = spec?.options.find((option) => typeof option.id === "string" && option.id.startsWith("item:"));
    expect(itemOption).toBeDefined();

    const result = comf443HandlerEntry.handler(ctx(state, 51, [itemOption!.id]));

    expect(result.outcome).toBe("ok");
    const itemId = Number(String(itemOption!.id).slice("item:".length));
    expect(itemCount(result.state, itemId)).toBe(1);
    expect(result.state.money).toBeLessThan(state.money);
    expect(result.state.items?.[ITEM_ID.冰淇淋] ?? 0).toBeGreaterThanOrEqual(0);
  });

  it("sells only missing pool modifications, with the bubble locked until all basics are installed", () => {
    const state = buildSeededGameState();
    addChara(state, 51);
    state.money = 20000;
    expect(comf443HandlerEntry.prompt!(ctx(state, 51))?.options.some(option => option.id === "pool-mod")).toBe(false);
    state.items = { [ITEM_ID.簡易泳池]: 1 };
    expect(comf443HandlerEntry.prompt!(ctx(state, 51))?.options.some(option => option.id === "pool-mod")).toBe(true);
    const run = (s: typeof state, id: string) => comf443HandlerEntry.handler(ctx(s, 51, ["pool-mod", id]));
    expect(run(state, "bubble").outcome).toBe("noop");
    const motor = run(state, "motor").state;
    expect(motor.money).toBe(15000);
    expect(motor.flagStore[FLAG_ID.泳池]).toBe(1);
    expect(run(motor, "motor").outcome).toBe("noop");
    expect(comf443HandlerEntry.prompt!(ctx(motor, 51, ["pool-mod"]))?.options.find(option => option.id === "all")?.label).toContain("10,000");
    const basics = run(motor, "all").state;
    expect(basics.money).toBe(5000);
    expect(basics.flagStore[FLAG_ID.泳池]).toBe(7);
    const bubble = run(basics, "bubble").state;
    expect(bubble.money).toBe(0);
    expect(bubble.flagStore[FLAG_ID.泳池]).toBe(15);
    expect(itemCount(bubble, ITEM_ID.簡易泳池)).toBe(1);
    expect(run(bubble, "bubble").state.money).toBe(0);
    expect(state.money).toBe(20000);
  });

  it("settles the packed stall meal with upstream trust, pleasure, and time", () => {
    const state = buildSeededGameState();
    addChara(state, 28);
    state.casinoChips = 5;
    state.charas[28]!.state.CFLAG[CFLAG_ID.行动] = 5;
    state.charas[28]!.state.CFLAG[CFLAG_ID.职种] = 44;
    state.master.state.BASE[BASE_ID.仕事量] = 0;

    const result = comf443HandlerEntry.handler(ctx(state, 28, ["pack"]));

    expect(result.outcome).toBe("ok");
    expect(result.state.casinoChips).toBe(0);
    expect(itemCount(result.state, ITEM_ID.八目鰻烤串)).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.信頼度管理)).toBe(1);
    expect(result.state.charas[28]!.state.PALAM).not.toEqual(state.charas[28]!.state.PALAM);
    expect(result.state.time.tickValue - state.time.tickValue).toBe(5);
  });

  it("does not expose the upstream not-yet-registered herbal range", () => {
    const state = buildSeededGameState();
    addChara(state, 72);
    state.items = { 653: 1 };
    const spec = comf443HandlerEntry.prompt!(ctx(state, 72));
    expect(spec?.options.some((option) => option.id === "herb:653")).toBe(false);
  });

  it("requires the action phase and a responsive target at execution", () => {
    const state = buildSeededGameState();
    addChara(state, 51);
    const opened = beginTurnContext(state, 443);
    state.turnContext = opened.turnContext;
    setTflag(state, TFLAG_ID.调教中COMABLE管理, 0);
    const blocked = comf443HandlerEntry.execCheck!(ctx(state, 51));
    expect(blocked).toMatchObject({ ok: false });
    setTflag(state, TFLAG_ID.调教中COMABLE管理, 1);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf443HandlerEntry.execCheck!(ctx(state, 51))).toMatchObject({ ok: false });
  });

  it("accepts a single-choice answer through the ordinary prompt contract", () => {
    const state = buildSeededGameState();
    addChara(state, 65);
    const answerContext: CommandContext = {
      ...ctx(state, 65),
      promptAnswer: pickOneAnswer("show"),
    };
    expect(comf443HandlerEntry.prompt!(answerContext)).toBeNull();
    expect(comf443HandlerEntry.handler(answerContext).outcome).toBe("ok");
  });
});
