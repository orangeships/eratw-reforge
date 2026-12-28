import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import {
  clampPortraitVariant,
  effectivePortraitCharaNum,
  portraitVariantOf,
  renderedPortraitVariant,
  setPortraitVariant,
} from "../../../runtime/state/portrait-variant.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";

describe("state/portrait-variant (CFLAG:差し替え適用)", () => {
  it("defaults old saves to package 0 and clamps only the active dimension", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      callName: "霊夢",
      location: "神社:居間",
      state: structuredClone(state.master.state),
    };
    expect(portraitVariantOf(state, 1)).toBe(0);
    state.charas[1].state.CFLAG[CFLAG_ID.差し替え適用] = 4;
    expect(renderedPortraitVariant(state, 1, "standing", { standing: 4, face: 1 })).toBe(4);
    expect(renderedPortraitVariant(state, 1, "face", { standing: 4, face: 1 })).toBe(1);
    expect(portraitVariantOf(state, 1)).toBe(4);
  });

  it("writes the package to the transformed visual character", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      callName: "原角色",
      location: "神社:居間",
      state: structuredClone(state.master.state),
    };
    state.charas[2] = {
      charaNum: 2,
      callName: "变身角色",
      location: "神社:居間",
      state: structuredClone(state.master.state),
    };
    state.charas[1].state.CFLAG[CFLAG_ID.変化先] = 2;
    expect(effectivePortraitCharaNum(state, 1)).toBe(2);
    expect(setPortraitVariant(state, 1, 3)).toBe(3);
    expect(state.charas[2].state.CFLAG[CFLAG_ID.差し替え適用]).toBe(3);
    expect(state.charas[1].state.CFLAG[CFLAG_ID.差し替え適用]).toBeUndefined();
  });

  it("normalizes invalid values without creating a negative package", () => {
    expect(clampPortraitVariant(-2, { standing: 4, face: 4 }, "standing")).toBe(0);
    expect(clampPortraitVariant(99, { standing: 4, face: 4 }, "standing")).toBe(4);
  });

  it("snaps a hole in the package range to the nearest id that has art", () => {
    // The declared range 0..4 is NOT contiguous: package 2 ships only a 顔絵
    // and package 4 only a 立絵. Clamping 2 → 4 would silently paint a
    // package the save never chose, so the render path snaps instead.
    const standing = [0, 1, 4];
    expect(clampPortraitVariant(2, { standing: 4, face: 4 }, "standing", standing)).toBe(1);
    expect(clampPortraitVariant(3, { standing: 4, face: 4 }, "standing", standing)).toBe(4);
    // an id that exists is passed through untouched, even above the range max
    expect(clampPortraitVariant(4, { standing: 4, face: 4 }, "standing", standing)).toBe(4);
    expect(clampPortraitVariant(9, { standing: 4, face: 4 }, "standing", standing)).toBe(4);
    // ties resolve to the lower id
    expect(clampPortraitVariant(3, undefined, "standing", [0, 1, 5, 6])).toBe(1);
    // face has its own holes
    expect(clampPortraitVariant(2, { standing: 4, face: 4 }, "face", [0, 1, 2])).toBe(2);
  });

  it("snaps at render time without rewriting the saved selection", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      callName: "霊夢",
      location: "神社:居間",
      state: structuredClone(state.master.state),
    };
    state.charas[1]!.state.CFLAG[CFLAG_ID.差し替え適用] = 2;
    // standing art exists only for 0/1/3 …
    expect(renderedPortraitVariant(state, 1, "standing", { standing: 3, face: 3 }, [0, 1, 3])).toBe(1);
    // … while the 顔絵 dimension has no package 2 either, and 3 is further
    // away than 1 from the saved value.
    expect(renderedPortraitVariant(state, 1, "face", { standing: 3, face: 3 }, [0, 1, 2])).toBe(2);
    // the save itself is untouched: it is the player's choice, not render state
    expect(portraitVariantOf(state, 1)).toBe(2);
  });
});
