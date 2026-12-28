import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { createFreeStoryArcFixture } from "../../../runtime/story/fixtures-v2.js";
import { reconcileNarrativeState } from "../../../runtime/story/reconciliation.js";

const CORRUPT_TITLE = "涓€娈电煭鏁呬簨";
const CORRUPT_GOAL = "鍦ㄥ綋鍓嶄笘鐣屽紑灞曚竴娈靛彲缁х画鐨勭煭鏁呬簨";
const CORRUPT_THREAD = "鏁呬簨鐨勪笅涓€涓彂灞曟柟鍚戝皻鏈畾";

describe("legacy free StoryArc cleanup", () => {
  it("removes the known corrupt empty abandoned placeholder", () => {
    const state = buildSeededGameState();
    const arc = createFreeStoryArcFixture(state)!;
    arc.title = CORRUPT_TITLE;
    arc.goals = [CORRUPT_GOAL];
    arc.unresolvedThreads = [CORRUPT_THREAD];
    arc.status = "abandoned";
    state.storyArcs = [arc];

    const cleaned = reconcileNarrativeState(state);
    expect(cleaned.state.storyArcs).toEqual([]);
    expect(cleaned.diagnostics).toEqual([`${arc.id}: removed corrupt empty legacy StoryArc`]);
    expect(reconcileNarrativeState(cleaned.state)).toEqual({ state: cleaned.state, diagnostics: [] });
  });

  it("repairs corrupt text on a live Arc without discarding its state", () => {
    const state = buildSeededGameState();
    state.charas[1] = { charaNum: 1, callName: "同伴", location: state.master.location, state: emptyCharaSlotState() };
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    arc.title = CORRUPT_TITLE;
    arc.goals = [CORRUPT_GOAL];
    arc.unresolvedThreads = [CORRUPT_THREAD];
    arc.nextOpportunities = [{
      earliestTick: state.time.tickValue,
      latestTick: state.time.tickValue + 60,
      locationIds: [state.master.location],
    }];
    state.storyArcs = [arc];

    const repaired = reconcileNarrativeState(state).state.storyArcs![0]!;
    expect(repaired).toMatchObject({
      id: arc.id,
      title: "一段短故事",
      goals: ["在当前世界展开一段可继续的短故事"],
      unresolvedThreads: ["故事的下一个发展方向尚未确定"],
      status: "active",
    });
  });
});
