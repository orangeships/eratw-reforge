import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../../runtime/state/game-state.js";
import { mobGirlSearchHandlerEntry } from "../../../../runtime/command/handlers/mob-girl-search.js";
import { CFLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { locationToRoomId } from "../../../../runtime/world/room-id-location.js";
import { previewMobGirl } from "../../../../runtime/world/dynamic-characters.js";
import { mockEmptyWorldSnapshot } from "../../../../schemas/mock.js";
import type { CommandContext } from "../../../../runtime/command/types.js";

function state(location = "人間之里:中央広場"): GameState {
  return {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location, state: emptyCharaSlotState() },
    charas: {}, flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function ctx(game: GameState, values: string[] = []): CommandContext {
  return {
    state: game, actor: 0, target: 0, commandNo: 444,
    rng: { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! },
    now: () => 123,
    promptAnswer: { kind: "pick_sequence", values },
  };
}

describe("COM444 物色路人女子", () => {
  it("is gated to exact upstream CAN_NANPA rooms, not every room on the map", () => {
    expect(mobGirlSearchHandlerEntry.displayCheck!(ctx(state("人間之里:中央広場"))).shown).toBe(true);
    expect(mobGirlSearchHandlerEntry.displayCheck!(ctx(state("人間之里:稗田邸"))).shown).toBe(false);
    expect(mobGirlSearchHandlerEntry.displayCheck!(ctx(state("雾之湖:大妖精的家"))).shown).toBe(false);
  });
  it("moves through deterministic candidates and settles the selected one", () => {
    const game = state();
    const first = mobGirlSearchHandlerEntry.prompt!(ctx(game));
    const second = mobGirlSearchHandlerEntry.prompt!(ctx(game, ["next"]));
    expect(first?.question).not.toBe(second?.question);
    expect(first?.question).toContain(previewMobGirl(game, 0).slot.callName);
    expect(second?.question).toContain(previewMobGirl(game, 1).slot.callName);
    const result = mobGirlSearchHandlerEntry.handler(ctx(game, ["next", "accept:1"]));
    expect(result.outcome).toBe("ok");
    const generated = Object.values(result.state.charas).find((slot) => slot.state.TALENT[TALENT_ID.路人] === 1);
    expect(generated).toBeDefined();
    expect(generated?.state.CFLAG[CFLAG_ID.同行]).toBe(180);
    expect(result.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(180);
    expect(result.state.time.tickValue).toBe(630);
  });

  it("outside a base turns an accepted candidate into a travelling companion", () => {
    const game = state("迷途竹林:無名之丘");
    const result = mobGirlSearchHandlerEntry.handler(ctx(game, ["accept:0"]));
    expect(result.outcome).toBe("ok");
    const generated = Object.values(result.state.charas).find((slot) => slot.state.TALENT[TALENT_ID.路人] === 1);
    expect(generated).toBeDefined();
    expect(generated?.state.CFLAG[CFLAG_ID.同行]).toBe(180);
    expect(generated?.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
    expect(generated?.state.CFLAG[CFLAG_ID.遭遇位置]).toBe(0);
    expect(result.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(180);
    expect(result.events[0]?.text).toContain("一起行动");
  });

  it("cancels without changing state", () => {
    const game = state();
    const result = mobGirlSearchHandlerEntry.handler(ctx(game, ["cancel"]));
    expect(result.outcome).toBe("noop");
    expect(result.state.charas).toEqual({});
    expect(result.state.time.tickValue).toBe(600);
  });
});
