import { describe, expect, it } from "vitest";
import { CommandCatalog, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { scouterHandlerEntry } from "../../../../runtime/command/handlers/scouter.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { ABL_ID, BASE_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { addItem, itemCount, ITEM_ID } from "../../../../runtime/state/items.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const rng: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function context(owned: boolean, selected: number | string = 0): CommandContext {
  const state = buildSeededGameState();
  state.master.location = "神社:境内";
  state.charas[1] = { ...structuredClone(state.master), charaNum: 1, callName: "同室者" };
  state.charas[2] = { ...structuredClone(state.master), charaNum: 2, location: "神社:居間" };
  if (owned) addItem(state, ITEM_ID.测定仪, 1);
  return { state, actor: 0, target: 0, commandNo: 481, rng, now: () => 0, promptAnswer: pickOneAnswer(selected) };
}

describe("COM481 scouter", () => {
  it("registers the command and requires the purchased device", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(catalog.has(481)).toBe(true);
    expect(scouterHandlerEntry.displayCheck!(context(false)).shown).toBe(false);
    expect(scouterHandlerEntry.execCheck!(context(false)).ok).toBe(false);
    expect(scouterHandlerEntry.displayCheck!(context(true)).shown).toBe(true);
    expect(availableCommands(catalog, context(true).state, 0).find(command => command.commandNo === 481))
      .toMatchObject({ usable: true, labelOverride: "女子力测定" });
    expect(scouterHandlerEntry.prompt!(context(true))!.options.map(option => option.id)).toEqual([0, 1, "cancel"]);
  });

  it("measures daily skills using the original tier weights without consuming the device", () => {
    const ctx = context(true, 1);
    ctx.state.charas[1]!.state.TALENT = {};
    ctx.state.charas[1]!.state.MAXBASE = {};
    ctx.state.charas[1]!.state.ABL = { [ABL_ID.教養]: 3, [ABL_ID.戦闘能力]: 10 };
    const result = scouterHandlerEntry.handler(ctx);
    expect(result.outcome).toBe("ok");
    expect(result.events[0]).toMatchObject({ kind: "NARRATION", text: expect.stringContaining("教养 Lv3 ＋1090") });
    expect(result.events[0]).toMatchObject({ text: expect.stringContaining("战斗能力 Lv10 ＋9600") });
    expect(result.events[1]).toMatchObject({ text: "同室者的女子力：20690\n真是杂鱼！" });
    expect(result.state.time.tickValue).toBe(3);
    expect(itemCount(result.state, ITEM_ID.测定仪)).toBe(1);
    expect(result.state.charas[1]!.state.ABL).toEqual(ctx.state.charas[1]!.state.ABL);
  });

  it("scores growth over CSV caps and truncates before each multiplier", () => {
    const ctx = context(true, 1);
    Object.assign(ctx.state.charas[1]!.state, {
      ABL: {}, MAXBASE: { [BASE_ID.体力]: 3003, [BASE_ID.気力]: 1500 }, TALENT: { [TALENT_ID.胆量]: 1 },
    });
    const { events } = scouterHandlerEntry.handler(ctx);
    expect(events[0]).toMatchObject({ text: expect.stringContaining("最大体力 3003 ＋2300") });
    expect(events[1]).toMatchObject({ text: expect.stringContaining("坚强 ×1.2") });
    expect(events[2]).toMatchObject({ text: expect.stringContaining("女子力：14760") });
  });

  it("rejects remote and cancelled choices and does not advance stopped time", () => {
    for (const selected of [2, "cancel"]) {
      const result = scouterHandlerEntry.handler(context(true, selected));
      expect(result.outcome).toBe("noop");
      expect(result.state.time.tickValue).toBe(0);
    }
    const stopped = context(true);
    stopped.state.flagStore[FLAG_ID.時間停止] = 1;
    expect(scouterHandlerEntry.handler(stopped).state.time.tickValue).toBe(0);
  });
});
