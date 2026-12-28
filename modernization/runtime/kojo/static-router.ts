/** Shared synchronous entry points for Browser and KojoCache. Keep the
 * read-only, SUCCESS and interactive policies here, with one replay setup. */
import type {
  KojoLine, KojoFunctionResolution, KojoNode, KojoStagedEffect, KojoResolution,
  PendingKojoChoice,
} from "./types.js";
import { applyKojoEffects, canPresentSuccess, committableKojoEffects } from "./effects.js";
import { recordKojoResolve } from "./stats.js";
import { createGameStateKojoHostRegistry } from "./host-registry.js";
import { kojoSymbolsFor } from "./symbol-table.js";
import type { GameState } from "../state/game-state.js";
import type { Rng } from "../command/types.js";
import { dialogueStatus, finalizeResolution } from "./static/resolution.js";
import {
  type KojoFunctionControl, type KojoVmState, type KojoResolveContext, seedFishingLabel,
  hashResolvedString,
} from "./static/context.js";
import { renderLines } from "./static/render-lines.js";
import { type Choose, emit } from "./static/walk.js";
import { newFunctionControl } from "./static/call-frame.js";
import { readKojoClock } from "./kojo-clock.js";

export { hasActionableKojoNode } from "./static/resolution.js";
export type { KojoVmState, KojoResolveContext } from "./static/context.js";
export { isFunctionCallPredicateSupported, isFunctionCallValueSupported } from "./static/expressions.js";

/**
 * Walk a `KojoNode` tree and emit lines by evaluating predicates
 * against live `GameState`. Pure — no internal state, no side effects.
 *
 * The three player-as-caller `%CALLNAME:*%` tokens (`MASTER` / `PLAYER` /
 * `0`) are resolved here against `state.master.callName`, NOT at parse
 * time (see `text-renderer.ts`). The callee-side tokens
 * (`%CALLNAME:TARGET%` / `%CALLNAME:NN%` with N≠0) are still resolved
 * at parse time — each tree is per-chara so the baked callName never
 * varies.
 *
 * @param node  The parsed @-func body tree (from parser or cache).
 * @param charaNum  The character whose state predicates read from.
 * @param state  The live (post-settlement) `GameState`.
 * @param rng  Seeded RNG for deterministic `RAND` selection.
 * @param args  Optional `ARG` bindings for EVENT-arm kojo (`ARG`=args[0],
 *   `ARG:1`=args[1], …) — the sub-id passed by `KOJO_MESSAGE_SEND`.
 *   Unbound indices read as 0. Phase 8 朝夜挨拶.
 * @returns  Emitted dialogue lines in source order.
 */
export function resolveKojoNode(
  node: KojoNode,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[] = [],
  context: KojoResolveContext = {},
): KojoLine[] {
  return resolveKojoNodeDetailed(node, charaNum, state, rng, args, context).lines;
}

/** SUIKA and MUSHI_BATTLE functions return the last RESULTS string. Each
 * speaker gets a new register file. Their nested interactive branches cannot
 * hijack the game's control prompt or commit effects before an answer. */
export function resolveMinigameKojoNode(
  node: KojoNode, charaNum: number, stage: string, state: Readonly<GameState>, rng: Rng, argument = 0, bugName?: string,
): KojoResolution {
  const vm: KojoVmState = { locals: [], result: [] };
  // KOJO_MESSAGE.ERB:857 supplies the currently standing insect by value.
  if (bugName !== undefined) {
    vm.resolvedNamedStringLocals = { MUSHI_NAME: bugName };
    vm.namedStringLocals = { MUSHI_NAME: hashResolvedString(bugName) };
  }
  const { pending, ...result } = resolveKojoNodeWithChoices(node, charaNum, state, rng, [argument],
    [], { stringArgs: [stage], vm });
  if (result.status === "unsupported") return result;
  if (pending) return finalizeResolution([], [], new Set(), new Set(["interactive minigame response"]));
  const text = vm.resolvedStringResults?.[0]?.trim();
  if (!text) return result;
  const line: KojoLine = { form: "PRINTFORML", text: text.startsWith("「") ? text : "「" + text + "」", line: 0 };
  return finalizeResolution([...result.lines, line], result.effects, new Set(), new Set());
}

/** COMF480 sends the stage in ARGS, remaining lives in a named #DIM,
 * and the player's remaining lives in ARG:1. A later bet that requires
 * input cannot be finalized by a non-interactive battle result. */
export function resolveDanmakuKojoNode(
  node: KojoNode, charaNum: number, stage: string, state: Readonly<GameState>, rng: Rng,
  remaining: number, extra = 0, choices?: readonly number[],
): KojoResolution & { pending?: PendingKojoChoice | null } {
  if (stage !== "戦闘後" || !Number.isSafeInteger(remaining) || remaining < 0 ||
      !Number.isSafeInteger(extra) || extra < 0) {
    return finalizeResolution([], [], new Set(), new Set(["unsupported DANMAKU stage or lives"]));
  }
  const vm: KojoVmState = { locals: [], result: [], namedLocals: { 相手残機: remaining } };
  const { pending, ...result } = resolveKojoNodeWithChoices(node, charaNum, state, rng,
    [0, extra], choices ?? [], { commandNo: 480, stringArgs: [stage], vm });
  if (!pending) return result;
  if (choices) return { ...result, pending };
  return finalizeResolution([], [], new Set(), new Set(["DANMAKU requires player input"]));
}

/** Non-interactive EVENT 9 can expose the introduction, but cannot accept
 * a gift or pay a cost by implicitly selecting the first answer. */
export function resolveEventNode(
  node: KojoNode, charaNum: number, arm: number, state: Readonly<GameState>, rng: Rng, args: number[],
): KojoResolution {
  if (arm !== 9) return resolveKojoNodeDetailed(node, charaNum, state, rng, args);
  const { pending, ...resolution } = resolveKojoNodeWithChoices(node, charaNum, state, rng, args, []);
  return pending ? { ...resolution, effects: [], hostEvents: [] } : resolution;
}

export function resolveKojoNodeDetailed(
  node: KojoNode,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[] = [],
  context: KojoResolveContext = {},
): KojoResolution {
  const {
    returnValue: _returnValue,
    resultSlots: _resultSlots,
    ...resolution
  } = resolveKojoFunctionDetailed(node, charaNum, state, rng, args, context);
  return resolution;
}

/** One invocation owns its registers and private state. Undefined choices
 * request a non-interactive walk. An empty list pauses at the first menu. */
function walkKojo(
  node: KojoNode,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  choices: readonly number[] | undefined,
  context: KojoResolveContext,
): {
  finalized: KojoResolution;
  functionControl: KojoFunctionControl;
  effects: KojoStagedEffect[];
  pending: PendingKojoChoice | null;
} {
  const statsStartedAt = performance.now();
  const out: KojoLine[] = [];
  const unsupported = new Set<string>();
  const effects: KojoStagedEffect[] = [];
  const unsupportedEffects = new Set<string>();
  const functionControl = newFunctionControl();
  const workingState = context.probeReadonly
    ? state as GameState
    : applyKojoEffects(state, []);
  const vm = context.vm ?? {
    locals: [...(state.turnContext?.locals ?? [])],
    result: [...(state.turnContext?.result ?? [])],
    namedLocals: {},
  };
  seedFishingLabel(vm, state, charaNum, context.commandNo);
  const vmContext = {
    ...context,
    clock: context.clock ?? readKojoClock(state),
    execution: { steps: 0, calls: 0, jumps: 0 },
    evaluateLinked: (call: KojoNode, actual: readonly number[], scope: KojoResolveContext) => {
      // #FUNCTION may compute a numeric value, never solicit input, publish
      // output or mutate the enclosing result registers as a procedure.
      if (call.type !== "call" || !scope.vm) return { value: 0, unsupported: [
        call.type === "unsupported-effect" ? call.reason + ": " + call.raw : "invalid expression call",
      ] };
      const control = newFunctionControl();
      const messages = new Set<string>();
      const vm = { ...scope.vm, result: [...scope.vm.result], resolvedStringResults: { ...scope.vm.resolvedStringResults } };
      emit(call, charaNum, workingState, rng, actual, [], () => ({ stop: true, descend: null }),
        messages, [], messages, control, { ...scope, vm, expressionOnly: true, probeReadonly: true, effectSink: undefined });
      if (!control.touched) messages.add("missing result in " + call.name);
      return { value: control.resultSlots[0] ?? 0, unsupported: [...messages] };
    },
    callDepth: 0,
    symbols: context.symbols ?? kojoSymbolsFor(charaNum),
    hostRegistry: context.hostRegistry ?? createGameStateKojoHostRegistry({
      state: workingState,
      resolveCstr: context.resolveCstr
        ? (subject, key) => context.resolveCstr!(subject, key) ?? undefined
        : undefined,
    }),
    vm,
    effectSink: effects,
  };
  // Ordinary non-interactive rendering picks the first option. A SUCCESS
  // decision cannot assume consent or make a paid choice on the player's behalf.
  const resolveInput: Choose = (input) => {
    const acknowledgement = input.type === "choice" && input.options.length === 1 &&
      input.options[0]?.value === "" && input.options[0].label === "继续";
    if (context.commandSuccess && !acknowledgement) {
      unsupportedEffects.add("SUCCESS requires a player choice");
      return { descend: null, stop: true };
    }
    return { descend: input.options[0]?.body ?? null, stop: false };
  };
  let cursor = 0;
  let pending: PendingKojoChoice | null = null;
  const menuLabels: KojoLine[] = [];
  const choose: Choose = (menu, scope, currentArgs) => {
    if (choices === undefined) {
      if ((scope.frame || scope.callDepth) && !(menu.options.length === 1 && menu.options[0]?.value === "")) {
        unsupportedEffects.add("CALL requires a player choice");
        return { descend: null, stop: true };
      }
      return resolveInput(menu, scope, currentArgs);
    }
    // Use the same formatter for a displayed option and for a printed line.
    // Replay the labels before descending so seeded text helpers draw in
    // exactly the same order, without visiting any unchosen branch.
    const labels: KojoLine[] = [];
    renderLines(menu.options.map(({ label }) => ({
      text: label, form: "PRINTFORML", line: menu.line,
    })), charaNum, workingState, rng, currentArgs, labels, unsupported, effects, scope);
    menuLabels.push(...labels);
    if (cursor < choices.length) {
      const pick = choices[cursor++]!;
      const opt = menu.options[pick];
      if (!Number.isInteger(pick) || !opt || ("disabled" in opt && opt.disabled)) {
        unsupportedEffects.add("invalid dialogue choice");
        return { descend: null, stop: true };
      }
      if (scope.frame && scope.vm) {
        // CASE values are script data. UI indices only identify the chosen
        // button and can differ from the value consumed by subsequent code.
        const matcher = "matcher" in opt ? opt.matcher : undefined;
        const value = menu.type === "input" ? menu.values?.[pick] ?? opt.value ??
          (matcher?.kind === "equals" ? matcher.value : matcher?.kind === "truthy" ? 1 : 0) : opt.value;
        if (menu.type === "input" && menu.inputMode === "string") {
          (scope.vm.resolvedStringResults ??= {})[0] = String(value);
        } else if (value !== "") {
          if (!/^[+-]?\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
            unsupportedEffects.add("unsupported dialogue choice value");
            return { descend: null, stop: true };
          }
          scope.vm.result[0] = Number(value);
        }
      }
      return { descend: opt.body, stop: false };
    }
    pending = {
      options: labels.map(({ text }, index) => ({
        label: text,
        ...(menu.type === "choice" && menu.options[index]?.disabled && { disabled: true }),
      })),
      ...(menu.type === "input" ? { values: menu.values, inputMode: menu.inputMode } : {}),
      line: menu.line,
    };
    return { descend: null, stop: true };
  };
  emit(node, charaNum, workingState, rng, args, out, choose,
    unsupported, effects, unsupportedEffects, functionControl, vmContext);
  if (functionControl.jump) unsupportedEffects.add("unknown or inaccessible label " + functionControl.jump);
  const linked = node.type === "seq" && !!node.frame;
  if (linked && choices && cursor < choices.length) unsupportedEffects.add("unused dialogue choice");
  const finalized = finalizeResolution(
    out, linked && pending ? [] : committableKojoEffects(state, effects), unsupported, unsupportedEffects, pending, menuLabels,
  );
  if (node.type === "seq" && node.frame?.revision) finalized.sourceRevision = node.frame.revision;
  recordKojoResolve(performance.now() - statsStartedAt);
  return { finalized, functionControl, effects, pending };
}

export function resolveKojoFunctionDetailed(
  node: KojoNode,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[] = [],
  context: KojoResolveContext = {},
): KojoFunctionResolution {
  const { finalized, functionControl, effects } = walkKojo(node, charaNum, state, rng, args, undefined, context);
  if (node.type === "seq" && node.frame && finalized.status === "unsupported") {
    return { ...finalized, returnValue: 0, resultSlots: {} };
  }
  if (context.commandSuccess && finalized.status !== "unsupported" && !canPresentSuccess(state, effects)) {
    return { ...finalized, status: "gated", lines: [], effects: [], returnValue: 0, resultSlots: {} };
  }
  return {
    ...finalized,
    status: dialogueStatus(finalized.status, node, context.commandNo, functionControl.touched),
    returnValue: functionControl.returnValue,
    resultSlots: functionControl.resultSlots,
  };
}

/**
 * Interactive walk that supports mid-kojo player choices (KOJO-CHOICE-PLAN
 * P2). `choices` is the sequence of option indices the player has already
 * picked (in encounter order). The walk emits lines until it reaches a
 * `choice` node with no remaining pick, then PAUSES — returning the lines
 * so far plus a `pending` describing the options. Feed the picked index back
 * by appending it to `choices` and re-invoking with the **same seed** (the
 * walk is a pure replay: same state + same rng seed + longer `choices`).
 *
 * @returns `{ lines, pending }` — `pending` is null when the kojo ran to
 *   completion (no unresolved choice remained).
 */
export function resolveKojoNodeWithChoices(
  node: KojoNode,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[] = [],
  choices: readonly number[] = [],
  context: KojoResolveContext = {},
): import("./types.js").InteractiveKojoResolution {
  const { finalized, pending } = walkKojo(node, charaNum, state, rng, args, choices, context);
  return {
    status: dialogueStatus(finalized.status, node, context.commandNo),
    ...(finalized.sourceRevision && { sourceRevision: finalized.sourceRevision }),
    lines: finalized.lines,
    pending: finalized.status === "resolved" ? pending : null,
    effects: finalized.effects,
    unsupportedPredicates: finalized.unsupportedPredicates,
    unsupportedEffects: finalized.unsupportedEffects,
    diagnostics: finalized.diagnostics,
  };
}

/**
 * Resolve a character's `@M_KOJO_UPDATE_K{XX}` body interactively. The
 * update body is the author-authored setup Q&A fired from the shop
 * UPDATE menu (upstream `qol_update.ERB@UPDATE_OF_KOJO_ORIGIN`). Like
 * `resolveKojoNodeWithChoices`, this pauses on `choice`/`input` nodes
 * with no pre-supplied pick and surfaces a `pending` payload.
 */
export function resolveUpdateKojoInteractive(
  node: KojoNode,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  choices: readonly number[] = [],
  context: KojoResolveContext = {},
): import("./types.js").InteractiveKojoResolution {
  return resolveKojoNodeWithChoices(node, charaNum, state, rng, [], choices, context);
}
