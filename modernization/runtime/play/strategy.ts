import { compilePlayRule, type PlayAudit } from "./compiler.js";
import { advancePlayTime, applyPlayReceipt, beginPlayAction, createPlayInstance } from "./instance.js";
import type { PlayCatalog, PlayCondition, PlayRuleV1, PlaySignal } from "./types.js";

interface Edge { from: number; to: number; kind: string }

/** Anonymous structural comparison. Ref names, prose, actor IDs, root IDs,
 * local names, order of declarations and numeric tuning are not mechanics.
 * Color refinement is intentionally conservative: equivalent signatures may
 * hide some differences, so a different signature alone never proves novelty. */
export function structuralPlaySignature(rule: PlayRuleV1, catalog: PlayCatalog, audit?: PlayAudit): string {
  const labels: string[] = [];
  const edges: Edge[] = [];
  const node = (label: string): number => labels.push(label) - 1;
  const link = (from: number, to: number, kind: string): void => { edges.push({ from, to, kind }); };
  const root = node("rule");
  const refs = new Map<string, number>();
  function shared(key: string, label: string): number {
    const existing = refs.get(key);
    if (existing !== undefined) return existing;
    const added = node(label);
    refs.set(key, added);
    return added;
  }
  const local = (ref: string) => shared(`local:${ref}`, `local:${rule.locals[ref]!.type}`);
  const signal = (ref: string) => shared(`signal:${ref}`, `signal:${catalog.signals[ref]!.kind}`);
  const actor = (id: number) => shared(`actor:${id}`, id === 0 ? "player" : "npc");
  function condition(value: PlayCondition): number {
    if ("all" in value || "any" in value) {
      const parent = node("all" in value ? "all" : "any");
      for (const child of "all" in value ? value.all : value.any) link(parent, condition(child), "term");
      return parent;
    }
    if ("has" in value || "atLeast" in value) {
      const parent = node("has" in value ? "has" : "at-least");
      link(parent, local("has" in value ? value.has : value.atLeast[0]), "local");
      return parent;
    }
    if ("compare" in value) {
      const [left, operator, right] = value.compare;
      const parent = node(`compare:${operator}`);
      link(parent, local(left), operator === "eq" ? "operand" : "left");
      link(parent, local(right), operator === "eq" ? "operand" : "right");
      return parent;
    }
    return node("before" in value ? "before" : "after");
  }
  const activeSignals = new Set<string>();
  function outcomes(action: number, alternatives: PlaySignal[][], watched?: ReadonlySet<string>): void {
    for (const alternative of alternatives) {
      const outcome = node("outcome");
      link(action, outcome, "result");
      for (const emitted of alternative) {
        if (watched && !watched.has(emitted.ref)) continue;
        activeSignals.add(emitted.ref);
        const emission = node(emitted.root !== undefined ? "root" : emitted.points !== undefined ? emitted.points === 0 ? "zero-points" : "points" : "fact");
        link(outcome, emission, "emits");
        link(emission, signal(emitted.ref), "signal");
        if (emitted.root) link(emission, shared(`evidence:${emitted.root}`, "evidence-root"), "root");
      }
    }
  }
  function costs(action: number, values: Record<string, number>): void {
    for (const resource of Object.keys(values)) link(action, shared(`resource:${resource}`, "resource"), "cost");
  }

  const actionRefs = new Map<string, number>();
  const reachable = new Set(audit ? audit.reachableActions ?? [] : rule.actions.map(action => action.ref));
  for (const action of rule.actions) {
    if (!reachable.has(action.ref)) continue;
    const binding = catalog.actions[action.ref]!;
    const current = node("action");
    actionRefs.set(action.ref, current);
    link(root, current, "choice");
    link(current, actor(binding.actorId), "actor");
    for (const role of binding.participantRoles ?? []) link(current, actor(catalog.roles[role]!), "participant");
    if (action.when) link(current, condition(action.when), "requires");
    costs(current, binding.costs);
    outcomes(current, binding.outcomes);
  }
  const watched = new Set(rule.watch);
  const selectedActors = new Set(rule.roles.map(role => catalog.roles[role]));
  const worldRefs = audit ? audit.reachableWorld ?? [] : Object.keys(catalog.world).filter(ref => {
    const binding = catalog.world[ref]!;
    return (binding.actorId === 0 || selectedActors.has(binding.actorId))
      && (binding.participantRoles ?? []).every(role => selectedActors.has(catalog.roles[role]))
      && binding.outcomes.some(outcome => outcome.some(emitted => watched.has(emitted.ref)));
  });
  for (const ref of worldRefs) {
    const binding = catalog.world[ref]!;
    const current = node(binding.externalOnly ? "world:external" : "world");
    link(root, current, "observe");
    link(current, actor(binding.actorId), "actor");
    for (const role of binding.participantRoles ?? []) link(current, actor(catalog.roles[role]!), "participant");
    if (binding.afterAction) {
      const parent = actionRefs.get(binding.afterAction.ref);
      if (parent !== undefined) link(current, parent, "requires-action");
      link(current, signal(binding.afterAction.signal), "requires-signal");
    }
    costs(current, binding.costs);
    outcomes(current, binding.outcomes, watched);
  }
  for (const transition of rule.on) {
    if (!activeSignals.has(transition.signal)) continue;
    const current = node("transition");
    link(signal(transition.signal), current, "triggers");
    if (transition.when) link(current, condition(transition.when), "requires");
    for (const change of transition.changes) {
      const [operation, target] = Object.entries(change)[0]!;
      link(current, local(target), operation);
    }
  }
  link(root, condition(rule.complete), "complete");
  if (rule.onDeadline.partialIf) link(root, condition(rule.onDeadline.partialIf), "partial");

  const rank = (values: string[]): number[] => {
    const ordered = [...new Set(values)].sort();
    const ranks = new Map(ordered.map((value, index) => [value, index]));
    return values.map(value => ranks.get(value)!);
  };
  let colors = rank(labels);
  // Including the old color in every refinement makes classes split
  // monotonically. Equal class counts mean a stable partition.
  for (let round = 0; round < labels.length; round++) {
    const outgoing: string[][] = labels.map(() => []);
    const incoming: string[][] = labels.map(() => []);
    for (const edge of edges) {
      outgoing[edge.from]!.push(JSON.stringify([edge.kind, colors[edge.to]]));
      incoming[edge.to]!.push(JSON.stringify([edge.kind, colors[edge.from]]));
    }
    const next = rank(labels.map((label, index) => JSON.stringify([label, colors[index], outgoing[index]!.sort(), incoming[index]!.sort()])));
    const stable = new Set(next).size === new Set(colors).size;
    colors = next;
    if (stable) break;
  }
  return JSON.stringify([
    labels.map((label, index) => JSON.stringify([label, colors[index]])).sort(),
    edges.map(edge => JSON.stringify([colors[edge.from], edge.kind, colors[edge.to]])).sort(),
  ]);
}

function replaySuccess(path: readonly string[], rule: PlayRuleV1, catalog: PlayCatalog): boolean {
  let current = createPlayInstance("witness", rule, catalog);
  for (const step of path) {
    if (current.status === "complete") return true;
    if (current.status !== "active") return false;
    if (step.startsWith("wait:")) {
      current = advancePlayTime(current, Number(step.slice(5)));
      continue;
    }
    if (step.startsWith("start:")) {
      const ref = step.slice(6);
      const started = beginPlayAction(current, ref, `a:${current.decisions}:${ref}`, current.revision);
      if (!started.accepted) return false;
      current = started.instance;
      continue;
    }
    const action = step.startsWith("finish:");
    const split = step.lastIndexOf(":");
    const ref = step.slice(action ? 7 : 6, split);
    const index = Number(step.slice(split + 1));
    const binding = action ? catalog.actions[ref] : catalog.world[ref];
    const outcome = binding?.outcomes[index];
    if (!binding || !outcome) return false;
    const tick = action ? Math.max(current.tick, current.pending?.dueAt ?? -1)
      : Math.max(current.tick, catalog.world[ref]!.earliestTick);
    const applied = applyPlayReceipt(current, {
      cause: catalog.cause, window: catalog.window, actorId: binding.actorId, tick,
      id: action ? current.pending?.requestId ?? "" : `w:${ref}:${current.receipts.filter(receipt => receipt.worldRef === ref).length}`,
      ...(action ? { actionRef: ref } : { worldRef: ref }),
      signals: action ? outcome : outcome.filter(signal => rule.watch.includes(signal.ref)),
    });
    if (!applied.accepted) return false;
    current = applied.instance;
  }
  return current.status === "complete";
}

export type PlayStrategyComparison =
  | { kind: "invalid" | "reuse" | "variant" }
  | { kind: "distinct"; firstPath: string[]; secondPath: string[] };

/** Same mechanism and same actual capability set. The anonymous novelty
 * test intentionally ignores semantic labels, but two recipes with different
 * actions must remain independently reusable in other situations. */
export function sameBoundPlayMethod(first: PlayRuleV1, second: PlayRuleV1, catalog: PlayCatalog): boolean {
  const references = (rule: PlayRuleV1) => JSON.stringify([
    [...rule.roles].sort(), rule.actions.map(action => action.ref).sort(),
    [...rule.watch].sort(), rule.on.map(transition => transition.signal).sort(),
  ]);
  return references(first) === references(second) && structuralPlaySignature(first, catalog) === structuralPlaySignature(second, catalog);
}

/** A distinct mechanism requires not just a different graph, but a successful
 * decision sequence for each rule that cannot finish the other, in the same
 * initial catalog. Bounded or inconclusive evidence is treated as a variant. */
export function comparePlayStrategies(first: unknown, second: unknown, catalog: PlayCatalog): PlayStrategyComparison {
  const a = compilePlayRule(first, catalog);
  const b = compilePlayRule(second, catalog);
  if (!a.ok || !b.ok) return { kind: "invalid" };
  if (structuralPlaySignature(a.rule, catalog) === structuralPlaySignature(b.rule, catalog)
    || structuralPlaySignature(a.rule, catalog, a.audit) === structuralPlaySignature(b.rule, catalog, b.audit)) return { kind: "reuse" };
  const firstPath = a.audit.successPaths?.find(path => !replaySuccess(path, b.rule, catalog));
  const secondPath = b.audit.successPaths?.find(path => !replaySuccess(path, a.rule, catalog));
  return firstPath && secondPath ? { kind: "distinct", firstPath, secondPath } : { kind: "variant" };
}
