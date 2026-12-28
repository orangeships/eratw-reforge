// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { materializeMobGirl, prepareMobGirlDayEnd } from "../../../modernization/runtime/world/dynamic-characters.js";
import { buildInitialState, useGameStateStore } from "./game-state-store.js";

beforeEach(() => useGameStateStore.getState().reset());

describe("generated character memory continuation", () => {
  it("promotes the same live CharaSlot through the store action", () => {
    const state = buildInitialState(0);
    state.sleepSession = null;
    state.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10 };
    state.master.location = "人間之里:中央広場";
    const slot = materializeMobGirl(state, 0);
    slot.state.EXP[12] = 77;
    prepareMobGirlDayEnd(state);
    useGameStateStore.setState({ state });

    useGameStateStore.getState().resolveMobGirlMemoryAction(true);

    const next = useGameStateStore.getState().state!;
    expect(next.charas[slot.charaNum]?.state.EXP[12]).toBe(77);
    expect(next.dynamicCharacters?.[slot.charaNum]).toMatchObject({ lifecycle: "remembered", active: false, rememberedSlot: 0 });
    expect(next.mobGirlMemorySession).toBeNull();
  });
});
