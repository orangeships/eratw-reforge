import { describe, it, expect } from "vitest";
import { selectPresentCharas } from "../../runtime/scene/index.js";
import { emptyCharaSlotState, type GameState, type CharaSlot } from "../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../schemas/mock.js";

function chara(charaNum: number, location: string): CharaSlot {
  return { charaNum, location, state: emptyCharaSlotState() };
}

function makeState(masterLocation: string, charas: CharaSlot[]): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of charas) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: chara(0, masterLocation),
    charas: charaMap,
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("selectPresentCharas", () => {
  it("includes MASTER when MASTER is at the location", () => {
    const state = makeState("神社", []);
    const present = selectPresentCharas(state, "神社");
    expect(present.map((c) => c.charaNum)).toEqual([0]);
  });

  it("excludes MASTER when MASTER is elsewhere", () => {
    const state = makeState("自宅", []);
    expect(selectPresentCharas(state, "神社")).toEqual([]);
  });

  it("returns only charas at the queried location", () => {
    const state = makeState("神社", [chara(3, "神社"), chara(7, "人間之里")]);
    const present = selectPresentCharas(state, "神社");
    expect(present.map((c) => c.charaNum)).toEqual([0, 3]);
  });

  it("orders MASTER first, then NPCs by ascending charaNum", () => {
    const state = makeState("神社", [chara(9, "神社"), chara(2, "神社"), chara(5, "神社")]);
    const present = selectPresentCharas(state, "神社");
    expect(present.map((c) => c.charaNum)).toEqual([0, 2, 5, 9]);
  });

  it("returns an empty array when nobody is present", () => {
    const state = makeState("自宅", [chara(1, "人間之里")]);
    expect(selectPresentCharas(state, "神社")).toEqual([]);
  });
});
