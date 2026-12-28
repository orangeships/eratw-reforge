import { getCurrentRoomProps } from "../command/comable/shrine-rooms.js";
import { helperJoinsCleaning } from "../command/handlers/cleaning.js";
import type { GameState } from "../state/game-state.js";
import { getDish } from "../state/dish.js";
import { getYogore, osoujiLimit, sweepPower } from "../state/yogore.js";
import { compilePlayRule } from "./compiler.js";
import { comparePlayStrategies, sameBoundPlayMethod } from "./strategy.js";
import { playGenerationFingerprint, type GeneratedPlayRule } from "./generation.js";
import { compatiblePlayRecipe, rememberCompletedPlay } from "./recipe-library.js";
import { playGoalText, playMilestones } from "./presentation.js";
import { advancePlayTime, availablePlayActions, closePlayInstance, createPlayInstance } from "./instance.js";
import { isSharedBreakLocation, liveCommandAvailable, liveCommandCatalog, liveCommandNo, recipeTimes, type CanUsePlayCommand } from "./live-command.js";
import type { LivePlayBinding, LivePlayCommand } from "./live-types.js";
import type { PlayRuleV1, PlayStatus } from "./types.js";

const CONSIDERED_LIMIT = 64;

export interface LivePlayOffer {
  binding: LivePlayBinding;
  rule: PlayRuleV1;
  title: string;
  text: string;
  acceptLabel?: string;
  declineLabel?: string;
  reuseLabel?: string;
  savedMethod?: { id: number; goal: string; sameMethod: boolean };
  knownRule?: PlayRuleV1;
}

function withSavedMethod(state: GameState, offer: LivePlayOffer): LivePlayOffer {
  const catalog = liveCommandCatalog(offer.binding);
  const previous = compatiblePlayRecipe(state, catalog);
  if (!previous) return offer;
  const sameMethod = sameBoundPlayMethod(offer.rule, previous.rule, catalog);
  return { ...offer, savedMethod: { id: previous.entry.id, goal: playGoalText(previous.rule, catalog), sameMethod },
    ...(!sameMethod ? { knownRule: previous.rule } : {}) };
}

/** The first local, world-grounded opportunity. No NPC request or scheduled
 * appointment is invented: this is a voluntary preparation the player may
 * undertake when the kitchen, food, cleanliness and time actually allow it. */
export function discoverKitchenPreparation(state: GameState, canUse: CanUsePlayCommand): LivePlayOffer | undefined {
  if (!state.lifePlay?.enabled || state.lifePlay.episode || state.training || state.walkSession || state.sleepSession || getDish(state)) return;
  const location = state.master.location;
  if (!getCurrentRoomProps(location)?.kitchen || !canUse(state, 410, 0) || !canUse(state, 413, 0)) return;
  const day = state.time.dayIndex;
  const startTick = state.time.tickValue;
  if (Math.floor(startTick / 1440) !== day) return;
  const cause = `kitchen-prep:${day}:${location}`;
  if (state.lifePlay.considered.includes(cause)) return;
  const limit = Math.max(1, osoujiLimit(state.master));
  const dirt = getYogore(state, location);
  if (dirt < limit || dirt <= 0) return;
  const time = recipeTimes(state);
  if (!time) return;
  const shortest = time.available;
  const deadlineTick = Math.min(startTick + 60, (day + 1) * 1440 - 1);
  const sweepCount = Math.min(2, Math.floor((deadlineTick - startTick - shortest) / 20));
  if (sweepCount < 1) return;
  const helper = Object.values(state.charas)
    .filter(slot => slot.location === location && helperJoinsCleaning(state, slot.charaNum) && canUse(state, 410, slot.charaNum))
    .sort((a, b) => sweepPower(state.master, b) - sweepPower(state.master, a) || a.charaNum - b.charaNum)
    .find(slot => sweepPower(state.master, slot) > sweepPower(state.master));
  const power = sweepPower(state.master, helper);
  let remaining = dirt;
  for (let i = 0; i < sweepCount; i++) remaining = Math.trunc(remaining / power);
  if (remaining >= limit) return; // no plausible route with current resources

  const commands: Record<string, LivePlayCommand> = {
    tidy: { kind: "clean", target: 0, limit, maxUses: sweepCount },
  };
  if (helper) commands.assist = { kind: "clean", target: helper.charaNum, limit, maxUses: sweepCount };
  commands.cook = { kind: "cook", target: 0, minutes: time.available };
  const everydayActions = Object.keys(commands);
  const companion = [helper, ...Object.values(state.charas).sort((a, b) => a.charaNum - b.charaNum)]
    .find(slot => slot?.location === location && (canUse(state, 301, slot.charaNum) || canUse(state, 300, slot.charaNum)));
  if (companion) {
    if (deadlineTick - startTick >= 30 && canUse(state, 301, companion.charaNum)) {
      commands.tea = { kind: "tea", target: companion.charaNum, minutes: 30 };
    }
    if (canUse(state, 300, companion.charaNum)) commands.talk = { kind: "talk", target: companion.charaNum, minutes: 10 };
  }
  const binding: LivePlayBinding = { cause, window: `${day}:${startTick}:${deadlineTick}`, location, day, startTick, deadlineTick, commands };
  const rule: PlayRuleV1 = {
    version: 1, cause, window: binding.window, roles: helper ? [`helper${helper.charaNum}`] : [],
    locals: { tidy: { type: "flag" }, swept: { type: "flag" }, cooked: { type: "flag" } },
    actions: everydayActions.map(ref => ({ ref })), watch: ["tidy", "swept", "cooked"],
    on: [
      { signal: "tidy", changes: [{ set: "tidy" }] },
      { signal: "swept", changes: [{ set: "swept" }] },
      { signal: "cooked", changes: [{ set: "cooked" }] },
    ],
    complete: { all: [{ has: "tidy" }, { has: "cooked" }] },
    onDeadline: { partialIf: { any: [{ has: "swept" }, { has: "cooked" }] }, else: "expired" },
    maxDecisions: sweepCount + 1,
  };
  return withSavedMethod(state, { binding, rule, title: "张罗一顿饭", text: "手边的食材够做道菜了。要不要顺便把厨房也收拾一下？" });
}

/** A place-flag-backed opportunity anywhere in the world, with the available
 * capabilities picked from the present companion, dirt and prepared food. */
export function discoverSharedBreak(state: GameState, canUse: CanUsePlayCommand): LivePlayOffer | undefined {
  if (!state.lifePlay?.enabled || state.lifePlay.episode || state.training || state.walkSession || state.sleepSession) return;
  const location = state.master.location;
  if (!isSharedBreakLocation(location)) return;
  const day = state.time.dayIndex;
  const startTick = state.time.tickValue;
  const deadlineTick = Math.min(startTick + 60, (day + 1) * 1440 - 1);
  if (Math.floor(startTick / 1440) !== day || deadlineTick - startTick < 40
    || state.lifePlay.considered.some(cause => cause.startsWith(`shared-break:${day}:`))) return;
  const companion = Object.values(state.charas).filter(slot => slot.location === location)
    .sort((a, b) => a.charaNum - b.charaNum).find(slot => canUse(state, 300, slot.charaNum) && canUse(state, 301, slot.charaNum));
  if (!companion) return;
  const commands: Record<string, LivePlayCommand> = {
    talk: { kind: "talk", target: companion.charaNum, minutes: 10 }, tea: { kind: "tea", target: companion.charaNum, minutes: 30 },
  };
  const limit = Math.max(1, osoujiLimit(state.master));
  const dirt = getYogore(state, location);
  if (dirt >= limit && canUse(state, 410, 0)) commands.tidy = { kind: "clean", target: 0, limit, maxUses: 2 };
  const dish = getDish(state);
  if (dish && canUse(state, 414, 0)) commands.meal = { kind: "meal", target: 0, minutes: dish.type === "主食" ? 40 : 20 };
  const cause = `shared-break:${day}:${location}`;
  const binding: LivePlayBinding = { cause, window: `${day}:${startTick}:${deadlineTick}`, day, location, startTick, deadlineTick, commands };
  const rule: PlayRuleV1 = {
    version: 1, cause, window: binding.window, roles: [`helper${companion.charaNum}`],
    locals: { chatted: { type: "flag" }, tea: { type: "flag" } }, actions: [{ ref: "talk" }, { ref: "tea" }], watch: ["talked", "tea"],
    on: [{ signal: "talked", changes: [{ set: "chatted" }] }, { signal: "tea", changes: [{ set: "tea" }] }],
    complete: { all: [{ has: "chatted" }, { has: "tea" }] }, onDeadline: { partialIf: { any: [{ has: "chatted" }, { has: "tea" }] }, else: "expired" }, maxDecisions: 2,
  };
  return withSavedMethod(state, { binding, rule, title: "趁空闲坐一会儿", text: `${companion.callName ?? "有人"}也在这儿。一起喝杯茶，聊两句？`,
    acceptLabel: "好，坐会儿吧", declineLabel: "还有别的事", reuseLabel: "按记下的办法来" });
}

export function discoverLivePlayOffer(state: GameState, canUse: CanUsePlayCommand): LivePlayOffer | undefined {
  return discoverKitchenPreparation(state, canUse) ?? discoverSharedBreak(state, canUse);
}

export function configureLifePlay(state: GameState, enabled: boolean): void {
  state.lifePlay ??= { enabled: false, considered: [] };
  state.lifePlay.enabled = enabled;
  if (!enabled && state.lifePlay.episode) {
    rememberCompletedPlay(state);
    state.lifePlay.episode.instance = closePlayInstance(state.lifePlay.episode.instance, "abandoned");
    delete state.lifePlay.episode;
  }
}

export function decideLivePlayOffer(state: GameState, cause: string, accept: boolean, canUse: CanUsePlayCommand, recipeId?: number): boolean {
  const offer = discoverLivePlayOffer(state, canUse);
  if (!offer || offer.binding.cause !== cause || !state.lifePlay) return false;
  if (accept) {
    const catalog = liveCommandCatalog(offer.binding);
    const chosen = recipeId !== undefined ? compatiblePlayRecipe(state, catalog, recipeId) : undefined;
    if (recipeId !== undefined && !chosen) return false;
    const compiled = compilePlayRule(chosen?.rule ?? offer.rule, catalog);
    if (!compiled.ok) return false;
    state.lifePlay.episode = { binding: offer.binding, instance: createPlayInstance(`${cause}:${offer.binding.startTick}`, compiled.rule, catalog) };
  }
  state.lifePlay.considered = [...state.lifePlay.considered, cause].slice(-CONSIDERED_LIMIT);
  return true;
}

/** A provider response is still only an offer. Both the world binding and the
 * distinct, reachable rule are checked again when the player accepts it. */
export function acceptGeneratedLivePlay(state: GameState, proposal: GeneratedPlayRule, canUse: CanUsePlayCommand): boolean {
  const offer = discoverLivePlayOffer(state, canUse);
  if (!offer || !state.lifePlay || !proposal) return false;
  const catalog = liveCommandCatalog(offer.binding);
  if (proposal.fingerprint !== playGenerationFingerprint(catalog, offer.rule)) return false;
  if (comparePlayStrategies(offer.rule, proposal.rule, catalog).kind !== "distinct") return false;
  if (offer.knownRule && comparePlayStrategies(offer.rule, offer.knownRule, catalog).kind === "distinct"
    && comparePlayStrategies(offer.knownRule, proposal.rule, catalog).kind !== "distinct") return false;
  const compiled = compilePlayRule(proposal.rule, catalog);
  if (!compiled.ok) return false;
  state.lifePlay.episode = { binding: offer.binding, instance: createPlayInstance(`${offer.binding.cause}:${offer.binding.startTick}`, compiled.rule, catalog) };
  state.lifePlay.considered = [...state.lifePlay.considered, offer.binding.cause].slice(-CONSIDERED_LIMIT);
  return true;
}

export interface LivePlayChoice {
  ref: string;
  label: string;
  detail: string;
  commandNo: number;
  target: number;
}
export interface LivePlayView {
  id: string;
  revision: number;
  title: string;
  text: string;
  status: PlayStatus;
  statusLabel: string;
  dismissLabel: string;
  location: string;
  minutesLeft: number;
  milestones: { label: string; done: boolean }[];
  choices: LivePlayChoice[];
  recipeRecorded?: number;
}

export function livePlayView(state: GameState, canUse: CanUsePlayCommand): LivePlayView | undefined {
  const episode = state.lifePlay?.enabled && state.lifePlay.episode;
  if (!episode) return;
  const instance = advancePlayTime(episode.instance, state.time.dayIndex > episode.binding.day ? episode.binding.deadlineTick : state.time.tickValue);
  const choices: LivePlayChoice[] = [];
  for (const action of availablePlayActions(instance)) {
    const command = episode.binding.commands[action.ref];
    if (!command || !liveCommandAvailable(state, episode.binding, command, canUse)) continue;
    const name = state.charas[command.target]?.callName ?? "对方";
    const label = command.kind === "cook" ? "去做饭" : command.kind === "tea" ? `和${name}喝杯茶`
      : command.kind === "talk" ? `和${name}聊聊` : command.kind === "meal" ? "把现成的饭菜吃了" : command.target > 0 ? `和${name}一起收拾` : episode.binding.cause.startsWith("kitchen-prep:") ? "自己先收拾厨房" : "自己收拾一下";
    choices.push({ ref: action.ref, commandNo: liveCommandNo(command), target: command.target, label,
      detail: command.kind === "cook" ? "自选菜品" : "" });
  }
  const milestones = playMilestones(instance);
  const social = instance.rule.actions.some(action => ["tea", "talk"].includes(episode.binding.commands[action.ref]?.kind ?? ""));
  const kitchen = episode.binding.cause.startsWith("kitchen-prep:");
  const shared = social || !kitchen;
  const title = shared ? "趁空闲坐一会儿" : "张罗一顿饭";
  // The checklist already names the remaining steps. Reserve prose for a
  // change of circumstances, especially when the player can't act here.
  const text = instance.status === "partial" ? "没来得及全做完，剩下的就先放一放吧。"
    : instance.status === "expired" ? "这会儿已经抽不开身了。"
    : instance.status !== "active" ? ""
    : state.master.location !== episode.binding.location ? `回到${episode.binding.location.split(":").at(-1)}，还能接着做。`
    : !choices.length ? "眼下还做不了，稍后再看看吧。"
    : "";
  return {
    id: instance.id, revision: instance.revision, status: instance.status, location: episode.binding.location,
    statusLabel: instance.status === "active" ? shared ? "正在安排" : "正在准备" : instance.status === "complete" ? shared ? "事情办妥了" : "准备好了" : shared ? "安排结束" : "准备结束",
    dismissLabel: instance.status === "active" ? shared ? "去忙别的事" : "不再准备了" : "收起这条备忘",
    title, text, minutesLeft: Math.max(0, episode.binding.deadlineTick - instance.tick),
    milestones, choices, recipeRecorded: episode.recipeRecorded,
  };
}

/** Stale buttons cannot issue an event-owned command. The ordinary command
 * workflow still verifies its own prompt, resources and current target. */
export function resolveLivePlayChoice(state: GameState, id: string, revision: number, ref: string, canUse: CanUsePlayCommand): LivePlayChoice | undefined {
  const view = livePlayView(state, canUse);
  return view?.id === id && view.revision === revision ? view.choices.find(choice => choice.ref === ref) : undefined;
}

export function dismissLivePlay(state: GameState, id: string, revision: number, canUse: CanUsePlayCommand): boolean {
  const view = livePlayView(state, canUse);
  if (!view || view.id !== id || view.revision !== revision || !state.lifePlay?.episode) return false;
  rememberCompletedPlay(state);
  state.lifePlay.episode.instance = closePlayInstance(state.lifePlay.episode.instance, "abandoned");
  delete state.lifePlay.episode;
  return true;
}
