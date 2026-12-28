import { remapRule } from "./recipe.js";
import { comparePlayStrategies } from "./strategy.js";
import type { PlayCatalog, PlayRuleV1, PlaySignal } from "./types.js";
import { validatePlayCatalog, validatePlayRule } from "./validate.js";

export interface GeneratedPlayRule {
  fingerprint: string;
  rule: PlayRuleV1;
}

const aliases = (keys: string[], prefix: string): Record<string, string> =>
  Object.fromEntries(keys.map((key, i) => [key, `${prefix}${i + 1}`]));
const invert = (map: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(map).map(([key, value]) => [value, key]));
const identity = (keys: string[]): Record<string, string> => Object.fromEntries(keys.map(key => [key, key]));

export function playGenerationFingerprint(catalog: PlayCatalog, baseline: PlayRuleV1): string {
  return JSON.stringify([catalog, baseline]);
}

/** The provider sees registered capability descriptions and anonymous slots.
 * Actual cast, room, clock, evidence roots and resource identifiers stay local. */
export function createPlayGenerationContext(catalog: PlayCatalog, baseline: PlayRuleV1, alternatives: readonly PlayRuleV1[] = []) {
  if (validatePlayCatalog(catalog).length || !validatePlayRule(baseline, catalog).rule) return;
  const roles = aliases(Object.keys(catalog.roles), "r");
  const actions = aliases(Object.keys(catalog.actions), "a");
  const signals = aliases(Object.keys(catalog.signals), "s");
  const world = aliases(Object.keys(catalog.world), "w");
  const resources = aliases(Object.keys(catalog.resources), "m");
  const actorSlots = new Map([[0, 0], ...Object.values(catalog.roles).map((id, index): [number, number] => [id, index + 1])]);
  const roots = new Map<string, string>();
  const rootAlias = (root: string): string => {
    if (!roots.has(root)) roots.set(root, `e${roots.size + 1}`);
    return roots.get(root)!;
  };
  const outcome = (values: PlaySignal[][]): PlaySignal[][] => values.map(option => option.map(value => ({
    ref: signals[value.ref]!, ...(value.root ? { root: rootAlias(value.root) } : {}),
    ...(value.points !== undefined ? { points: value.points } : {}),
  })));
  const cost = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([ref, count]) => [resources[ref]!, count]));
  const relative = (tick: number) => tick - catalog.startTick;
  const publicCatalog: PlayCatalog = {
    cause: "opportunity", window: "window", startTick: 0, deadlineTick: relative(catalog.deadlineTick),
    roles: Object.fromEntries(Object.entries(catalog.roles).map(([ref, id]) => [roles[ref]!, actorSlots.get(id)!])),
    resources: cost(catalog.resources),
    resourceFamilies: Object.fromEntries(Object.entries(catalog.resourceFamilies ?? {}).map(([ref, family]) => [resources[ref]!, family])),
    signals: Object.fromEntries(Object.entries(catalog.signals).map(([ref, binding]) => [signals[ref]!, binding])),
    actions: Object.fromEntries(Object.entries(catalog.actions).map(([ref, action]) => [actions[ref]!, {
      ...action, actorId: actorSlots.get(action.actorId)!, participantRoles: action.participantRoles?.map(role => roles[role]!),
      availableFrom: relative(action.availableFrom), availableUntil: relative(action.availableUntil), outcomes: outcome(action.outcomes), costs: cost(action.costs),
    }])),
    world: Object.fromEntries(Object.entries(catalog.world).map(([ref, binding]) => [world[ref]!, {
      ...binding, actorId: actorSlots.get(binding.actorId)!, participantRoles: binding.participantRoles?.map(role => roles[role]!),
      earliestTick: relative(binding.earliestTick), latestTick: relative(binding.latestTick), outcomes: outcome(binding.outcomes), costs: cost(binding.costs),
      afterAction: binding.afterAction ? { ref: actions[binding.afterAction.ref]!, signal: signals[binding.afterAction.signal]! } : undefined,
    }])),
  };
  const projectRule = (rule: PlayRuleV1) => remapRule(rule, publicCatalog.cause, publicCatalog.window, roles,
    aliases(Object.keys(rule.locals), "v"), actions, signals);
  const publicBaseline = projectRule(baseline);
  const known = alternatives.slice(0, 2).filter(rule => comparePlayStrategies(baseline, rule, catalog).kind === "distinct");
  const fingerprint = playGenerationFingerprint(catalog, baseline);
  return {
    publicCatalog, publicBaseline, publicAlternatives: known.map(projectRule),
    accept(value: unknown): GeneratedPlayRule | undefined {
      const validated = validatePlayRule(value, publicCatalog).rule;
      if (!validated) return;
      const rule = remapRule(validated, catalog.cause, catalog.window, invert(roles), identity(Object.keys(validated.locals)), invert(actions), invert(signals));
      if (comparePlayStrategies(baseline, rule, catalog).kind !== "distinct") return;
      if (known.some(previous => comparePlayStrategies(previous, rule, catalog).kind !== "distinct")) return;
      return { fingerprint, rule };
    },
  };
}
