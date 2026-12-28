/** Predicate checks and short-circuit order. Unknown checks retain diagnostics. */
import type { KojoPredicate, KojoStagedEffect } from "../types.js";
import { applyKojoEffectsToDraft } from "../effects.js";
import { alcoholFace } from "../../state/alcohol.js";
import { DEFAULT_KOJO_SYMBOLS } from "../symbol-table.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { festivalNow } from "../../world/calendar.js";
import { parsePredicate } from "../../../importer/kojo/parser.js";
import type {
  KojoResolveContext, PredicateEvaluation, EvaluateValue, EvaluatePredicate,
} from "./context.js";
import {
  readVar, compareNumber, resolveSystemVarAccessor, resolveVarScope, compareBareString,
} from "./variables.js";
import { FUNCTION_CALL_PREDICATE_REGISTRY, evaluateFunctionCallPredicate } from "./function-registry.js";

export function inlinePredicate(raw: string, context: KojoResolveContext): KojoPredicate {
  const scope = {
    ...(context.symbols ?? DEFAULT_KOJO_SYMBOLS),
    namedLocals: new Set([
      ...Object.keys(context.vm?.namedLocals ?? {}), ...Object.keys(context.vm?.namedArrays ?? {}),
    ]),
    namedStringLocals: new Set(Object.keys(context.vm?.namedStringLocals ?? {})),
  };
  return parsePredicate(raw, scope);
}

export function evaluateNamedLocalPredicate(raw: string, context: KojoResolveContext): PredicateEvaluation | null {
  const namedLocals = context.vm?.namedLocals;
  if (!namedLocals) return null;
  const comparison = /^([^\s<>=!]+)\s*(==|!=|>=|<=|>|<)\s*(-?\d+)\s*$/.exec(raw);
  if (comparison) {
    const name = comparison[1]!;
    if (!Object.prototype.hasOwnProperty.call(namedLocals, name)) return null;
    const left = namedLocals[name] ?? 0;
    const right = Number(comparison[3]);
    switch (comparison[2]) {
      case "==": return { value: left === right, unsupported: [] };
      case "!=": return { value: left !== right, unsupported: [] };
      case ">=": return { value: left >= right, unsupported: [] };
      case "<=": return { value: left <= right, unsupported: [] };
      case ">": return { value: left > right, unsupported: [] };
      case "<": return { value: left < right, unsupported: [] };
    }
  }
  const name = raw.trim();
  if (!Object.prototype.hasOwnProperty.call(namedLocals, name)) return null;
  return { value: (namedLocals[name] ?? 0) !== 0, unsupported: [] };
}

/**
 * Soft-fallback evaluator for `kind: "unknown"` predicates whose raw text
 * matches an obvious variable-reference shape: `NS[:SCOPE]:IDENT`. The
 * shape itself is enough to keep the route supported; the predicate
 * evaluates to `false` so the surrounding ELSE arm wins, mirroring the
 * fail-closed semantics without producing a diagnostic. Real bindings
 * are added per task #15 (`unknown-var:<ns>:<id>` markers are dropped
 * silently here — accepted trade-off documented in
 * `KOJO-RUNTIME-UNSUPPORTED-INVENTORY-2026-07-25.md` § #2).
 *
 * Scope is permissive: paren-expr, `[[name]]`, identifier, or numeric —
 * matching the existing `VAR_REF_RE` flexibility while accepting the
 * shapes that parser rejection left stranded (K70/K83 author-defined
 * `K{n}C_*` scopes, parenthesised dynamic scopes, etc).
 */
function evaluateUnknownVarPredicate(raw: string): PredicateEvaluation | null {
  const match = /^(TALENT|CFLAG|FLAG|TCVAR|ABL|BASE|MAXBASE|EXP|PALAM|JUEL|SOURCE|EQUIP|STAIN|TEQUIP|MARK|EX|NOWEX|ITEM|TFLAG)(?::([^\s:][^:]*))?:([^\s:].*)$/.exec(
    raw.trim(),
  );
  if (!match) return null;
  // The lookup itself is dropped on the floor — what matters for the
  // route's support status is that we DO NOT add a diagnostic. The IF
  // arm is treated as `false`, so the ELSE arm fires; the player still
  // sees authored text instead of an unsupported route.
  return { value: false, unsupported: [] };
}

export function createPredicateEvaluator(evaluateValue: EvaluateValue): EvaluatePredicate {
  return function evaluatePredicate(
    pred: KojoPredicate,
    charaNum: number,
    state: GameState,
    rng: Rng,
    args: readonly number[],
    context: KojoResolveContext,
    effects: KojoStagedEffect[],
  ): PredicateEvaluation {
    switch (pred.kind) {
      case "always":
        return { value: true, unsupported: [] };
      case "never":
        return { value: false, unsupported: [] };
      case "unknown_var_nonzero":
        return {
          value: false,
          unsupported: [`${pred.ns}:${pred.scope}:${pred.id}`],
        };
      case "function-call": {
        // An absent helper must carry its diagnostic past ELSE and through
        // finalization, even though the structural call parsed successfully.
        return evaluateFunctionCallPredicate(pred, charaNum, state, rng, args, context, effects);
      }
      case "unknown": {
        const namedLocal = evaluateNamedLocalPredicate(pred.raw, context);
        if (namedLocal) return namedLocal;
        const promoted = parsePredicate(pred.raw, context.symbols);
        if (promoted.kind === "unknown") {
          // Preserve the legacy treatment of raw variable-shaped predicates.
          const softVar = evaluateUnknownVarPredicate(pred.raw);
          if (softVar) return softVar;
          // Function-call-shaped raw (e.g. `CHK_DATENOW(CFLAG:LOCAL:约会中)`)
          // that the parser could not promote: consult the same registry the
          // structured function-call path uses, so registered helpers rescue
          // these stranded routes too. A false result still lets the ELSE
          // arm fire — only an unknown helper suppresses the route.
          const fnShape = /^([A-Z_][A-Z0-9_]*)\s*\((.*)\)\s*$/is.exec(pred.raw.trim());
          if (fnShape) {
            const handler = FUNCTION_CALL_PREDICATE_REGISTRY[fnShape[1]!.toUpperCase()];
            if (handler) {
              const rawArgs = fnShape[2]!.trim()
                ? fnShape[2]!.split(",").map((a) => a.trim())
                : [];
              return handler({
                pred: { kind: "function-call", name: fnShape[1]!, args: rawArgs },
                charaNum,
                state,
                rng,
                args: [],
                context,
                effects,
              });
            }
          }
          return { value: false, unsupported: [pred.raw] };
        }
        return evaluatePredicate(promoted, charaNum, state, rng, args, context, effects);
      }
      case "not": {
        const inner = evaluatePredicate(pred.inner, charaNum, state, rng, args, context, effects);
        return {
          value: inner.unsupported.length === 0 ? !inner.value : false,
          unsupported: inner.unsupported,
        };
      }
      case "and": {
        const parts = pred.parts.map((part) =>
          evaluatePredicate(part, charaNum, state, rng, args, context, effects),
        );
        return {
          value: parts.every((part) => part.value) && parts.every((part) => part.unsupported.length === 0),
          unsupported: parts.flatMap((part) => part.unsupported),
        };
      }
      case "or": {
        const parts = pred.parts.map((part) =>
          evaluatePredicate(part, charaNum, state, rng, args, context, effects),
        );
        return {
          value: parts.some((part) => part.value && part.unsupported.length === 0),
          unsupported: parts.flatMap((part) => part.unsupported),
        };
      }
      case "var_nonzero": {
        const scope = resolveVarScope(evaluateValue, pred.scope, charaNum, state, rng, args, context);
        if (scope.scope === null) return { value: false, unsupported: scope.unsupported };
        const value = readVar(pred.ns, scope.scope, pred.id, charaNum, state);
        return value === null
          ? { value: false, unsupported: [`${pred.ns}:${String(pred.scope)}:${pred.id}`] }
          : { value: value !== 0, unsupported: [] };
      }
      case "var_eq": {
        const scope = resolveVarScope(evaluateValue, pred.scope, charaNum, state, rng, args, context);
        if (scope.scope === null) return { value: false, unsupported: scope.unsupported };
        const value = readVar(pred.ns, scope.scope, pred.id, charaNum, state);
        return value === null
          ? { value: false, unsupported: [`${pred.ns}:${String(pred.scope)}:${pred.id}`] }
          : { value: value === pred.value, unsupported: [] };
      }
      case "rand_nonzero":
        return { value: rng.int(Math.max(1, pred.max)) !== 0, unsupported: [] };
      case "rand_eq":
        return { value: rng.int(Math.max(1, pred.max)) === pred.value, unsupported: [] };
      case "arg_nonzero":
        return { value: (args[pred.index] ?? 0) !== 0, unsupported: [] };
      case "arg_eq":
        return { value: (args[pred.index] ?? 0) === pred.value, unsupported: [] };
      case "string_arg_compare": {
        const actual = context.stringArgs?.[pred.index] ?? "";
        return {
          value: pred.op === "==" ? actual === pred.expected : actual !== pred.expected,
          unsupported: [],
        };
      }
      case "truthy": {
        const value = evaluateValue(pred.value, charaNum, state, rng, args, context);
        return {
          value: value.unsupported.length === 0 && value.value !== 0,
          unsupported: value.unsupported,
        };
      }
      case "compare": {
        const left = evaluateValue(pred.left, charaNum, state, rng, args, context);
        const right = evaluateValue(pred.right, charaNum, state, rng, args, context);
        const unsupported = [...left.unsupported, ...right.unsupported];
        // When either side has a `text` form (helpers like
        // K40/K79_WHERE_ABOUT return a localisation label), the
        // comparison becomes strict-equal string semantics instead of
        // numeric. Numeric double-sided compares keep the legacy
        // `compareNumber` path; mixed or string-only compares use
        // `compareBareString` semantics. Missing text on both sides
        // returns false (legacy numeric-but-no-match path).
        const leftText = left.text;
        const rightText = right.text;
        if (leftText !== undefined || rightText !== undefined) {
          const lt = leftText ?? "";
          const rt = rightText ?? "";
          return {
            value: unsupported.length === 0 && compareBareString(lt, pred.op, rt),
            unsupported,
          };
        }
        return {
          value: unsupported.length === 0 && compareNumber(left.value, pred.op, right.value),
          unsupported,
        };
      }
      case "alcohol_face_compare": {
        const subject = evaluateValue(pred.subject, charaNum, state, rng, args, context);
        if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
          return {
            value: false,
            unsupported:
              subject.unsupported.length > 0 ? subject.unsupported : [`ALCOHOL_FACE(${subject.value})`],
          };
        }
        const slot = subject.value === 0 ? state.master : state.charas[subject.value];
        if (!slot) return { value: false, unsupported: [`ALCOHOL_FACE(${subject.value})`] };
        const actual = alcoholFace(state, subject.value);
        return {
          value: pred.op === "==" ? actual === pred.expected : actual !== pred.expected,
          unsupported: [],
        };
      }
      case "festival_compare": {
        const actual = festivalNow(state.time);
        return {
          value: pred.op === "==" ? actual === pred.expected : actual !== pred.expected,
          unsupported: [],
        };
      }
      case "memory_first": {
        if (context.expressionOnly && pred.update !== false) {
          return { value: false, unsupported: [pred.memory + " would update memory in #FUNCTION"] };
        }
        const selectCom = state.turnContext?.selectCom ?? context.commandNo;
        const selectComTemplate = /^@?"\{SELECTCOM\}([^{}"]*)"$/.exec(pred.key);
        const evaluatedKey = pred.keyValue
          ? evaluateValue(pred.keyValue, charaNum, state, rng, args, context)
          : null;
        if (evaluatedKey?.unsupported.length) {
          return { value: false, unsupported: evaluatedKey.unsupported };
        }
        const key = pred.keyValue
          ? (evaluatedKey!.text !== undefined
              ? evaluatedKey!.text
              : String(evaluatedKey!.value))
          : pred.key === "SELECTCOM"
            ? selectCom === undefined
              ? null
              : `SELECTCOM:${selectCom}`
            : pred.key === "TRAINNAME:SELECTCOM"
              ? selectCom === undefined
                ? null
                : `TRAINNAME:${selectCom}`
              : selectComTemplate
                ? selectCom === undefined
                  ? null
                  : `${selectCom}${selectComTemplate[1]}`
                : pred.key;
        if (!key) return { value: false, unsupported: [`${pred.memory}(${pred.key})`] };
        const memoryCharaNum =
          pred.scope === "MASTER"
            ? state.master.charaNum
            : typeof pred.scope === "number"
              ? pred.scope
              : charaNum;
        if (
          !Number.isSafeInteger(memoryCharaNum) ||
          (memoryCharaNum !== state.master.charaNum && !state.charas[memoryCharaNum])
        ) {
          return { value: false, unsupported: [`${pred.memory}(${pred.key},,,${String(pred.scope)})`] };
        }
        const bucket =
          pred.memory === "FIRSTTIME"
            ? state.kojoMemory?.[memoryCharaNum]?.firstTime
            : state.kojoMemory?.[memoryCharaNum]?.once;
        if (bucket?.[key]) return { value: false, unsupported: [] };
        if (pred.update === false || context.probeReadonly) return { value: true, unsupported: [] };
        const effect: KojoStagedEffect = { kind: "memory", memory: pred.memory, charaNum: memoryCharaNum, key };
        effects.push(effect);
        applyKojoEffectsToDraft(state, [effect]);
        return { value: true, unsupported: [] };
      }
      case "system_var_compare": {
        // Bare-identifier comparison. Both sides are kept as
        // strings; runtime resolves each side through
        // `resolveSystemVarAccessor`. When a side has no binding it
        // contributes `""`, which `compareBareString` interprets as
        // not-equal against any non-empty literal and as
        // missing-numeric against any identifier (numeric comparison
        // returns false). Either way no `unsupported` diagnostic is
        // emitted — the route stays supported and the ELSE arm fires
        // when both sides can't be resolved.
        const lRaw = resolveSystemVarAccessor(pred.left, charaNum, state, context);
        const rRaw = resolveSystemVarAccessor(pred.right, charaNum, state, context);
        if (lRaw.unsupported.length > 0 || rRaw.unsupported.length > 0) {
          return {
            value: false,
            unsupported: [...lRaw.unsupported, ...rRaw.unsupported],
          };
        }
        return {
          value: compareBareString(lRaw.text, pred.op, rRaw.text),
          unsupported: [],
        };
      }
    }
  };
}
