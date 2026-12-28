import { describe, expect, it } from "vitest";
import { prepareHInteraction } from "../../../runtime/command/h-interaction.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import {
  findMasterPoseTarget,
  readCurrentTouchPose,
  readTouchPart,
  TOUCH_COMPONENT,
  TOUCH_PART,
  touchSlot,
} from "../../../runtime/state/touch-state.js";
import { TALENT_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function makeState(): GameState {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("H interaction projection", () => {
  it("writes the position contact and pose before SOURCE settlement", () => {
    const state = makeState();

    expect(prepareHInteraction(state, 0, 1, 60)).toBe(true);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(1);
    expect(findMasterPoseTarget(state, TOUCH_PART.Ｖ, TOUCH_PART.Ｐ)).toBe(1);
  });

  it("adds the breast-hand contact required by the 68/70 position helpers", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 68);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｂ)).toBe(TOUCH_PART.指);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(5);
  });

  it("keeps both active COM0 contacts in the flat compatibility ring", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 0);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｃ)).toBe(TOUCH_PART.指);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｂ)).toBe(TOUCH_PART.指);
  });

  it("projects COM1 mouth contact and clears the previous insertion pose", () => {
    const state = makeState();
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 2;
    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_PART.Ｖ)] = TOUCH_PART.Ｐ;
    state.charas[1]!.state.TEQUIP[touchSlot(10)] = 2;

    prepareHInteraction(state, 0, 1, 1);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｐ)).toBe(TOUCH_PART.口);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(0);
  });

  it("shifts reverse positions onto the actor-side ring", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 64);

    expect(readTouchPart(state.master, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.master)).toBe(3);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｐ)).toBe(0);
  });

  it("keeps direct TOUCH_SET orientation aligned with SET_FROM_*", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 90);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.指)).toBe(TOUCH_PART.Ａ);

    prepareHInteraction(state, 0, 1, 124);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｐ)).toBe(TOUCH_PART.指);

    prepareHInteraction(state, 0, 1, 140);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.口)).toBe(TOUCH_PART.Ｐ);
  });

  it("clears only the target components named by reset-touch helpers", () => {
    const state = makeState();
    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_PART.Ｃ)] = TOUCH_PART.Ｐ;
    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_PART.Ｐ)] = TOUCH_PART.Ｖ;
    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_PART.Ｖ)] = TOUCH_PART.口;

    prepareHInteraction(state, 0, 1, 40);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｃ)).toBe(0);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｐ)).toBe(0);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.口);
  });

  it("releases the projected insertion before conditional service contact", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 60);
    prepareHInteraction(state, 0, 1, 81);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.口)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(0);
  });

  it("uses the same gender branch for daily COM315 clitoris contact", () => {
    const state = makeState();
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 2;

    prepareHInteraction(state, 0, 1, 315);

    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｐ)).toBe(TOUCH_PART.指);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｃ)).toBe(0);
  });

  it("keeps both holes in the flat ring for COM22 and COM143", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 22);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.指);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.指);

    prepareHInteraction(state, 0, 1, 143);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.指);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.指);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(5);
  });

  it("projects COM149's breast contact and seeds COM71 from previous insertion", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 1, 149);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｂ)).toBe(TOUCH_PART.指);

    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_PART.Ｖ, 1)] = TOUCH_PART.Ｐ;
    state.charas[1]!.state.TEQUIP[touchSlot(TOUCH_COMPONENT.体位, 1)] = 2;
    expect(prepareHInteraction(state, 0, 1, 71)).toBe(true);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readTouchPart(state.charas[1]!, TOUCH_PART.Ａ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(state.charas[1]!)).toBe(2);
  });

  it("projects self-pleasure contact onto MASTER and clears it on self display reset", () => {
    const state = makeState();

    prepareHInteraction(state, 0, 0, 703);
    expect(readTouchPart(state.master, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.指);

    prepareHInteraction(state, 0, 0, 709);
    expect(readTouchPart(state.master, TOUCH_PART.Ｖ)).toBe(0);
    expect(readTouchPart(state.master, TOUCH_PART.Ｐ)).toBe(TOUCH_PART.指);

    prepareHInteraction(state, 0, 0, 700);
    expect(readTouchPart(state.master, TOUCH_PART.Ｐ)).toBe(0);

    prepareHInteraction(state, 0, 0, 708);
    expect(readTouchPart(state.master, TOUCH_PART.Ｐ)).toBe(0);
    expect(readTouchPart(state.master, TOUCH_PART.Ｖ)).toBe(0);

    prepareHInteraction(state, 0, 0, 709);
    prepareHInteraction(state, 0, 0, 713);
    expect(readTouchPart(state.master, TOUCH_PART.Ｐ)).toBe(0);
  });
});
