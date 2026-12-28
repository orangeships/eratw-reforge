import { describe, expect, it } from "vitest";
import { compilePlayRule } from "../../../runtime/play/compiler.js";
import { advancePlayTime, applyPlayReceipt, availablePlayActions, beginPlayAction, closePlayInstance, createPlayInstance } from "../../../runtime/play/instance.js";
import type { PlayActionBinding, PlayCatalog, PlayInstance, PlayReceipt, PlayRuleV1, PlaySignal } from "../../../runtime/play/types.js";
import { evaluatePlayCondition } from "../../../runtime/play/conditions.js";
import { resolveOpposedCheck } from "../../../runtime/world/checks.js";
import { comparePlayStrategies, structuralPlaySignature } from "../../../runtime/play/strategy.js";

const start = 600;
const end = 660;
const fact = (ref: string): PlaySignal => ({ ref });
const root = (ref: string, source: string): PlaySignal => ({ ref, root: source });
const points = (ref: string, score: number): PlaySignal => ({ ref, points: score });

function action(label: string, minutes: number, outcomes: PlaySignal[][], costs: Record<string, number> = {}, availableUntil = end): PlayActionBinding {
  return { label, actorId: 0, minutes, availableFrom: start, availableUntil, maxUses: 1, costs, outcomes };
}

function catalog(food = 1): PlayCatalog {
  return {
    cause: "handover:day1", window: "banquet:day1", startTick: start, deadlineTick: end,
    roles: { keeper: 501, cook: 502 }, resources: { food, prep: 1 },
    actions: {
      ask: action("趁乙下班前问问交接", 5, [[root("trace", "order")], []], {}, 610),
      inspect: action("查一下库房的存货", 20, [[root("trace", "stock")], [root("trace", "order")]]),
      audit: action("去核对签收簿", 40, [[fact("signed")], []]),
      cook: action("先去做菜", 40, [[fact("dish")], []], { food: 1 }),
      request: action("问乙能不能帮忙备料", 5, [[fact("agreed")], []], {}, 610),
      prep: action("自己整理备用食材", 25, [[fact("ready")]], { prep: 1 }),
      safe: action("先做拿手菜", 20, [[points("score", 1)]], { food: 1 }),
      risky: action("试试更难的做法", 20, [[points("score", 3)], [points("score", 0)]], { food: 1 }),
    },
    world: {
      keeperPrep: { actorId: 501, earliestTick: 610, latestTick: 610, maxUses: 1, costs: { prep: 1 },
        afterAction: { ref: "request", signal: "agreed" }, outcomes: [[fact("ready")], []] },
      rivalCook: { actorId: 502, earliestTick: 630, latestTick: 650, maxUses: 1, costs: { food: 1 }, outcomes: [[points("opponent", 1), fact("roundDone")], [points("opponent", 2), fact("roundDone")]] },
    },
    signals: { trace: { kind: "root" }, signed: { kind: "fact" }, dish: { kind: "fact" }, ready: { kind: "fact" }, agreed: { kind: "fact" },
      score: { kind: "points", max: 3 }, opponent: { kind: "points", max: 2 }, roundDone: { kind: "fact" } },
  };
}

const base = { version: 1, cause: "handover:day1", window: "banquet:day1", maxDecisions: 3 } as const;

const evidenceRule: PlayRuleV1 = {
  ...base, roles: ["keeper"], locals: { sources: { type: "roots", cap: 2 }, verified: { type: "flag" } },
  actions: [{ ref: "ask" }, { ref: "inspect" }, { ref: "audit" }], watch: [],
  on: [{ signal: "trace", changes: [{ insertRoot: "sources" }] }, { signal: "signed", changes: [{ set: "verified" }] }],
  complete: { any: [{ has: "verified" }, { atLeast: ["sources", 2] }] },
  onDeadline: { partialIf: { has: "sources" }, else: "expired" },
};

const cooperationRule: PlayRuleV1 = {
  ...base, roles: ["keeper", "cook"], locals: { served: { type: "flag" }, prepared: { type: "flag" } },
  actions: [{ ref: "request" }, { ref: "cook" }, { ref: "prep" }], watch: ["ready"],
  on: [{ signal: "dish", changes: [{ set: "served" }] }, { signal: "ready", changes: [{ set: "prepared" }] }],
  complete: { all: [{ has: "served" }, { has: "prepared" }] }, onDeadline: { partialIf: { has: "served" }, else: "expired" },
};

const competitionRule: PlayRuleV1 = {
  ...base, roles: ["cook"], locals: { score: { type: "counter", cap: 6 }, rival: { type: "counter", cap: 6 }, played: { type: "flag" }, rounds: { type: "round", cap: 1 } },
  actions: [{ ref: "safe", when: { all: [{ before: 30 }, { compare: ["played", "eq", "rounds"] }] } },
    { ref: "risky", when: { all: [{ before: 30 }, { compare: ["played", "eq", "rounds"] }] } }], watch: ["opponent", "roundDone"],
  on: [{ signal: "score", changes: [{ add: "score" }, { set: "played" }] }, { signal: "opponent", changes: [{ add: "rival" }] },
    { signal: "roundDone", changes: [{ advanceRound: "rounds" }] }],
  complete: { all: [{ has: "played" }, { atLeast: ["rounds", 1] }, { compare: ["score", "gte", "rival"] }] },
  onDeadline: { partialIf: { has: "played" }, else: "expired" },
};

function compiled(rule: PlayRuleV1, bound = catalog()): PlayInstance {
  const result = compilePlayRule(rule, bound);
  expect(result.ok, result.ok ? "" : result.errors.join(", ")).toBe(true);
  if (!result.ok) throw Error("compile failed");
  expect(result.audit.successPath?.length).toBeGreaterThan(0);
  return createPlayInstance("event:1", result.rule, bound);
}

function begin(instance: PlayInstance, ref: string, id: string): PlayInstance {
  const result = beginPlayAction(instance, ref, id, instance.revision);
  expect(result.accepted, result.accepted ? "" : result.reason).toBe(true);
  if (!result.accepted) throw Error(result.reason);
  return result.instance;
}

function fold(instance: PlayInstance, input: Omit<PlayReceipt, "cause" | "window">): PlayInstance {
  const result = applyPlayReceipt(instance, { ...input, cause: instance.catalog.cause, window: instance.catalog.window });
  expect(result.accepted, result.accepted ? "" : result.reason).toBe(true);
  if (!result.accepted) throw Error(result.reason);
  return result.instance;
}

function finish(instance: PlayInstance, outcome: PlaySignal[]): PlayInstance {
  const pending = instance.pending!;
  return fold(instance, { id: pending.requestId, actionRef: pending.ref, actorId: 0, tick: pending.dueAt, signals: outcome });
}

describe("bounded rule composition", () => {
  it("makes independent sources, alternative signed evidence and real time costs matter in the same rule", () => {
    let state = compiled(evidenceRule);
    expect(availablePlayActions(state).map(item => item.ref)).toEqual(["ask", "inspect", "audit"]);
    state = finish(begin(state, "ask", "a"), [root("trace", "order")]);
    const beforeInspection = state;
    state = finish(begin(state, "inspect", "b"), [root("trace", "order")]);
    expect(state.values.sources).toEqual(["order"]);
    expect(state.status).toBe("active");
    expect(availablePlayActions(state)).toEqual([]);
    expect(advancePlayTime(state, end).status).toBe("partial");
    const independent = finish(begin(beforeInspection, "inspect", "c"), [root("trace", "stock")]);
    expect(independent.status).toBe("complete");
    const checked = finish(begin(compiled(evidenceRule), "inspect", "d"), [root("trace", "stock")]);
    expect(availablePlayActions(checked).map(item => item.ref)).toEqual(["audit"]);
    const signed = finish(begin(checked, "audit", "e"), [fact("signed")]);
    expect(signed.tick).toBe(end);
    expect(signed.status).toBe("complete");
  });

  it("folds actual help inside a player's overlapping action, preserves paid resources and rejects stale or forged submissions", () => {
    let state = compiled(cooperationRule);
    const original = state;
    state = begin(state, "request", "request:1");
    expect(beginPlayAction(state, "request", "request:1", 0)).toMatchObject({ accepted: true, duplicate: true });
    expect(beginPlayAction(state, "cook", "stale", 0).accepted).toBe(false);
    state = finish(state, [fact("agreed")]);
    expect(state.values.prepared).toBe(false);
    state = begin(state, "cook", "cook:1");
    expect(availablePlayActions(state)).toEqual([]);
    expect(state.remainingResources.food).toBe(0);
    const help = { id: "help:1", cause: state.catalog.cause, window: state.catalog.window, worldRef: "keeperPrep", actorId: 501, tick: 610, signals: [fact("ready")] };
    expect(applyPlayReceipt(state, { ...help, actorId: 502 }).accepted).toBe(false);
    expect(applyPlayReceipt(state, { ...help, cause: "different-cause" }).accepted).toBe(false);
    const accepted = applyPlayReceipt(state, help);
    expect(accepted.accepted).toBe(true);
    if (!accepted.accepted) throw Error(accepted.reason);
    state = accepted.instance;
    expect(state.values.prepared).toBe(true);
    expect(state.pending?.ref).toBe("cook");
    expect(applyPlayReceipt(state, help)).toMatchObject({ accepted: true, duplicate: true });
    state = finish(state, [fact("dish")]);
    expect(state.status).toBe("complete");
    expect(state.tick).toBe(645);
    expect(state.decisions).toBe(2);
    expect(state.remainingResources).toEqual({ food: 0, prep: 0 });
    expect(original.remainingResources).toEqual({ food: 1, prep: 1 });
    expect(closePlayInstance(state, "abandoned")).toEqual(state);
    const afterCooking = finish(begin(compiled(cooperationRule), "cook", "cook:2"), [fact("dish")]);
    expect(advancePlayTime(afterCooking, end).status).toBe("partial");
    const observerOnly = catalog();
    observerOnly.world.keeperPrep!.externalOnly = true;
    const unavailable = compilePlayRule(cooperationRule, observerOnly);
    expect(unavailable.ok).toBe(false);
    if (!unavailable.ok) expect(unavailable.errors).toContain("unreachable-completion");
  });

  it("compares bounded independent scores and rejects a contest whose participants would share one supply", () => {
    const rejected = compilePlayRule(competitionRule, catalog());
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.errors).toContain("unreachable-completion");
    let state = compiled(competitionRule, catalog(2));
    state = finish(begin(state, "risky", "contest:1"), [points("score", 3)]);
    state = fold(state, { id: "rival:1", worldRef: "rivalCook", actorId: 502, tick: 630, signals: [points("opponent", 2), fact("roundDone")] });
    expect(state.status).toBe("complete");
    expect(evaluatePlayCondition({ compare: ["score", "gt", "rival"] }, state)).toBe(true);
    expect(state.remainingResources.food).toBe(0);
    expect(state.values.rounds).toBe(1);
  });

  it("rejects invented world writes, unbound actions, invalid signal types and already-completed conditions", () => {
    const invalid = [
      { ...evidenceRule, writes: { CFLAG: 9000 } },
      { ...evidenceRule, actions: [{ ref: "inventKey" }, { ref: "ask" }] },
      { ...evidenceRule, on: [{ signal: "trace", changes: [{ add: "verified" }] }] },
      { ...evidenceRule, complete: { compare: ["sources", "eq", "verified"] } },
      { ...evidenceRule, complete: { after: 10 } },
    ];
    for (const proposal of invalid) expect(compilePlayRule(proposal, catalog()).ok).toBe(false);
    const state = compiled(evidenceRule);
    const abandoned = closePlayInstance(state, "abandoned");
    expect(abandoned.status).toBe("abandoned");
    expect(beginPlayAction(abandoned, "ask", "closed", abandoned.revision).accepted).toBe(false);
  });

  it("uses two stable independent dice streams and retains ties for opposed checks", () => {
    const actor = { ability: 99, situation: 15 };
    const other = { ability: 5, situation: 0 };
    const result = resolveOpposedCheck(14, actor, other);
    expect(resolveOpposedCheck(14, actor, other)).toEqual(result);
    expect(result.active.ability).toBe(6);
    expect(result.active.situation).toBe(4);
    expect(result.margin).toBe(result.active.total - result.defending.total);
    const tie = Array.from({ length: 500 }, (_, seed) => resolveOpposedCheck(seed, other, other)).find(receipt => receipt.margin === 0);
    expect(tie?.winner).toBe("tie");
  });

  it("anonymizes names, declaration order and numeric tuning, but proves a real decision difference", () => {
    const bound = catalog();
    const renamed: PlayRuleV1 = {
      ...evidenceRule,
      locals: { approved: { type: "flag" }, roots: { type: "roots", cap: 3 } },
      actions: [...evidenceRule.actions].reverse(),
      on: [{ signal: "signed", changes: [{ set: "approved" }] }, { signal: "trace", changes: [{ insertRoot: "roots" }] }],
      complete: { any: [{ atLeast: ["roots", 2] }, { has: "approved" }] },
      onDeadline: { partialIf: { has: "roots" }, else: "expired" },
    };
    expect(comparePlayStrategies(evidenceRule, renamed, bound)).toEqual({ kind: "reuse" });
    const renaming = { ask: "question", inspect: "search", audit: "check" };
    const rebound = catalog();
    rebound.roles = { clerk: 900 };
    rebound.actions = Object.fromEntries(Object.entries(renaming).map(([previous, next]) => [next, {
      ...bound.actions[previous]!, label: "另一个地点的操作", outcomes: bound.actions[previous]!.outcomes.map(outcome => outcome.map(item => ({
        ...item, ref: item.ref === "trace" ? "seen" : "stamp", ...(item.root ? { root: `rebound:${item.root}` } : {}),
      }))),
    }]));
    rebound.world = {};
    rebound.signals = { seen: { kind: "root" }, stamp: { kind: "fact" } };
    const reboundRule: PlayRuleV1 = {
      ...renamed, roles: ["clerk"], actions: renamed.actions.map(action => ({ ref: renaming[action.ref as keyof typeof renaming] })),
      on: renamed.on.map(transition => ({ ...transition, signal: transition.signal === "trace" ? "seen" : "stamp" })),
    };
    const original = compilePlayRule(evidenceRule, bound);
    const other = compilePlayRule(reboundRule, rebound);
    expect(original.ok && other.ok).toBe(true);
    if (!original.ok || !other.ok) throw new Error("compile failed");
    expect(structuralPlaySignature(original.rule, bound, original.audit)).toEqual(structuralPlaySignature(other.rule, rebound, other.audit));
    const comparison = comparePlayStrategies(evidenceRule, cooperationRule, bound);
    expect(comparison.kind).toBe("distinct");
    if (comparison.kind === "distinct") {
      expect(comparison.firstPath.some(step => step.startsWith("finish:audit") || step.startsWith("finish:inspect"))).toBe(true);
      expect(comparison.secondPath.some(step => step.startsWith("finish:cook"))).toBe(true);
    }
  });
});
