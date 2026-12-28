import { describe, expect, it } from "vitest";
import { advanceTimeTicks } from "../../../runtime/state/settlement.js";
import { getDish, seedDish, setDish } from "../../../runtime/state/dish.js";
import { dishFreshnessStatus } from "../../../runtime/state/dish-freshness.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

describe("state/dish-freshness (@DISH_FRESHNESS)", () => {
  it("ages a cooked dish through fresh, stale, and spoiled thresholds", () => {
    const state = buildEmptyGameState();
    setDish(state, seedDish({ name: "热汤", type: "主食", taste: "できたて/温暖/", maxLimit: 100, limit: 100 }));

    advanceTimeTicks(state, 20);
    expect(getDish(state)!.taste).not.toContain("できたて/");
    expect(dishFreshnessStatus(getDish(state))).toBe("normal");

    const staleEvents = advanceTimeTicks(state, 30);
    expect(getDish(state)!.taste).toContain("劣化/");
    expect(getDish(state)!.taste).not.toContain("温暖/");
    expect(dishFreshnessStatus(getDish(state))).toBe("stale");
    expect(staleEvents.map((event) => event.text).join("\n")).toContain("冷掉了");

    const spoiledEvents = advanceTimeTicks(state, 51);
    expect(getDish(state)!.taste).toContain("劣化/劣化/");
    expect(dishFreshnessStatus(getDish(state))).toBe("spoiled");
    expect(spoiledEvents.map((event) => event.text).join("\n")).toContain("恶臭");
  });

  it("discards a dish at minus its maximum freshness", () => {
    const state = buildEmptyGameState();
    setDish(state, seedDish({ name: "热汤", type: "主食", maxLimit: 100, limit: 1 }));
    const events = advanceTimeTicks(state, 101);
    expect(getDish(state)).toBeNull();
    expect(events.map((event) => event.text).join("\n")).toContain("倒掉");
  });

  it("leaves legacy dishes without a freshness maximum untouched", () => {
    const state = buildEmptyGameState();
    setDish(state, seedDish({ name: "测试料理", type: "主食", taste: "できたて/" }));
    advanceTimeTicks(state, 500);
    expect(getDish(state)).toMatchObject({ limit: 0, maxLimit: 0, taste: "できたて/" });
    expect(dishFreshnessStatus(getDish(state))).toBe("unmodeled");
  });
});
