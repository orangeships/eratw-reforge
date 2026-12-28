import { evaluatePlayCondition, playLocalNumber } from "./conditions.js";
import type { PlayActionRule, PlayCatalog, PlayInstance, PlayLocalValue, PlayReceipt, PlayRuleV1, PlaySignal, PlayStatus } from "./types.js";
import { validPlaySignal } from "./validate.js";

const own = (record: object, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

/** This constructor is internal to the compiler and deterministic adapters.
 * A model proposal must pass compilePlayRule before it can become an instance. */
export function createPlayInstance(id: string, rule: PlayRuleV1, catalog: PlayCatalog): PlayInstance {
  const values: Record<string, PlayLocalValue> = Object.fromEntries(Object.entries(rule.locals).map(([key, local]) => [key,
    local.type === "flag" ? false : local.type === "roots" ? [] : 0]));
  return { id, rule: structuredClone(rule), catalog: structuredClone(catalog), values, status: "active", tick: catalog.startTick,
    decisions: 0, uses: {}, remainingResources: { ...catalog.resources }, receipts: [], revision: 0 };
}

export function availablePlayWorldRefs(instance: Readonly<PlayInstance>, tick: number): string[] {
  if (instance.status !== "active" || tick < instance.tick || tick > instance.catalog.deadlineTick) return [];
  const actors = new Set(instance.rule.roles.map(role => instance.catalog.roles[role]));
  return Object.entries(instance.catalog.world).filter(([ref, binding]) => tick >= binding.earliestTick && tick <= binding.latestTick
    && (binding.actorId === 0 || actors.has(binding.actorId))
    && (binding.participantRoles ?? []).every(role => actors.has(instance.catalog.roles[role]))
    && instance.receipts.filter(receipt => receipt.worldRef === ref).length < binding.maxUses
    && Object.entries(binding.costs).every(([resource, amount]) => (instance.remainingResources[resource] ?? 0) >= amount)
    && (!binding.afterAction || instance.receipts.some(receipt => receipt.actionRef === binding.afterAction!.ref
      && receipt.signals.some(signal => signal.ref === binding.afterAction!.signal)))
    && binding.outcomes.some(outcome => outcome.some(signal => instance.rule.watch.includes(signal.ref))))
    .map(([ref]) => ref);
}

/** The captured catalog bounds available actions. A live adapter must also
 * verify current room, actor, consent, resource and availability at selection. */
export function availablePlayActions(instance: Readonly<PlayInstance>): PlayActionRule[] {
  if (instance.status !== "active" || instance.pending || instance.decisions >= instance.rule.maxDecisions || instance.tick >= instance.catalog.deadlineTick) return [];
  return instance.rule.actions.filter(action => {
    const binding = instance.catalog.actions[action.ref];
    return !!binding && (instance.uses[action.ref] ?? 0) < binding.maxUses
      && instance.tick >= binding.availableFrom && instance.tick + binding.minutes <= Math.min(binding.availableUntil, instance.catalog.deadlineTick)
      && Object.entries(binding.costs).every(([resource, amount]) => (instance.remainingResources[resource] ?? 0) >= amount)
      && (!action.when || evaluatePlayCondition(action.when, instance));
  });
}

function applySignal(instance: PlayInstance, transition: PlayRuleV1["on"][number], signal: PlaySignal): void {
  for (const change of transition.changes) {
    if ("set" in change) instance.values[change.set] = true;
    else if ("add" in change) {
      const local = instance.rule.locals[change.add];
      if (local?.type === "counter") instance.values[change.add] = Math.min(local.cap, playLocalNumber(instance.values[change.add]) + (signal.points ?? 0));
    } else if ("insertRoot" in change) {
      const local = instance.rule.locals[change.insertRoot];
      const roots = instance.values[change.insertRoot];
      if (local?.type === "roots" && Array.isArray(roots) && signal.root && !roots.includes(signal.root) && roots.length < local.cap) {
        roots.push(signal.root);
        roots.sort();
      }
    } else {
      const local = instance.rule.locals[change.advanceRound];
      if (local?.type === "round") instance.values[change.advanceRound] = Math.min(local.cap, playLocalNumber(instance.values[change.advanceRound]) + 1);
    }
  }
}

function checkComplete(instance: PlayInstance): void {
  if (instance.status === "active" && !instance.pending && evaluatePlayCondition(instance.rule.complete, instance)) instance.status = "complete";
}

export type PlayReceiptResult = { accepted: true; duplicate: boolean; instance: PlayInstance }
  | { accepted: false; reason: string; instance: Readonly<PlayInstance> };

/** Start only after the action adapter has rechecked the real conditions
 * and committed to begin. A closing/reopened menu is not a second start. */
export function beginPlayAction(previous: Readonly<PlayInstance>, ref: string, requestId: string, expectedRevision: number): PlayReceiptResult {
  if ((previous.pending?.requestId === requestId && previous.pending.ref === ref) || previous.receipts.some(receipt => receipt.id === requestId && receipt.actionRef === ref)) {
    return { accepted: true, duplicate: true, instance: previous as PlayInstance };
  }
  if (!requestId || requestId.length > 192 || expectedRevision !== previous.revision || !availablePlayActions(previous).some(action => action.ref === ref)
    || previous.receipts.some(receipt => receipt.id === requestId)) return { accepted: false, reason: "stale-action", instance: previous };
  const instance = structuredClone(previous) as PlayInstance;
  const binding = instance.catalog.actions[ref]!;
  instance.pending = { ref, requestId, startedAt: previous.tick, dueAt: previous.tick + binding.minutes };
  instance.decisions++;
  instance.uses[ref] = (instance.uses[ref] ?? 0) + 1;
  for (const [resource, amount] of Object.entries(binding.costs)) instance.remainingResources[resource] = (instance.remainingResources[resource] ?? 0) - amount;
  instance.revision++;
  return { accepted: true, duplicate: false, instance };
}

/** Consume a committed runtime receipt once. This function may change only
 * the local play instance; it does not grant items, write character state,
 * advance the world clock, or re-execute a command. */
export function applyPlayReceipt(previous: Readonly<PlayInstance>, receipt: PlayReceipt): PlayReceiptResult {
  const reject = (reason: string): PlayReceiptResult => ({ accepted: false, reason, instance: previous });
  if (receipt.cause !== previous.catalog.cause || receipt.window !== previous.catalog.window || typeof receipt.id !== "string"
    || receipt.id.length === 0 || receipt.id.length > 192) return reject("wrong-binding");
  if (previous.receipts.some(entry => entry.id === receipt.id)) return { accepted: true, duplicate: true, instance: previous as PlayInstance };
  if (previous.status !== "active" || previous.receipts.length >= 64) return reject("inactive");
  if (!Number.isSafeInteger(receipt.tick) || receipt.tick < previous.tick || receipt.tick > previous.catalog.deadlineTick) return reject("outside-window");
  if (!Array.isArray(receipt.signals) || receipt.signals.length > 12 || receipt.signals.some(signal => !signal || typeof signal.ref !== "string")
    || new Set(receipt.signals.map(signal => signal.ref)).size !== receipt.signals.length) return reject("invalid-signals");
  if ((receipt.actionRef === undefined) === (receipt.worldRef === undefined)) return reject("invalid-source");
  let allowed: ReadonlySet<string>;
  let costs: Record<string, number>;
  const actual = receipt.signals.map(signal => signal.ref).sort().join("\0");
  if (receipt.actionRef !== undefined) {
    const pending = previous.pending;
    if (!pending || pending.ref !== receipt.actionRef || pending.requestId !== receipt.id
      || (receipt.startedAt !== undefined && receipt.startedAt !== pending.startedAt)) return reject("unavailable-action");
    const binding = previous.catalog.actions[receipt.actionRef]!;
    if (receipt.actorId !== binding.actorId || receipt.tick < pending.dueAt || receipt.tick > binding.availableUntil) return reject("wrong-action-context");
    allowed = new Set(binding.outcomes.flatMap(outcome => outcome.map(signal => signal.ref)));
    if (!binding.outcomes.some(outcome => outcome.map(signal => signal.ref).sort().join("\0") === actual)) return reject("unbound-outcome");
    costs = {};
  } else {
    if (!receipt.worldRef || !availablePlayWorldRefs(previous, receipt.tick).includes(receipt.worldRef)) return reject("unavailable-world-receipt");
    const binding = previous.catalog.world[receipt.worldRef]!;
    if (receipt.actorId !== binding.actorId) return reject("wrong-actor");
    if (!binding.outcomes.some(outcome => outcome.filter(signal => previous.rule.watch.includes(signal.ref)).map(signal => signal.ref).sort().join("\0") === actual)) return reject("unbound-outcome");
    allowed = new Set(previous.rule.watch);
    costs = binding.costs;
  }
  for (const signal of receipt.signals) {
    if (!allowed.has(signal.ref) || !own(previous.catalog.signals, signal.ref) || !validPlaySignal(signal, previous.catalog.signals[signal.ref]!)) return reject("unbound-signal");
  }
  const instance = structuredClone(previous) as PlayInstance;
  instance.tick = receipt.tick;
  if (receipt.actionRef !== undefined) delete instance.pending;
  for (const [resource, amount] of Object.entries(costs)) instance.remainingResources[resource] = (instance.remainingResources[resource] ?? 0) - amount;
  // Test all prerequisites before folding this receipt. One simultaneous
  // result cannot manufacture a prerequisite for itself by changing order.
  const applicable = instance.rule.on.filter(transition => !transition.when || evaluatePlayCondition(transition.when, instance));
  for (const transition of applicable) {
    const signal = receipt.signals.find(candidate => candidate.ref === transition.signal);
    if (signal) applySignal(instance, transition, signal);
  }
  instance.receipts.push(structuredClone(receipt));
  instance.revision++;
  checkComplete(instance);
  return { accepted: true, duplicate: false, instance };
}

/** Call after the ordinary world has committed all receipts through this tick.
 * A completion at precisely the deadline wins before the deadline branch. */
export function advancePlayTime(previous: Readonly<PlayInstance>, tick: number): PlayInstance {
  if (previous.status !== "active" || !Number.isSafeInteger(tick) || tick < previous.tick) return previous as PlayInstance;
  const instance = structuredClone(previous) as PlayInstance;
  instance.tick = Math.min(tick, instance.catalog.deadlineTick);
  checkComplete(instance);
  const deadline = instance.rule.onDeadline;
  if (instance.status === "active" && instance.tick === instance.catalog.deadlineTick) {
    instance.status = deadline.partialIf && evaluatePlayCondition(deadline.partialIf, instance) ? "partial" : "expired";
    delete instance.pending;
  }
  if (instance.tick !== previous.tick || instance.status !== previous.status) instance.revision++;
  return instance;
}

export function closePlayInstance(previous: Readonly<PlayInstance>, status: Extract<PlayStatus, "declined" | "superseded" | "abandoned">): PlayInstance {
  if (previous.status !== "active") return previous as PlayInstance;
  const instance = { ...structuredClone(previous), status, revision: previous.revision + 1 };
  delete instance.pending;
  return instance;
}
