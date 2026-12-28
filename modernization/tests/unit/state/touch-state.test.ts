import { describe, expect, it } from "vitest";
import {
  TOUCH_COMPONENT,
  TOUCH_COMPONENT_COUNT,
  TOUCH_DEPTH,
  TOUCH_RING_BASE,
  TOUCH_PART,
  clearCurrentTouchRing,
  hasTouch,
  listTouches,
  readCurrentTouchPose,
  readTouchPart,
  setCurrentTouchCell,
  setCurrentTouchRelation,
  shiftTouchHistory,
  touchSlot,
} from "../../../runtime/state/touch-state.js";
import { TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function slotOf(): CharaSlot {
  return buildEmptyGameState().master;
}

function stateOf(): GameState {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("touch ring layout", () => {
  it("matches the upstream 100 + component + 10 * depth indexing", () => {
    // Spot checks straight off AutoConst_Tequip.ERH: component 1 at depth 1
    // is 阴茎２ = 111, component 10 at depth 0 is 体位 = 110, component 10 at
    // depth 1 is 体位２ = 120.
    expect(touchSlot(1, 1)).toBe(111);
    expect(touchSlot(TOUCH_COMPONENT.体位, 0)).toBe(110);
    expect(touchSlot(TOUCH_COMPONENT.体位, 1)).toBe(120);
    expect(touchSlot(TOUCH_COMPONENT.Ｐ, 0)).toBe(101);
    expect(touchSlot(TOUCH_COMPONENT.足, 0)).toBe(108);
  });

  it("agrees with the depth-base constants already in settlement.ts", () => {
    for (const [name, depth] of Object.entries(TOUCH_DEPTH)) {
      const base = TEQUIP_ID.体位履歴現在 + 10 * depth;
      expect(touchSlot(0, depth), name).toBe(base);
    }
  });

  it("defaults to the current depth", () => {
    expect(touchSlot(6)).toBe(touchSlot(6, TOUCH_DEPTH.現在));
  });
});

describe("readTouchPart", () => {
  it("reads the other party's part index from the component cell", () => {
    const c = slotOf();
    // "this chara's Ｖ is in contact with the other's 3 (指)" — TOUCH_SET(106, 3).
    c.state.TEQUIP[touchSlot(TOUCH_COMPONENT.Ｖ, TOUCH_DEPTH.現在)] = 3;
    expect(readTouchPart(c, TOUCH_COMPONENT.Ｖ)).toBe(3);
    expect(hasTouch(c, TOUCH_COMPONENT.Ｖ)).toBe(true);
  });

  it("returns 0 for an untouched component instead of a sentinel", () => {
    const c = slotOf();
    expect(readTouchPart(c, TOUCH_COMPONENT.Ａ)).toBe(0);
    expect(hasTouch(c, TOUCH_COMPONENT.Ａ)).toBe(false);
  });

  it("keeps depths independent", () => {
    const c = slotOf();
    c.state.TEQUIP[touchSlot(TOUCH_COMPONENT.Ｖ, TOUCH_DEPTH.前回)] = 4;
    expect(readTouchPart(c, TOUCH_COMPONENT.Ｖ, TOUCH_DEPTH.前回)).toBe(4);
    expect(readTouchPart(c, TOUCH_COMPONENT.Ｖ, TOUCH_DEPTH.現在)).toBe(0);
  });
});

describe("listTouches", () => {
  it("returns empty when nothing is recorded", () => {
    expect(listTouches(slotOf())).toEqual([]);
  });

  it("enumerates cells in depth-major, component order", () => {
    const c = slotOf();
    c.state.TEQUIP[touchSlot(TOUCH_COMPONENT.Ｐ, TOUCH_DEPTH.現在)] = 3; // 101
    c.state.TEQUIP[touchSlot(TOUCH_COMPONENT.Ａ, TOUCH_DEPTH.現在)] = 1; // 107
    c.state.TEQUIP[touchSlot(TOUCH_COMPONENT.指, TOUCH_DEPTH.前回)] = 6; // 113

    expect(listTouches(c)).toEqual([
      { component: TOUCH_COMPONENT.Ｐ, depth: TOUCH_DEPTH.現在, part: 3 },
      { component: TOUCH_COMPONENT.Ａ, depth: TOUCH_DEPTH.現在, part: 1 },
      { component: TOUCH_COMPONENT.指, depth: TOUCH_DEPTH.前回, part: 6 },
    ]);
  });
});

describe("component vocabulary", () => {
  it("covers the eight TOUCH_SET parts plus the fork's 腋 and 体位", () => {
    expect(Object.values(TOUCH_COMPONENT)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(TOUCH_COMPONENT_COUNT).toBe(10);
  });
});

describe("touch ring writers", () => {
  it("projects an active insertion relation onto the target component and pose", () => {
    const state = stateOf();

    setCurrentTouchRelation(
      state,
      0,
      1,
      TOUCH_PART.Ｐ,
      TOUCH_PART.Ｖ,
      { pose: 1, resetCurrent: true },
    );

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(1);
    expect(readTouchPart(state.master, TOUCH_PART.Ｐ)).toBe(0);
  });

  it("projects direct TOUCH_SET writes and clears stale actor-part cells", () => {
    const state = stateOf();
    setCurrentTouchCell(state, 1, TOUCH_PART.Ｃ, TOUCH_PART.指);
    setCurrentTouchCell(state, 1, TOUCH_PART.Ｂ, TOUCH_PART.指);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｃ)).toBe(0);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｂ)).toBe(TOUCH_PART.指);
  });

  it("clears only current contacts while retaining history", () => {
    const state = stateOf();
    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_PART.Ｖ, TOUCH_DEPTH.前回)] = TOUCH_PART.Ｐ;
    setCurrentTouchCell(state, 1, TOUCH_PART.Ｖ, TOUCH_PART.Ｐ);

    clearCurrentTouchRing(state);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ, TOUCH_DEPTH.前回)).toBe(TOUCH_PART.Ｐ);
  });

  it("shifts exactly the upstream ten-component ring", () => {
    const state = stateOf();
    state.master.state.TEQUIP[touchSlot(TOUCH_PART.Ｐ, TOUCH_DEPTH.現在)] = TOUCH_PART.指;
    state.master.state.TEQUIP[touchSlot(TOUCH_PART.Ｐ, TOUCH_DEPTH.前回)] = TOUCH_PART.Ｃ;
    state.master.state.TEQUIP[141] = 99; // component 1 at the unused fourth depth

    shiftTouchHistory(state);

    expect(readTouchPart(state.master, TOUCH_PART.Ｐ, TOUCH_DEPTH.前回)).toBe(TOUCH_PART.指);
    expect(readTouchPart(state.master, TOUCH_PART.Ｐ, TOUCH_DEPTH.二回前)).toBe(TOUCH_PART.Ｃ);
    expect(state.master.state.TEQUIP[141]).toBe(99);
  });
});
