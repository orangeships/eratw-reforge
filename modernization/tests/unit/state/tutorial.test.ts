import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { FLAG_ID } from "../../../runtime/state/settlement.js";
import { itemCount } from "../../../runtime/state/items.js";
import { readTutorialTopic, tutorialProgress, TUTORIAL_REWARDS, TUTORIAL_TOPICS } from "../../../runtime/state/tutorial.js";

describe("morning tutorial reward loop", () => {
  it("credits the 43 original topics and grants the first four items through normal reading", () => {
    const state = buildEmptyGameState();
    expect(TUTORIAL_TOPICS).toHaveLength(43);
    for (const topic of TUTORIAL_TOPICS) readTutorialTopic(state, topic.id);
    expect(tutorialProgress(state).tier).toBe(4);
    expect(itemCount(state, 252)).toBe(3);
    expect(itemCount(state, 59)).toBe(3);
    expect(itemCount(state, 639)).toBe(3);
    expect(itemCount(state, 404)).toBe(1);
    expect(tutorialProgress(state).next?.threshold).toBe(600);
  });

  it("persists the tier, permits rereading, and never claims the same reward twice", () => {
    const state = buildEmptyGameState();
    state.flagStore[FLAG_ID.チュート文累計] = 290;
    state.flagStore[FLAG_ID.チュートBONUS進行] = 3;
    expect(readTutorialTopic(state, 101)).toMatchObject({ count: 302, reward: { itemId: 404, quantity: 1 } });
    expect(readTutorialTopic(state, 101)).toEqual({ count: 314 });
    expect(itemCount(state, 404)).toBe(1);
    expect(readTutorialTopic(state, 999)).toBeNull();
  });

  it("honors all nine original thresholds and caps tutorial grants at 99", () => {
    const state = buildEmptyGameState();
    for (const [index, reward] of TUTORIAL_REWARDS.entries()) {
      state.flagStore[FLAG_ID.チュート文累計] = reward.threshold - 1;
      state.items = { [reward.itemId]: 98 };
      const result = readTutorialTopic(state, 100);
      expect(result?.reward).toMatchObject({ itemId: reward.itemId, quantity: 1 });
      expect(itemCount(state, reward.itemId)).toBe(99);
      expect(tutorialProgress(state).tier).toBe(index + 1);
    }
    expect(tutorialProgress(state).next).toBeUndefined();
    expect(readTutorialTopic(state, 100)?.reward).toBeUndefined();
  });
});
