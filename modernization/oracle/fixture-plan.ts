import type { KojoNode, KojoPredicate, KojoValue } from "../runtime/kojo/types.js";

/** A concrete state assignment which can be written into an Oracle fixture.
 * The planner deliberately emits only direct scalar references.  Predicates
 * involving derived relationship state, formatters, or helpers stay visible
 * as review items instead of being guessed as raw GameState writes. */
export interface KojoFixtureStateConstraint {
  readonly namespace: string;
  readonly scope: string | number;
  readonly id: number;
  readonly value: number;
}

export interface KojoFixtureInputConstraint {
  readonly kind: "number" | "string";
  readonly index: number;
  readonly value: number | string;
}

export interface KojoFixtureTarget {
  /** Stable source-tree path, suitable for naming an Oracle fixture. */
  readonly id: string;
  /** Every selected random case; the Oracle may use a different RNG seed. */
  readonly randomCases: readonly { readonly path: string; readonly index: number }[];
  /** A selected PRINTBUTTON/INPUT branch, if the leaf has one. */
  readonly choices: readonly { readonly path: string; readonly value: string }[];
  readonly state: readonly KojoFixtureStateConstraint[];
  readonly input: readonly KojoFixtureInputConstraint[];
  /** Conditions that are source-reachable but cannot safely be injected yet. */
  readonly review: readonly string[];
}

export interface KojoFixturePlan {
  /** Candidate leaves whose required state can be injected without guessing. */
  readonly targets: readonly KojoFixtureTarget[];
  /** Mutually contradictory branches; they must not become fake Oracle cases. */
  readonly unreachable: readonly { readonly id: string; readonly reason: string }[];
  /** True only when the configured safety cap stopped path enumeration. */
  readonly truncated: boolean;
}

export interface KojoPredicateInventory {
  readonly predicate: KojoPredicate;
  readonly occurrences: number;
}

function stableKey(predicate: KojoPredicate): string {
  return JSON.stringify(predicate);
}

function visitPredicate(predicate: KojoPredicate, inventory: Map<string, KojoPredicateInventory>): void {
  if (predicate.kind === "rand_eq" || predicate.kind === "rand_nonzero") return;
  if (predicate.kind === "and" || predicate.kind === "or") {
    predicate.parts.forEach((part) => visitPredicate(part, inventory));
    return;
  }
  if (predicate.kind === "not") {
    visitPredicate(predicate.inner, inventory);
    return;
  }
  if (predicate.kind === "always" || predicate.kind === "never") return;
  const key = stableKey(predicate);
  const prior = inventory.get(key);
  inventory.set(key, {
    predicate,
    occurrences: (prior?.occurrences ?? 0) + 1,
  });
}

/** Extract source-state conditions that can change an authored route's text.
 * Random selectors are represented by `rand` nodes and deliberately omitted:
 * one real recording proves a chosen path, never every random alternative. */
export function collectKojoPredicateInventory(node: KojoNode): KojoPredicateInventory[] {
  const inventory = new Map<string, KojoPredicateInventory>();
  const visit = (current: KojoNode): void => {
    switch (current.type) {
      case "if":
        for (const arm of current.arms) {
          visitPredicate(arm.predicate, inventory);
          visit(arm.body);
        }
        return;
      case "while":
        visitPredicate(current.predicate, inventory);
        visit(current.body);
        return;
      case "seq":
        current.children.forEach(visit);
        return;
      case "rand":
        current.cases.forEach(visit);
        return;
      case "select":
        current.cases.forEach((entry) => visit(entry.body));
        if (current.defaultCase) visit(current.defaultCase);
        return;
      case "choice":
        current.options.forEach((option) => visit(option.body));
        return;
      case "input":
        current.options.forEach((option) => visit(option.body));
        return;
      case "for":
      case "repeat":
        visit(current.body);
        return;
      default:
        return;
    }
  };
  visit(node);
  return [...inventory.values()].sort((left, right) => stableKey(left.predicate).localeCompare(stableKey(right.predicate)));
}

type Requirement =
  | { readonly kind: "state"; readonly namespace: string; readonly scope: string | number; readonly id: number; readonly value?: number; readonly nonzero?: boolean }
  | { readonly kind: "input"; readonly input: KojoFixtureInputConstraint }
  | { readonly kind: "review"; readonly detail: string }
  | { readonly kind: "random"; readonly path: string; readonly index: number };

interface Candidate {
  readonly id: readonly string[];
  readonly requirements: readonly Requirement[];
  readonly choices: readonly { readonly path: string; readonly value: string }[];
}

function invert(op: string): string {
  switch (op) {
    case "==": return "!=";
    case "!=": return "==";
    case ">": return "<=";
    case ">=": return "<";
    case "<": return ">=";
    case "<=": return ">";
    default: return op;
  }
}

function chooseComparisonValue(op: string, value: number): number | null {
  switch (op) {
    case "==": return value;
    case "!=": return value === 0 ? 1 : 0;
    case ">": return value + 1;
    case ">=": return value;
    case "<": return value - 1;
    case "<=": return value;
    default: return null;
  }
}

function requirementsFor(predicate: KojoPredicate, desired: boolean): Requirement[][] {
  switch (predicate.kind) {
    case "always": return desired ? [[]] : [];
    case "never": return desired ? [] : [[]];
    case "var_nonzero":
      return [[{ kind: "state", namespace: predicate.ns, scope: predicate.scope, id: predicate.id, value: desired ? 1 : 0 }]];
    case "var_eq":
      return [[{ kind: "state", namespace: predicate.ns, scope: predicate.scope, id: predicate.id, value: desired ? predicate.value : predicate.value === 0 ? 1 : 0 }]];
    case "arg_nonzero":
      return [[{ kind: "input", input: { kind: "number", index: predicate.index, value: desired ? 1 : 0 } }]];
    case "arg_eq":
      return [[{ kind: "input", input: { kind: "number", index: predicate.index, value: desired ? predicate.value : predicate.value === 0 ? 1 : 0 } }]];
    case "string_arg_compare": {
      const equal = desired === (predicate.op === "==");
      return [[{ kind: "input", input: { kind: "string", index: predicate.index, value: equal ? predicate.expected : `${predicate.expected}\u0000` } }]];
    }
    case "rand_eq":
      return desired
        ? [[{ kind: "random", path: "predicate", index: predicate.value }]]
        : predicate.max > 1 ? [[{ kind: "random", path: "predicate", index: (predicate.value + 1) % predicate.max }]] : [];
    case "rand_nonzero":
      return desired
        ? predicate.max > 1 ? [[{ kind: "random", path: "predicate", index: 1 }]] : []
        : [[{ kind: "random", path: "predicate", index: 0 }]];
    case "compare": {
      const left = predicate.left.kind === "var" ? predicate.left : null;
      const right = predicate.right.kind === "number" ? predicate.right : null;
      if (!left || !right) return [[{ kind: "review", detail: `cannot inject ${JSON.stringify(predicate)}` }]];
      const value = chooseComparisonValue(desired ? predicate.op : invert(predicate.op), right.value);
      return value === null ? [[{ kind: "review", detail: `cannot inject ${JSON.stringify(predicate)}` }]] : [[{
        kind: "state", namespace: left.ns, scope: left.scope, id: left.id, value,
      }]];
    }
    case "truthy":
    case "alcohol_face_compare":
    case "festival_compare":
    case "memory_first":
    case "unknown":
      return [[{ kind: "review", detail: `cannot inject ${desired ? "true" : "false"}: ${JSON.stringify(predicate)}` }]];
    case "not": return requirementsFor(predicate.inner, !desired);
    case "and": {
      if (!desired) {
        return predicate.parts.flatMap((part) => requirementsFor(part, false));
      }
      return predicate.parts.reduce<Requirement[][]>((sets, part) =>
        sets.flatMap((set) => requirementsFor(part, true).map((next) => [...set, ...next])), [[]]);
    }
    case "or": {
      if (desired) return predicate.parts.flatMap((part) => requirementsFor(part, true));
      return predicate.parts.reduce<Requirement[][]>((sets, part) =>
        sets.flatMap((set) => requirementsFor(part, false).map((next) => [...set, ...next])), [[]]);
    }
  }
}

function stateKey(requirement: Pick<KojoFixtureStateConstraint, "namespace" | "scope" | "id">): string {
  return `${requirement.namespace}:${String(requirement.scope)}:${requirement.id}`;
}

function selectorRequirements(selector: KojoValue, value: number, path: string): Requirement[] {
  if (selector.kind === "var") {
    return [{ kind: "state", namespace: selector.ns, scope: selector.scope, id: selector.id, value }];
  }
  if (selector.kind === "arg") {
    return [{ kind: "input", input: { kind: "number", index: selector.index, value } }];
  }
  if (selector.kind === "rand") {
    return value >= 0 && value < selector.max
      ? [{ kind: "random", path: `select:${path}`, index: value }]
      : [{ kind: "review", detail: `SELECTCASE ${value} is outside RAND:${selector.max}` }];
  }
  return [{ kind: "review", detail: `cannot inject SELECTCASE selector ${JSON.stringify(selector)}` }];
}

function caseRepresentative(values: readonly number[] | null): number | null {
  return values?.[0] ?? null;
}

/** Return a fixture target only if its direct writes and inputs do not conflict.
 * A conflict proves the branch conditions cannot coexist in one fixture. */
function materialize(candidate: Candidate): { target?: KojoFixtureTarget; reason?: string } {
  const state = new Map<string, KojoFixtureStateConstraint>();
  const input = new Map<string, KojoFixtureInputConstraint>();
  const review: string[] = [];
  const randomCases: Array<{ path: string; index: number }> = [];
  for (const requirement of candidate.requirements) {
    if (requirement.kind === "review") {
      review.push(requirement.detail);
      continue;
    }
    if (requirement.kind === "random") {
      randomCases.push({ path: requirement.path, index: requirement.index });
      continue;
    }
    if (requirement.kind === "input") {
      const key = `${requirement.input.kind}:${requirement.input.index}`;
      const prior = input.get(key);
      if (prior && prior.value !== requirement.input.value) return { reason: `${key} requires both ${String(prior.value)} and ${String(requirement.input.value)}` };
      input.set(key, requirement.input);
      continue;
    }
    const key = stateKey(requirement);
    const next: KojoFixtureStateConstraint = {
      namespace: requirement.namespace,
      scope: requirement.scope,
      id: requirement.id,
      value: requirement.value ?? 1,
    };
    const prior = state.get(key);
    if (prior && prior.value !== next.value) return { reason: `${key} requires both ${prior.value} and ${next.value}` };
    state.set(key, next);
  }
  return {
    target: {
      id: candidate.id.join("/"),
      randomCases,
      choices: candidate.choices,
      state: [...state.values()].sort((a, b) => stateKey(a).localeCompare(stateKey(b))),
      input: [...input.values()].sort((a, b) => `${a.kind}:${a.index}`.localeCompare(`${b.kind}:${b.index}`)),
      review: [...new Set(review)].sort(),
    },
  };
}

/**
 * Enumerate source-tree leaves and derive only safe direct fixture assignments.
 * This is intentionally a planner, not a solver: unknown host/derived
 * predicates remain on the target's review list and are never defaulted to 0.
 */
export function planKojoFixtureLeaves(node: KojoNode, maxTargets = 512): KojoFixturePlan {
  let truncated = false;
  const unreachable: Array<{ id: string; reason: string }> = [];
  const cap = (candidates: Candidate[]): Candidate[] => {
    if (candidates.length <= maxTargets) return candidates;
    truncated = true;
    return candidates.slice(0, maxTargets);
  };
  const visit = (current: KojoNode, candidates: Candidate[], path: string): Candidate[] => {
    if (candidates.length === 0) return [];
    switch (current.type) {
      case "seq":
        return current.children.reduce((active, child, index) => visit(child, active, `${path}/seq:${index}`), candidates);
      case "if": {
        const results: Candidate[] = [];
        for (let index = 0; index < current.arms.length; index++) {
          const arm = current.arms[index]!;
          for (const candidate of cap(candidates)) {
            let armCandidates: Candidate[] = [{ ...candidate, id: [...candidate.id, `if:${index}`] }];
            for (let previous = 0; previous < index; previous++) {
              armCandidates = armCandidates.flatMap((entry) => requirementsFor(current.arms[previous]!.predicate, false)
                .map((requirements) => ({ ...entry, requirements: [...entry.requirements, ...requirements] })));
            }
            armCandidates = armCandidates.flatMap((entry) => requirementsFor(arm.predicate, true)
              .map((requirements) => ({ ...entry, requirements: [...entry.requirements, ...requirements] })));
            const resolved = armCandidates.flatMap((entry) => {
              const materialized = materialize(entry);
              if (materialized.target) return [entry];
              unreachable.push({ id: entry.id.join("/"), reason: materialized.reason! });
              return [];
            });
            results.push(...visit(arm.body, resolved, `${path}/if:${index}`));
            if (results.length >= maxTargets) return cap(results);
          }
        }
        return cap(results);
      }
      case "rand":
        return cap(current.cases.flatMap((body, index) => visit(body, candidates.map((candidate) => ({
          ...candidate,
          id: [...candidate.id, `rand:${index}`],
          requirements: [...candidate.requirements, { kind: "random", path, index }],
        })), `${path}/rand:${index}`)));
      case "choice":
        return cap(current.options.flatMap((option, index) => visit(option.body, candidates.map((candidate) => ({
          ...candidate,
          id: [...candidate.id, `choice:${index}`],
          choices: [...candidate.choices, { path, value: option.value }],
          requirements: [...candidate.requirements, { kind: "input", input: { kind: "string", index: 0, value: option.value } }],
        })), `${path}/choice:${index}`)));
      case "select": {
        const results: Candidate[] = [];
        for (let index = 0; index < current.cases.length; index++) {
          const entry = current.cases[index]!;
          const value = caseRepresentative(entry.values) ?? entry.ranges[0]?.min;
          const requirements = value === null || value === undefined
            ? [{ kind: "review" as const, detail: `cannot construct SELECTCASE ${entry.raw}` }]
            : selectorRequirements(current.selector, value, path);
          results.push(...visit(entry.body, candidates.map((candidate) => ({
            ...candidate,
            id: [...candidate.id, `select:${index}`],
            requirements: [...candidate.requirements, ...requirements],
          })), `${path}/select:${index}`));
        }
        if (current.defaultCase) {
          results.push(...visit(current.defaultCase, candidates.map((candidate) => ({
            ...candidate,
            id: [...candidate.id, "select:default"],
            requirements: [...candidate.requirements, { kind: "review", detail: "SELECTCASE default requires a non-matching selector value" }],
          })), `${path}/select:default`));
        }
        return cap(results);
      }
      case "for":
      case "repeat":
      case "while":
        return candidates.map((candidate) => ({
          ...candidate,
          id: [...candidate.id, current.type],
          requirements: [...candidate.requirements, { kind: "review", detail: `${current.type} requires route-specific fixture planning` }],
        }));
      default:
        return candidates;
    }
  };
  const candidates = visit(node, [{ id: ["root"], requirements: [], choices: [] }], "root");
  const targets: KojoFixtureTarget[] = [];
  for (const candidate of candidates) {
    const result = materialize(candidate);
    if (result.target) targets.push(result.target);
    else unreachable.push({ id: candidate.id.join("/"), reason: result.reason! });
  }
  const deduped = new Map<string, KojoFixtureTarget>();
  for (const target of targets) {
    const key = JSON.stringify({ state: target.state, input: target.input, choices: target.choices, randomCases: target.randomCases, review: target.review });
    if (!deduped.has(key)) deduped.set(key, target);
  }
  const unreachableByKey = new Map<string, { id: string; reason: string }>();
  for (const entry of unreachable) {
    const key = `${entry.id}:${entry.reason}`;
    if (!unreachableByKey.has(key)) unreachableByKey.set(key, entry);
  }
  return { targets: [...deduped.values()], unreachable: [...unreachableByKey.values()], truncated };
}
