import { describe, expect, it } from "vitest";
import { gameStateToGolden, goldenToGameState } from "../../../oracle/trace.js";
import { assertTraceProvenance, getTraceProvenance } from "../../../oracle/trace-provenance.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";

describe("golden trace kojo variant bridge", () => {
  it("restores K10's MOMO selection from the upstream CFLAG selector", () => {
    const restored = goldenToGameState({
      meta: {},
      time: { DAY: 0, TIME: 480 },
      money: 0,
      master: {},
      charas: { 10: { CFLAG: { [CFLAG_ID.口上セレクタ]: 1 } } },
    });

    expect(restored.selectedKojoVariants).toEqual({ 10: "1" });
    expect(gameStateToGolden(restored).charas[10]!.CFLAG?.[CFLAG_ID.口上セレクタ]).toBe(1);
  });
});

describe("trace provenance", () => {
  const k10MomoTrace = [{
    seq: 0,
    commandNo: -1,
    target: 0,
    state: {
      meta: {},
      time: { DAY: 0, TIME: 480 },
      master: {},
      charas: { 10: { CFLAG: { [CFLAG_ID.口上セレクタ]: 1 } } },
    },
  }];

  it("accepts a baseline that proves both K10 and MOMO's selector", () => {
    expect(getTraceProvenance(k10MomoTrace).selectedKojoVariants).toEqual({ 10: "1" });
    expect(() => assertTraceProvenance(k10MomoTrace, { charaNum: 10, variantCode: "1" })).not.toThrow();
  });

  it("rejects a different character using selector value 1", () => {
    const wrongCharacter = [{
      ...k10MomoTrace[0],
      state: { ...k10MomoTrace[0]!.state, charas: { 120: { CFLAG: { [CFLAG_ID.口上セレクタ]: 1 } } } },
    }];
    expect(() => assertTraceProvenance(wrongCharacter, { charaNum: 10, variantCode: "1" }))
      .toThrow(/expected K10 variant 1/);
  });
});
