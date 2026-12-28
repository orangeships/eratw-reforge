/**
 * FARM-BREW B1 — `runtime/state/brewing.ts` (酒虫 brewing graph).
 *
 * Pins against the `@酒データ{N}` table (`酒関連.ERB`) + WATER_GENERAL:
 *   - graph integrity: every 変化先 / addition result resolves to a
 *     registered drink (the ONE exception is the documented 麦芽汁 dead-end)
 *   - fermentation walk (普通的水→浊酒→清酒 chain)
 *   - CAN_FERMENT (base water, DAY:10<3 gate)
 *   - 醸造数 formulas (education + RAND)
 *   - the base-water general additions + specials
 */
import { describe, it, expect } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { ABL_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  BASE_WATERS,
  allBrewNames,
  brewAdditions,
  brewEntry,
  brewIngredientItemId,
  brewItemId,
  brewYield,
  canFerment,
  currentFerment,
  fermentDays,
  fermentTarget,
  isBaseWater,
  isBrewKnown,
  runBrewTick,
} from "../../../runtime/state/brewing.js";

/** Deterministic RAND stub. */
function rngOf(...vals: number[]) {
  let i = 0;
  return { int: (_max: number) => vals[i++] ?? 0 };
}

describe("state/brewing — graph integrity", () => {
  it("every extracted brew and recipe ingredient resolves to an inventory item", () => {
    const state = buildEmptyGameState();
    state.master.state.ABL[ABL_ID.教養] = 10;
    const rng = { int: (max: number) => max - 1 };
    for (const name of allBrewNames()) {
      if (brewYield(state, name, rng) > 0) expect(brewItemId(name), name).toBeDefined();
      for (const recipe of brewAdditions(name)) {
        for (const ingredient of recipe.ingredients) expect(brewIngredientItemId(ingredient.item), ingredient.item).toBeDefined();
        if (recipe.extra) expect(brewIngredientItemId(recipe.extra.item), recipe.extra.item).toBeDefined();
      }
    }
  });
  it("every 変化先 resolves to a registered drink", () => {
    for (const name of allBrewNames()) {
      const target = fermentTarget(name);
      if (target) {
        expect(brewEntry(target), `${name} → ${target}`).toBeDefined();
      }
    }
  });

  it("every addition result resolves (麦芽汁 typo-fix connected the barley→beer chain)", () => {
    const unresolved = new Set<string>();
    for (const name of allBrewNames()) {
      for (const add of brewAdditions(name)) {
        if (!brewEntry(add.result)) unresolved.add(add.result);
      }
    }
    expect([...unresolved]).toEqual([]);
  });

  it("大麦 → 麦芽汁 → 啤酒 chain works (typo fix, item 593)", () => {
    // 大麦 addition on a base water produces 麦芽汁 (WATER_GENERAL).
    const barley = brewAdditions("普通的水").find((a) => a.result === "麦芽汁");
    expect(barley).toMatchObject({ ingredients: [{ item: "大麦", qty: 10 }] });
    // 麦芽汁 now ferments to 啤酒 (was dead upstream).
    expect(fermentTarget("麦芽汁")).toBe("啤酒");
    expect(fermentDays("麦芽汁")).toBe(5);
    expect(fermentTarget("啤酒")).toBeUndefined(); // terminal
  });

  it("the 4 base waters are registered and flagged", () => {
    for (const w of BASE_WATERS) {
      expect(brewEntry(w)).toBeDefined();
      expect(isBaseWater(w)).toBe(true);
    }
    expect(isBaseWater("浊酒")).toBe(false);
  });
});

describe("state/brewing — fermentation chain", () => {
  it("普通的水 → 浊酒 → 清酒 with the right 醸造日数", () => {
    expect(fermentTarget("普通的水")).toBe("浊酒");
    expect(fermentDays("普通的水")).toBe(5);
    expect(fermentTarget("浊酒")).toBe("清酒");
    expect(fermentDays("浊酒")).toBe(5);
    // 清酒 is a non-DLC terminal (吟酿酒 only under MAGIC_DLC).
    expect(fermentTarget("清酒")).toBeUndefined();
  });

  it("the 贵酿 chain: 复酿酒醅→贵酿云浊酒→贵酿酒→贵酿熟成酒→贵酿古酒", () => {
    expect(fermentTarget("复酿酒醅")).toBe("贵酿云浊酒");
    expect(fermentTarget("贵酿云浊酒")).toBe("贵酿酒");
    expect(fermentTarget("贵酿酒")).toBe("贵酿熟成酒");
    expect(fermentTarget("贵酿熟成酒")).toBe("贵酿古酒");
    expect(fermentTarget("贵酿古酒")).toBeUndefined(); // terminal
  });

  it("the 白兰地 chain days: VS(5)→VSOP(10)→XO(terminal)", () => {
    expect(fermentTarget("白兰地VS")).toBe("白兰地VSOP");
    expect(fermentDays("白兰地VSOP")).toBe(10);
    expect(fermentTarget("白兰地XO")).toBeUndefined();
  });
});

describe("state/brewing — additions", () => {
  it("base waters carry the 17 general additions (+ specials)", () => {
    // 普通的水 = 17 general + 浊酒 accelerator = 18.
    const pure = brewAdditions("普通的水");
    expect(pure).toHaveLength(18);
    const accel = pure.find((a) => a.result === "普通的水");
    expect(accel).toMatchObject({ speed: 3 });
    expect(accel!.ingredients).toEqual([{ item: "浊酒", qty: 3 }]);
    // 奇迹之水 = 17 general + 大米酒曲→大米酒醅 = 18.
    expect(brewAdditions("奇迹之水")).toHaveLength(18);
  });

  it("山葡萄/发霉葡萄 grant the non-DLC 果渣 byproduct", () => {
    const grape = brewAdditions("普通的水").find((a) => a.result === "葡萄汁");
    expect(grape).toMatchObject({ extra: { item: "果渣", qty: 1 } });
  });

  it("浊酒 → 灰持酒 (草木灰), 清酒 → 三增酒 (蒸馏酒+甜味料), 吟酿酒 → 复酿酒醅", () => {
    expect(brewAdditions("浊酒")).toEqual([
      { ingredients: [{ item: "草木灰", qty: 1 }], result: "灰持酒" },
    ]);
    const sanzo = brewAdditions("清酒")[0];
    expect(sanzo.result).toBe("三增酒");
    expect(sanzo.ingredients).toEqual([
      { item: "蒸馏酒", qty: 1 },
      { item: "甜味料", qty: 1 },
    ]);
    expect(brewAdditions("吟酿酒")[0]!.result).toBe("复酿酒醅");
  });
});

describe("state/brewing — 醸造数 + CAN_FERMENT", () => {
  it("浊酒 醸造数 = 10 + RAND:(教養*2+1)", () => {
    const state = buildEmptyGameState();
    state.master.state.ABL[ABL_ID.教養] = 3; // RAND:(7)
    expect(brewYield(state, "浊酒", rngOf(4))).toBe(14);
    expect(brewYield(state, "浊酒", rngOf(0))).toBe(10);
  });

  it("大米酒曲 醸造数 = MAX(1, RAND:(教養+1))", () => {
    const state = buildEmptyGameState();
    state.master.state.ABL[ABL_ID.教養] = 0; // RAND:(1) → 0 → MAX(1,0)=1
    expect(brewYield(state, "大米酒曲", rngOf(0))).toBe(1);
  });

  it("三增酒 醸造数 = 30 + RAND:(教養+1)*3", () => {
    const state = buildEmptyGameState();
    state.master.state.ABL[ABL_ID.教養] = 2; // RAND:(3)
    expect(brewYield(state, "三增酒", rngOf(2))).toBe(36);
  });

  it("water / mash without a 醸造数 yields 0", () => {
    const state = buildEmptyGameState();
    expect(brewYield(state, "普通的水", rngOf())).toBe(0);
    expect(brewYield(state, "薯类酒曲", rngOf())).toBe(0);
  });

  it("CAN_FERMENT: base water only, and only while DAY:10 < 3", () => {
    const state = buildEmptyGameState();
    expect(canFerment(state, "普通的水")).toBe(true);
    expect(canFerment(state, "浊酒")).toBe(false); // not a base water
    state.brewDays = 3;
    expect(canFerment(state, "普通的水")).toBe(false); // 発酵过头
  });

  it("currentFerment defaults to 普通的水", () => {
    const state = buildEmptyGameState();
    expect(currentFerment(state)).toBe("普通的水");
    state.varFerment = "清酒";
    expect(currentFerment(state)).toBe("清酒");
  });
});

describe("state/brewing — @酒造 nightly tick", () => {
  /** rng that never rolls the 醸造快調 1/15 (int(15) != 0). */
  const noEvent = { int: (_m: number) => 1 };

  it("brewDays++ each night; transitions at 醸造日数, resets, marks known", () => {
    const state = buildEmptyGameState(); // jar defaults 普通的水 (5d → 浊酒)
    for (let n = 1; n <= 4; n++) {
      const msgs = runBrewTick(state, noEvent);
      expect(msgs).toEqual([]);
      expect(state.brewDays).toBe(n);
      expect(currentFerment(state)).toBe("普通的水");
    }
    const msgs = runBrewTick(state, noEvent); // 5th night → transition
    expect(msgs).toEqual(["酒虫之瓶中的普通的水变成了浊酒。"]);
    expect(state.varFerment).toBe("浊酒");
    expect(state.brewDays).toBe(0);
    expect(isBrewKnown(state, "浊酒")).toBe(true);
  });

  it("杜氏 (酒造家>=2) shaves a day off (days>2 only)", () => {
    const state = buildEmptyGameState();
    state.master.state.TALENT[TALENT_ID.酒造家] = 2;
    // 普通的水 5d → 4d effective; transition on the 4th night.
    runBrewTick(state, noEvent);
    runBrewTick(state, noEvent);
    runBrewTick(state, noEvent);
    expect(state.varFerment).toBeUndefined(); // still water at day 3
    const msgs = runBrewTick(state, noEvent);
    expect(msgs).toEqual(["酒虫之瓶中的普通的水变成了浊酒。"]);
  });

  it("a terminal jar (清酒) never transitions", () => {
    const state = buildEmptyGameState();
    state.varFerment = "清酒";
    for (let n = 0; n < 12; n++) runBrewTick(state, noEvent);
    expect(state.varFerment).toBe("清酒");
  });

  it("keeps DAILY_EV30 out of the base fermentation tick", () => {
    const state = buildEmptyGameState();
    const hit = { int: (_m: number) => 0 };
    const msgs = runBrewTick(state, hit);
    expect(state.brewDays).toBe(1);
    expect(msgs).toEqual([]);
  });
});
