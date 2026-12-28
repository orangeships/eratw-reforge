import { describe, expect, it } from "vitest";
import { speechScore } from "./speech-score";

describe("spoken phrase direction", () => {
  it("gives authored dialogue independent phrasing without model output", () => {
    const text = "「唔……这书里的主角怎么总是能在祭典里赚钱呢」";
    const score = speechScore(text);
    expect(score.mood).toBe("苦恼");
    expect(score.phrases.map(p => [text.slice(p.start, p.end), p.effect])).toContainEqual(["赚钱", "shine"]);
    expect(score.pace(2)).toBeGreaterThan(1);
  });

  it("honours priority before ordering for display, and changes cadence on the actual words", () => {
    const text = "「明明按照书上说的做了、但还是吸引不来人啊……」";
    const performance = { emotion: "苦恼", beats: [["明明", "重读"], ["吸引不来人", "低落"],
      ["但还是", "迟疑"], ["按照书上说的做了", "急促"]] } as const;
    const full = speechScore(text, performance);
    expect(full.phrases.map(p => p.effect)).toEqual(["stress", "rush", "hesitate", "fall", "hush"]);
    expect(full.pace(3)).toBeGreaterThan(full.pace(5));
    expect(full.pace(text.indexOf("吸"))).toBe(5);
  });
});
