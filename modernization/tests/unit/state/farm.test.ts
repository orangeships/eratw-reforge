/**
 * FARM-BREW Part A — `runtime/state/farm.ts` (家庭菜園 engine).
 *
 * Pins against `COMF418 家庭菜園.ERB` (@FARMING/@INPLANT/@HERVEST/
 * @収穫可能/@苗対応作物番号取得/@GETUNELENGTH418) + `YASAI.ERB` (@YASAI):
 *   - 苗↔作物 mapping (+200 rule; 跳蛋苗 190 → crop item id 0)
 *   - plot-count ladder from 採集Lv
 *   - plant/water/fertilize/uproot arms with refusal messages + costs
 *   - harvest yield ladder (bonuses, 豊穣 +1/5, 跳蛋 ÷2)
 *   - nightly YASAI tick (weather cases, 澆水代行, rain auto-water,
 *     snow shrink, 三粒の天滴 rescue)
 */

import { describe, it, expect } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import {
  FARM_ITEM,
  FARM_SLOTS,
  canHarvest,
  fertilizePlot,
  getFarm,
  growthStage,
  harvestAll,
  harvestPlot,
  isWithered,
  plantSeedling,
  plotCount,
  runYasaiTick,
  seedlingEntry,
  uprootNeedsConfirm,
  uprootPlot,
  waterPlot,
} from "../../../runtime/state/farm.js";

/** Deterministic RAND stub: yields the queued values in order, then 0s. */
function rngOf(...vals: number[]) {
  let i = 0;
  return { int: (_max: number) => vals[i++] ?? 0 };
}

function stateWithPlot(overrides: Partial<ReturnType<typeof plotShape>> = {}) {
  const state = buildEmptyGameState();
  const farm = getFarm(state);
  Object.assign(farm[0], plotShape(), overrides);
  return state;
}

function plotShape() {
  // A planted 番茄 plot, watered-today baseline.
  return { type: 162, days: 0, grow: 0, dry: 0, food: 0, name: "番茄" };
}

describe("state/farm — registry & predicates", () => {
  it("苗対応作物番号取得: crop = 苗 + 200; 跳蛋苗 → item 0", () => {
    expect(seedlingEntry(151)).toMatchObject({ cropId: 351, cropName: "卷心菜" });
    expect(seedlingEntry(183)).toMatchObject({ cropId: 383, cropName: "葱" });
    expect(seedlingEntry(190)).toMatchObject({ cropId: 0, cropName: "跳蛋" });
    expect(seedlingEntry(999)).toBeUndefined();
  });

  it("GETUNELENGTH418 ladder: 採集Lv 0→1, 1→2, 3→3, 5→3, 6→4", () => {
    const state = buildEmptyGameState();
    const setLv = (lv: number) => (state.master.state.TALENT[TALENT_ID.採集Lv] = lv);
    setLv(0);
    expect(plotCount(state)).toBe(1);
    setLv(1);
    expect(plotCount(state)).toBe(2);
    setLv(3);
    expect(plotCount(state)).toBe(3);
    setLv(5);
    expect(plotCount(state)).toBe(3);
    setLv(6);
    expect(plotCount(state)).toBe(4);
  });

  it("getFarm lazily initializes 5 empty slots and pads short arrays", () => {
    const state = buildEmptyGameState();
    expect(state.farm).toBeUndefined();
    const farm = getFarm(state);
    expect(farm).toHaveLength(FARM_SLOTS);
    expect(farm[0]).toEqual({ type: 0, days: 0, grow: 0, dry: 0, food: 0, name: "" });
    state.farm = state.farm!.slice(0, 2);
    expect(getFarm(state)).toHaveLength(FARM_SLOTS);
  });

  it("収穫可能 / withered / stage labels", () => {
    const state = stateWithPlot({ grow: 8 });
    const plot = state.farm![0];
    expect(canHarvest(plot)).toBe(true);
    expect(growthStage(plot)).toBe("果");
    plot.grow = 10;
    expect(growthStage(plot)).toBe("熟");
    plot.grow = 11; // over-ripe → withered
    expect(isWithered(plot)).toBe(true);
    expect(canHarvest(plot)).toBe(false);
    expect(growthStage(plot)).toBe("枯");
    plot.grow = 8;
    plot.dry = 5; // 5 dry days → withered
    expect(isWithered(plot)).toBe(true);
    plot.dry = 0;
    plot.grow = 7;
    expect(canHarvest(plot)).toBe(false); // needs grow > 7
    expect(growthStage(plot)).toBe("花");
    plot.grow = 4;
    expect(growthStage(plot)).toBe("叶");
    plot.grow = 1;
    expect(growthStage(plot)).toBe("苗");
  });
});

describe("state/farm — actions", () => {
  it("plantSeedling: consumes the 苗, seeds the plot (dry=1), cost 10", () => {
    const state = buildEmptyGameState();
    state.items = { 151: 2 };
    const r = plantSeedling(state, 0, 151);
    expect(r.cost).toBe(10);
    expect(r.messages[0]).toContain("卷心菜苗");
    expect(state.items[151]).toBe(1);
    expect(state.farm![0]).toMatchObject({ type: 151, dry: 1, food: 0, name: "卷心菜" });
  });

  it("plantSeedling refusals: occupied plot / unowned 苗", () => {
    const state = stateWithPlot();
    state.items = { 151: 1 };
    expect(plantSeedling(state, 0, 151)).toMatchObject({
      cost: 0,
      messages: ["已经种植了番茄"],
    });
    const empty = buildEmptyGameState();
    expect(plantSeedling(empty, 0, 151).cost).toBe(0);
  });

  it("plantSeedling with 三粒の天滴: instantly watered+fertilized, 坤神 armed", () => {
    const state = buildEmptyGameState();
    state.items = { 162: 1, [FARM_ITEM.三粒の天滴]: 1 };
    plantSeedling(state, 0, 162);
    expect(state.farm![0]).toMatchObject({ dry: 0, food: 1 });
    expect(state.flagStore[FLAG_ID.天滴坤神]).toBe(1);
  });

  it("waterPlot: needs dryness and carried water; sets dry=0, cost 5", () => {
    const state = stateWithPlot({ dry: 2 });
    expect(waterPlot(state, 0)).toMatchObject({ cost: 0, messages: ["还没有打水"] });
    state.varWater = "普通的水";
    expect(waterPlot(state, 0)).toMatchObject({ cost: 5, messages: ["对番茄浇了水"] });
    expect(state.farm![0].dry).toBe(0);
    // already watered today
    expect(waterPlot(state, 0)).toMatchObject({ cost: 0, messages: ["今天已经浇够水了"] });
  });

  it("waters all unlocked plots once using the pool sprinkler and no carried water", () => {
    const state = stateWithPlot({ dry: 2 });
    state.master.state.TALENT[TALENT_ID.採集Lv] = 1;
    Object.assign(getFarm(state)[1]!, plotShape(), { dry: 3 });
    Object.assign(getFarm(state)[2]!, plotShape(), { dry: 4 });
    state.items = { 38: 1, 402: 1 };
    expect(waterPlot(state, 0).cost).toBe(0);
    state.flagStore[FLAG_ID.泳池] = 4;
    expect(waterPlot(state, 0).cost).toBe(5);
    expect(getFarm(state).slice(0, 3).map(plot => plot.dry)).toEqual([0, 0, 4]);
    expect(state.flagStore[FLAG_ID.天滴坤神]).toBe(1);
    expect(state.items[38]).toBe(1);
  });

  it("fertilizePlot: consumes 肥料, food=1, cost 20; double-fertilize refused", () => {
    const state = stateWithPlot();
    expect(fertilizePlot(state, 0).cost).toBe(0); // no 肥料 owned
    state.items = { [FARM_ITEM.肥料]: 1 };
    expect(fertilizePlot(state, 0)).toMatchObject({ cost: 20 });
    expect(state.farm![0].food).toBe(1);
    expect(state.items[FARM_ITEM.肥料]).toBeUndefined(); // sparse map: 0 → deleted
    state.items[FARM_ITEM.肥料] = 1;
    expect(fertilizePlot(state, 0)).toMatchObject({
      cost: 0,
      messages: ["肥料太多了也不是好事"],
    });
  });

  it("uproot: clears the plot, cost 10; confirm needed only for live pre-ripe", () => {
    const state = stateWithPlot({ grow: 5, dry: 2 });
    expect(uprootNeedsConfirm(state.farm![0])).toBe(true);
    const r = uprootPlot(state, 0);
    expect(r).toMatchObject({ cost: 10, messages: ["拔掉了番茄"] });
    expect(state.farm![0].type).toBe(0);
    // withered plot → no confirm
    const withered = stateWithPlot({ dry: 5 });
    expect(uprootNeedsConfirm(withered.farm![0])).toBe(false);
  });
});

describe("state/farm — harvest (HERVEST)", () => {
  it("plain grow=8: yield 7, crop 362 enters inventory, plot clears, cost 20", () => {
    const state = stateWithPlot({ grow: 8 });
    const r = harvestPlot(state, 0, rngOf());
    expect(r.cost).toBe(20);
    expect(r.messages).toEqual(["收获了7个番茄"]);
    expect(state.items?.[362]).toBe(7);
    expect(state.farm![0].type).toBe(0);
  });

  it("days>9 bonus (+2) pushes grow 9→11: 丰收 14", () => {
    const state = stateWithPlot({ grow: 9, days: 10 });
    const r = harvestPlot(state, 0, rngOf());
    expect(r.messages).toEqual(["丰收了！", "收获了14个番茄"]);
  });

  it("days>9 + fertilized + 坤神 roll: grow 10→15 大丰收 20+RAND", () => {
    const state = stateWithPlot({ grow: 10, days: 10, food: 1 });
    state.flagStore[FLAG_ID.天滴坤神] = 1;
    // rng: 坤神 roll → 1 (hit, +2), then fertilizer yield RAND:6→5, RAND:4→3
    const r = harvestPlot(state, 0, rngOf(1, 5, 3));
    expect(r.messages).toEqual(["大丰收！", "收获了28个番茄"]);
    expect(state.items?.[362]).toBe(28);
  });

  it("豊穣 buff: +1/5 (int) — 7 → 8", () => {
    const state = stateWithPlot({ grow: 8 });
    state.master.state.TCVAR[TCVAR_ID.豊穣] = 1;
    const r = harvestPlot(state, 0, rngOf());
    expect(r.messages).toEqual(["收获了8个番茄"]);
  });

  it("跳蛋 nerf: crop item id 0 halves the yield (7 → 3)", () => {
    const state = stateWithPlot({ type: 190, grow: 8, name: "跳蛋" });
    const r = harvestPlot(state, 0, rngOf());
    expect(r.messages).toEqual(["收获了3个跳蛋"]);
    expect(state.items?.[0]).toBe(3);
  });

  it("not harvestable (grow<=7 or withered) → cost-0 no-op", () => {
    const green = stateWithPlot({ grow: 7 });
    expect(harvestPlot(green, 0, rngOf()).cost).toBe(0);
    expect(green.farm![0].type).toBe(162); // untouched
    const withered = stateWithPlot({ grow: 8, dry: 5 });
    expect(harvestPlot(withered, 0, rngOf()).cost).toBe(0);
  });

  it("harvestAll sums costs across harvestable plots only", () => {
    const state = stateWithPlot({ grow: 8 });
    const farm = getFarm(state);
    Object.assign(farm[1], { type: 151, grow: 9, dry: 0, days: 0, food: 0, name: "卷心菜" });
    Object.assign(farm[2], { type: 153, grow: 3, dry: 0, days: 0, food: 0, name: "芜菁" });
    const r = harvestAll(state, rngOf());
    expect(r.cost).toBe(40); // two harvests
    expect(state.items?.[362]).toBe(7);
    expect(state.items?.[351]).toBe(7);
    expect(farm[2].type).toBe(153); // green plot untouched
  });
});

describe("state/farm — YASAI nightly tick", () => {
  it("clear weather (0/1): days++/dry++/grow++; fertilizer +1; calm narration", () => {
    const state = stateWithPlot({ food: 1 });
    const msgs = runYasaiTick(state, 0, rngOf());
    expect(state.farm![0]).toMatchObject({ days: 1, dry: 1, grow: 2 });
    expect(msgs).toEqual(["菜园在夜色中安静地生长着。"]);
  });

  it("cloudy (2/3): grow += RAND:2; fertilizer +1; calm narration", () => {
    const state = stateWithPlot({ food: 1 });
    const msgs = runYasaiTick(state, 2, rngOf(0));
    expect(state.farm![0].grow).toBe(1); // 0 + rand0 + food1
    expect(msgs).toEqual(["菜园在夜色中安静地生长着。"]);
  });

  it("rain (4-7): auto-waters (dry → 0); rain narration names the crop", () => {
    const state = stateWithPlot({ dry: 3, food: 1 });
    const msgs = runYasaiTick(state, 5, rngOf(1));
    expect(state.farm![0].dry).toBe(0);
    expect(state.farm![0].grow).toBe(1);
    expect(msgs).toEqual(["夜雨滋润了番茄，土壤得到了天然浇灌。"]);
  });

  it("rain (4-7) with multiple plots: joins names", () => {
    const state = stateWithPlot({ dry: 3 });
    const farm = getFarm(state);
    Object.assign(farm[1], { type: 151, days: 0, grow: 0, dry: 2, food: 0, name: "卷心菜" });
    const msgs = runYasaiTick(state, 5, rngOf());
    expect(msgs).toEqual(["夜雨滋润了番茄、卷心菜，土壤得到了天然浇灌。"]);
  });

  it("snow/storm (8-13): grow -= RAND:2; cold narration when grow decreased", () => {
    const state = stateWithPlot({ grow: 5 });
    const msgs = runYasaiTick(state, 9, rngOf(1));
    expect(state.farm![0].grow).toBe(4);
    expect(msgs).toEqual(["昨夜的严寒让番茄的生长倒退了。"]);
  });

  it("snow/storm: no cold narration when RNG=0 (grow didn't decrease)", () => {
    const state = stateWithPlot({ grow: 5 });
    const msgs = runYasaiTick(state, 9, rngOf(0));
    expect(state.farm![0].grow).toBe(5); // -0 no change
    expect(msgs).toEqual([]); // no rain, no cold, no calm (weather not 0-3)
  });

  it("weather >= 14: no growth case fires (only days/dry advance), no narration", () => {
    const state = stateWithPlot({ grow: 5 });
    const msgs = runYasaiTick(state, 15, rngOf());
    expect(state.farm![0]).toMatchObject({ days: 1, dry: 1, grow: 5 });
    expect(msgs).toEqual([]);
  });

  it("澆水代行 proxy waters BEFORE the dry++ (net dry=1 each night)", () => {
    const state = stateWithPlot({ dry: 3 });
    state.flagStore[FLAG_ID.澆水代行] = 1;
    const msgs = runYasaiTick(state, 0, rngOf());
    expect(state.farm![0].dry).toBe(1);
    expect(msgs).toEqual(["菜园在夜色中安静地生长着。"]);
  });

  it("三粒の天滴: 坤神 rescue when dry>2 (message + rain narration)", () => {
    const state = stateWithPlot({ dry: 2, grow: 3 });
    state.items = { [FARM_ITEM.三粒の天滴]: 1 };
    state.flagStore[FLAG_ID.天滴坤神] = 1;
    // weather 15 (no growth arm); rng: 天滴 bonus roll RAND:4 → 0 (hit)
    const messages = runYasaiTick(state, 15, rngOf(0));
    expect(messages).toEqual(["坤神的恩惠滋润了干涸的田地"]);
    expect(state.farm![0].dry).toBe(0);
    expect(state.flagStore[FLAG_ID.天滴坤神]).toBe(0);
    expect(state.farm![0].grow).toBe(4);
  });

  it("empty plots and 地底 arm: underground grows without weather", () => {
    const state = buildEmptyGameState();
    getFarm(state); // all empty — nothing should change
    const msgs = runYasaiTick(state, 0, rngOf());
    expect(msgs).toEqual([]);
    expect(state.farm!.every((p) => p.days === 0)).toBe(true);

    const ug = stateWithPlot({ food: 1 });
    const ugMsgs = runYasaiTick(ug, 9, rngOf(), true); // weather ignored underground
    expect(ug.farm![0].grow).toBe(2);
    // Underground skips weather narration (no rain/stunted tracking)
    expect(ugMsgs).toEqual([]);
  });
});
