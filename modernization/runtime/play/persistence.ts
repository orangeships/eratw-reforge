import type { GameState } from "../state/game-state.js";
import { getCurrentRoomProps } from "../command/comable/shrine-rooms.js";
import { compilePlayRule } from "./compiler.js";
import { advancePlayTime, applyPlayReceipt, beginPlayAction, closePlayInstance, createPlayInstance } from "./instance.js";
import { isSharedBreakLocation, liveCommandCatalog, liveCommandNo, liveWorldRef } from "./live-command.js";
import type { LifePlayState, LivePlayBinding, LivePlayCommand, LivePlayEpisode } from "./live-types.js";
import type { PlayReceipt } from "./types.js";
import { normalizePlayRecipeLibrary, rememberCompletedPlay } from "./recipe-library.js";

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;
const text = (value: unknown, max = 128): value is string => typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value);

function normalizeBinding(raw: unknown, state: GameState): LivePlayBinding | undefined {
  if (!object(raw) || !text(raw.location) || !integer(raw.day, 0, state.time.dayIndex)
    || !integer(raw.startTick, raw.day * 1440, (raw.day + 1) * 1440 - 1)
    || !integer(raw.deadlineTick, raw.startTick + 1, Math.min(raw.startTick + 60, (raw.day + 1) * 1440 - 1))
    || !text(raw.cause)
    || raw.window !== `${raw.day}:${raw.startTick}:${raw.deadlineTick}` || !object(raw.commands)) return;
  const kitchen = raw.cause === `kitchen-prep:${raw.day}:${raw.location}` && !!getCurrentRoomProps(raw.location)?.kitchen;
  const sharedBreak = raw.cause === `shared-break:${raw.day}:${raw.location}` && isSharedBreakLocation(raw.location);
  if (!kitchen && !sharedBreak) return;
  const entries = Object.entries(raw.commands);
  if (entries.length < 2 || entries.length > 5) return;
  const commands: Record<string, LivePlayCommand> = {};
  const targets = new Set<number>();
  let cooks = 0;
  let meals = 0;
  const socialKinds = new Set<string>();
  const socialTargets = new Set<number>();
  for (const [ref, command] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(ref) || ["constructor", "prototype"].includes(ref) || !object(command)) return;
    if (command.kind === "clean" && integer(command.target, 0, Number.MAX_SAFE_INTEGER)
      && (command.target === 0 || !!state.charas[command.target]) && !targets.has(command.target)
      && integer(command.limit, 1, 1000000) && integer(command.maxUses, 1, 2)) {
      targets.add(command.target);
      commands[ref] = { kind: "clean", target: command.target, limit: command.limit, maxUses: command.maxUses };
    } else if (command.kind === "cook" && command.target === 0 && integer(command.minutes, 1, raw.deadlineTick - raw.startTick) && cooks === 0) {
      cooks++;
      commands[ref] = { kind: "cook", target: 0, minutes: command.minutes };
    } else if ((command.kind === "tea" || command.kind === "talk") && !socialKinds.has(command.kind)
      && integer(command.target, 1, Number.MAX_SAFE_INTEGER) && !!state.charas[command.target]
      && integer(command.minutes, 1, raw.deadlineTick - raw.startTick) && command.minutes === (command.kind === "tea" ? 30 : 10)) {
      socialKinds.add(command.kind);
      socialTargets.add(command.target);
      commands[ref] = command.kind === "tea" ? { kind: "tea", target: command.target, minutes: 30 } : { kind: "talk", target: command.target, minutes: 10 };
    } else if (command.kind === "meal" && command.target === 0 && meals === 0 && sharedBreak
      && integer(command.minutes, 20, Math.min(40, raw.deadlineTick - raw.startTick)) && (command.minutes === 20 || command.minutes === 40)) {
      meals++;
      commands[ref] = { kind: "meal", target: 0, minutes: command.minutes };
    } else return;
  }
  if (kitchen && (cooks !== 1 || !targets.has(0) || meals)) return;
  if (sharedBreak && (cooks !== 0 || socialKinds.size !== 2 || socialTargets.size !== 1 || [...targets].some(target => target !== 0))) return;
  return { cause: raw.cause, window: raw.window, location: raw.location, day: raw.day, startTick: raw.startTick, deadlineTick: raw.deadlineTick, commands };
}

/** Restore by folding the committed local journal, not by re-running any
 * physical command or trusting saved counters/progress/remaining resources. */
function normalizeEpisode(raw: unknown, state: GameState): LivePlayEpisode | undefined {
  if (!object(raw) || !object(raw.instance)) return;
  const binding = normalizeBinding(raw.binding, state);
  if (!binding) return;
  const saved = raw.instance;
  const id = `${binding.cause}:${binding.startTick}`;
  if (saved.id !== id || !integer(saved.tick, binding.startTick, binding.deadlineTick)
    || !integer(saved.revision, 0, 1024) || saved.pending !== undefined
    || !Array.isArray(saved.receipts) || saved.receipts.length > 64) return;
  const catalog = liveCommandCatalog(binding);
  const compiled = compilePlayRule(saved.rule, catalog);
  if (!compiled.ok) return;
  let instance = createPlayInstance(id, compiled.rule, catalog);
  for (const value of saved.receipts) {
    if (!object(value) || !text(value.id, 192) || value.cause !== binding.cause || value.window !== binding.window
      || value.actorId !== 0 || !integer(value.startedAt, instance.tick, binding.deadlineTick)
      || !integer(value.tick, value.startedAt + 1, binding.deadlineTick) || !Array.isArray(value.signals)) return;
    instance = advancePlayTime(instance, value.startedAt);
    let source: Pick<PlayReceipt, "actionRef" | "worldRef">;
    if (text(value.actionRef) && value.worldRef === undefined && Object.hasOwn(binding.commands, value.actionRef)) {
      if (value.id !== `${id}:command:${instance.decisions + 1}`) return;
      const started = beginPlayAction(instance, value.actionRef, value.id, instance.revision);
      if (!started.accepted || started.duplicate) return;
      instance = started.instance;
      source = { actionRef: value.actionRef };
    } else if (text(value.worldRef) && value.actionRef === undefined
      && catalog.world[value.worldRef]?.externalOnly) {
      const command = Object.values(binding.commands).find(command => liveWorldRef(command) === value.worldRef);
      if (!command) return;
      const commandNo = liveCommandNo(command);
      const prefix = `${id}:world:${value.startedAt}:${value.tick}:${commandNo}:`;
      const offset = value.id.slice(prefix.length);
      if (!value.id.startsWith(prefix) || !/^\d+$/.test(offset) || !integer(Number(offset), 0, Number.MAX_SAFE_INTEGER)) return;
      source = { worldRef: value.worldRef };
    } else return;
    const receipt: PlayReceipt = {
      id: value.id, cause: binding.cause, window: binding.window, startedAt: value.startedAt,
      ...source, actorId: 0, tick: value.tick, signals: value.signals,
    };
    const applied = applyPlayReceipt(instance, receipt);
    if (!applied.accepted || applied.duplicate) return;
    instance = applied.instance;
  }
  if (saved.tick < instance.tick) return;
  instance = advancePlayTime(instance, saved.tick);
  if (saved.status === "abandoned" || saved.status === "declined" || saved.status === "superseded") instance = closePlayInstance(instance, saved.status);
  if (saved.status !== instance.status) return;
  instance.revision = Math.max(instance.revision, saved.revision);
  // Older saves or a long non-command world action may have crossed a deadline.
  instance = advancePlayTime(instance, state.time.dayIndex > binding.day ? binding.deadlineTick : state.time.tickValue);
  const recipeRecorded = instance.status === "complete" && integer(raw.recipeRecorded, 1, Number.MAX_SAFE_INTEGER) ? raw.recipeRecorded : undefined;
  return { binding, instance, ...(recipeRecorded ? { recipeRecorded } : {}) };
}

export function normalizeLifePlay(raw: unknown, state: GameState): LifePlayState | undefined {
  if (!object(raw) || typeof raw.enabled !== "boolean" || !Array.isArray(raw.considered)) return;
  const considered = [...new Set(raw.considered.filter(value => text(value)))].slice(-64) as string[];
  const library = normalizePlayRecipeLibrary(raw.library, state.time.dayIndex);
  const result: LifePlayState = { enabled: raw.enabled, considered, ...(library ? { library } : {}) };
  if (raw.enabled && raw.episode !== undefined) {
    const episode = normalizeEpisode(raw.episode, state);
    if (episode) {
      if (!library || (episode.recipeRecorded ?? 0) >= library.nextId) delete episode.recipeRecorded;
      result.episode = episode;
      if (!considered.includes(episode.binding.cause)) result.considered = [...considered, episode.binding.cause].slice(-64);
    }
  }
  // Old completed episodes can be remembered without replaying any world action.
  if (result.episode?.instance.status === "complete" && !result.episode.recipeRecorded) {
    rememberCompletedPlay({ ...state, lifePlay: result });
  }
  return result;
}
