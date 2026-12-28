import { describe, expect, it } from "vitest";
import { CommandCatalog, type CommandContext } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { compoundingHandlerEntry as entry } from "../../../../runtime/command/handlers/compounding.js";
import { COMPOUNDING_RECIPES, compoundingCost } from "../../../../runtime/state/compounding.js";
import { ABL_ID, BASE_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import { addItem, itemCount } from "../../../../runtime/state/items.js";
import { brewAdditions, isBrewKnown, runBrewTick } from "../../../../runtime/state/brewing.js";
import { sakeBug450HandlerEntry } from "../../../../runtime/command/handlers/sake-bug.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { liveAvailableCommands } from "../../../../runtime/intent/apply-intent.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

function seed() {
  const state = buildEmptyGameState();
  state.homeLocation = state.master.location = "神社:仓库";
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.varWater = "清水";
  addItem(state, 29, 1);
  return state;
}

function context(state = seed(), values: (string | number)[] = [], highRoll = false): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 446, now: () => 0,
    promptAnswer: { kind: "pick_sequence", values },
    rng: { next: () => 0, int: max => highRoll ? max - 1 : 0, pick: a => a[0]! } };
}

describe("COM446 compounding", () => {
  it("applies the two original immediate cosmetic recipes after recipient and ear choices", () => {
    const start = seed();
    start.master.state.TALENT[TALENT_ID.調合Lv] = 4;
    start.items = { ...start.items, 627: 2, 634: 1, 638: 1, 609: 1, 639: 1 };
    const before = structuredClone(start);
    const incomplete = entry.handler(context(start, [77, 771, 1, "recipient:0", 4]));
    expect(incomplete.outcome).toBe("blocked");
    expect(incomplete.state).toEqual(before);
    const applied = entry.handler(context(start, [77, 771, 1, "recipient:0", 4, "commit"]));
    expect(applied.outcome).toBe("ok");
    expect(applied.state.master.state.TALENT[TALENT_ID.動物耳]).toBe(4);
    expect(itemCount(applied.state, 77)).toBe(0);
    expect(itemCount(applied.state, 634)).toBe(0);
    expect(itemCount(applied.state, 627)).toBe(1);
    const removed = entry.handler(context(applied.state, [78, 781, 1, "recipient:0", "commit"]));
    expect(removed.outcome).toBe("ok");
    expect(removed.state.master.state.TALENT[TALENT_ID.動物耳]).toBe(0);
    expect(itemCount(removed.state, 78)).toBe(0);
    expect(itemCount(removed.state, 627)).toBe(0);
  });
  it("closes sugar syrup through compounding, aged rum and extractable bottles", () => {
    const state = seed();
    state.master.location = "神社:厨房";
    state.varFerment = "发酵糖浆";
    state.varWater = "普通的水";
    const extracted = sakeBug450HandlerEntry.handler({ ...context(state), commandNo: 450, promptAnswer: pickOneAnswer("swap") }).state;
    expect(itemCount(extracted, 662)).toBe(5);
    extracted.master.location = extracted.homeLocation!;
    const preAge = entry.handler(context(extracted, [663, 6631, 1, "commit"]));
    expect(preAge.outcome).toBe("ok");
    expect(itemCount(preAge.state, 662)).toBe(0);
    expect(itemCount(preAge.state, 663)).toBe(1);
    expect(isBrewKnown(preAge.state, "陈酿前的朗姆酒")).toBe(true);
    preAge.state.master.location = "神社:厨房";
    const index = brewAdditions("普通的水").findIndex(recipe => recipe.result === "陈酿前的朗姆酒");
    const inJar = sakeBug450HandlerEntry.handler({ ...context(preAge.state), commandNo: 450, promptAnswer: pickOneAnswer(`add:${index}`) }).state;
    for (let day = 0; day < 5; day++) runBrewTick(inJar);
    expect(inJar.varFerment).toBe("白朗姆酒");
    inJar.varWater = "普通的水";
    const finished = sakeBug450HandlerEntry.handler({ ...context(inJar), commandNo: 450, promptAnswer: pickOneAnswer("swap") });
    expect(itemCount(finished.state, 564)).toBeGreaterThan(0);
    expect(itemCount(finished.state, 663)).toBe(0);
  });
  it("registers the real staged command and extracts 145 non-DLC recipes", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(catalog.get(446)).toBe(entry);
    expect(COMPOUNDING_RECIPES).toHaveLength(145);
    expect(COMPOUNDING_RECIPES.filter(recipe => !recipe.volatile)).toHaveLength(136);
    expect(COMPOUNDING_RECIPES.some(recipe => recipe.outputId >= 261 && recipe.outputId <= 276)).toBe(false);
    expect(entry.stagedPrompt).toBe(true);
    expect(liveAvailableCommands(seed(), 0).find(command => command.commandNo === 446)?.usable).toBe(true);
  });

  it("requires the kit at home and blocks time stop", () => {
    const state = seed();
    expect(entry.execCheck!(context(state)).ok).toBe(true);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(entry.execCheck!(context(state)).ok).toBe(false);
    state.flagStore[FLAG_ID.時間停止] = 0;
    state.master.location = "神社:居間";
    expect(entry.execCheck!(context(state)).ok).toBe(false);
    const missing = buildEmptyGameState();
    missing.homeLocation = missing.master.location = "神社:仓库";
    expect(entry.execCheck!(context(missing)).ok).toBe(false);
  });

  it("shows actual available recipes, batch count and consumes the exact materials and water", () => {
    const state = seed();
    addItem(state, 607, 2);
    expect(entry.prompt!(context(state, [500]))!.options.find(option => option.id === 5002)?.disabled).toBe(false);
    expect(entry.prompt!(context(state, [500, 5002]))!.options).toHaveLength(2);
    expect(entry.prompt!(context(state, [500, 5002, 2]))!.question).toContain("100%");
    const result = entry.handler(context(state, [500, 5002, 2, "commit"], true));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 607)).toBe(0);
    expect(itemCount(result.state, 500)).toBe(4);
    expect(result.state.varWater).toBe("");
    expect(result.state.time.tickValue).toBe(42);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(970);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(950);
    expect(result.state.master.state.EXP[EXP_ID.調合経験]).toBe(2);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(500);
    expect(itemCount(state, 607)).toBe(2);
    expect(state.varWater).toBe("清水");
  });

  it("blocks stale or forged selections without consuming anything", () => {
    const state = seed();
    addItem(state, 607, 1);
    for (const values of [[500, 5002, 2, "commit"], [500, 5011, 1, "commit"], [500, 5002, 1, "other"], [500, 5002, 1]]) {
      const result = entry.handler(context(state, values));
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(state);
    }
    state.varWater = "";
    expect(entry.handler(context(state, [500, 5002, 1, "commit"])).outcome).toBe("blocked");
    state.flagStore[FLAG_ID.泳池] = 4;
    expect(entry.handler(context(state, [500, 5002, 1, "commit"])).outcome).toBe("ok");
  });

  it("uses rank gates and the book, consumes ingredients on failure and grants failure experience", () => {
    const state = seed();
    addItem(state, 618, 1);
    expect(entry.prompt!(context(state))!.options.find(option => option.id === 501)?.disabled).toBe(true);
    addItem(state, 109, 1);
    expect(entry.prompt!(context(state))!.options.find(option => option.id === 501)?.disabled).toBe(false);
    const result = entry.handler(context(state, [501, 5011, 1, "commit"], true));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 618)).toBe(0);
    expect(itemCount(result.state, 501)).toBe(0);
    expect(result.state.varWater).toBe("");
    expect(result.state.master.state.EXP[EXP_ID.調合経験]).toBe(3);
  });

  it("requires the designated character intimacy for special medicine and blocks immediate-effect recipes", () => {
    const state = seed();
    state.master.state.TALENT[TALENT_ID.調合Lv] = 5;
    state.master.state.ABL[ABL_ID.教養] = 10;
    const options = entry.prompt!(context(state))!.options;
    expect(options.find(option => option.id === 515)?.disabled).toBe(true);
    expect(options.find(option => option.id === 71)?.disabled).toBe(true);
  });

  it("handles LOT recipes and caps the output at 999; records the brewed drink", () => {
    const state = seed();
    addItem(state, 660, 10);
    addItem(state, 560, 998);
    const result = entry.handler(context(state, [560, 5601, 2, "commit"]));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 660)).toBe(0);
    expect(itemCount(result.state, 560)).toBe(999);
    expect(isBrewKnown(result.state, "烧酒")).toBe(true);
    expect(compoundingCost(state, 1, 2)).toEqual({ minutes: 42, stamina: 30, will: 50 });
  });
});
