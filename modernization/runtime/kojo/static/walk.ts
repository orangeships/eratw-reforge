/** Execute one static syntax tree in source order. A pause or return stops
 * traversal before later siblings can draw randomness or stage effects. */
import type { KojoLine, KojoNode, KojoStagedEffect, KojoStringValue } from "../types.js";
import { KAGEROU, previewKagerouRetrieval } from "../../state/kagerou.js";
import { applyKojoEffectsToDraft } from "../effects.js";
import { progressKey, readKojoProgress, validKojoProgress } from "../../state/kojo-progress.js";
import { pickPageSetting } from "../../state/diary.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { stagePersonalSuccess } from "../personal-success.js";
import {
  type KojoFunctionControl, type KojoResolveContext, localTargetLabel, localTargetOf, getVmLocal,
  setVmLocal, setVmStringLocal, getResolvedStringLocal, hashResolvedString,
} from "./context.js";
import { evaluateStringValue, evaluateValue, evaluatePredicate } from "./expressions.js";
import { renderLines } from "./render-lines.js";
import { stageEffect } from "./stage-effect.js";
import { runCallFrame } from "./call-frame.js";

const MAX_FOR_ITERATIONS = 128;

type MenuNode = Extract<KojoNode, { type: "choice" | "input" }>;
export type Choose = (menu: MenuNode, context: KojoResolveContext, args: readonly number[]) => { descend: KojoNode | null; stop: boolean };

/**
 * Walk a node, appending emitted lines to `out`. Returns `true` when the
 * walk should STOP early (a `choice` node paused for player input) so
 * enclosing `seq`/`if` stop emitting siblings after the pause point.
 * `choose` decides how each `choice` node resolves (flatten vs pause).
 */
export function emit(
  node: KojoNode,
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  out: KojoLine[],
  choose: Choose,
  unsupported: Set<string>,
  effects: KojoStagedEffect[],
  unsupportedEffects: Set<string>,
  functionControl: KojoFunctionControl,
  context: KojoResolveContext,
): boolean {
  if (context.execution && ++context.execution.steps > 65536) {
    unsupportedEffects.add("kojo instruction budget exceeded");
    return true;
  }
  if (context.expressionOnly && (node.type === "effect" || node.type === "choice" ||
      node.type === "input" || node.type === "lines" || node.type === "diary-page-setting")) {
    unsupportedEffects.add("forbidden " + node.type + " in #FUNCTION");
    return true;
  }
  switch (node.type) {
    case "call":
      return runCallFrame(node, charaNum, state, rng, args, functionControl, context, unsupportedEffects,
        (bound, child, scope) => emit(node.body, charaNum, state, rng, bound, out, choose,
          unsupported, effects, unsupportedEffects, child, scope));
    case "lines":
      renderLines(node.lines, charaNum, state, rng, args, out, unsupported, effects, context);
      return false;
    case "goto":
      if (!context.execution || ++context.execution.jumps > 512) {
        unsupportedEffects.add("GOTO: jump budget exceeded");
      } else functionControl.jump = node.label;
      return true;
    case "seq":
      if (node.frame && context.vm) {
        const vm = context.vm;
        for (const name of node.frame.numbers) {
          if (!Object.hasOwn(vm.namedLocals ?? {}, name)) setVmLocal(vm, { kind: "named", name }, 0);
        }
        for (const name of node.frame.strings) {
          if (Object.hasOwn(vm.resolvedNamedStringLocals ?? {}, name)) continue;
          const target = { kind: "named-string" as const, name };
          setVmStringLocal(vm, target, "");
          setVmLocal(vm, target, hashResolvedString(""));
        }
        context = { ...context, frame: node.frame };
      }
      for (let i = 0; i < node.children.length; i++) {
        const c = node.children[i]!;
        if (!emit(c, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context)) continue;
        const label = functionControl.jump;
        if (!label || !node.labels || !Object.hasOwn(node.labels, label)) return true;
        // Only jumps within this block or out to an enclosing block can
        // resume. A jump into a sibling branch cannot bypass its condition.
        i = node.labels[label]! - 1;
        delete functionControl.jump;
      }
      return false;
    case "if": {
      for (const arm of node.arms) {
        const evaluation = evaluatePredicate(arm.predicate, charaNum, state, rng, args, context, effects);
        for (const raw of evaluation.unsupported) unsupported.add(raw);
        // Continue only to collect diagnostics. finalizeResolution suppresses
        // the whole transcript when any predicate is unsupported, so an ELSE
        // arm can never impersonate an uncertain authored branch.
        if (evaluation.unsupported.length > 0) continue;
        if (evaluation.value) {
          return emit(arm.body, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
        }
      }
      return false; // no arm held (no ELSE) — emit nothing
    }
    case "rand": {
      if (node.cases.length === 0) return false;
      const idx = rng.int(node.cases.length);
      const picked = node.cases[idx] ?? node.cases[0]!;
      return emit(picked, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
    }
    case "select": {
      const selector = node.selector;
      const argument = selector.kind === "string_arg" ? context.stringArgs?.[selector.index] : undefined;
      const evaluated = argument === undefined
        ? evaluateValue(selector, charaNum, state, rng, args, context)
        : { value: hashResolvedString(argument), unsupported: [] };
      const selected = (node.stringSelector || selector.kind === "dish_name" || selector.kind === "dish_type") && evaluated.text !== undefined
        ? { ...evaluated, value: hashResolvedString(evaluated.text) } : evaluated;
      for (const entry of selected.unsupported) unsupported.add(`SELECTCASE: ${entry}`);
      if (selected.unsupported.length > 0) return false;
      const matched = node.cases.find((candidate) =>
        (candidate.values?.includes(selected.value) ?? false) ||
        candidate.ranges.some((range) =>
          (range.min === null || selected.value > range.min ||
            (range.minInclusive && selected.value === range.min)) &&
          (range.max === null || selected.value < range.max ||
            (range.maxInclusive && selected.value === range.max))
        ),
      );
      if (matched) {
        return emit(matched.body, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
      }
      if (node.defaultCase) {
        return emit(node.defaultCase, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
      }
      const deferred = node.cases.find((candidate) => candidate.values === null);
      if (deferred) unsupported.add(`SELECTCASE CASE ${deferred.raw}`);
      return false;
    }
    case "for": {
      const start = evaluateValue(node.start, charaNum, state, rng, args, context);
      const end = evaluateValue(node.end, charaNum, state, rng, args, context);
      const step = evaluateValue(node.step, charaNum, state, rng, args, context);
      const evaluations = [start, end, step];
      for (const evaluation of evaluations) {
        for (const entry of evaluation.unsupported) {
          unsupportedEffects.add(`FOR:${localTargetLabel(node.target)}: ${entry}`);
        }
      }
      if (evaluations.some((evaluation) => evaluation.unsupported.length > 0)) return false;
      if (!context.vm || ![start.value, end.value, step.value].every(Number.isSafeInteger)) {
        unsupportedEffects.add(`FOR:${localTargetLabel(node.target)}: non-integer or missing VM bounds`);
        return false;
      }
      if (step.value === 0) {
        unsupportedEffects.add(`FOR:${localTargetLabel(node.target)}: zero step`);
        return false;
      }
      const distance = step.value > 0 ? end.value - start.value : start.value - end.value;
      // Emuera FOR leaves the upper (or descending lower) bound out.
      // In particular FOR ... 0, MAXPANTS must only read slots 0..33.
      const iterations = Math.max(0, Math.ceil(distance / Math.abs(step.value)));
      // A roster walk may include more than 128 indexed slots in 4.980.
      // Keep the ordinary limit for arbitrary bounds, REPEAT and DO.
      // K60 variant 1 scans its fixed 1..143 roster in COM300. Keep the
      // bound narrow so an arbitrary nested loop cannot opt in to this budget.
      const parseeRoster = charaNum === 60 && context.commandNo === 300 && node.target.kind === "slot" &&
        node.target.index === 0 && start.value === 1 && end.value === 144 && step.value === 1;
      const budget = node.end.kind === "chara_count" || parseeRoster ? 256 : MAX_FOR_ITERATIONS;
      if (iterations > budget) {
        unsupportedEffects.add(`FOR:${localTargetLabel(node.target)}: iteration budget exceeded`);
        return false;
      }
      for (let iteration = 0; iteration < iterations; iteration++) {
        setVmLocal(context.vm, node.target, start.value + iteration * step.value);
        if (parseeRoster && !state.charas[1 + iteration]) continue;
        const stopped = emit(node.body, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
        if (functionControl.loopSignal === "break") {
          functionControl.loopSignal = null;
          return false;
        }
        if (functionControl.loopSignal === "continue") {
          functionControl.loopSignal = null;
          continue;
        }
        if (stopped) return true;
      }
      // NEXT increments before testing. BREAK and RETURN above keep the
      // index at which they stopped. Empty ranges still assign the start.
      setVmLocal(context.vm, node.target, start.value + iterations * step.value);
      return false;
    }
    case "repeat": {
      const count = evaluateValue(node.count, charaNum, state, rng, args, context);
      for (const entry of count.unsupported) {
        unsupportedEffects.add(`REPEAT: ${entry}`);
      }
      if (count.unsupported.length > 0) return false;
      if (!Number.isSafeInteger(count.value) || count.value < 0) {
        unsupportedEffects.add("REPEAT: non-negative integer count required");
        return false;
      }
      if (count.value > MAX_FOR_ITERATIONS) {
        unsupportedEffects.add("REPEAT: iteration budget exceeded");
        return false;
      }
      for (let iteration = 0; iteration < count.value; iteration++) {
        const stopped = emit(node.body, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl,
          { ...context, repeatCounters: [...(context.repeatCounters ?? []), iteration] });
        if (functionControl.loopSignal === "break") {
          functionControl.loopSignal = null;
          return false;
        }
        if (functionControl.loopSignal === "continue") {
          functionControl.loopSignal = null;
          continue;
        }
        if (stopped) return true;
      }
      return false;
    }
    case "while": {
      const outputStart = out.length;
      let firstIteration = true;
      for (let iteration = 0; iteration < MAX_FOR_ITERATIONS; iteration++) {
        if (!node.doWhile || !firstIteration) {
          const evaluation = evaluatePredicate(
            node.predicate,
            charaNum,
            state,
            rng,
            args,
            context,
            effects,
          );
          for (const entry of evaluation.unsupported) {
            unsupported.add(`WHILE: ${entry}`);
          }
          if (evaluation.unsupported.length > 0) {
            out.splice(outputStart);
            return false;
          }
          if (!evaluation.value) return false;
        }
        firstIteration = false;
        const stopped = emit(node.body, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
        if (functionControl.loopSignal === "break") {
          functionControl.loopSignal = null;
          return false;
        }
        if (functionControl.loopSignal === "continue") {
          functionControl.loopSignal = null;
          continue;
        }
        if (stopped) return true;
      }
      out.splice(outputStart);
      if (context.frame || context.callDepth) {
        unsupportedEffects.add("WHILE: iteration budget exceeded in CALL");
        return true;
      }
      // Author wrappers occasionally use `WHILE 1` as a search loop whose
      // exit depends on a dynamic FIND/RESULT side effect.  The static path
      // deliberately does not execute that compatibility VM; after the
      // bounded walk, discard the speculative loop body and continue with the
      // surrounding authored greeting instead of poisoning the whole route.
      return false;
    }
    case "break":
      functionControl.loopSignal = "break";
      return true;
    case "continue":
      functionControl.loopSignal = "continue";
      return true;
    case "choice":
    case "input": {
      let menu: MenuNode = node;
      if (node.type === "choice" && node.options.some(button => button.enabledWhen)) {
        const options = [];
        for (const button of node.options) {
          if (button.enabledWhen) {
            const result = evaluateValue(button.enabledWhen, charaNum, state, rng, args, context);
            if (result.unsupported.length || !Number.isFinite(result.value)) {
              unsupportedEffects.add("ASK_M availability @" + node.line + ": " + result.unsupported.join(", "));
              return true;
            }
            if (result.value < 0) continue;
            if (result.value === 0) {
              options.push({ ...button, disabled: true });
              continue;
            }
          }
          options.push(button);
        }
        if (!options.some(button => !button.disabled)) {
          unsupportedEffects.add("ASK_M has no selectable options @" + node.line);
          return true;
        }
        menu = { ...node, options };
      }
      const { descend, stop } = choose(menu, context, args);
      if (descend) return emit(descend, charaNum, state, rng, args, out, choose, unsupported, effects, unsupportedEffects, functionControl, context);
      return stop;
    }
    case "local-set": {
      let target = localTargetOf(node);
      if (node.clearArray && context.vm) {
        if (target.kind === "slot") context.vm.locals.fill(0);
        else if (target.kind === "string-slot") {
          context.vm.stringLocals?.fill(hashResolvedString(""));
          context.vm.resolvedStringLocals?.fill("");
        }
      }
      if (target.kind === "named-index") {
        const index = evaluateValue(target.index, charaNum, state, rng, args, context);
        for (const entry of index.unsupported) {
          unsupportedEffects.add(`${localTargetLabel(target)}: ${entry}`);
        }
        if (index.unsupported.length > 0 || !Number.isSafeInteger(index.value)) {
          if (index.unsupported.length === 0) {
            unsupportedEffects.add(`${localTargetLabel(target)}: invalid index ${index.value}`);
          }
          return false;
        }
        if (target.name === "LOCAL") {
          if (index.text !== undefined || index.value < 0 || index.value >= 1024) {
            unsupportedEffects.add("invalid indirect LOCAL index");
            return false;
          }
          target = { kind: "slot", index: index.value };
        } else {
          target = { kind: "named-index", name: target.name, index: { kind: "number", value: index.value } };
        }
      }
      const progressName = target.kind === "named" || target.kind === "named-string" ? target.name : undefined;
      const scratch = progressName && (context.frame?.strings.includes(progressName) || context.frame?.numbers.includes(progressName));
      const key = !scratch && !context.expressionOnly && progressName && progressKey(state, charaNum, progressName);
      if (key && progressName && context.vm) {
        const prior = readKojoProgress(state, charaNum, progressName);
        if (typeof prior === "number" && !Object.hasOwn(context.vm.namedLocals ?? {}, progressName)) {
          setVmLocal(context.vm, target, prior);
        } else if (typeof prior === "string" && getResolvedStringLocal(context.vm, target) === undefined) {
          setVmStringLocal(context.vm, target, prior);
          setVmLocal(context.vm, target, hashResolvedString(prior));
        }
      }
      const remember = (value: string | number) => {
        if (!key || context.probeReadonly) return;
        if (!validKojoProgress(charaNum, key, value)) { unsupportedEffects.add("invalid dialogue register " + key); return; }
        const effect: KojoStagedEffect = { kind: "dialogue-progress", charaNum, key, value, line: node.line };
        effects.push(effect);
        applyKojoEffectsToDraft(state, [effect]);
      };
      // String targets (`LOCALS[:N]` / `#DIMS name`) accept three shapes:
      //   - a string/template/cstr RHS → evaluate via `evaluateStringValue`
      //     and write the real string into the parallel slot.
      //   - a numeric/string_local RHS (e.g. `LOCALS:1 = LOCALS`) → keep
      //     the existing numeric path so SELECTCASE matching still sees
      //     a consistent hash token; the resolved-string slot is not
      //     updated in this case (the source string lives elsewhere).
      if (
        target.kind === "string-result" ||
        target.kind === "string-slot" ||
        target.kind === "named-string"
      ) {
        const valueKind = (node.value as { kind: string }).kind;
        if (
          valueKind === "string" ||
          valueKind === "string-template" ||
          valueKind === "cstr"
        ) {
          if (!context.vm) {
            unsupportedEffects.add(`${localTargetLabel(target)} without VM`);
            return false;
          }
          const evaluated = evaluateStringValue(
            node.value as KojoStringValue,
            charaNum,
            state,
            rng,
            args,
            context,
          );
          for (const entry of evaluated.unsupported) {
            unsupportedEffects.add(`${localTargetLabel(target)}: ${entry}`);
          }
          if (evaluated.unsupported.length > 0) return false;
          const next = node.op === "set"
            ? evaluated.value
            : (getResolvedStringLocal(context.vm, target) ?? "") + evaluated.value;
          setVmStringLocal(context.vm, target, next);
          // Keep the hash slot populated for SELECTCASE matching — use a
          // deterministic token so CASE 跳蛋 keeps matching the same value.
          const hash = hashResolvedString(next);
          setVmLocal(context.vm, target, hash);
          remember(next);
          return false;
        }
        // Non-string RHS → fall through to the existing numeric path
        // below so SELECTCASE keeps working. The numeric `evaluateValue`
        // already returns a fail-closed diagnostic for string-template
        // mis-routes.
      }
      const evaluated = evaluateValue(
        node.value,
        charaNum,
        state,
        rng,
        args,
        context,
      );
      for (const entry of evaluated.unsupported) {
        unsupportedEffects.add(`${localTargetLabel(target)}: ${entry}`);
      }
      if (evaluated.unsupported.length > 0 || !context.vm) return false;
      const current = getVmLocal(context.vm, target);
      const next = node.op === "set"
        ? evaluated.value
        : node.op === "divide"
          ? (evaluated.value === 0 ? current : Math.trunc(current / evaluated.value))
          : current + evaluated.value;
      setVmLocal(context.vm, target, next);
      remember(next);
      return false;
    }
    case "result-set": {
      const evaluated = evaluateValue(
        node.value,
        charaNum,
        state,
        rng,
        args,
        context,
      );
      for (const entry of evaluated.unsupported) {
        unsupportedEffects.add(`RESULT:${node.index}: ${entry}`);
      }
      if (evaluated.unsupported.length > 0) return false;
      // INPUT and ASK_M change the live register without emitting a
      // result-set node. An earlier assignment must not shadow the choice.
      const current = context.frame ? context.vm?.result[node.index] : functionControl.resultSlots[node.index];
      const resultValue = node.op === "set" ? evaluated.value : (current ?? 0) + evaluated.value;
      functionControl.resultSlots[node.index] = resultValue;
      if (context.vm) context.vm.result[node.index] = resultValue;
      functionControl.touched = true;
      return false;
    }
    case "return": {
      const evaluated = evaluateValue(
        node.value,
        charaNum,
        state,
        rng,
        args,
        context,
      );
      for (const entry of evaluated.unsupported) {
        unsupportedEffects.add(`RETURN: ${entry}`);
      }
      if (evaluated.unsupported.length > 0) return true;
      if (node.extra) {
        const rest = node.extra.map(value => evaluateValue(value, charaNum, state, rng, args, context));
        for (const entry of rest) for (const detail of entry.unsupported) unsupportedEffects.add("RETURN: " + detail);
        if (rest.some(entry => entry.unsupported.length)) return true;
        rest.forEach((entry, i) => {
          functionControl.resultSlots[i + 1] = entry.value;
          if (context.vm) context.vm.result[i + 1] = entry.value;
        });
      }
      functionControl.returnValue = evaluated.value;
      if (context.vm) context.vm.result[0] = evaluated.value;
      functionControl.returned = true;
      functionControl.touched = true;
      return true;
    }
    case "diary-page-setting": {
      const chara = evaluateValue(node.chara, charaNum, state, rng, args, context);
      const page = evaluateValue(node.page, charaNum, state, rng, args, context);
      for (const entry of [...chara.unsupported, ...page.unsupported]) {
        unsupportedEffects.add(`CHARA_DIARY_PAGESETTING: ${entry}`);
      }
      if (chara.unsupported.length > 0 || page.unsupported.length > 0) return false;
      if (!Number.isSafeInteger(chara.value) || chara.value < 0 || !Number.isSafeInteger(page.value) || page.value <= 0) {
        unsupportedEffects.add("CHARA_DIARY_PAGESETTING: numeric chara/page required");
        return false;
      }
      const picked = pickPageSetting(state, chara.value, page.value);
      if (picked.slot > 0 && !context.probeReadonly) {
        const staged: KojoStagedEffect = {
          kind: "set",
          target: { ns: "PAGESET", scope: chara.value, id: picked.slot },
          value: page.value,
          line: node.line,
        };
        effects.push(staged);
        Object.assign(state, picked.state);
      }
      functionControl.touched = true;
      return false;
    }
    case "effect": {
      if (node.effect.kind === "kagerou-retrieve") {
        const offer = charaNum === KAGEROU && context.commandNo === 300 ? previewKagerouRetrieval(state, rng) : undefined;
        if (!offer) {
          unsupportedEffects.add("K63_RETRIEVE: invalid owner, command or trap");
          return false;
        }
        for (const text of offer.lines) out.push({ text, form: text.startsWith("「") ? "PRINTFORML" : "PRINTFORMDL", line: node.effect.line });
        if (!context.probeReadonly) {
          const staged = { ...node.effect, receipt: offer.receipt };
          effects.push(staged);
          applyKojoEffectsToDraft(state, [staged]);
        }
        return false;
      }
      if (node.effect.kind === "personal-success") {
        const changes = stagePersonalSuccess(node.effect, charaNum, state, rng);
        if (!changes) unsupportedEffects.add("invalid owner or command for " + node.effect.helper);
        else if (!context.probeReadonly) {
          effects.push(...changes);
          applyKojoEffectsToDraft(state, changes);
        }
        return false;
      }
      const staged = stageEffect(node.effect, charaNum, state, rng, args, context);
      if (staged.effect && !context.probeReadonly) {
        effects.push(staged.effect);
        applyKojoEffectsToDraft(state, [staged.effect]);
      }
      for (const entry of staged.unsupported) unsupportedEffects.add(entry);
      return false;
    }
    case "unsupported-effect":
      unsupportedEffects.add(`${node.reason}: ${node.raw}`);
      return false;
  }
}
