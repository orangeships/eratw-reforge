import type { PlayCatalog, PlayCondition, PlayLocal, PlayRuleV1, PlaySignal, PlaySignalBinding } from "./types.js";

const own = (record: object, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;
const identifier = (value: string): boolean => /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(value) && !["constructor", "prototype"].includes(value);
const ref = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 128 && !/[\u0000-\u001f]/.test(value);
export const playCapabilityFamily = (value: unknown): value is string => typeof value === "string" && /^[a-z][a-z0-9.-]{0,63}$/.test(value);

function fields(value: unknown, required: readonly string[], optional: readonly string[] = []): value is Record<string, unknown> {
  return object(value) && required.every(key => own(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function references(value: unknown, max: number, known: object): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every(item => ref(item) && own(known, item)) && new Set(value).size === value.length;
}

function condition(value: unknown, locals: Record<string, PlayLocal>, duration: number, depth = 1): value is PlayCondition {
  if (depth > 4 || !object(value) || Object.keys(value).length !== 1) return false;
  const local = (name: unknown): name is string => typeof name === "string" && own(locals, name);
  if (own(value, "all") || own(value, "any")) {
    const children = value.all ?? value.any;
    return Array.isArray(children) && children.length > 0 && children.length <= 6 && children.every(child => condition(child, locals, duration, depth + 1));
  }
  if (own(value, "has")) return local(value.has);
  if (own(value, "atLeast")) {
    const pair = value.atLeast;
    return Array.isArray(pair) && pair.length === 2 && local(pair[0]) && integer(pair[1], 1, locals[pair[0]]!.type === "flag" ? 1 : (locals[pair[0]] as Exclude<PlayLocal, { type: "flag" }>).cap);
  }
  if (own(value, "compare")) {
    const tuple = value.compare;
    return Array.isArray(tuple) && tuple.length === 3 && local(tuple[0]) && local(tuple[2]) && tuple[0] !== tuple[2]
      && ["lt", "lte", "eq", "gte", "gt"].includes(tuple[1]);
  }
  if (own(value, "before")) return integer(value.before, 1, duration);
  if (own(value, "after")) return integer(value.after, 1, duration);
  return false;
}

export function validPlaySignal(signal: unknown, binding: PlaySignalBinding): signal is PlaySignal {
  if (!fields(signal, ["ref"], ["root", "points"]) || !ref(signal.ref)) return false;
  if (binding.kind === "root") return ref(signal.root) && signal.points === undefined;
  if (binding.kind === "points") return integer(signal.points, 0, binding.max) && signal.root === undefined;
  return signal.root === undefined && signal.points === undefined;
}

/** Catalog bounds also keep a bad adapter or a corrupted saved binding from
 * making the local audit unbounded. Catalog entries originate in runtime code. */
export function validatePlayCatalog(catalog: PlayCatalog): string[] {
  const errors: string[] = [];
  if (!ref(catalog.cause) || !ref(catalog.window) || !integer(catalog.startTick, 0, Number.MAX_SAFE_INTEGER)
    || !integer(catalog.deadlineTick, catalog.startTick + 1, catalog.startTick + 1440)) errors.push("invalid-window");
  const actors = Object.values(catalog.roles);
  if (actors.length > 3 || actors.some(actor => !integer(actor, 1, Number.MAX_SAFE_INTEGER)) || new Set(actors).size !== actors.length) errors.push("invalid-cast");
  if (Object.keys(catalog.resources).length > 12 || Object.entries(catalog.resources).some(([key, amount]) => !ref(key) || !integer(amount, 0, 99))) errors.push("invalid-resources");
  if (catalog.resourceFamilies && Object.entries(catalog.resourceFamilies).some(([key, family]) => !own(catalog.resources, key) || !playCapabilityFamily(family))) errors.push("invalid-resource-family");
  if (Object.keys(catalog.signals).length > 18) errors.push("invalid-signals");
  for (const [key, signal] of Object.entries(catalog.signals)) {
    if (!ref(key) || !["fact", "root", "points"].includes(signal.kind) || (signal.kind === "points" && !integer(signal.max, 1, 6))
      || (signal.family !== undefined && !playCapabilityFamily(signal.family)) || (signal.label !== undefined && !ref(signal.label))) errors.push("invalid-signal-binding");
  }
  function bindingValid(binding: { actorId: number; family?: string; participantRoles?: string[]; maxUses: number; costs: Record<string, number>; outcomes: PlaySignal[][] }): boolean {
    return (binding.actorId === 0 || actors.includes(binding.actorId)) && integer(binding.maxUses, 1, 5)
      && (binding.family === undefined || playCapabilityFamily(binding.family))
      && (binding.participantRoles === undefined || references(binding.participantRoles, 3, catalog.roles))
      && Object.entries(binding.costs).every(([resource, cost]) => own(catalog.resources, resource) && integer(cost, 1, catalog.resources[resource]!))
      && Array.isArray(binding.outcomes) && binding.outcomes.length > 0 && binding.outcomes.length <= 4
      && binding.outcomes.every(outcome => Array.isArray(outcome) && outcome.length <= 12 && new Set(outcome.map(signal => signal.ref)).size === outcome.length
        && outcome.every(signal => own(catalog.signals, signal.ref) && validPlaySignal(signal, catalog.signals[signal.ref]!)));
  }
  if (Object.keys(catalog.actions).length > 12 || Object.keys(catalog.world).length > 12) errors.push("invalid-capability-count");
  for (const [key, binding] of Object.entries(catalog.actions)) {
    if (!ref(key) || !ref(binding.label) || !integer(binding.minutes, 1, 180)
      || !integer(binding.availableFrom, catalog.startTick, catalog.deadlineTick)
      || !integer(binding.availableUntil, binding.availableFrom + binding.minutes, catalog.deadlineTick) || !bindingValid(binding)) errors.push("invalid-action-binding");
  }
  for (const [key, binding] of Object.entries(catalog.world)) {
    const prerequisite = binding.afterAction;
    if (!ref(key) || !integer(binding.earliestTick, catalog.startTick, catalog.deadlineTick)
      || !integer(binding.latestTick, binding.earliestTick, catalog.deadlineTick) || !bindingValid(binding)
      || (binding.externalOnly !== undefined && typeof binding.externalOnly !== "boolean")
      || (prerequisite && (!own(catalog.actions, prerequisite.ref) || !catalog.actions[prerequisite.ref]!.outcomes.some(outcome => outcome.some(signal => signal.ref === prerequisite.signal))))) errors.push("invalid-world-binding");
  }
  return errors;
}

/** Reject the whole proposal on unknown fields, unbound references, or an
 * invalid type pairing. Its input is inert JSON, never a runtime capability. */
export function validatePlayRule(value: unknown, catalog: PlayCatalog): { rule?: PlayRuleV1; errors: string[] } {
  const errors: string[] = [];
  if (!fields(value, ["version", "cause", "window", "roles", "locals", "actions", "watch", "on", "complete", "onDeadline", "maxDecisions"])) {
    return { errors: ["invalid-fields"] };
  }
  const duration = catalog.deadlineTick - catalog.startTick;
  if (value.version !== 1 || value.cause !== catalog.cause || value.window !== catalog.window || !integer(duration, 1, 1440)) errors.push("invalid-binding");
  if (!references(value.roles, 3, catalog.roles)) errors.push("invalid-roles");
  const selectedActors = new Set(Array.isArray(value.roles) ? value.roles.map(role => catalog.roles[String(role)]) : []);
  if (!integer(value.maxDecisions, 1, 5)) errors.push("invalid-budget");
  const locals: Record<string, PlayLocal> = {};
  if (!object(value.locals) || Object.keys(value.locals).length === 0 || Object.keys(value.locals).length > 6) return { errors: [...errors, "invalid-locals"] };
  for (const [key, local] of Object.entries(value.locals)) {
    if (!identifier(key) || !object(local)) { errors.push("invalid-local"); continue; }
    if (local.type === "flag" && fields(local, ["type"])) locals[key] = { type: "flag" };
    else if (["counter", "roots", "round"].includes(String(local.type)) && fields(local, ["type", "cap"])
      && integer(local.cap, 1, local.type === "roots" ? 4 : local.type === "round" ? 3 : 6)) {
      locals[key] = { type: local.type as "counter" | "roots" | "round", cap: local.cap };
    } else errors.push("invalid-local");
  }
  const actions = new Set<string>();
  if (!Array.isArray(value.actions) || value.actions.length < 2 || value.actions.length > 6) errors.push("invalid-actions");
  else for (const action of value.actions) {
    if (!fields(action, ["ref"], ["when"]) || !ref(action.ref) || !own(catalog.actions, action.ref) || actions.has(action.ref)
      || (catalog.actions[action.ref]!.actorId !== 0 && !selectedActors.has(catalog.actions[action.ref]!.actorId))
      || (catalog.actions[action.ref]!.participantRoles ?? []).some(role => !selectedActors.has(catalog.roles[role]))
      || (action.when !== undefined && !condition(action.when, locals, duration))) errors.push("invalid-action");
    else actions.add(action.ref);
  }
  if (!references(value.watch, 12, catalog.signals)) errors.push("invalid-watch");
  const watched = new Set(Array.isArray(value.watch) ? value.watch : []);
  const availableSignals = new Set([...actions].flatMap(action => catalog.actions[action]!.outcomes.flatMap(outcome => outcome.map(signal => signal.ref))));
  const changesBySignal = new Set<string>();
  if (!Array.isArray(value.on) || value.on.length === 0 || value.on.length > 18) errors.push("invalid-transitions");
  else for (const transition of value.on) {
    if (!fields(transition, ["signal", "changes"], ["when"]) || !ref(transition.signal) || !own(catalog.signals, transition.signal)
      || (!watched.has(transition.signal) && !availableSignals.has(transition.signal)) || changesBySignal.has(transition.signal)
      || (transition.when !== undefined && !condition(transition.when, locals, duration))
      || !Array.isArray(transition.changes) || transition.changes.length === 0 || transition.changes.length > 6) {
      errors.push("invalid-transition"); continue;
    }
    changesBySignal.add(transition.signal);
    const binding = catalog.signals[transition.signal]!;
    const changed = new Set<string>();
    for (const change of transition.changes) {
      if (!object(change) || Object.keys(change).length !== 1) { errors.push("invalid-change"); continue; }
      const [operation, target] = Object.entries(change)[0]!;
      if (typeof target !== "string" || !own(locals, target) || changed.has(target)) { errors.push("invalid-change-target"); continue; }
      changed.add(target);
      const type = locals[target]!.type;
      if ((operation === "set" && type === "flag") || (operation === "add" && type === "counter" && binding.kind === "points")
        || (operation === "insertRoot" && type === "roots" && binding.kind === "root") || (operation === "advanceRound" && type === "round" && binding.kind === "fact")) continue;
      errors.push("invalid-change-type");
    }
  }
  if (!condition(value.complete, locals, duration)) errors.push("invalid-completion");
  if (!fields(value.onDeadline, ["else"], ["partialIf"]) || value.onDeadline.else !== "expired"
    || (value.onDeadline.partialIf !== undefined && !condition(value.onDeadline.partialIf, locals, duration))) errors.push("invalid-deadline");
  return errors.length ? { errors } : { rule: structuredClone(value) as unknown as PlayRuleV1, errors: [] };
}
