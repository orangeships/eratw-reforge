import { describe, expect, it } from "vitest";
import { stripSettlement } from "../../../../runtime/command/comf/make-comf-handler.js";

describe("COMF fallback narration", () => {
  it("removes internal Japanese glosses even when the def label uses a longer variant", () => {
    expect(stripSettlement("甲为乙足交 — 足コキ；好感度 +2.", "足コキする"))
      .toBe("甲为乙足交");
    expect(stripSettlement("乙为甲口交 — フェラチオ；好感度 -1.", "フェラチオ"))
      .toBe("乙为甲口交");
  });

  it("keeps meaningful Chinese punctuation when no gloss is present", () => {
    expect(stripSettlement("甲停了片刻——乙随即回应；好感度 +1.", "动作"))
      .toBe("甲停了片刻——乙随即回应");
  });
});
