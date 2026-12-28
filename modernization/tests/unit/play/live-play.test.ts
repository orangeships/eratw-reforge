import { beforeEach, describe, expect, it } from "vitest";
import { applyIntent, liveAvailableCommands } from "../../../runtime/intent/apply-intent.js";
import { pickOneAnswer } from "../../../runtime/command/prompt.js";
import { acceptGeneratedLivePlay, configureLifePlay, decideLivePlayOffer, discoverKitchenPreparation, discoverLivePlayOffer, discoverSharedBreak, dismissLivePlay, livePlayView, resolveLivePlayChoice } from "../../../runtime/play/live-play.js";
import { exportPlayRecipe, importPlayRecipe, togglePlayRecipeFavorite } from "../../../runtime/play/recipe-library.js";
import { liveCommandCatalog, recordLivePlayCommand } from "../../../runtime/play/live-command.js";
import { createPlayGenerationContext } from "../../../runtime/play/generation.js";
import { comparePlayStrategies } from "../../../runtime/play/strategy.js";
import { compilePlayRule } from "../../../runtime/play/compiler.js";
import type { PlayRuleV1 } from "../../../runtime/play/types.js";
import { getDish } from "../../../runtime/state/dish.js";
import { setDishMenu, type DishEntry } from "../../../runtime/state/dish-menu.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { ABL_ID, BASE_ID } from "../../../runtime/state/settlement.js";
import { getYogore, setYogore } from "../../../runtime/state/yogore.js";
import { advanceClock } from "../../../runtime/world/clock.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const location = "神社:厨房";
const now = () => 0;
const canUse = (state: GameState, commandNo: number, target: number) =>
  liveAvailableCommands(state, target).some(entry => entry.commandNo === commandNo && entry.usable && !entry.hidden && !entry.deferred);

const recipe = (no: number, name: string, time: number): DishEntry => ({
  no, name, time, type: "軽食", skillLv: 0, maxLimit: 120, taste: "和食/米/咸/", comment: "",
  ingredientCategory: "汎用", ingredients: [{ id: 81, name: "平价食材", rank: 1 }], uncookable: false,
});
beforeEach(() => setDishMenu({ dishes: { 101: recipe(101, "饭团", 10), 102: recipe(102, "米饭", 40) } }));

function kitchen(): GameState {
  const state = buildSeededGameState();
  state.master.location = location;
  state.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10 };
  state.homeLocation = "神社:自室";
  state.master.state.ABL[ABL_ID.清扫技能] = 3;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.items = { 81: 2 };
  setYogore(state, location, 1000);
  configureLifePlay(state, true);
  return state;
}

function accept(state: GameState) {
  const offer = discoverKitchenPreparation(state, canUse);
  expect(offer).toBeDefined();
  expect(decideLivePlayOffer(state, offer!.binding.cause, true, canUse)).toBe(true);
  return offer!;
}

function clean(state: GameState, target = 0) {
  return applyIntent(state, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 410, target }, now);
}

function cook(state: GameState, dish = 101) {
  return applyIntent(state, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 413, target: 0,
    promptAnswer: pickOneAnswer(`cook:${dish}:81`) }, now);
}

describe("live local preparation, actual command settlement", () => {
  it("opens only from actual room, material and time conditions; refusing cannot spend or reopen the same offer", () => {
    const state = kitchen();
    const offer = discoverKitchenPreparation(state, canUse)!;
    expect(offer.title).toBe("张罗一顿饭");
    expect(state.lifePlay?.episode).toBeUndefined();
    state.items = {};
    expect(discoverKitchenPreparation(state, canUse)).toBeUndefined();
    expect(decideLivePlayOffer(state, offer.binding.cause, true, canUse)).toBe(false);
    state.items = { 81: 2 };
    expect(decideLivePlayOffer(state, offer.binding.cause, false, canUse)).toBe(true);
    expect(discoverKitchenPreparation(state, canUse)).toBeUndefined();
    expect(state.time.tickValue).toBe(600);
    expect(state.items[81]).toBe(2);
    expect(getYogore(state, location)).toBe(1000);
  });

  it("folds ordinary COM410 and COM413 once, even at the exact deadline, and restores midway without spending twice", () => {
    const state = kitchen();
    accept(state);
    const initialView = livePlayView(state, canUse)!;
    expect(initialView.choices.map(choice => choice.commandNo)).toEqual([410, 413]);
    const cleaned = clean(state);
    expect(cleaned.commandOutcome).toBe("ok");
    expect(cleaned.state.time.tickValue).toBe(620);
    expect(getYogore(cleaned.state, location)).toBeLessThan(300);
    expect(cleaned.state.lifePlay?.episode?.instance.values).toMatchObject({ tidy: true, swept: true, cooked: false });
    expect(state.lifePlay?.episode?.instance.receipts).toHaveLength(0);
    expect(resolveLivePlayChoice(cleaned.state, initialView.id, initialView.revision, "cook", canUse)).toBeUndefined();

    const serialized = JSON.parse(JSON.stringify(cleaned.state));
    serialized.lifePlay.episode.instance.values.cooked = true; // restore uses actual receipt journal
    const restored = migrateGameState(serialized, state).state;
    expect(restored.lifePlay?.episode?.instance.values.cooked).toBe(false);
    expect(restored.lifePlay?.episode?.instance.receipts).toHaveLength(1);
    expect(restored.items?.[81]).toBe(2);
    const result = cook(restored, 102);
    expect(result.commandOutcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(660);
    expect(result.state.items?.[81]).toBe(1);
    expect(getDish(result.state)?.name).toBe("米饭");
    expect(result.state.lifePlay?.episode?.instance).toMatchObject({ status: "complete", decisions: 2, values: { tidy: true, swept: true, cooked: true } });
    expect(result.state.lifePlay?.episode?.instance.receipts).toHaveLength(2);
    recordLivePlayCommand(restored, result.state, 413, 0, result.appended, "ok");
    expect(result.state.lifePlay?.episode?.instance.receipts).toHaveLength(2);
    expect(result.state.items?.[81]).toBe(1);
    const saved = migrateGameState(JSON.parse(JSON.stringify(result.state)), state).state;
    expect(saved.lifePlay?.episode?.instance.status).toBe("complete");
    expect(saved.lifePlay?.episode?.instance.receipts).toHaveLength(2);
    const view = livePlayView(saved, canUse)!;
    expect(dismissLivePlay(saved, view.id, view.revision, canUse)).toBe(true);
    expect(discoverKitchenPreparation(saved, canUse)).toBeUndefined();
  });

  it("automatically remembers a completed method, favorites and exports it, then rebinds without old progress in another save", () => {
    const state = kitchen();
    accept(state);
    const completed = cook(clean(state).state).state;
    expect(completed.lifePlay?.episode?.instance.status).toBe("complete");
    const [entry] = completed.lifePlay?.library?.entries ?? [];
    expect(entry?.completions).toBe(1);
    expect(entry?.id).toBe(completed.lifePlay?.episode?.recipeRecorded);
    expect(togglePlayRecipeFavorite(completed, entry!.id)).toBe(true);
    const serialized = JSON.stringify(completed);
    const restored = migrateGameState(JSON.parse(serialized), state).state;
    expect(restored.lifePlay?.library?.entries[0]).toMatchObject({ completions: 1, favorite: true });
    const recipe = exportPlayRecipe(restored, entry!.id)!;
    expect(JSON.stringify(recipe)).not.toContain("神社:厨房");
    expect(JSON.stringify(recipe)).not.toContain("kitchen-prep");
    const other = kitchen();
    other.time.tickValue += 1440;
    other.time.dayIndex++;
    expect(importPlayRecipe(other, JSON.parse(JSON.stringify(recipe)))).toBe(true);
    expect(other.lifePlay?.episode).toBeUndefined();
    expect(other.lifePlay?.library?.entries[0]?.completions).toBe(0);
    const offer = discoverKitchenPreparation(other, canUse)!;
    expect(offer.savedMethod?.sameMethod).toBe(true);
    const id = other.lifePlay!.library!.entries[0]!.id;
    expect(decideLivePlayOffer(other, offer.binding.cause, true, canUse, id)).toBe(true);
    expect(Object.values(other.lifePlay!.episode!.instance.values)).toEqual([false, false, false]);
    expect(livePlayView(other, canUse)?.milestones.map(item => item.done)).toEqual([false, false]);
    const finish = cook(clean(other).state).state;
    expect(finish.lifePlay?.episode?.instance.status).toBe("complete");
    expect(finish.lifePlay?.library?.entries).toHaveLength(1);
    expect(finish.lifePlay?.library?.entries[0]?.completions).toBe(1);
    expect(finish.items?.[81]).toBe(1);
  });

  it("binds a new generated choice of social actions to the current companion, rejects copies and stale proposals, and executes ordinary command receipts", () => {
    const state = kitchen();
    const companion = emptyCharaSlotState();
    companion.BASE[BASE_ID.体力] = 2000;
    companion.BASE[BASE_ID.気力] = 2000;
    state.charas[17] = { charaNum: 17, callName: "在场角色", location, state: companion };
    const offer = discoverKitchenPreparation(state, canUse)!;
    expect(offer.binding.commands).toMatchObject({ tea: { target: 17 }, talk: { target: 17 } });
    const catalog = liveCommandCatalog(offer.binding);
    const context = createPlayGenerationContext(catalog, offer.rule)!;
    const publicData = JSON.stringify([context.publicCatalog, context.publicBaseline]);
    expect(publicData).not.toContain(location);
    expect(publicData).not.toContain("helper17");
    expect(publicData).not.toContain("kitchen-prep");
    expect(context.accept(context.publicBaseline)).toBeUndefined();
    const actionWith = (family: string) => Object.keys(context.publicCatalog.actions).find(ref => context.publicCatalog.actions[ref]?.family === family)!;
    const signalWith = (family: string) => Object.keys(context.publicCatalog.signals).find(ref => context.publicCatalog.signals[ref]?.family === family)!;
    const talk = signalWith("conversation.shared");
    const tea = signalWith("tea.served");
    const cooked = signalWith("dish.ready");
    const proposal: PlayRuleV1 = {
      version: 1, cause: "opportunity", window: "window", roles: Object.keys(context.publicCatalog.roles),
      locals: { chatted: { type: "flag" }, refreshed: { type: "flag" }, fed: { type: "flag" } },
      actions: [
        { ref: actionWith("social.converse") },
        { ref: actionWith("social.serve-tea"), when: { has: "chatted" } },
        { ref: actionWith("household.prepare-dish") },
      ],
      watch: [talk, tea, cooked],
      on: [{ signal: talk, changes: [{ set: "chatted" }] }, { signal: tea, changes: [{ set: "refreshed" }] }, { signal: cooked, changes: [{ set: "fed" }] }],
      complete: { all: [{ has: "chatted" }, { any: [{ has: "refreshed" }, { has: "fed" }] }] },
      onDeadline: { partialIf: { has: "chatted" }, else: "expired" }, maxDecisions: 2,
    };
    const publicCompile = compilePlayRule(proposal, context.publicCatalog);
    expect(publicCompile).toMatchObject({ ok: true });
    expect(comparePlayStrategies(context.publicBaseline, proposal, context.publicCatalog).kind).toBe("distinct");
    const generated = context.accept(proposal);
    expect(generated).toBeDefined();
    expect(comparePlayStrategies(offer.rule, generated?.rule, catalog).kind).toBe("distinct");
    const stale = structuredClone(state);
    stale.charas[17]!.location = "神社:本堂";
    expect(acceptGeneratedLivePlay(stale, generated!, canUse)).toBe(false);
    expect(acceptGeneratedLivePlay(state, generated!, canUse)).toBe(true);
    expect(livePlayView(state, canUse)?.choices.map(choice => choice.commandNo)).toEqual([300, 413]);
    const chatted = applyIntent(state, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 17 }, now);
    expect(chatted.commandOutcome).toBe("ok");
    expect(chatted.state.lifePlay?.episode?.instance.values).toMatchObject({ chatted: true });
    expect(livePlayView(chatted.state, canUse)?.choices.map(choice => choice.commandNo)).toEqual([301, 413]);
    const restored = migrateGameState(JSON.parse(JSON.stringify(chatted.state)), state).state;
    expect(restored.lifePlay?.episode?.instance.values).toMatchObject({ chatted: true });
    const finished = applyIntent(restored, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 301, target: 17 }, now);
    expect(finished.commandOutcome).toBe("ok");
    expect(finished.state.time.tickValue).toBe(640);
    expect(finished.state.lifePlay?.episode?.instance.status).toBe("complete");
    expect(finished.state.lifePlay?.episode?.instance.receipts.map(receipt => receipt.actionRef)).toEqual(["talk", "tea"]);
    expect(finished.state.lifePlay?.library?.entries[0]?.completions).toBe(1);
    const other = kitchen();
    other.time = { tickValue: 2040, dayIndex: 1, hourOfDay: 10 };
    other.charas[18] = { charaNum: 18, callName: "另一位角色", location, state: structuredClone(companion) };
    expect(importPlayRecipe(other, exportPlayRecipe(finished.state, finished.state.lifePlay!.episode!.recipeRecorded!))).toBe(true);
    const rebound = discoverKitchenPreparation(other, canUse)!;
    expect(rebound.savedMethod?.sameMethod).toBe(false);
    expect(decideLivePlayOffer(other, rebound.binding.cause, true, canUse, rebound.savedMethod!.id)).toBe(true);
    expect(livePlayView(other, canUse)?.choices).toContainEqual(expect.objectContaining({ commandNo: 300, target: 18 }));
    const newChat = applyIntent(other, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 18 }, now);
    const newTea = applyIntent(newChat.state, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 301, target: 18 }, now);
    expect(newTea.state.lifePlay?.episode?.instance.status).toBe("complete");
    expect(newTea.state.time.tickValue).toBe(2080);
    expect(newTea.state.lifePlay?.library?.entries[0]?.completions).toBe(1);
  });

  it("discovers real capabilities outside the kitchen, consumes an existing meal and reuses the generated rule in another region", () => {
    const start = kitchen();
    const prepared = cook(start).state;
    expect(getDish(prepared)).toBeTruthy();
    const companion = emptyCharaSlotState();
    companion.BASE[BASE_ID.体力] = companion.BASE[BASE_ID.気力] = 2000;
    prepared.master.location = "神社:居間";
    prepared.charas[1] = { charaNum: 1, callName: "同席者", location: prepared.master.location, state: structuredClone(companion) };
    setYogore(prepared, prepared.master.location, 1000);
    const offer = discoverLivePlayOffer(prepared, canUse)!;
    expect(offer.binding.cause).toContain("shared-break");
    expect(offer.binding.commands).toMatchObject({ talk: { target: 1 }, tea: { target: 1 }, meal: { target: 0, minutes: 20 } });
    const privateRoom = structuredClone(prepared);
    privateRoom.master.location = privateRoom.charas[1]!.location = "神社:自室";
    expect(discoverSharedBreak(privateRoom, canUse)).toBeUndefined();
    const catalog = liveCommandCatalog(offer.binding);
    const context = createPlayGenerationContext(catalog, offer.rule)!;
    const action = (family: string) => Object.keys(context.publicCatalog.actions).find(ref => context.publicCatalog.actions[ref]?.family === family)!;
    const signal = (family: string) => Object.keys(context.publicCatalog.signals).find(ref => context.publicCatalog.signals[ref]?.family === family)!;
    const chat = signal("conversation.shared"), tea = signal("tea.served"), meal = signal("meal.eaten");
    const rule: PlayRuleV1 = {
      version: 1, cause: "opportunity", window: "window", roles: Object.keys(context.publicCatalog.roles),
      locals: { chatted: { type: "flag" }, drank: { type: "flag" }, ate: { type: "flag" } },
      actions: [{ ref: action("social.converse") }, { ref: action("household.eat-meal") }, { ref: action("social.serve-tea"), when: { has: "ate" } }],
      watch: [chat, tea, meal], on: [{ signal: chat, changes: [{ set: "chatted" }] }, { signal: tea, changes: [{ set: "drank" }] }, { signal: meal, changes: [{ set: "ate" }] }],
      complete: { all: [{ has: "ate" }, { any: [{ has: "chatted" }, { has: "drank" }] }] }, onDeadline: { partialIf: { has: "ate" }, else: "expired" }, maxDecisions: 2,
    };
    const proposal = context.accept(rule);
    expect(proposal).toBeDefined();
    const another = structuredClone(prepared);
    another.master.location = "紅魔館:食堂";
    another.charas = { 2: { charaNum: 2, callName: "另一位同席者", location: another.master.location, state: structuredClone(companion) } };
    expect(acceptGeneratedLivePlay(prepared, proposal!, canUse)).toBe(true);
    expect(livePlayView(prepared, canUse)?.choices.map(choice => choice.commandNo)).toEqual([300, 414]);
    const ate = applyIntent(prepared, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 414, target: 0 }, now);
    expect(ate.commandOutcome).toBe("ok");
    expect(getDish(ate.state)).toBeNull();
    expect(ate.state.lifePlay?.episode?.instance.values.ate).toBe(true);
    const restored = migrateGameState(JSON.parse(JSON.stringify(ate.state)), prepared).state;
    expect(restored.lifePlay?.episode?.instance.values.ate).toBe(true);
    expect(livePlayView(restored, canUse)?.choices.map(choice => choice.commandNo)).toEqual([300, 301]);
    const finished = applyIntent(restored, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 301, target: 1 }, now).state;
    expect(finished.lifePlay?.episode?.instance.status).toBe("complete");
    const portable = exportPlayRecipe(finished, finished.lifePlay!.episode!.recipeRecorded!);
    expect(importPlayRecipe(another, portable)).toBe(true);
    const rebound = discoverLivePlayOffer(another, canUse)!;
    expect(rebound.binding.location).toBe("紅魔館:食堂");
    expect(rebound.savedMethod?.sameMethod).toBe(false);
    expect(decideLivePlayOffer(another, rebound.binding.cause, true, canUse, rebound.savedMethod!.id)).toBe(true);
    expect(livePlayView(another, canUse)?.choices).toContainEqual(expect.objectContaining({ commandNo: 300, target: 2 }));
    const chatted = applyIntent(another, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 2 }, now).state;
    const newMeal = applyIntent(chatted, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 414, target: 0 }, now).state;
    expect(newMeal.lifePlay?.episode?.instance.status).toBe("complete");
    expect(getDish(newMeal)).toBeNull();
    expect(newMeal.lifePlay?.library?.entries[0]?.completions).toBe(1);
  });

  it("uses an actual current cleaning helper, withdraws the option when they depart, and preserves completed work on expiry", () => {
    const state = kitchen();
    const helper = emptyCharaSlotState();
    helper.ABL[ABL_ID.清扫技能] = 6;
    state.charas[1] = { charaNum: 1, callName: "灵梦", location, state: helper };
    const offer = accept(state);
    expect(offer.binding.commands.assist).toMatchObject({ target: 1 });
    expect(livePlayView(state, canUse)?.choices.some(choice => choice.target === 1)).toBe(true);
    state.charas[1]!.location = "神社:本堂";
    expect(livePlayView(state, canUse)?.choices.some(choice => choice.target === 1)).toBe(false);
    state.charas[1]!.location = location;
    const together = clean(state, 1);
    expect(together.commandOutcome).toBe("ok");
    expect(together.state.lifePlay?.episode?.instance.receipts[0]?.actionRef).toBe("assist");
    advanceClock(together.state, 40, now);
    expect(together.state.lifePlay?.episode?.instance.status).toBe("partial");
    expect(getYogore(together.state, location)).toBeLessThan(300);
    expect(together.state.items?.[81]).toBe(2);
  });

  it("does not use failed commands, other rooms, or cancelled prompts as evidence", () => {
    const state = kitchen();
    accept(state);
    state.items = {};
    const failed = cook(state);
    expect(failed.state.lifePlay?.episode?.instance.receipts).toHaveLength(0);
    state.master.location = "神社:本堂";
    setYogore(state, state.master.location, 1000);
    const unrelated = clean(state);
    expect(unrelated.state.lifePlay?.episode?.instance.receipts).toHaveLength(0);
    expect(unrelated.state.lifePlay?.episode?.instance.values.tidy).toBe(false);
    state.master.location = location;
    state.items = { 81: 2 };
    const noSelection = applyIntent(state, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 413, target: 0 }, now);
    expect(noSelection.state.lifePlay?.episode?.instance.receipts).toHaveLength(0);
    expect(noSelection.state.items?.[81]).toBe(2);
  });

  it("watches a real ordinary command with a newly arrived helper without treating an external receipt as a free audit edge", () => {
    const state = kitchen();
    accept(state);
    expect(state.lifePlay?.episode?.binding.commands.assist).toBeUndefined();
    const helper = emptyCharaSlotState();
    helper.ABL[ABL_ID.清扫技能] = 8;
    state.charas[2] = { charaNum: 2, callName: "留琴", location, state: helper };
    const result = clean(state, 2);
    expect(result.commandOutcome).toBe("ok");
    const instance = result.state.lifePlay?.episode?.instance;
    expect(instance?.values.tidy).toBe(true);
    expect(instance?.decisions).toBe(0);
    expect(instance?.receipts[0]).toMatchObject({ worldRef: "ordinary-clean", actorId: 0 });
    const restored = migrateGameState(JSON.parse(JSON.stringify(result.state)), state).state;
    expect(restored.lifePlay?.episode?.instance.receipts).toEqual(instance?.receipts);
    expect(restored.lifePlay?.episode?.instance.values.tidy).toBe(true);
  });
});
