import type { ObservationEvent } from "../../schemas/types.js";
import { helperJoinsCleaning } from "../command/handlers/cleaning.js";
import { teaTrackerValue } from "../command/handlers/tea.js";
import type { GameState } from "../state/game-state.js";
import { getDish } from "../state/dish.js";
import { allDishes, isSpDishLearned, masterCookingSkill, ownedIngredientsFor } from "../state/dish-menu.js";
import { getYogore, osoujiLimit } from "../state/yogore.js";
import { EXP_ID, TCVAR_ID } from "../state/settlement.js";
import { placeFlagsOf } from "../world/location-predicates.js";
import { hasPlace, PLACE_BATH, PLACE_MEAL, PLACE_PASSAGE, PLACE_PRIVATE, PLACE_REST, PLACE_TOILET } from "../world/place-flags.js";
import { advancePlayTime, applyPlayReceipt, availablePlayActions, beginPlayAction } from "./instance.js";
import type { LivePlayBinding, LivePlayCommand } from "./live-types.js";
import type { PlayActionBinding, PlayCatalog, PlaySignal, PlayWorldBinding } from "./types.js";
import { rememberCompletedPlay } from "./recipe-library.js";

export type CanUsePlayCommand = (state: GameState, commandNo: number, target: number) => boolean;

export function isSharedBreakLocation(location: string): boolean {
  const flags = placeFlagsOf(location);
  return (hasPlace(flags, PLACE_MEAL) || hasPlace(flags, PLACE_REST))
    && ![PLACE_PRIVATE, PLACE_PASSAGE, PLACE_BATH, PLACE_TOILET].some(flag => hasPlace(flags, flag));
}

export function liveCommandNo(command: LivePlayCommand): number {
  return { clean: 410, cook: 413, tea: 301, talk: 300, meal: 414 }[command.kind];
}

function capabilityDescription(command: LivePlayCommand): Pick<PlayActionBinding, "label" | "family" | "outcomes"> {
  switch (command.kind) {
    case "clean": return {
      label: command.target > 0 ? "一起收拾" : "自己收拾",
      family: command.target > 0 ? "household.clean.assisted" : "household.clean.self",
      outcomes: [[{ ref: "tidy" }, { ref: "swept" }], [{ ref: "swept" }], []],
    };
    case "cook": return { label: "准备料理", family: "household.prepare-dish", outcomes: [[{ ref: "cooked" }], []] };
    case "tea": return { label: "同席喝茶", family: "social.serve-tea", outcomes: [[{ ref: "tea" }], []] };
    case "talk": return { label: "聊上一会儿", family: "social.converse", outcomes: [[{ ref: "talked" }], []] };
    case "meal": return { label: "享用现成的饭菜", family: "household.eat-meal", outcomes: [[{ ref: "meal" }], []] };
  }
}

export function liveWorldRef(command: LivePlayCommand): string | undefined {
  if (command.kind === "clean" && command.target !== 0) return;
  return `ordinary-${command.kind}`;
}

export function recipeTimes(state: GameState): { minimum: number; available: number } | undefined {
  const dishes = allDishes().filter(dish => !dish.uncookable && !!dish.name && Number.isInteger(dish.time) && dish.time > 0
    && dish.skillLv <= masterCookingSkill(state) && (dish.spChara === undefined || isSpDishLearned(state, dish.spChara)));
  const cookable = dishes.filter(dish => ownedIngredientsFor(state, dish).length > 0);
  if (cookable.length === 0) return;
  return { minimum: Math.min(...dishes.map(dish => dish.time)), available: Math.min(...cookable.map(dish => dish.time)) };
}

/** Build the inert catalog from the actual runtime binding. A dish occupies
 * the existing one-dish preparation slot; real ingredients remain owned
 * and spent by COM413, never by this local accounting. */
export function liveCommandCatalog(binding: LivePlayBinding): PlayCatalog {
  const roles: Record<string, number> = {};
  const actions: Record<string, PlayActionBinding> = {};
  const kinds = new Set(Object.values(binding.commands).map(command => command.kind));
  for (const [ref, command] of Object.entries(binding.commands)) {
    if (command.target > 0) roles[`helper${command.target}`] = command.target;
    actions[ref] = {
      ...capabilityDescription(command),
      actorId: 0,
      ...(command.target > 0 ? { participantRoles: [`helper${command.target}`] } : {}),
      minutes: command.kind === "clean" ? 20 : command.minutes,
      availableFrom: binding.startTick,
      availableUntil: binding.deadlineTick,
      maxUses: command.kind === "clean" ? command.maxUses : 1,
      costs: command.kind === "cook" ? { dishSlot: 1 } : command.kind === "meal" ? { mealSlot: 1 } : {},
    };
  }
  const world: Record<string, PlayWorldBinding> = {};
  for (const [ref, command] of Object.entries(binding.commands)) {
    const worldRef = liveWorldRef(command);
    if (!worldRef) continue;
    const action = actions[ref]!;
    world[worldRef] = {
      actorId: 0, earliestTick: binding.startTick, latestTick: binding.deadlineTick,
      family: { clean: "household.clean.observed", cook: "household.cook.observed", tea: "social.tea.observed", talk: "social.conversation.observed", meal: "household.meal.observed" }[command.kind],
      ...(action.participantRoles ? { participantRoles: action.participantRoles } : {}),
      maxUses: action.maxUses, costs: action.costs, outcomes: action.outcomes, externalOnly: true,
    };
  }
  return {
    cause: binding.cause, window: binding.window, startTick: binding.startTick, deadlineTick: binding.deadlineTick,
    roles, resources: { ...(kinds.has("cook") ? { dishSlot: 1 } : {}), ...(kinds.has("meal") ? { mealSlot: 1 } : {}) },
    resourceFamilies: { ...(kinds.has("cook") ? { dishSlot: "household.dish-slot" } : {}), ...(kinds.has("meal") ? { mealSlot: "household.prepared-meal" } : {}) }, actions, world,
    signals: {
      ...(kinds.has("clean") ? { tidy: { kind: "fact" as const, family: "room.cleaned", label: binding.cause.startsWith("kitchen-prep:") ? "厨房收拾妥当" : "房间收拾妥当" },
        swept: { kind: "fact" as const, family: "room.swept", label: "完成一次打扫" } } : {}),
      ...(kinds.has("cook") ? { cooked: { kind: "fact" as const, family: "dish.ready", label: "准备好一道料理" } } : {}),
      ...(kinds.has("tea") ? { tea: { kind: "fact" as const, family: "tea.served", label: "一起喝茶" } } : {}),
      ...(kinds.has("talk") ? { talked: { kind: "fact" as const, family: "conversation.shared", label: "聊上一会儿" } } : {}),
      ...(kinds.has("meal") ? { meal: { kind: "fact" as const, family: "meal.eaten", label: "吃一顿现成的饭" } } : {}),
    },
  };
}

export function liveCommandAvailable(state: GameState, binding: LivePlayBinding, command: LivePlayCommand, canUse: CanUsePlayCommand): boolean {
  if (state.master.location !== binding.location || state.time.dayIndex !== binding.day || state.training || state.walkSession || state.sleepSession) return false;
  if (command.kind === "clean") {
    if (getYogore(state, binding.location) < Math.max(command.limit, osoujiLimit(state.master))) return false;
    if (command.target > 0 && (state.charas[command.target]?.location !== binding.location || !helperJoinsCleaning(state, command.target))) return false;
  } else if (command.kind === "cook") {
    const time = recipeTimes(state);
    if (getDish(state) || !time || state.time.tickValue + time.available > binding.deadlineTick) return false;
  } else if (command.kind === "meal") {
    const dish = getDish(state);
    if (!dish || state.time.tickValue + (dish.type === "主食" ? 40 : 20) > binding.deadlineTick) return false;
  } else if (state.charas[command.target]?.location !== binding.location || state.time.tickValue + command.minutes > binding.deadlineTick) return false;
  return canUse(state, liveCommandNo(command), command.target);
}

/** Capture the result from ordinary command settlement, before the scheduler
 * moves a companion or changes room dirt. No transcript text is parsed. */
function signalsFromCommand(command: LivePlayCommand, before: GameState, after: GameState, events: readonly ObservationEvent[]): PlaySignal[] {
  if (command.kind === "clean") {
    const oldDirt = getYogore(before, before.master.location);
    const newDirt = getYogore(after, before.master.location);
    if (newDirt >= oldDirt) return [];
    return newDirt < command.limit ? [{ ref: "tidy" }, { ref: "swept" }] : [{ ref: "swept" }];
  }
  if (command.kind === "tea") {
    const served = before.charas[command.target]?.location === before.master.location
      && !!after.charas[command.target]
      && teaTrackerValue(after, command.target) === before.time.tickValue
      && teaTrackerValue(before, command.target) !== teaTrackerValue(after, command.target);
    return served && after.time.tickValue - before.time.tickValue >= command.minutes ? [{ ref: "tea" }] : [];
  }
  if (command.kind === "talk") {
    const previous = before.charas[command.target];
    const current = after.charas[command.target];
    const exchanged = previous?.location === before.master.location && current
      && (current.state.TCVAR[TCVAR_ID.会話累計] ?? 0) > (previous.state.TCVAR[TCVAR_ID.会話累計] ?? 0)
      && (after.master.state.EXP[EXP_ID.会話経験] ?? 0) > (before.master.state.EXP[EXP_ID.会話経験] ?? 0);
    return exchanged && after.time.tickValue - before.time.tickValue >= command.minutes ? [{ ref: "talked" }] : [];
  }
  if (command.kind === "meal") {
    const dish = getDish(before);
    return dish && !getDish(after) && after.time.tickValue - before.time.tickValue >= (dish.type === "主食" ? 40 : 20) ? [{ ref: "meal" }] : [];
  }
  const results = events.flatMap(event => event.kind === "NARRATION" && event.commandResult?.commandNo === 413 ? [event.commandResult] : []);
  if (results.length !== 1 || results[0]!.practice || !getDish(after) || getDish(before)) return [];
  return [{ ref: "cooked" }];
}

/** A successful, elapsed player command is the commit boundary. Preview,
 * interrupted prompts, blocked actions, and unrelated rooms cannot produce
 * progress. The physical command has already settled its time and costs. */
export function recordLivePlayCommand(
  before: GameState, after: GameState, commandNo: number, target: number,
  events: readonly ObservationEvent[], outcome: string,
): void {
  const original = before.lifePlay?.episode;
  const current = after.lifePlay?.episode;
  if (!before.lifePlay?.enabled || !original || !current || original.instance.id !== current.instance.id || original.instance.status !== "active") return;
  const tick = after.time.tickValue;
  const start = before.time.tickValue;
  if (outcome !== "ok" || tick <= start || tick > original.binding.deadlineTick || before.time.dayIndex !== original.binding.day
    || before.master.location !== original.binding.location || after.master.location !== original.binding.location || before.training) return;
  const instance = advancePlayTime(original.instance, start);
  const selected = availablePlayActions(instance).find(action => {
    const command = original.binding.commands[action.ref];
    if (!command || liveCommandNo(command) !== commandNo || tick - start < instance.catalog.actions[action.ref]!.minutes) return false;
    if (command.kind === "cook" || command.kind === "meal") return true; // actual preparation or consumption by the player
    if (command.kind !== "clean") return command.target === target;
    const actualHelper = target > 0 && before.charas[target]?.location === original.binding.location && helperJoinsCleaning(before, target) ? target : 0;
    return command.target === actualHelper;
  });
  if (!selected) {
    const command = Object.values(original.binding.commands).find(candidate => liveCommandNo(candidate) === commandNo
      && (candidate.kind === "clean" || candidate.kind === "cook" || candidate.kind === "meal" ? candidate.target === 0 : candidate.target === target));
    const worldRef = command && liveWorldRef(command);
    if (!command || !worldRef) return;
    const signals = signalsFromCommand(command, before, after, events).filter(signal => instance.rule.watch.includes(signal.ref));
    if (!signals.length) return;
    const requestId = `${instance.id}:world:${start}:${tick}:${commandNo}:${before.eventLog.length}`;
    if (current.instance.receipts.some(receipt => receipt.id === requestId)) return;
    const result = applyPlayReceipt(instance, {
      id: requestId, cause: original.binding.cause, window: original.binding.window,
      actorId: 0, worldRef, startedAt: start, tick, signals,
    });
    if (result.accepted) {
      current.instance = advancePlayTime(result.instance, tick);
      rememberCompletedPlay(after);
    }
    return;
  }
  const command = original.binding.commands[selected.ref]!;
  const requestId = `${instance.id}:command:${instance.decisions + 1}`;
  // Repeated delivery after settlement cannot consume the same world action.
  if (current.instance.receipts.some(receipt => receipt.id === requestId)) return;
  const started = beginPlayAction(instance, selected.ref, requestId, instance.revision);
  if (!started.accepted || started.duplicate) return;
  const result = applyPlayReceipt(started.instance, {
    id: requestId, cause: original.binding.cause, window: original.binding.window,
    actorId: 0, actionRef: selected.ref, startedAt: start, tick,
    signals: signalsFromCommand(command, before, after, events),
  });
  if (result.accepted) {
    current.instance = advancePlayTime(result.instance, tick);
    rememberCompletedPlay(after);
  }
}
