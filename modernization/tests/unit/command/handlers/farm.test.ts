/**
 * FARM-BREW A3 — `COMF418 家庭菜園` handler tests.
 *
 * Pins the exec gate (`@COM_ABLE418`), the flattened per-plot menu
 * (`@SHOW_PLANT` buttons), option decode + settlement, and the
 * `TIME += 行動コスト` / time-stop TSP arms.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { farm418HandlerEntry } from "../../../../runtime/command/handlers/farm.js";
import { FARM_ITEM, getFarm } from "../../../../runtime/state/farm.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { ensureWeatherState } from "../../../../runtime/state/weather-state.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
  rng: Rng = zeroRng,
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 418, rng, now: () => 0, promptAnswer };
}

/** A ready-to-garden master: at 神社:庭 (PLACE_GARDEN), owns the kit, has 気力. */
function atGarden() {
  const state = buildEmptyGameState();
  state.master.location = "神社:庭";
  state.master.state.BASE[BASE_ID.気力] = 500;
  state.items = { [FARM_ITEM.園芸用品一式]: 1 };
  return state;
}

describe("farm (COMF418) — registration + execCheck", () => {
  it("hides both facilities outside the selected base", async () => {
    const { chickenCoop499HandlerEntry } = await import("../../../../runtime/command/handlers/chicken-coop-499.js");
    const s = atGarden();
    for (const entry of [farm418HandlerEntry, chickenCoop499HandlerEntry]) {
      s.homeLocation = "神社:居間";
      expect(entry.displayCheck!(ctx(s)).shown).toBe(true);
      s.homeLocation = "紅魔館:食堂";
      expect(entry.displayCheck!(ctx(s)).shown).toBe(false);
      expect(entry.prompt!(ctx(s))).toBeNull();
      expect(entry.execCheck!(ctx(s)).ok).toBe(false);
    }
  });
  it("registers 418", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(418)).toBe(true);
  });

  it("passes at a garden with kit + 気力", () => {
    expect(farm418HandlerEntry.execCheck!(ctx(atGarden())).ok).toBe(true);
  });

  it("blocks off a garden plot", () => {
    const s = atGarden();
    s.master.location = "神社:境内";
    expect(farm418HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("blocks without 園芸用品一式", () => {
    const s = atGarden();
    s.items = {};
    expect(farm418HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("blocks at 気力 <= 0", () => {
    const s = atGarden();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(farm418HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("blocks under 诶嘿嘿 == 2 (partner-led H)", () => {
    const s = atGarden();
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(farm418HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
});

describe("farm (COMF418) — prompt lineup", () => {
  it("empty plots expand one 种苗 option per owned seedling; gated by plot count", () => {
    const s = atGarden(); // 採集Lv 0 → 1 usable plot
    s.items = { [FARM_ITEM.園芸用品一式]: 1, 151: 1, 162: 2 };
    const spec = farm418HandlerEntry.prompt!(ctx(s));
    // one plot × two owned seedlings
    expect(spec.options.map((o) => o.id)).toEqual(["plant:0:151", "plant:0:162"]);
  });

  it("planted plot shows 浇水(dry)/收获/拔掉/施肥 per @SHOW_PLANT", () => {
    const s = atGarden();
    s.items = { [FARM_ITEM.園芸用品一式]: 1, [FARM_ITEM.肥料]: 1 };
    s.varWater = "普通的水";
    Object.assign(getFarm(s)[0], { type: 162, grow: 8, dry: 2, food: 0, name: "番茄" });
    const ids = farm418HandlerEntry.prompt!(ctx(s)).options.map((o) => o.id);
    expect(ids).toContain("water:0");
    expect(ids).toContain("harvest:0");
    expect(ids).toContain("uproot:0");
    expect(ids).toContain("fertilize:0");
    expect(ids).toContain("harvestall");
  });

  it("浇水 is disabled without carried water", () => {
    const s = atGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 2, dry: 2, food: 0, name: "番茄" });
    const water = farm418HandlerEntry.prompt!(ctx(s)).options.find((o) => o.id === "water:0");
    expect(water?.disabled).toBe(true);
    expect(water?.detail).toBe("还没有打水");
  });

  it("a live pre-ripe uproot carries the ASK_YN confirmation in its label", () => {
    const s = atGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 5, dry: 2, food: 0, name: "番茄" });
    const uproot = farm418HandlerEntry.prompt!(ctx(s)).options.find((o) => o.id === "uproot:0");
    expect(uproot?.label).toContain("放弃未成熟的番茄");
  });
});

describe("farm (COMF418) — settlement", () => {
  function planted() {
    const s = atGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 8, dry: 0, food: 0, name: "番茄" });
    return s;
  }

  it("harvest advances TIME by 20 and banks the crop", () => {
    const r = farm418HandlerEntry.handler(ctx(planted(), pickOneAnswer("harvest:0")));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(20);
    expect(r.state.items?.[362]).toBe(7);
    expect(r.state.farm![0].type).toBe(0);
    expect(r.events.some((e) => e.kind === "NARRATION" && /收获了7个番茄/.test(e.text))).toBe(true);
  });

  it("planting consumes the seedling and costs 10", () => {
    const s = atGarden();
    s.items = { [FARM_ITEM.園芸用品一式]: 1, 151: 1 };
    const r = farm418HandlerEntry.handler(ctx(s, pickOneAnswer("plant:0:151")));
    expect(r.state.time.tickValue).toBe(10);
    expect(r.state.farm![0]).toMatchObject({ type: 151, name: "卷心菜" });
    expect(r.state.items?.[151]).toBeUndefined();
  });

  it("a refusal (water without water) is a no-op turn with the message, no TIME", () => {
    const s = atGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 2, dry: 2, food: 0, name: "番茄" });
    // Force the option through the handler even though the prompt disables it
    // (the settlement itself must also refuse — belt and suspenders).
    const r = farm418HandlerEntry.handler(ctx(s, pickOneAnswer("water:0")));
    // "water:0" is a disabled option → requirePickOne returns null → 算了.
    expect(r.outcome).toBe("noop");
    expect(r.state.time.tickValue).toBe(0);
  });

  it("no valid pick → 算了 no-op, no turn", () => {
    const r = farm418HandlerEntry.handler(ctx(planted(), pickOneAnswer("nonsense")));
    expect(r.outcome).toBe("noop");
    expect(r.state.time.tickValue).toBe(0);
    expect(r.events[0]).toMatchObject({ text: "算了。" });
  });

  it("time-stop (FLAG:70) spends TSP*3 instead of TIME", () => {
    const s = planted();
    s.flagStore[FLAG_ID.時間停止] = 1;
    s.master.state.BASE[BASE_ID.TSP] = 1000;
    const r = farm418HandlerEntry.handler(ctx(s, pickOneAnswer("harvest:0")));
    expect(r.state.time.tickValue).toBe(0); // no time passed
    expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(1000 - 20 * 3);
  });
});

describe("farm (COMF418) — COM470's weather gate does not apply", () => {
  function winterGarden() {
    const s = atGarden();
    s.time.season = 4;
    s.time.date = 4;
    s.time.hourOfDay = 8;
    ensureWeatherState(s).gensokyoWeatherSystem[0] = 9;
    s.items = { [FARM_ITEM.園芸用品一式]: 1, [FARM_ITEM.肥料]: 1, 151: 1 };
    s.varWater = "普通的水";
    return s;
  }

  it("planting in snow still spends one seedling and ten minutes", () => {
    const s = winterGarden();
    const plant = farm418HandlerEntry.prompt!(ctx(s)).options.find((o) => o.id === "plant:0:151");
    expect(plant).toBeDefined();
    expect(plant?.disabled).toBeFalsy();
    const next = farm418HandlerEntry.handler(ctx(s, pickOneAnswer("plant:0:151"))).state;
    expect(next.farm?.[0]?.type).toBe(151);
    expect(next.items?.[151]).toBeUndefined();
    expect(next.time.tickValue - s.time.tickValue).toBe(10);
  });

  it("snow still allows watering with water", () => {
    const s = winterGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 2, dry: 2, food: 0, name: "番茄" });
    const water = farm418HandlerEntry.prompt!(ctx(s)).options.find((o) => o.id === "water:0");
    expect(water?.disabled).toBe(false);
  });

  it("snow still allows fertilizing", () => {
    const s = winterGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 2, dry: 0, food: 0, name: "番茄" });
    const fert = farm418HandlerEntry.prompt!(ctx(s)).options.find((o) => o.id === "fertilize:0");
    expect(fert).toBeDefined();
    expect(fert?.disabled).toBeFalsy();
  });

  it("in snow/storm weather, harvest and uproot remain enabled", () => {
    const s = winterGarden();
    Object.assign(getFarm(s)[0], { type: 162, grow: 8, dry: 0, food: 0, name: "番茄" });
    const opts = farm418HandlerEntry.prompt!(ctx(s)).options;
    const harvest = opts.find((o) => o.id === "harvest:0");
    const uproot = opts.find((o) => o.id === "uproot:0");
    expect(harvest?.disabled).toBeFalsy();
    expect(uproot?.disabled).toBeFalsy();
  });

  it("in fair weather, plant/water/fertilize are all enabled", () => {
    const s = atGarden();
    s.items = { [FARM_ITEM.園芸用品一式]: 1, [FARM_ITEM.肥料]: 1, 151: 1 };
    s.varWater = "普通的水";
    Object.assign(getFarm(s)[0], { type: 162, grow: 2, dry: 2, food: 0, name: "番茄" });
    const opts = farm418HandlerEntry.prompt!(ctx(s)).options;
    const plant = opts.find((o) => o.id === "plant:0:151");
    const water = opts.find((o) => o.id === "water:0");
    const fert = opts.find((o) => o.id === "fertilize:0");
    expect(plant?.disabled).toBeFalsy();
    expect(water?.disabled).toBe(false);
    expect(fert?.disabled).toBeFalsy();
  });
});
