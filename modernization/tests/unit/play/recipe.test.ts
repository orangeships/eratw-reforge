import { describe, expect, it } from "vitest";
import { compilePlayRule } from "../../../runtime/play/compiler.js";
import { applyPlayReceipt, beginPlayAction, createPlayInstance } from "../../../runtime/play/instance.js";
import { extractPlayRecipe, normalizePlayRecipe, rebindPlayRecipe } from "../../../runtime/play/recipe.js";
import type { PlayCatalog, PlayRuleV1 } from "../../../runtime/play/types.js";

function evidenceCatalog(fresh = false, independent = true): PlayCatalog {
  const role = fresh ? "librarian" : "keeper";
  const ask = fresh ? "ask-about-instrument" : "ask-in-kitchen";
  const inspect = fresh ? "inspect-instrument-ledger" : "inspect-kitchen-ledger";
  const trace = fresh ? "instrument-trace" : "private-kitchen-trace";
  const start = fresh ? 2200 : 600;
  return {
    cause: fresh ? "instrument-loan-day2" : "kitchen-ledger-day1",
    window: fresh ? "borrower-window" : "old-meal-window",
    startTick: start, deadlineTick: start + 60,
    roles: { [role]: fresh ? 992 : 501 }, resources: {},
    actions: {
      [ask]: {
        actorId: 0, participantRoles: [role], family: "evidence.ask",
        label: fresh ? "询问乐器经手者" : "旧厨房知情人的秘密",
        minutes: 5, availableFrom: start, availableUntil: start + 10, maxUses: 1, costs: {},
        outcomes: [[{ ref: trace, root: fresh ? "instrument-signed-note" : "secret-old-note" }], []],
      },
      [inspect]: {
        actorId: 0, family: "evidence.inspect", label: "核对实际记录",
        minutes: 20, availableFrom: start, availableUntil: start + 60, maxUses: 1, costs: {},
        outcomes: [[{ ref: trace, root: fresh ? independent ? "instrument-stock" : "instrument-signed-note" : "old-stock" }], []],
      },
    },
    world: {},
    signals: { [trace]: { kind: "root", family: "handover.trace", label: "交接依据" } },
  };
}

function evidenceRule(catalog: PlayCatalog): PlayRuleV1 {
  const trace = Object.keys(catalog.signals)[0]!;
  return {
    version: 1, cause: catalog.cause, window: catalog.window, roles: Object.keys(catalog.roles),
    locals: { personalOldSources: { type: "roots", cap: 2 } },
    actions: Object.keys(catalog.actions).map(ref => ({ ref })), watch: [],
    on: [{ signal: trace, changes: [{ insertRoot: "personalOldSources" }] }],
    complete: { atLeast: ["personalOldSources", 2] },
    onDeadline: { partialIf: { has: "personalOldSources" }, else: "expired" }, maxDecisions: 2,
  };
}

function completedEvidence(catalog = evidenceCatalog()) {
  const rule = evidenceRule(catalog);
  const compiled = compilePlayRule(rule, catalog);
  if (!compiled.ok) throw new Error(compiled.errors.join(", "));
  let instance = createPlayInstance("old-private-episode", compiled.rule, catalog);
  for (const [index, ref] of Object.keys(catalog.actions).entries()) {
    const started = beginPlayAction(instance, ref, `secret-receipt-${index}`, instance.revision);
    if (!started.accepted) throw new Error(started.reason);
    const result = applyPlayReceipt(started.instance, {
      id: `secret-receipt-${index}`, cause: catalog.cause, window: catalog.window, actorId: 0,
      actionRef: ref, tick: started.instance.pending!.dueAt, signals: catalog.actions[ref]!.outcomes[0]!,
    });
    if (!result.accepted) throw new Error(result.reason);
    instance = result.instance;
  }
  expect(instance.status).toBe("complete");
  return instance;
}

describe("portable play recipes", () => {
  it("strips every old actor, location, root, cause, receipt and label, then rebinds the method to live evidence", () => {
    const recipe = extractPlayRecipe(completedEvidence())!;
    expect(recipe).toBeTruthy();
    const encoded = JSON.stringify(recipe);
    for (const secret of ["501", "kitchen", "keeper", "old-stock", "secret-old-note", "secret-receipt", "old-private", "秘密", "personalOldSources", "600", "660"]) {
      expect(encoded).not.toContain(secret);
    }
    expect(normalizePlayRecipe(JSON.parse(encoded))).toEqual(recipe);
    const fresh = evidenceCatalog(true);
    const rebound = rebindPlayRecipe(recipe, fresh)!;
    expect(rebound.rule.cause).toBe(fresh.cause);
    expect(rebound.rule.roles).toEqual(["librarian"]);
    expect(rebound.rule.actions.map(action => action.ref)).toEqual(["ask-about-instrument", "inspect-instrument-ledger"]);
    expect(createPlayInstance("new", rebound.rule, fresh).values).toEqual({ v1: [] });
    expect(rebindPlayRecipe(recipe, evidenceCatalog(true, false))).toBeUndefined();
    delete fresh.actions["inspect-instrument-ledger"];
    expect(rebindPlayRecipe(recipe, fresh)).toBeUndefined();
  });

  it("fails closed on uncompleted episodes, actor scope, imported progress, and recipe fields containing old identities", () => {
    const instance = completedEvidence();
    const recipe = extractPlayRecipe(instance)!;
    expect(extractPlayRecipe({ ...instance, status: "active" })).toBeUndefined();
    const extra = { ...recipe, receipts: instance.receipts };
    expect(normalizePlayRecipe(extra)).toBeUndefined();
    const malformed = structuredClone(recipe);
    malformed.rule.cause = instance.rule.cause;
    expect(normalizePlayRecipe(malformed)).toBeUndefined();
    const fresh = evidenceCatalog(true);
    fresh.actions["ask-about-instrument"]!.participantRoles = [];
    expect(rebindPlayRecipe(recipe, fresh)).toBeUndefined();
  });

  it("preserves resource sharing and NPC prerequisites when rebinding a joint preparation", () => {
    const catalog: PlayCatalog = {
      cause: "old", window: "old-window", startTick: 0, deadlineTick: 60,
      roles: { helper: 71 }, resources: { ingredients: 1, prep: 1 },
      resourceFamilies: { ingredients: "meal.ingredient", prep: "meal.prep-slot" },
      actions: {
        ask: { actorId: 0, participantRoles: ["helper"], family: "meal.request", label: "请人备料", minutes: 5, availableFrom: 0, availableUntil: 60, maxUses: 1, costs: {}, outcomes: [[{ ref: "agreed" }], []] },
        cook: { actorId: 0, family: "meal.cook", label: "做饭", minutes: 40, availableFrom: 0, availableUntil: 60, maxUses: 1, costs: { ingredients: 1 }, outcomes: [[{ ref: "cooked" }]] },
        prep: { actorId: 0, family: "meal.prep", label: "自己备料", minutes: 25, availableFrom: 0, availableUntil: 60, maxUses: 1, costs: { prep: 1 }, outcomes: [[{ ref: "ready" }]] },
      },
      world: { helperPrep: { actorId: 71, family: "meal.helper-prep", earliestTick: 10, latestTick: 10, maxUses: 1, costs: { prep: 1 }, afterAction: { ref: "ask", signal: "agreed" }, outcomes: [[{ ref: "ready" }], []] } },
      signals: { agreed: { kind: "fact", family: "meal.agreed" }, cooked: { kind: "fact", family: "meal.cooked" }, ready: { kind: "fact", family: "meal.ready" } },
    };
    const rule: PlayRuleV1 = { version: 1, cause: catalog.cause, window: catalog.window, roles: ["helper"], locals: { food: { type: "flag" }, ready: { type: "flag" } },
      actions: [{ ref: "ask" }, { ref: "cook" }, { ref: "prep" }], watch: ["ready"], on: [{ signal: "cooked", changes: [{ set: "food" }] }, { signal: "ready", changes: [{ set: "ready" }] }],
      complete: { all: [{ has: "food" }, { has: "ready" }] }, onDeadline: { else: "expired" }, maxDecisions: 3 };
    const checked = compilePlayRule(rule, catalog);
    expect(checked.ok).toBe(true);
    let instance = createPlayInstance("done", rule, catalog);
    for (const [ref, tick, signals] of [["ask", 5, [{ ref: "agreed" }]], ["cook", 45, [{ ref: "cooked" }]]] as const) {
      const started = beginPlayAction(instance, ref, ref, instance.revision);
      if (!started.accepted) throw new Error(started.reason);
      instance = started.instance;
      if (ref === "cook") {
        const work = applyPlayReceipt(instance, { cause: "old", window: "old-window", id: "help", tick: 10, actorId: 71, worldRef: "helperPrep", signals: [{ ref: "ready" }] });
        if (!work.accepted) throw new Error(work.reason);
        instance = work.instance;
      }
      const result = applyPlayReceipt(instance, { cause: "old", window: "old-window", id: ref, tick, actorId: 0, actionRef: ref, signals: [...signals] });
      if (!result.accepted) throw new Error(result.reason);
      instance = result.instance;
    }
    expect(instance.status).toBe("complete");
    const recipe = extractPlayRecipe(instance)!;
    const fresh = structuredClone(catalog);
    fresh.cause = "new";
    fresh.roles.helper = 92;
    fresh.world.helperPrep!.actorId = 92;
    expect(rebindPlayRecipe(recipe, fresh)).toBeDefined();
    fresh.world.helperPrep!.afterAction = undefined;
    expect(rebindPlayRecipe(recipe, fresh)).toBeUndefined();
    fresh.world.helperPrep!.afterAction = { ref: "ask", signal: "agreed" };
    fresh.world.helperPrep!.costs = { ingredients: 1 };
    expect(rebindPlayRecipe(recipe, fresh)).toBeUndefined();
  });
});
