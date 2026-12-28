// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { BASE_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildInitialState, useGameStateStore } from "./game-state-store.js";

beforeEach(() => {
  useGameStateStore.getState().reset();
});

describe("mob meal store continuation", () => {
  it("accepts a persisted offer, advances 15 minutes, and commits recovery narration", () => {
    const state = buildInitialState(0);
    state.sleepSession = null;
    state.time = { tickValue: 720, dayIndex: 0, hourOfDay: 12, date: 1, season: 1 };
    state.master.location = "紅魔館:厨房";
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 100;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    state.mobMealSession = {
      kind: "mob-meal",
      offeredAtTick: 720,
      location: "紅魔館:厨房",
      participants: [0],
      qualityRoll: 4,
    };
    useGameStateStore.setState({ state });

    useGameStateStore.getState().resolveMobMealAction(true);

    const settled = useGameStateStore.getState().state!;
    expect(settled.mobMealSession).toBeNull();
    expect(settled.time.tickValue).toBe(735);
    expect(settled.master.state.BASE[BASE_ID.体力]).toBe(400);
    expect(settled.eventLog.some((event) => event.kind === "NARRATION" && event.text === "这个真好吃！")).toBe(true);
  });
});
