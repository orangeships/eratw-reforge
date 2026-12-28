import { evaluatePlayCondition } from "./conditions.js";
import { advancePlayTime, applyPlayReceipt, availablePlayActions, availablePlayWorldRefs, beginPlayAction, createPlayInstance } from "./instance.js";
import type { PlayCatalog, PlayCondition, PlayInstance, PlayRuleV1, PlaySignal } from "./types.js";
import { validatePlayCatalog, validatePlayRule } from "./validate.js";

export interface PlayAudit {
  states: number;
  edges: number;
  successPath?: string[];
  successPaths?: string[][];
  reachableActions?: string[];
  reachableWorld?: string[];
}

export type PlayCompilation = { ok: true; rule: PlayRuleV1; audit: PlayAudit } | { ok: false; errors: string[]; audit?: PlayAudit };

function stateKey(instance: PlayInstance): string {
  const sortedRecord = (record: Record<string, unknown>) => Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
  const worldCounts: Record<string, number> = {};
  const actionEvidence = new Set<string>();
  for (const receipt of instance.receipts) {
    if (receipt.worldRef) worldCounts[receipt.worldRef] = (worldCounts[receipt.worldRef] ?? 0) + 1;
    if (receipt.actionRef) for (const signal of receipt.signals) actionEvidence.add(`${receipt.actionRef}:${signal.ref}`);
  }
  return JSON.stringify([sortedRecord(instance.values), instance.tick, instance.status, instance.decisions, sortedRecord(instance.uses),
    sortedRecord(instance.remainingResources), sortedRecord(worldCounts), [...actionEvidence].sort(),
    instance.pending && [instance.pending.ref, instance.pending.startedAt, instance.pending.dueAt]]);
}

function timeConditions(condition: PlayCondition, values: Set<number>): void {
  if ("all" in condition) for (const child of condition.all) timeConditions(child, values);
  else if ("any" in condition) for (const child of condition.any) timeConditions(child, values);
  else if ("before" in condition) values.add(condition.before);
  else if ("after" in condition) values.add(condition.after);
}

function timeBoundaries(rule: PlayRuleV1, catalog: PlayCatalog): number[] {
  const values = new Set<number>();
  timeConditions(rule.complete, values);
  for (const action of rule.actions) if (action.when) timeConditions(action.when, values);
  for (const transition of rule.on) if (transition.when) timeConditions(transition.when, values);
  return [...new Set([catalog.deadlineTick, ...[...values].map(elapsed => catalog.startTick + elapsed),
    ...rule.actions.map(action => catalog.actions[action.ref]!.availableFrom),
    ...Object.values(catalog.world).map(binding => binding.earliestTick)])].sort((a, b) => a - b);
}

/** Enumerate a bounded conservative local graph using only real capability
 * references. A choice result in this audit is an alternative, never a live
 * dice roll or a claim that an NPC will perform the work. */
export function auditPlayRule(rule: PlayRuleV1, catalog: PlayCatalog): { audit: PlayAudit; errors: string[] } {
  const initial = createPlayInstance("audit", rule, catalog);
  const audit: PlayAudit = { states: 0, edges: 0 };
  const errors: string[] = [];
  const reachableActions = new Set<string>();
  const reachableWorld = new Set<string>();
  const successPaths: string[][] = [];
  if (evaluatePlayCondition(rule.complete, initial)) return { audit, errors: ["already-satisfied"] };
  const boundaries = timeBoundaries(rule, catalog);
  if (boundaries.some(tick => evaluatePlayCondition(rule.complete, { ...initial, tick }))) return { audit, errors: ["passive-completion"] };
  const initialOptions = availablePlayActions(initial);
  if (initialOptions.length < 2 || initialOptions.length > 3) return { audit, errors: ["insufficient-or-excess-options"] };
  const signatures = new Set(initialOptions.map(action => {
    const binding = catalog.actions[action.ref]!;
    return JSON.stringify([Object.entries(binding.costs).sort(), binding.outcomes.map(outcome => outcome.map(signal => [signal.ref, signal.root, signal.points]).sort()).sort()]);
  }));
  if (signatures.size < 2) return { audit, errors: ["equivalent-options"] };

  const queue: Array<{ state: PlayInstance; path: string[] }> = [{ state: initial, path: [] }];
  const seen = new Set([stateKey(initial)]);
  let cursor = 0;
  function add(state: PlayInstance, path: string[]): void {
    audit.edges++;
    const key = stateKey(state);
    if (!seen.has(key)) { seen.add(key); queue.push({ state, path }); }
  }
  function receipt(state: PlayInstance, tick: number, actorId: number, signals: PlaySignal[], source: { actionRef: string; id: string } | { worldRef: string; id: string }, path: string[]): void {
    const result = applyPlayReceipt(state, { ...source, cause: catalog.cause, window: catalog.window, tick, actorId, signals });
    if (result.accepted && !result.duplicate) add(result.instance, path);
  }

  while (cursor < queue.length) {
    if (seen.size > 512 || audit.edges > 2048) return { audit: { ...audit, states: seen.size }, errors: ["audit-budget"] };
    const current = queue[cursor++]!;
    const { state, path } = current;
    if (state.status === "complete" && state.decisions > 0) {
      audit.successPath ??= path;
      if (successPaths.length < 16) successPaths.push(path);
    }
    if (state.status !== "active") continue;
    const actions = availablePlayActions(state);
    if (actions.length > 3) { errors.push("excess-options"); break; }
    for (const action of actions) {
      reachableActions.add(action.ref);
      const started = beginPlayAction(state, action.ref, `a:${state.decisions}:${action.ref}`, state.revision);
      if (started.accepted) add(started.instance, [...path, `start:${action.ref}`]);
    }
    if (state.pending) {
      const { ref, requestId, dueAt } = state.pending;
      const binding = catalog.actions[ref]!;
      for (const [index, outcome] of binding.outcomes.entries()) receipt(state, Math.max(state.tick, dueAt), binding.actorId, outcome,
        { actionRef: ref, id: requestId }, [...path, `finish:${ref}:${index}`]);
    }
    const latest = Math.min(catalog.deadlineTick, state.pending?.dueAt ?? catalog.deadlineTick);
    for (const [ref, binding] of Object.entries(catalog.world)) {
      if (binding.externalOnly) continue;
      const tick = Math.max(state.tick, binding.earliestTick);
      if (tick > latest || !availablePlayWorldRefs(state, tick).includes(ref)) continue;
      reachableWorld.add(ref);
      const count = state.receipts.filter(entry => entry.worldRef === ref).length;
      for (const [index, outcome] of binding.outcomes.entries()) {
        const signals = outcome.filter(signal => rule.watch.includes(signal.ref));
        receipt(state, tick, binding.actorId, signals, { worldRef: ref, id: `w:${ref}:${count}` }, [...path, `world:${ref}:${index}`]);
      }
    }
    // Waiting advances to a relevant time boundary. An in-flight player's
    // action is allowed to finish first, even when a world result overlaps it.
    const next = boundaries.find(tick => tick > state.tick && (!state.pending || tick < state.pending.dueAt));
    if (next !== undefined) add(advancePlayTime(state, next), [...path, `wait:${next}`]);
    if (state.tick === catalog.deadlineTick) add(advancePlayTime(state, state.tick), path);
  }
  audit.states = seen.size;
  audit.successPaths = successPaths;
  audit.reachableActions = [...reachableActions].sort();
  audit.reachableWorld = [...reachableWorld].sort();
  if (!audit.successPath) errors.push("unreachable-completion");
  return { audit, errors };
}

export function compilePlayRule(proposal: unknown, catalog: PlayCatalog): PlayCompilation {
  const catalogErrors = validatePlayCatalog(catalog);
  if (catalogErrors.length) return { ok: false, errors: catalogErrors };
  const validated = validatePlayRule(proposal, catalog);
  if (!validated.rule) return { ok: false, errors: validated.errors };
  const result = auditPlayRule(validated.rule, catalog);
  return result.errors.length ? { ok: false, errors: result.errors, audit: result.audit } : { ok: true, rule: validated.rule, audit: result.audit };
}
