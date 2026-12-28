import { describe, expect, it } from "vitest";
import { rollScene, scenePalette, settleScene } from "../../../runtime/story/scene-rolls.js";

const initial = { surprise: 95, encounter: 198, world: 498, agency: 20 };
const floor = { surprise: 5, encounter: 5, world: 5, agency: 0 };

describe("ordinary scene event clocks", () => {
  it("replays four independent dice and lowers every missed difficulty exactly once", () => {
    const first = rollScene("turn1");
    expect(first).toEqual({
      hits: [],
      rolls: { surprise: 48, encounter: 192, world: 242, agency: 8 },
      next: { surprise: 92, encounter: 196, world: 496, agency: 15 },
    });
    expect(rollScene("turn1", initial)).toEqual(first);
    expect(settleScene(undefined, first, [])).toEqual(first.next);
    const changed = rollScene("turn1", { ...initial, world: 240 });
    expect(changed.rolls).toEqual(first.rolls);
    expect(changed.hits).toEqual(["world"]);
    expect(changed.next).toEqual({ ...first.next, world: initial.world });
  });

  it.each([
    ["surprise", "turn125", "turn46"], ["encounter", "turn11", "turn222"],
    ["world", "turn830", "turn177"], ["agency", "turn243", "turn94"],
  ] as const)("treats equality as a hit and respects the %s floor", (lane, exact, low) => {
    const event = rollScene(exact);
    expect(event.rolls[lane]).toBe(initial[lane]);
    expect(event.hits).toContain(lane);
    const missed = rollScene(low, { ...floor, [lane]: floor[lane] + 2 });
    expect(missed.rolls[lane]).toBe(1);
    expect(missed.next[lane]).toBe(floor[lane]);
    const atFloor = rollScene(low, floor);
    expect(atFloor.next[lane]).toBe(lane === "agency" ? initial.agency : floor[lane]);
  });

  it("charges only the published hits when several clocks fire, without modifying the roll or prior state", () => {
    const prior = Object.freeze({ ...floor, world: 200 });
    const event = rollScene("turn0", prior);
    expect(event.hits).toEqual(["surprise", "encounter", "agency"]);
    expect(settleScene(prior, event, ["encounter"])).toEqual({ ...floor, encounter: 198, world: 198 });
    expect(settleScene(prior, event, [])).toEqual({ ...floor, world: 198 });
    expect(settleScene(prior, event, event.hits)).toEqual({ ...initial, world: 198 });
    expect(event).toEqual(rollScene("turn0", prior));
  });

  it("replays the creative cues separately from the dice and varies each dimension", () => {
    const draws = Array.from({ length: 24 }, (_, index) => scenePalette("day" + index));
    expect(scenePalette("day0")).toEqual(draws[0]);
    for (const lane of ["surprise", "encounter"] as const) {
      for (const key of ["type", "tone"] as const) {
        expect(new Set(draws.map(draw => draw[lane][key])).size).toBeGreaterThan(1);
      }
    }
  });
});
