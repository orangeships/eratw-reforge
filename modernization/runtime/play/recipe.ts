import { compilePlayRule, type PlayAudit } from "./compiler.js";
import type { PlayActionBinding, PlayCatalog, PlayChange, PlayCondition, PlayInstance, PlayRuleV1, PlaySignal, PlaySignalBinding, PlayWorldBinding } from "./types.js";
import { playCapabilityFamily, validatePlayRule } from "./validate.js";

interface CapabilitySlot {
  family: string;
  actor: string;
  participants: string[];
  costs: string[];
  emits: string[];
}
interface WorldSlot extends CapabilitySlot {
  externalOnly: boolean;
  afterAction?: { ref: string; signal: string };
}

/** Portable rule plus semantic requirements. Only anonymous slot references
 * occur in the rule: no saved actors, places, item IDs, evidence roots, state
 * values, transcripts, reservations, clocks, receipts or seeds. */
export interface PlayRecipeV1 {
  version: 1;
  rule: PlayRuleV1;
  actions: Record<string, CapabilitySlot>;
  world: Record<string, WorldSlot>;
  signals: Record<string, { family: string; kind: PlaySignalBinding["kind"] }>;
  resources: Record<string, string>;
}

type RefMap = Record<string, string>;
const PORTABLE = "portable";
const own = (value: object, key: string) => Object.hasOwn(value, key);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const keysEqual = (a: readonly string[], b: readonly string[]) => {
  if (a.length !== b.length) return false;
  const right = [...b].sort();
  return [...a].sort().every((key, i) => key === right[i]);
};
const distinct = (values: readonly string[]) => [...new Set(values)].sort();
const slots = (keys: readonly string[], prefix: string): RefMap => Object.fromEntries(keys.map((key, index) => [key, `${prefix}${index + 1}`]));

function remapCondition(condition: PlayCondition, locals: RefMap): PlayCondition {
  if ("all" in condition) return { all: condition.all.map(child => remapCondition(child, locals)) };
  if ("any" in condition) return { any: condition.any.map(child => remapCondition(child, locals)) };
  if ("has" in condition) return { has: locals[condition.has]! };
  if ("atLeast" in condition) return { atLeast: [locals[condition.atLeast[0]]!, condition.atLeast[1]] };
  if ("compare" in condition) return { compare: [locals[condition.compare[0]]!, condition.compare[1], locals[condition.compare[2]]!] };
  return { ...condition };
}

export function remapRule(rule: PlayRuleV1, cause: string, window: string, roles: RefMap, locals: RefMap, actions: RefMap, signals: RefMap): PlayRuleV1 {
  const when = (condition: PlayCondition | undefined) => condition ? { when: remapCondition(condition, locals) } : {};
  function change(value: PlayChange): PlayChange {
    if ("set" in value) return { set: locals[value.set]! };
    if ("add" in value) return { add: locals[value.add]! };
    if ("insertRoot" in value) return { insertRoot: locals[value.insertRoot]! };
    return { advanceRound: locals[value.advanceRound]! };
  }
  return {
    version: 1, cause, window, roles: rule.roles.map(role => roles[role]!),
    locals: Object.fromEntries(Object.entries(rule.locals).map(([key, local]) => [locals[key]!, { ...local }])),
    actions: rule.actions.map(action => ({ ref: actions[action.ref]!, ...when(action.when) })),
    watch: rule.watch.map(signal => signals[signal]!),
    on: rule.on.map(transition => ({ signal: signals[transition.signal]!, ...when(transition.when), changes: transition.changes.map(change) })),
    complete: remapCondition(rule.complete, locals),
    onDeadline: { else: "expired", ...(rule.onDeadline.partialIf ? { partialIf: remapCondition(rule.onDeadline.partialIf, locals) } : {}) },
    maxDecisions: rule.maxDecisions,
  };
}

function relevantWorld(rule: PlayRuleV1, catalog: PlayCatalog): string[] {
  const actors = new Set(rule.roles.map(role => catalog.roles[role]));
  return Object.keys(catalog.world).filter(ref => {
    const binding = catalog.world[ref]!;
    return (binding.actorId === 0 || actors.has(binding.actorId))
      && (binding.participantRoles ?? []).every(role => rule.roles.includes(role))
      && (!binding.afterAction || rule.actions.some(action => action.ref === binding.afterAction!.ref))
      && binding.outcomes.some(outcome => outcome.some(signal => rule.watch.includes(signal.ref)));
  }).sort();
}

/** Only an actually completed episode can contribute a reusable rule. Missing
 * runtime capability semantics make it nonportable, not a reason to guess. */
export function extractPlayRecipe(instance: Readonly<PlayInstance>): PlayRecipeV1 | undefined {
  if (instance.status !== "complete") return;
  const catalog = instance.catalog;
  const validated = validatePlayRule(instance.rule, catalog);
  if (!validated.rule) return;
  const rule = validated.rule;
  const worldRefs = relevantWorld(rule, catalog);
  const actionRefs = rule.actions.map(action => action.ref);
  const bindings = [...actionRefs.map(ref => catalog.actions[ref]!), ...worldRefs.map(ref => catalog.world[ref]!)];
  const signalRefs = distinct([...rule.watch, ...rule.on.map(transition => transition.signal),
    ...worldRefs.flatMap(ref => catalog.world[ref]!.afterAction ? [catalog.world[ref]!.afterAction!.signal] : [])]);
  const resourceRefs = distinct(bindings.flatMap(binding => Object.keys(binding.costs)));
  const roleMap = slots(rule.roles, "r");
  const localMap = slots(Object.keys(rule.locals), "v");
  const actionMap = slots(actionRefs, "a");
  const worldMap = slots(worldRefs, "w");
  const signalMap = slots(signalRefs, "s");
  const resourceMap = slots(resourceRefs, "m");
  const actorRole = (id: number) => id === 0 ? "player" : roleMap[rule.roles.find(role => catalog.roles[role] === id) ?? ""];
  const describeBinding = (binding: PlayActionBinding | PlayWorldBinding): CapabilitySlot | undefined => {
    const actor = actorRole(binding.actorId);
    const participants = (binding.participantRoles ?? []).map(role => roleMap[role]);
    if (!playCapabilityFamily(binding.family) || !actor || participants.some(role => !role)) return;
    return {
      family: binding.family, actor, participants: participants as string[],
      costs: Object.keys(binding.costs).map(ref => resourceMap[ref]!).sort(),
      emits: distinct(binding.outcomes.flatMap(outcome => outcome.flatMap(signal => own(signalMap, signal.ref) ? [signalMap[signal.ref]!] : []))),
    };
  };
  const actions: PlayRecipeV1["actions"] = {};
  const world: PlayRecipeV1["world"] = {};
  const signals: PlayRecipeV1["signals"] = {};
  const resources: PlayRecipeV1["resources"] = {};
  for (const ref of actionRefs) {
    const binding = describeBinding(catalog.actions[ref]!);
    if (!binding) return;
    actions[actionMap[ref]!] = binding;
  }
  for (const ref of worldRefs) {
    const source = catalog.world[ref]!;
    const binding = describeBinding(source);
    if (!binding) return;
    world[worldMap[ref]!] = { ...binding, externalOnly: source.externalOnly === true,
      ...(source.afterAction ? { afterAction: { ref: actionMap[source.afterAction.ref]!, signal: signalMap[source.afterAction.signal]! } } : {}) };
  }
  for (const ref of signalRefs) {
    const binding = catalog.signals[ref]!;
    if (!playCapabilityFamily(binding.family)) return;
    signals[signalMap[ref]!] = { family: binding.family, kind: binding.kind };
  }
  for (const ref of resourceRefs) {
    const family = catalog.resourceFamilies?.[ref];
    if (!playCapabilityFamily(family)) return;
    resources[resourceMap[ref]!] = family;
  }
  return normalizePlayRecipe({ version: 1, rule: remapRule(rule, PORTABLE, PORTABLE, roleMap, localMap, actionMap, signalMap), actions, world, signals, resources });
}

function fields(value: unknown, required: string[], optional: string[] = []): value is Record<string, unknown> {
  return object(value) && required.every(key => own(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}
function slotKeys(value: unknown, prefix: string, max: number): value is Record<string, unknown> {
  return object(value) && Object.keys(value).length <= max
    && keysEqual(Object.keys(value), Object.keys(value).map((_, i) => `${prefix}${i + 1}`));
}
function slotList(value: unknown, keys: readonly string[]): value is string[] {
  return Array.isArray(value) && value.every(key => typeof key === "string" && keys.includes(key)) && new Set(value).size === value.length;
}

/** Import validates the portable artifact only. It cannot install or run an
 * episode. The synthetic catalog below is solely a schema/type check;
 * reachability is audited again against a fresh real catalog on rebind. */
export function normalizePlayRecipe(value: unknown): PlayRecipeV1 | undefined {
  if (!fields(value, ["version", "rule", "actions", "world", "signals", "resources"]) || value.version !== 1
    || !object(value.rule) || !slotKeys(value.rule.locals, "v", 6) || !slotKeys(value.actions, "a", 6)
    || !slotKeys(value.world, "w", 12) || !slotKeys(value.signals, "s", 18) || !slotKeys(value.resources, "m", 12)
    || value.rule.cause !== PORTABLE || value.rule.window !== PORTABLE || !Array.isArray(value.rule.roles)
    || value.rule.roles.length > 3 || !slotList(value.rule.roles, value.rule.roles.map((_, i) => `r${i + 1}`))) return;
  const roles = Object.fromEntries(value.rule.roles.map((role, i) => [role, i + 1]));
  const signals: PlayRecipeV1["signals"] = {};
  const resources: PlayRecipeV1["resources"] = {};
  for (const [ref, raw] of Object.entries(value.signals)) {
    if (!fields(raw, ["family", "kind"]) || !playCapabilityFamily(raw.family)
      || (raw.kind !== "fact" && raw.kind !== "root" && raw.kind !== "points")) return;
    signals[ref] = { family: raw.family, kind: raw.kind };
  }
  for (const [ref, raw] of Object.entries(value.resources)) {
    if (!playCapabilityFamily(raw)) return;
    resources[ref] = raw;
  }
  function readBinding(raw: unknown, world: boolean): CapabilitySlot | undefined {
    if (!fields(raw, ["family", "actor", "participants", "costs", "emits", ...(world ? ["externalOnly"] : [])], world ? ["afterAction"] : [])
      || !playCapabilityFamily(raw.family) || typeof raw.actor !== "string" || (raw.actor !== "player" && !own(roles, raw.actor))
      || !slotList(raw.participants, Object.keys(roles)) || !slotList(raw.costs, Object.keys(resources)) || !slotList(raw.emits, Object.keys(signals))) return;
    return { family: raw.family, actor: raw.actor, participants: [...raw.participants], costs: [...raw.costs], emits: [...raw.emits] };
  }
  const actions: PlayRecipeV1["actions"] = {};
  const world: PlayRecipeV1["world"] = {};
  for (const [ref, raw] of Object.entries(value.actions)) {
    const binding = readBinding(raw, false);
    if (!binding) return;
    actions[ref] = binding;
  }
  for (const [ref, raw] of Object.entries(value.world)) {
    const binding = readBinding(raw, true);
    if (!binding || !object(raw) || typeof raw.externalOnly !== "boolean") return;
    if (raw.afterAction !== undefined && (!fields(raw.afterAction, ["ref", "signal"]) || typeof raw.afterAction.ref !== "string"
      || typeof raw.afterAction.signal !== "string" || !actions[raw.afterAction.ref]?.emits.includes(raw.afterAction.signal))) return;
    const prerequisite = raw.afterAction as WorldSlot["afterAction"];
    world[ref] = { ...binding, externalOnly: raw.externalOnly, ...(prerequisite ? { afterAction: { ref: prerequisite.ref, signal: prerequisite.signal } } : {}) };
  }
  const samples = (binding: CapabilitySlot): PlaySignal[][] => [binding.emits.map(ref => ({
    ref, ...(signals[ref]!.kind === "root" ? { root: "sample" } : signals[ref]!.kind === "points" ? { points: 1 } : {}),
  }))];
  const common = (binding: CapabilitySlot) => ({
    actorId: binding.actor === "player" ? 0 : roles[binding.actor]!, participantRoles: binding.participants,
    costs: Object.fromEntries(binding.costs.map(ref => [ref, 1])), maxUses: 5, outcomes: samples(binding),
  });
  const catalog: PlayCatalog = {
    cause: PORTABLE, window: PORTABLE, startTick: 0, deadlineTick: 1440, roles,
    resources: Object.fromEntries(Object.keys(resources).map(ref => [ref, 99])),
    actions: Object.fromEntries(Object.entries(actions).map(([ref, binding]) => [ref, { ...common(binding), label: "slot", minutes: 1, availableFrom: 0, availableUntil: 1440 }])),
    world: Object.fromEntries(Object.entries(world).map(([ref, binding]) => [ref, { ...common(binding), earliestTick: 0, latestTick: 1440, externalOnly: binding.externalOnly, afterAction: binding.afterAction }])),
    signals: Object.fromEntries(Object.entries(signals).map(([ref, signal]) => [ref, signal.kind === "points" ? { kind: "points", max: 6 } : { kind: signal.kind }])),
  };
  const validated = validatePlayRule(value.rule, catalog);
  if (!validated.rule || !keysEqual(validated.rule.actions.map(action => action.ref), Object.keys(actions))) return;
  const usedSignals = distinct([...validated.rule.watch, ...validated.rule.on.map(transition => transition.signal),
    ...Object.values(world).flatMap(binding => binding.afterAction ? [binding.afterAction.signal] : [])]);
  if (!keysEqual(usedSignals, Object.keys(signals)) || !keysEqual(distinct([...Object.values(actions), ...Object.values(world)].flatMap(binding => binding.costs)), Object.keys(resources))) return;
  if (Object.values(world).some(binding => !binding.emits.some(signal => validated.rule!.watch.includes(signal)))) return;
  return { version: 1, rule: validated.rule, actions, world, signals, resources };
}

interface SearchBudget { remaining: number }
function* assign(keys: string[], candidates: (slot: string) => string[], budget: SearchBudget, map: RefMap = {}, used = new Set<string>()): Generator<RefMap> {
  if (budget.remaining <= 0) return;
  if (!keys.length) { yield { ...map }; return; }
  const [key, ...rest] = keys;
  for (const ref of candidates(key!).sort()) {
    if (used.has(ref)) continue;
    if (--budget.remaining < 0) return;
    map[key!] = ref;
    used.add(ref);
    yield* assign(rest, candidates, budget, map, used);
    used.delete(ref);
    delete map[key!];
  }
}

/** Bind semantic slots to real current capabilities, preserving participant
 * identity and resource sharing. No old receipt or inventory is inherited.
 * Ambiguous assignments are explored within fixed budgets and fail closed. */
export function rebindPlayRecipe(recipe: PlayRecipeV1, catalog: PlayCatalog): { rule: PlayRuleV1; audit: PlayAudit } | undefined {
  const normalized = normalizePlayRecipe(recipe);
  if (!normalized) return;
  const budget = { remaining: 1024 };
  let audits = 0;
  for (const roles of assign(normalized.rule.roles, () => Object.keys(catalog.roles), budget))
    for (const signals of assign(Object.keys(normalized.signals), slot => Object.keys(catalog.signals).filter(ref =>
      catalog.signals[ref]!.family === normalized.signals[slot]!.family && catalog.signals[ref]!.kind === normalized.signals[slot]!.kind), budget))
      for (const resources of assign(Object.keys(normalized.resources), slot => Object.keys(catalog.resources).filter(ref =>
        catalog.resourceFamilies?.[ref] === normalized.resources[slot]), budget)) {
        const actualSignals = new Set(Object.values(signals));
        const matches = (slot: CapabilitySlot, binding: PlayActionBinding | PlayWorldBinding): boolean =>
          slot.family === binding.family && binding.actorId === (slot.actor === "player" ? 0 : catalog.roles[roles[slot.actor]!])
          && keysEqual(slot.participants.map(role => roles[role]!), binding.participantRoles ?? [])
          && keysEqual(slot.costs.map(ref => resources[ref]!), Object.keys(binding.costs))
          && keysEqual(slot.emits.map(ref => signals[ref]!), distinct(binding.outcomes.flatMap(outcome => outcome.filter(signal => actualSignals.has(signal.ref)).map(signal => signal.ref))));
        for (const actions of assign(Object.keys(normalized.actions), slot => Object.keys(catalog.actions).filter(ref =>
          matches(normalized.actions[slot]!, catalog.actions[ref]!)), budget)) {
          const localIdentity = Object.fromEntries(Object.keys(normalized.rule.locals).map(ref => [ref, ref]));
          const rule = remapRule(normalized.rule, catalog.cause, catalog.window, roles, localIdentity, actions, signals);
          const worldRefs = relevantWorld(rule, catalog);
          if (worldRefs.length !== Object.keys(normalized.world).length) continue;
          const candidates = (ref: string) => worldRefs.filter(worldRef => {
            const slot = normalized.world[ref]!;
            const binding = catalog.world[worldRef]!;
            return matches(slot, binding) && slot.externalOnly === (binding.externalOnly === true)
              && (slot.afterAction ? binding.afterAction?.ref === actions[slot.afterAction.ref] && binding.afterAction?.signal === signals[slot.afterAction.signal] : !binding.afterAction);
          });
          if (assign(Object.keys(normalized.world), candidates, budget).next().done) continue;
          if (++audits > 32) return;
          const result = compilePlayRule(rule, catalog);
          if (result.ok) return { rule: result.rule, audit: result.audit };
        }
      }
}
