/** ERB procedure calls share RESULT/RESULTS and the transaction draft but
 * own their argument bindings, local slots, loop control and RETURN. */
import type { KojoCallBinding, KojoNode } from "../types.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import {
  hashResolvedString, setVmLocal, setVmStringLocal, type KojoFunctionControl,
  type KojoResolveContext, type KojoVmState,
} from "./context.js";
import { evaluateStringValue, evaluateValue } from "./expressions.js";

export function newFunctionControl(): KojoFunctionControl {
  return { returned: false, touched: false, returnValue: 0, resultSlots: {}, loopSignal: null };
}

type CallTrace = (name: string, line: number, depth: number) => void;
let trace: CallTrace | undefined;

/** Synchronous audit scope. Observe entered frames, including repeated calls,
 * without storing a callback on a save or reporting unvisited branches. */
export function withKojoCallTrace<T>(observer: CallTrace, evaluate: () => T): T {
  const previous = trace;
  trace = observer;
  try { return evaluate(); }
  finally { trace = previous; }
}

type Argument = { value: number | string; unsupported: string[] };

function evaluateArgument(
  actual: KojoCallBinding["value"], charaNum: number, state: GameState, rng: Rng,
  args: readonly number[], context: KojoResolveContext,
): Argument {
  switch (actual.kind) {
    case "string_literal": return { value: actual.value, unsupported: [] };
    case "string_arg": return { value: context.stringArgs?.[actual.index] ?? "", unsupported: [] };
    case "string_local": return { value: context.vm?.resolvedStringLocals?.[actual.index] ?? "", unsupported: [] };
    case "string-template": return evaluateStringValue(actual, charaNum, state, rng, args, context);
    default: {
      const evaluated = evaluateValue(actual, charaNum, state, rng, args, context);
      return { value: evaluated.text ?? evaluated.value, unsupported: evaluated.unsupported };
    }
  }
}

export function runCallFrame(
  node: Extract<KojoNode, { type: "call" }>,
  charaNum: number, state: GameState, rng: Rng, args: readonly number[],
  caller: KojoFunctionControl, context: KojoResolveContext, errors: Set<string>,
  run: (args: readonly number[], control: KojoFunctionControl, context: KojoResolveContext) => boolean,
): boolean {
  const reject = (reason: string) => {
    errors.add("CALL " + node.name + " @" + node.line + ": " + reason);
    return true;
  };
  const parent = context.vm;
  const budget = context.execution;
  const depth = (context.callDepth ?? 0) + 1;
  if (!parent || !budget) return reject("missing caller frame");
  if (depth > 32 || ++budget.calls > 2048) return reject("call budget exceeded");
  const vm: KojoVmState = {
    locals: [], result: parent.result, resolvedStringResults: parent.resolvedStringResults ??= {},
    namedLocals: Object.create(null), namedStringLocals: Object.create(null),
    namedArrays: Object.create(null), resolvedNamedStringLocals: Object.create(null),
  };
  const numeric: number[] = [];
  const strings: string[] = [];
  for (const { target, value } of node.bindings) {
    const actual = evaluateArgument(value, charaNum, state, rng, args, context);
    if (actual.unsupported.length) return reject(actual.unsupported.join(", "));
    if ("index" in target && (!Number.isSafeInteger(target.index) || target.index < 0 || target.index >= 1024)) {
      return reject("invalid argument slot");
    }
    if (typeof actual.value === "string") {
      if (target.kind === "args") strings[target.index] = actual.value;
      else if (target.kind === "named-string") {
        const local = { kind: "named-string" as const, name: target.name };
        setVmStringLocal(vm, local, actual.value);
        setVmLocal(vm, local, hashResolvedString(actual.value));
      } else return reject("expected a number");
    } else {
      if (!Number.isFinite(actual.value)) return reject("invalid number");
      if (target.kind === "arg") numeric[target.index] = actual.value;
      else if (target.kind === "named") setVmLocal(vm, { kind: "named", name: target.name }, actual.value);
      else return reject("expected a string");
    }
  }
  const control = newFunctionControl();
  trace?.(node.name, node.line, depth);
  const stopped = run(numeric, control, { ...context, vm, stringArgs: strings, repeatCounters: [], callDepth: depth });
  if (context.expressionOnly && !control.returned) return reject("missing RETURNF");
  if (control.jump) return reject("unknown or inaccessible label " + control.jump);
  if (control.loopSignal) return reject("loop control escaped the callee");
  if (stopped && !control.returned) return true; // pending input or failure propagates
  Object.assign(caller.resultSlots, control.resultSlots);
  // A procedure falling off the end behaves like a plain RETURN.
  caller.resultSlots[0] = parent.result[0] = control.returnValue;
  caller.touched = true;
  return false;
}
