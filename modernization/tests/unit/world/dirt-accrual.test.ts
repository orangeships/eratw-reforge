import { describe, it, expect } from "vitest";
import {
  accrueDailyDirt,
  dailyDirtIncrement,
} from "../../../runtime/world/dirt-accrual.js";
import { getYogore, setYogore, getCleanlinessLabel } from "../../../runtime/state/yogore.js";
import { ABL_ID, EXP_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function makeState(masterLoc: string, npcs: CharaSlot[] = [], dayIndex = 0): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: dayIndex * 1440 + 480, dayIndex, hourOfDay: 8, date: 1, season: 1 },
    master: { charaNum: 0, location: masterLoc, homeLocation: masterLoc, state: emptyCharaSlotState() },
    charas: charaMap,
    flagStore: {},
    money: 0,
    yogore: {},
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("dailyDirtIncrement (deterministic RAND:50)", () => {
  it("is always in [0, 49]", () => {
    for (let d = 0; d < 40; d++) {
      const v = dailyDirtIncrement(d, "神社:居間");
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(50);
    }
  });
  it("is stable for the same (day, room) and varies across them", () => {
    expect(dailyDirtIncrement(3, "神社:居間")).toBe(dailyDirtIncrement(3, "神社:居間"));
    const sample = new Set(
      Array.from({ length: 20 }, (_, d) => dailyDirtIncrement(d, "神社:居間")),
    );
    expect(sample.size).toBeGreaterThan(5); // well-distributed, not a constant
  });
});

describe("accrueDailyDirt (AFTERTRA.ERB:283-298)", () => {
  it("accumulates dirt in an unowned accessible room (player must clean it)", () => {
    const s = makeState("神社:居間");
    accrueDailyDirt(s);
    expect(getYogore(s, "神社:居間")).toBe(dailyDirtIncrement(0, "神社:居間"));
  });

  it("only dirties rooms in the master's current map", () => {
    // Master in 神社 → 人里 rooms are untouched this day.
    const s = makeState("神社:居間");
    setYogore(s, "人間之里:長屋前", 0);
    accrueDailyDirt(s);
    expect(getYogore(s, "人間之里:長屋前")).toBe(0);
  });

  it("an NPC owner self-cleans their 私室 once it is dirty enough (/4 + EXP)", () => {
    const reimu: CharaSlot = {
      charaNum: 1,
      location: "神社:霊夢私室",
      homeLocation: "神社:霊夢私室",
      callName: "灵梦",
      state: emptyCharaSlotState(),
    };
    const s = makeState("神社:居間", [reimu]);
    setYogore(s, "神社:霊夢私室", 5000); // already over the 4000 threshold
    accrueDailyDirt(s);
    const inc = dailyDirtIncrement(0, "神社:霊夢私室");
    expect(getYogore(s, "神社:霊夢私室")).toBe(Math.floor((5000 + inc) / 4));
    expect(reimu.state.EXP[EXP_ID.清掃経験]).toBe(1);
  });

  it("a higher 清掃技能 lets the owner tolerate more dirt before tidying", () => {
    const maid: CharaSlot = {
      charaNum: 1,
      location: "神社:霊夢私室",
      homeLocation: "神社:霊夢私室",
      state: emptyCharaSlotState(),
    };
    maid.state.ABL[ABL_ID.清扫技能] = 8; // threshold 4000 - 8*500 = 0 → always tidies
    const s = makeState("神社:居間", [maid]);
    setYogore(s, "神社:霊夢私室", 100);
    accrueDailyDirt(s);
    const inc = dailyDirtIncrement(0, "神社:霊夢私室");
    expect(getYogore(s, "神社:霊夢私室")).toBe(Math.floor((100 + inc) / 4));
  });

  it("caps a 公共の場 (public) room at 500", () => {
    const s = makeState("人間之里:中央広場");
    setYogore(s, "人間之里:中央広場", 10000);
    accrueDailyDirt(s);
    expect(getYogore(s, "人間之里:中央広場")).toBe(500);
  });

  it("degrades the 清洁度 label over many days (cleaning becomes meaningful)", () => {
    const s = makeState("神社:居間");
    expect(getCleanlinessLabel(s, "神社:居間")).toBe("最高"); // day 0, clean
    for (let d = 0; d < 120; d++) {
      s.time.dayIndex = d;
      accrueDailyDirt(s);
    }
    // ~24.5/day × 120 ≈ 2900 dirt → no longer 最高.
    expect(getCleanlinessLabel(s, "神社:居間")).not.toBe("最高");
    expect(getYogore(s, "神社:居間")).toBeGreaterThan(1000);
  });
});
