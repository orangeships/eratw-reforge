// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ensureWeatherState } from "../../../modernization/runtime/state/weather-state.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { BASE_ID, FLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { FARM_ITEM, getFarm, plotCount } from "../../../modernization/runtime/state/index.js";
import { addItem } from "../../../modernization/runtime/state/items.js";
import FarmScreen, { deriveFarmSpec } from "./FarmScreen.js";

afterEach(cleanup);

/** A ready-to-garden master at the shrine garden (PLACE_GARDEN). */
function atGarden() {
  const state = buildEmptyGameState();
  state.master.location = "神社:庭";
  state.master.state.BASE[BASE_ID.気力] = 500;
  state.items = { [FARM_ITEM.園芸用品一式]: 1 };
  addItem(state, FARM_ITEM.肥料, 3);
  return state;
}

describe("FarmScreen — P2-02 dedicated 家庭菜園 surface", () => {
  it("shows the actual sunny shrine weather and offers planting even when the date approximation says heavy rain", () => {
    const s = atGarden();
    Object.assign(s.time, { season: 2, date: 13, hourOfDay: 7 });
    ensureWeatherState(s).gensokyoWeatherSystem[0] = 1;
    addItem(s, 151, 20);
    render(<FarmScreen state={s} />);
    expect(screen.getByTestId("farm-weather-label").textContent).toContain("晴");
    fireEvent.click(screen.getByTestId("farm-plant-0"));
    expect(screen.getByTestId("farm-seedling-0-151").hasAttribute("disabled")).toBe(false);
  });

  it("renders five plot tiles", () => {
    render(<FarmScreen state={atGarden()} />);
    expect(screen.getByTestId("farm-screen")).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      expect(screen.getByTestId(`farm-plot-${i}`)).toBeTruthy();
    }
  });

  it("locks plots beyond the 採集Lv plotCount", () => {
    const state = atGarden();
    // 採集Lv 0 → 1 usable plot.
    const enabled = plotCount(state);
    expect(enabled).toBe(1);
    render(<FarmScreen state={state} />);
    expect(screen.getByTestId("farm-plot-0").getAttribute("aria-disabled")).not.toBe("true");
    expect(screen.getByTestId("farm-plot-1").getAttribute("aria-disabled")).toBe("true");
  });

  it("shows a water button on a dry planted plot when water is carried", () => {
    const state = atGarden();
    state.varWater = "桶";
    const plot = getFarm(state)[0]!;
    plot.type = 151; // 卷心菜苗
    plot.name = "卷心菜";
    plot.dry = 1;
    render(<FarmScreen state={state} />);
    expect(screen.getByTestId("farm-water-0")).toBeTruthy();
    expect(screen.getByTestId("farm-plot-0").querySelector("svg.seed-bed")).toBeTruthy();
  });

  it("disables water when no water is carried", () => {
    const state = atGarden();
    const plot = getFarm(state)[0]!;
    plot.type = 151;
    plot.name = "卷心菜";
    plot.dry = 1;
    render(<FarmScreen state={state} />);
    expect(screen.getByTestId("farm-water-0")).toBeTruthy();
    expect(screen.getByTestId("farm-plot-0").querySelector("svg.seed-bed")).toBeTruthy();
    expect(screen.getByTestId("farm-water-0").hasAttribute("disabled")).toBe(true);
  });

  it("enables watering using the installed pool sprinkler", () => {
    const state = atGarden();
    addItem(state, 38, 1);
    state.flagStore[FLAG_ID.泳池] = 4;
    Object.assign(getFarm(state)[0]!, { type: 151, name: "卷心菜", dry: 1 });
    render(<FarmScreen state={state} />);
    expect(screen.getByTestId("farm-water-0").hasAttribute("disabled")).toBe(false);
    expect(screen.getByTestId("farm-resource-water").textContent).toContain("喷淋装置");
    expect(deriveFarmSpec(state).hasWater).toBe(true);
  });

  it("offers a harvest button on a ripe plot", () => {
    const state = atGarden();
    const plot = getFarm(state)[0]!;
    plot.type = 151;
    plot.name = "卷心菜";
    plot.grow = 9;
    plot.dry = 0;
    render(<FarmScreen state={state} />);
    expect(screen.getByTestId("farm-harvest-0")).toBeTruthy();
  });

  it("derives the compact spec (plot count / water / fertilizer / harvest-all)", () => {
    const state = atGarden();
    state.varWater = "桶";
    const plot = getFarm(state)[0]!;
    plot.type = 151;
    plot.name = "卷心菜";
    plot.grow = 9;
    plot.dry = 0;
    const spec = deriveFarmSpec(state);
    expect(spec.enabledPlots).toBe(1);
    expect(spec.hasWater).toBe(true);
    expect(spec.hasFertilizer).toBe(true);
    expect(spec.ownedSeedlings).toBe(0);
    expect(spec.canHarvestAll).toBe(true);
  });

  it("shows the blocked notice without the garden kit", () => {
    const state = atGarden();
    state.items = {};
    render(<FarmScreen state={state} />);
    expect(screen.getByText(/園芸用品一式/)).toBeTruthy();
  });
});
