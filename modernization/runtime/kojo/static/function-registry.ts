/** Lookup tables and shared argument handling for named authored functions. */
import type { KojoPredicate, KojoStagedEffect } from "../types.js";
import { DEFAULT_KOJO_SYMBOLS, resolveKojoSymbol } from "../symbol-table.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import type { KojoResolveContext, ValueEvaluation, PredicateEvaluation } from "./context.js";

// Registration order matters when a specific implementation replaces a
// compatibility binding. Only the registration functions write these tables.

type FunctionCallPredicateContext = {
  pred: Extract<KojoPredicate, { kind: "function-call" }>;
  charaNum: number;
  state: Readonly<GameState>;
  rng: Rng;
  args: readonly number[];
  context: KojoResolveContext;
  effects: KojoStagedEffect[];
};

export type FunctionCallPredicateHandler = (
  ctx: FunctionCallPredicateContext,
) => PredicateEvaluation;

const predicates: Record<string, FunctionCallPredicateHandler> = {};
export const FUNCTION_CALL_PREDICATE_REGISTRY: Readonly<typeof predicates> = predicates;

export function registerFunctionCallPredicate(
  name: string,
  handler: FunctionCallPredicateHandler,
): void {
  predicates[name.toUpperCase()] = handler;
}

/** A missing binding carries a diagnostic through to finalization, which
 * suppresses the entire response including any ELSE line and effects. */
export function evaluateFunctionCallPredicate(
  pred: Extract<KojoPredicate, { kind: "function-call" }>,
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
  effects: KojoStagedEffect[],
): PredicateEvaluation {
  const handler = FUNCTION_CALL_PREDICATE_REGISTRY[pred.name.toUpperCase()];
  if (!handler) return { value: false, unsupported: [`unknown-function:${pred.name}`] };
  return handler({ pred, charaNum, state, rng, args, context, effects });
}

/** Expressions also compare text results such as K40_WHERE_ABOUT() == "室外". */
export type FunctionCallValueHandler = (ctx: {
  name: string;
  args: readonly string[];
  charaNum: number;
  state: Readonly<GameState>;
  rng: Rng;
  /** Numeric arguments belonging to the active kojo call frame. */
  runtimeArgs?: readonly number[];
  context: KojoResolveContext;
}) => ValueEvaluation;

const values: Record<string, FunctionCallValueHandler> = {};
export const FUNCTION_CALL_VALUE_REGISTRY: Readonly<typeof values> = values;

export function registerFunctionCallValue(
  name: string,
  handler: FunctionCallValueHandler,
): void {
  values[name.toUpperCase()] = handler;
}

/** Resolve the small character-reference grammar used by direct numeric
 * helpers (`TARGET`, `MASTER`, numeric ids and `[[call-name]]`).  This is
 * intentionally local to value helpers: it does not turn arbitrary CALL
 * chains into an executable VM. */
export function resolveValueSubject(
  raw: string | undefined,
  charaNum: number,
  state: Readonly<GameState>,
  context: KojoResolveContext,
): number | null {
  const token = raw?.trim() ?? "";
  if (token === "" || token === "-1" || token === "TARGET" || token === "CHARA") {
    return charaNum === 0 || state.charas[charaNum] ? charaNum : null;
  }
  if (token === "MASTER" || token === "PLAYER" || token === "0") return 0;
  if (/^-?\d+$/.test(token)) {
    const id = Number(token);
    return id === 0 || state.charas[id] ? id : null;
  }
  if (token === "K17C_ID") return state.charas[17] ? 17 : null;
  const directAlias = context.subjectAliases?.[token];
  if (directAlias !== undefined) return directAlias === 0 || state.charas[directAlias] ? directAlias : null;
  const wrapped = /^\[\[([^\]\r\n]+)\]\]$/.exec(token);
  const name = wrapped?.[1] ?? token;
  if (wrapped) {
    const id = resolveKojoSymbol(context.symbols ?? DEFAULT_KOJO_SYMBOLS, "CHARA", name);
    if (id !== null && state.charas[id]) return id;
  }
  const aliasName = context.callNameAliases?.[token] ?? context.callNameAliases?.[name];
  const candidates = [state.master, ...Object.values(state.charas)];
  const normalized = (value: string): string => value.trim().replace(/\s+/g, "");
  const wanted = normalized(aliasName ?? name);
  const found = candidates.find((slot) =>
    [slot.name, slot.callName].some((candidate) => candidate !== undefined && (
      candidate === (aliasName ?? name) || normalized(candidate) === wanted
    )),
  );
  if (found) return found.charaNum;
  // A caller-provided name resolver may know an alias that is not present on
  // the sparse save slot. Match its rendered name against the same token.
  if (context.nameResolver) {
    const resolved = candidates.find((slot) => {
      const rendered = context.nameResolver?.(slot.charaNum);
      return rendered !== undefined && normalized(rendered) === wanted;
    });
    if (resolved) return resolved.charaNum;
  }
  return null;
}

export function resolveValueArgument(
  raw: string | undefined,
  index: number,
  runtimeArgs: readonly number[] | undefined,
  charaNum: number,
  state: Readonly<GameState>,
  context: KojoResolveContext,
): number | null {
  const token = raw?.trim() ?? "";
  const arg = /^ARG(?::(\d+))?$/.exec(token);
  if (arg) return runtimeArgs?.[Number(arg[1] ?? index)] ?? null;
  if (/^-?\d+$/.test(token)) return Number(token);
  const subject = resolveValueSubject(token, charaNum, state, context);
  return subject;
}

/** A helper used both as a value and IF condition must have one rule.
 * Missing arguments/owners stay observable and cannot unlock ELSE. */
export function registerNumericHelper(name: string, handler: FunctionCallValueHandler): void {
  registerFunctionCallValue(name, handler);
  registerFunctionCallPredicate(name, ({ pred, state, charaNum, rng, args, context }) => {
    const evaluated = handler({ name, args: pred.args, runtimeArgs: args, state, charaNum, rng, context });
    return { value: evaluated.value !== 0, unsupported: evaluated.unsupported };
  });
}

/** Sentinel `rng` for value-handler reuse. The character helpers don't
 *  actually roll dice; this exists only because the value-handler
 *  signature requires an `rng` parameter slot for future-proofing. */
export const DUMMY_RNG: Rng = {
  next: () => 0.5,
  int: (_max: number) => 0,
  pick: <T,>(arr: readonly T[]) => arr[0]!,
};

/** Only for handlers that read the character slot without using registers. */
export const EMPTY_CONTEXT: KojoResolveContext = {};
