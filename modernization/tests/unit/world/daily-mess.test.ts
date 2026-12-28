import { describe, expect, it } from "vitest";
import type { Rng } from "../../../runtime/command/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID, EXP_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { getYogore, setYogore } from "../../../runtime/state/yogore.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import {
  ANONYMOUS_CHARACTER_ID,
  averageYogore,
  dailyMessCondition,
  runDailyMessEvent,
} from "../../../runtime/world/daily-mess.js";

function rng(values: number[], fallback = 9): Rng {
  return {
    next: () => 0.5,
    int: (max) => Math.max(0, Math.min(max - 1, values.shift() ?? fallback)),
    pick: <T>(entries: readonly T[]) => entries[0]!,
  };
}

function makeState(dayIndex = 31, location = "神社:居間"): GameState {
  return {
    time: { tickValue: dayIndex * 1440 + 480, dayIndex, hourOfDay: 8 },
    homeLocation: location,
    master: {
      charaNum: 0,
      callName: "主人公",
      location,
      homeLocation: location,
      state: emptyCharaSlotState(),
    },
    charas: {},
    flagStore: {},
    money: 0,
    items: {},
    yogore: {},
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("DAILY_EV0 condition", () => {
  it("consumes RAND:8 before checking DAY", () => {
    const values = [0];
    expect(dailyMessCondition(makeState(30), rng(values))).toBe(false);
    expect(values).toEqual([]);
  });

  it("requires RAND:8 == 0 and average dirt <= 800", () => {
    const state = makeState();
    expect(dailyMessCondition(state, rng([1]))).toBe(false);
    setYogore(state, "神社:居間", 500_000);
    expect(averageYogore(state, "神社")).toBeGreaterThan(800);
    expect(dailyMessCondition(state, rng([0]))).toBe(false);
  });
});

describe("DAILY_EV0 effect", () => {
  it("pauses at the punishment choice before changing state", () => {
    const state = makeState();
    state.master.state.ABL[42] = 10;
    const before = structuredClone(state);
    const result = runDailyMessEvent(state, rng([0]), undefined, () => 7);
    expect(result.kind).toBe("needs-input");
    expect(state).toEqual(before);
  });

  it("applies the complete adult branch and anonymous first-kiss record", () => {
    const state = makeState();
    state.master.state.ABL[42] = 10;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.master.state.TALENT[TALENT_ID.キス未経験] = 1;
    state.master.state.BASE[BASE_ID.体力] = 2000;
    state.master.state.BASE[BASE_ID.気力] = 2000;
    state.master.state.BASE[BASE_ID.精力] = 2000;
    const result = runDailyMessEvent(state, rng([0, 1, 2, 3, 4]), true, () => 7);
    expect(result.kind).toBe("applied");
    expect(state.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(state.master.state.EXP[EXP_ID.射精経験]).toBe(2);
    expect(state.master.state.EXP[EXP_ID.絶頂経験]).toBe(3);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(1450);
    expect(state.master.state.BASE[BASE_ID.精力]).toBe(1496);
    expect(state.master.state.TALENT[TALENT_ID.キス未経験]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.初吻喪失对手]).toBe(ANONYMOUS_CHARACTER_ID);
    expect(state.firstKissHistory?.[0]?.partner).toEqual({ kind: "anonymous", label: "妖精" });
  });

  it("yes without a penis falls through to no-punishment and partial dirt", () => {
    const state = makeState();
    state.master.state.ABL[42] = 10;
    state.master.state.TALENT[TALENT_ID.性別] = 1;
    const result = runDailyMessEvent(state, rng([0], 0), true, () => 0);
    expect(result.kind).toBe("applied");
    expect(state.master.state.EXP[EXP_ID.挿入経験]).toBeUndefined();
    expect(getYogore(state, "神社:居間")).toBeGreaterThanOrEqual(1000);
  });

  it("uses 1..9 chocolates and leaves every room clean", () => {
    const state = makeState();
    state.items![120] = 10;
    const result = runDailyMessEvent(state, rng([9, 4]), undefined, () => 0);
    expect(result.kind).toBe("applied");
    expect(state.items?.[120]).toBe(5);
    expect(getYogore(state, "神社:居間")).toBe(0);
  });

  it("trashes only the current map and clamps rooms at 6000", () => {
    const state = makeState();
    setYogore(state, "神社:居間", 5900);
    setYogore(state, "人間之里:長屋前", 100);
    runDailyMessEvent(state, rng([9], 3999), undefined, () => 0);
    expect(getYogore(state, "神社:居間")).toBe(6000);
    expect(getYogore(state, "人間之里:長屋前")).toBe(100);
  });
});
