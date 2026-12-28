import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand } from "../../../runtime/command/index.js";
import { cloneGameState, emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID } from "../../../runtime/state/settlement.js";
import { mockEmptyWorldSnapshot, mockIssueCommandIntent } from "../../../schemas/mock.js";

function stateInMobRoom(): GameState {
  return {
    time: { tickValue: 360, dayIndex: 0, hourOfDay: 6, date: 1, season: 1 },
    master: { charaNum: 0, location: "紅魔館:庭", homeLocation: "紅魔館:庭", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, location: "紅魔館:庭", state: emptyCharaSlotState() },
    },
    flagStore: {}, money: 0, yogore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("resolver MOB_TURNENDEVENT", () => {
  it("ends H mode and clears the focused target's emotion in a populated public room", () => {
    const state = stateInMobRoom();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 200;

    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 99001,
      handler: (ctx) => {
        const next = cloneGameState(ctx.state);
        next.time.tickValue += 1;
        return { state: next, events: [], outcome: "ok" };
      },
    });

    const result = resolveCommand(mockIssueCommandIntent(0, 99001, undefined, 1), state, {
      catalog,
      now: () => 1,
    });

    expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(0);
    expect(result.events).toContainEqual(expect.objectContaining({
      kind: "NARRATION",
      text: "被哥布林提醒说这里是公共场所请不要做这种行为",
    }));
  });

  it("emits the room's MOB_MESSAGE when a move arrives in a populated room", () => {
    const state = stateInMobRoom();
    state.master.location = "紅魔館:正門";
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 99002,
      handler: (ctx) => {
        const next = cloneGameState(ctx.state);
        next.master.location = "紅魔館:庭";
        return { state: next, events: [], outcome: "ok" };
      },
    });

    const result = resolveCommand(mockIssueCommandIntent(0, 99002), state, { catalog, now: () => 1 });
    expect(result.events).toContainEqual(expect.objectContaining({
      kind: "NARRATION",
      text: "哥布林们正在干活…",
      presentation: "ambient",
    }));
  });
});
