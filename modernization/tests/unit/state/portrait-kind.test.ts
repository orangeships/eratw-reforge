/**
 * 立絵種類 (FLAG:1047) — portrait-kind authority tests.
 */

import { describe, it, expect } from "vitest";
import {
  portraitKindOf,
  togglePortraitKind,
} from "../../../runtime/state/portrait-kind.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

describe("state/portrait-kind (FLAG:立絵種類)", () => {
  it("defaults to standing when the flag is absent (old saves)", () => {
    const s = buildEmptyGameState();
    expect(portraitKindOf(s)).toBe("standing");
  });

  it("reads face when flag == 1", () => {
    const s = buildEmptyGameState();
    s.flagStore[1047] = 1;
    expect(portraitKindOf(s)).toBe("face");
  });

  it("toggle flips standing -> face -> standing", () => {
    const s = buildEmptyGameState();
    expect(togglePortraitKind(s)).toBe("face");
    expect(s.flagStore[1047]).toBe(1);
    expect(togglePortraitKind(s)).toBe("standing");
    expect(s.flagStore[1047]).toBe(0);
  });
});
