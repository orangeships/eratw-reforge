/** Registers, local slots and callable expression contracts for a single walk. */
import type { KojoLocalTarget, KojoNode, KojoPredicate, KojoStagedEffect, KojoValue } from "../types.js";
import type { KojoNameResolver } from "../text-renderer.js";
import { getTflag, TFLAG_ID } from "../../state/tflag.js";
import type { KojoHostRegistry } from "../host-registry.js";
import type { KojoSymbolTables } from "../symbol-table.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";

export interface KojoFunctionControl {
  returned: boolean;
  touched: boolean;
  returnValue: number;
  resultSlots: Record<number, number>;
  loopSignal: "break" | "continue" | null;
  jump?: string;
}

export interface KojoVmState {
  /** Numeric LOCAL slots scoped to this single kojo walk. */
  locals: number[];
  /** Numeric RESULT slots scoped to this single kojo walk. */
  result: number[];
  /** Explicit #DIM function locals. Never persisted into turn context. */
  namedLocals?: Record<string, number>;
  namedArrays?: Record<string, Record<number, number>>;
  /** String locals encoded as deterministic parse-time comparison tokens.
   *  Used by SELECTCASE matching against authored `CASE "..."` labels. */
  stringLocals?: number[];
  namedStringLocals?: Record<string, number>;
  /** Real-string mirror of `stringLocals` for `%LOCALS:N%` emit-time
   *  substitution via `substituteKojoStringLocals`. Written in parallel
   *  with the hash-token slot at every `local-set` so SELECTCASE keeps
   *  working unchanged. */
  resolvedStringLocals?: string[];
  resolvedNamedStringLocals?: Record<string, string>;
  resolvedStringResults?: Record<number, string>;
}

export interface KojoResolveContext {
  /** One execution budget across nested helpers and loops. Never saved. */
  execution?: { steps: number; calls: number; jumps: number };
  evaluateLinked?: (node: KojoNode, args: readonly number[], context: KojoResolveContext) => ValueEvaluation;
  expressionOnly?: boolean;
  frame?: Extract<KojoNode, { type: "seq" }>["frame"];
  callDepth?: number;
  /** Single local civil time sampled by the owner before the walk. */
  clock?: number;
  /** Pre-command SUCCESS may announce a decision that AI mode will ignore. */
  commandSuccess?: boolean;
  /** COUNT:0 is the outermost REPEAT. The list never survives this invocation. */
  repeatCounters?: readonly number[];
  /** SELECTCOM for FIRSTTIME/ONCE. Omit for read-only probes. */
  commandNo?: number;
  /**
   * Optional final formatter for an emitted line. Runs after TEXTR selection
   * and inline-condition evaluation, but before caller-name substitution and
   * strict text validation.
   */
  lineTransform?: (text: string) => string | null;
  /** Optional resolver for numeric and `[[named]]` CALLNAME references. */
  nameResolver?: KojoNameResolver;
  /** Optional already-resolved CALLNAME aliases such as IRAI CLIENT_ID. */
  callNameAliases?: Readonly<Record<string, string>>;
  masterName?: string;
  targetName?: string;
  /** ROLE is a named argument of the personal commission hook, not a save field. */
  iraiRole?: string;
  /** String-valued function arguments (`ARGS`/`ARGS:N`). */
  stringArgs?: readonly string[];
  /** Symbol scope used when an inline source predicate is parsed at emit time. */
  symbols?: KojoSymbolTables;
  /** Transient Emuera subject aliases owned by the current call frame. */
  subjectAliases?: Readonly<Record<string, number>>;
  /** Explicit CSTR bridge. Returning null keeps the authored route unsupported. */
  resolveCstr?: (subject: number, key: string) => string | null;
  /** Optional resource probe. Omit it to preserve fail-closed routing. */
  resourceExists?: (key: string) => boolean | null;
  /** Typed shared host contract. Prefer this over the legacy nullable CSTR bridge. */
  hostRegistry?: KojoHostRegistry;
  /** Internal bounded VM state; never persisted to GameState. */
  vm?: KojoVmState;
  /** Internal transaction sink used by source functions that mutate while
   * returning a value. Callers must not provide this directly. */
  effectSink?: KojoStagedEffect[];
  /** Read-only probe walk (AI voice sampling, AI-PREPARE-PERF-PLAN.md §4.A)：
   * 跳过效果暂存与内联工作态写入（FIRSTTIME 按 update:false 的 peek 语义
   * 求值），walk 因此 provably 无副作用，入口不再做防御 clone。 */
  probeReadonly?: boolean;
}

export function localTargetLabel(target: KojoLocalTarget): string {
  switch (target.kind) {
    case "slot": return `LOCAL:${target.index}`;
    case "named": return `#DIM ${target.name}`;
    case "named-index": return `#DIM ${target.name}:<dynamic>`;
    case "string-slot": return `LOCALS:${target.index}`;
    case "string-result": return `RESULTS:${target.index}`;
    case "named-string": return `#DIMS ${target.name}`;
  }
}

export function localTargetOf(node: Extract<KojoNode, { type: "local-set" }>): KojoLocalTarget {
  const legacyNode = node as Extract<KojoNode, { type: "local-set" }> & {
    index?: number;
  };
  return legacyNode.target ?? { kind: "slot", index: legacyNode.index ?? 0 };
}

export function getVmLocal(vm: KojoVmState, target: KojoLocalTarget): number {
  switch (target.kind) {
    case "slot": return vm.locals[target.index] ?? 0;
    case "named": return vm.namedLocals?.[target.name] ?? 0;
    case "named-index": return target.index.kind === "number"
      ? vm.namedArrays?.[target.name]?.[target.index.value] ?? 0
      : 0;
    case "string-slot": return vm.stringLocals?.[target.index] ?? 0;
    case "string-result": return hashResolvedString(vm.resolvedStringResults?.[target.index] ?? "");
    case "named-string": return vm.namedStringLocals?.[target.name] ?? 0;
  }
}

export function setVmLocal(vm: KojoVmState, target: KojoLocalTarget, value: number): void {
  switch (target.kind) {
    case "slot":
      vm.locals[target.index] = value;
      return;
    case "named":
      (vm.namedLocals ??= {})[target.name] = value;
      return;
    case "named-index":
      if (target.index.kind === "number") {
        ((vm.namedArrays ??= {})[target.name] ??= {})[target.index.value] = value;
      }
      return;
    case "string-result": return; // The string mirror already holds the value.
    case "string-slot":
      (vm.stringLocals ??= [])[target.index] = value;
      return;
    case "named-string":
      (vm.namedStringLocals ??= {})[target.name] = value;
      return;
  }
}

/** Real-string mirror of `setVmLocal` for `LOCALS = 「...」` and
 *  `#DIMS = 「...」` assignments. Writes into `resolvedStringLocals` /
 *  `resolvedNamedStringLocals` so emit-time `%LOCALS:N%` substitution
 *  can render the actual string the author wrote. The hash-token slot
 *  keeps being populated by `setVmLocal` so SELECTCASE matching is
 *  unaffected. */
export function setVmStringLocal(vm: KojoVmState, target: KojoLocalTarget, value: string): void {
  switch (target.kind) {
    case "string-result":
      (vm.resolvedStringResults ??= {})[target.index] = value;
      return;
    case "string-slot":
      (vm.resolvedStringLocals ??= [])[target.index] = value;
      return;
    case "named-string":
      (vm.resolvedNamedStringLocals ??= Object.create(null))[target.name] = value;
      return;
    // Numeric targets are intentionally not touched here — the local-set
    // dispatcher decides which path to invoke.
    default:
      return;
  }
}

/** Read-side mirror of `setVmStringLocal`. Returns `undefined` for the
 *  numeric targets so callers can pick the existing `getVmLocal` path. */
export function getResolvedStringLocal(vm: KojoVmState, target: KojoLocalTarget): string | undefined {
  switch (target.kind) {
    case "string-result":
      return vm.resolvedStringResults?.[target.index];
    case "string-slot":
      return vm.resolvedStringLocals?.[target.index];
    case "named-string":
      return vm.resolvedNamedStringLocals?.[target.name];
    default:
      return undefined;
  }
}

/** COM621 builds its catch name before dispatching the partner response. */
export function seedFishingLabel(vm: KojoVmState, state: Readonly<GameState>, speaker: number, command?: number): void {
  const session = state.fishingGame;
  if (command !== 621 || !session || session.partner !== speaker) return;
  const caught = getTflag(state, TFLAG_ID.SELECTCOM的分岐);
  const label = caught ? session.catch.name : "釣れない";
  if (!label || /[%{}\r\n]/.test(label)) return;
  const bind = (target: KojoLocalTarget) => {
    setVmStringLocal(vm, target, label);
    setVmLocal(vm, target, hashResolvedString(label));
  };
  bind({ kind: "named-string", name: "COM_STR" });
  // Yukari's 夜空 variant prints LOCALS in the successful catch arm.
  if (speaker === 26 && caught) bind({ kind: "string-slot", index: 0 });
}

/** Mirrors importer/kojo/parser.ts::kojoStringToken for SELECTCASE. */
export function hashResolvedString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  }
  return 0x40000000 | (hash & 0x3fffffff);
}

export interface ValueEvaluation {
  value: number;
  /** Optional string form. When set, the `compare` predicate branch
   *  uses strict-equal string semantics (`actual === expected`) instead
   *  of the numeric compareNumber. Used by helpers like WHERE_ABOUT()
   *  that return localised labels ("室内" / "室外") which lose
   *  semantic meaning when coerced to 0/1. */
  text?: string;
  unsupported: string[];
}

export interface PredicateEvaluation {
  value: boolean;
  unsupported: string[];
}

/** Recursive expressions can read a nested numeric value or check a condition. */
export type EvaluateValue = (
  value: KojoValue,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
) => ValueEvaluation;

export type EvaluatePredicate = (
  pred: KojoPredicate,
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
  effects: KojoStagedEffect[],
) => PredicateEvaluation;
