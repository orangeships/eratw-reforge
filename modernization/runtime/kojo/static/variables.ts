/** Resolve subjects and read scalar and system variables against the active state. */
import type { KojoVarNs, KojoVarScope } from "../types.js";
import { getTflag } from "../../state/tflag.js";
import { CFLAG_ID, FLAG_ID } from "../../state/settlement-ids.js";
import { DEFAULT_KOJO_SYMBOLS } from "../symbol-table.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { playerBaseOwner } from "../../world/location-predicates.js";
import type { KojoResolveContext, EvaluateValue } from "./context.js";

/** Read a single variable for predicate evaluation. Missing slot/id → 0. */
export function readVar(
  ns: KojoVarNs,
  scope: "TARGET" | "MASTER" | "GLOBAL" | number,
  id: number,
  charaNum: number,
  state: Readonly<GameState>,
): number | null {
  if (ns === "FLAG") {
    // COMF413:275 records the selected dish as FLAG:料理. The current
    // cooked dish already owns the data, so do not create a second ledger.
    if (id === FLAG_ID.料理 && state.dish?.name) {
      const no = DEFAULT_KOJO_SYMBOLS.DISH_ALIAS?.[state.dish.name];
      if (typeof no === "number") return no;
    }
    return state.flagStore[id] ?? 0;
  }
  if (ns === "ITEM") {
    return state.items?.[id] ?? 0;
  }
  if (ns === "SOURCE") {
    if (scope === "GLOBAL") return null;
    const subject = typeof scope === "number"
      ? scope
      : scope === "MASTER" ? 0 : charaNum;
    if (subject === null) return null;
    // Like NOWEX below, SOURCE is command-local and cleared by its
    // settlement pipeline — the true no-frame value is 0, so a missing
    // frame or entry soft-falls back instead of silencing the route.
    const source = state.turnContext?.frame?.sourceByChara[subject];
    return source ? (source[id] ?? 0) : 0;
  }
  if (ns === "TFLAG") {
    return getTflag(state, id);
  }
  if (ns === "NOWEX") {
    if (scope === "GLOBAL") return null;
    const subject = typeof scope === "number"
      ? scope
      : scope === "MASTER" ? 0 : charaNum;
    if (subject === null) return null;
    // A command frame is the authoritative NOWEX scope.  Outside a frame
    // (save-loaded dialogue, ambient probes) the upstream value is still 0:
    // NOWEX is command-local and the settlement pipeline clears it after
    // every command (game-state.ts:841), so soft-falling back to 0 mirrors
    // Emuera instead of silencing the route.
    const frame = state.turnContext?.frame;
    if (!frame) return 0;
    return frame.nowExByChara[subject]?.[id] ?? 0;
  }
  if (scope === "GLOBAL") return null;
  const subject = typeof scope === "number"
    ? scope
    : scope === "MASTER" ? 0 : charaNum;
  if (subject === null) return null;
  const slot = subject === 0 ? state.master : state.charas[subject];
  if (!slot) return 0;
  // K14/1 writes its private "met" bit in ENCOUNTER. In presentation
  // mode and legacy saves, read the authoritative one-shot transition
  // instead of manufacturing a second numeric relationship write.
  if (ns === "CFLAG" && subject === 14 && id === CFLAG_ID.K14_初遇记录) {
    return slot.state.CFLAG[id] ?? (slot.state.CFLAG[CFLAG_ID.认识] ? 1 : 0);
  }
  const bag = (slot.state as unknown as Record<string, Record<number, number>>)[ns];
  return bag ? (bag[id] ?? 0) : null;
}

export function compareNumber(actual: number, op: string, expected: number): boolean {
  switch (op) {
    case "==": return actual === expected;
    case "!=": return actual !== expected;
    case ">=": return actual >= expected;
    case "<=": return actual <= expected;
    case ">": return actual > expected;
    case "<": return actual < expected;
    default: return false;
  }
}

export function bit(value: number, index: number): boolean {
  return (value & (1 << index)) !== 0;
}

export function slotForScope(
  scope: Exclude<KojoVarScope, "GLOBAL">,
  charaNum: number,
  state: Readonly<GameState>,
) {
  const subject = typeof scope === "number" ? scope : scope === "MASTER" ? 0 : charaNum;
  return subject === 0 ? state.master : state.charas[subject];
}

/**
 * task #4: resolve a bare-identifier text against the deterministic
 * game state. Returns `{ text, unsupported }`:
 *  - `text` is the canonical string form (`"3"`, `"指令"`, `"神社:居間"`)
 *  - `unsupported.length > 0` means this side cannot be resolved at
 *    all; the surrounding comparison short-circuits to `false`.
 *
 * Recognised patterns (in addition to the obvious typed parses
 * `MODE`, `DAY`, `TIME`, `LOCALS`, etc.):
 *   - `LOCALS` / `LOCALS:N` → resolved string mirror slot
 *   - `RESULTS` / `RESULTS:N` → string result slot
 *   - `NAME:MASTER` / `NAME:TARGET` / `NAME:N` → chara name lookup
 *   - `CALLNAME:MASTER` / `CALLNAME:TARGET` / `CALLNAME:N` / `CALLNAME:[[name]]`
 *   - `前面指令` → last commandKind label (best-effort string match)
 *   - `MODE` → current menu phase (`食前" / "デイリー"`), default `"指令"`
 *   - `DISH_TYPE` / `DISH_DRG` → current dish kind, default `""`
 *   - `K{n}C_*` → author-defined CFLAG prefix treated as identifier only
 *   - `RESULT` / `RESULT:N` → numeric result slot rendered as text
 *   - `MASTER` / `TARGET` → charaNum rendered as text
 */
interface SystemVarResolution {
  text: string;
  unsupported: string[];
}

export function resolveSystemVarAccessor(
  raw: string,
  charaNum: number,
  state: Readonly<GameState>,
  context: KojoResolveContext,
): SystemVarResolution {
  const v = raw.trim();
  if (v === "") return { text: "", unsupported: [] };
  if (v === "ROLE") {
    const role = context.iraiRole;
    return role === "CLIENT" || role === "TARGET" || role === "NO_REPORT"
      ? { text: role, unsupported: [] }
      : { text: "", unsupported: ["missing or invalid IRAI ROLE"] };
  }
  // A few upstream encounter packs use the mixed-case spelling directly
  // (for example `Day:2`), so resolve this before the generic namespace
  // grammar.  This keeps the parser/router pair independent of locale or
  // identifier-character quirks in the broad colon matcher below.
  const directDay = /^DAY:(\d+)$/i.exec(v);
  if (directDay) {
    const index = Number(directDay[1]);
    const value = index === 0
      ? state.time.dayIndex
      : index === 2
        ? state.time.season ?? 1
        : index === 3
          ? state.time.date ?? 1
          : 0;
    return { text: String(value), unsupported: [] };
  }
  if (v === "拠点_家主") {
    return { text: String(playerBaseOwner(state) ?? 0), unsupported: [] };
  }
  // numeric literal — return as string for numeric comparison path
  if (/^-?\d+$/.test(v)) return { text: v, unsupported: [] };
  // STRING_TOKEN from CSTR — quoted literal
  const stringLiteral = /^"((?:[^"]|"")*)"$/.exec(v);
  if (stringLiteral) {
    return { text: stringLiteral[1]!.replace(/""/g, '"'), unsupported: [] };
  }
  // Namespace forms
  const colonMatch = /^([A-Za-z_぀-ヿ㐀-鿿][\w぀-ヿ㐀-鿿]*):(.+)$/.exec(v);
  if (colonMatch) {
    const ns = colonMatch[1]!.toUpperCase();
    const scope = colonMatch[2]!.trim();
    if (ns === "DAY") {
      const index = /^\d+$/.test(scope) ? Number(scope) : 0;
      const value = index === 0
        ? state.time.dayIndex
        : index === 2
          ? state.time.season ?? 1
          : index === 3
            ? state.time.date ?? 1
            : 0;
      return { text: String(value), unsupported: [] };
    }
    if (ns === "LOCALS") {
      const idx = /^\d+$/.test(scope) ? Number(scope) : 0;
      const text = context.vm?.resolvedStringLocals?.[idx] ?? "";
      return { text, unsupported: [] };
    }
    if (ns === "RESULTS") {
      if (!/^\d+$/.test(scope)) return { text: "", unsupported: [v] };
      return { text: context.vm?.resolvedStringResults?.[Number(scope)] ?? "", unsupported: [] };
    }
    if (ns === "RESULT") {
      const idx = /^\d+$/.test(scope) ? Number(scope) : 0;
      const value = context.vm?.result[idx] ?? 0;
      return { text: String(value), unsupported: [] };
    }
    if (ns === "CALLNAME") {
      const target = resolveCallNameTarget(scope, charaNum, state);
      if (target === null) return { text: "", unsupported: [] };
      const slot = target === 0 ? state.master : state.charas[target];
      return { text: String(slot?.callName ?? ""), unsupported: [] };
    }
    if (ns === "MASTERNAME") {
      const observer = /^\d+$/.test(scope) ? Number(scope) : null;
      if (observer === null) return { text: "", unsupported: [] };
      return {
        text: state.displayNames?.[observer]?.[0] ?? state.master.callName ?? "",
        unsupported: [],
      };
    }
    if (ns === "NAME") {
      const target = resolveCallNameTarget(scope, charaNum, state);
      if (target === null) return { text: "", unsupported: [] };
      const slot = target === 0 ? state.master : state.charas[target];
      return { text: String(slot?.callName ?? ""), unsupported: [] };
    }
    // Numeric / author-defined CFLAG-style NS — return scope verbatim
    // so author comparisons (`CFLAG:K17C_恋慕`) can be cached and
    // resolved later by `findAuthoredValue`. The runtime treats these
    // as opaque identifiers; identical strings compare equal.
    return { text: "", unsupported: [`unbound-system-var:${v}`] };
  }
  // Bare identifier — best-effort resolution per inventory top hits.
  // When the binding is missing we still return "" so the comparison
  // completes (and routes stay supported); for the special case of
  // plain digits on RHS this means `==` returns false but `>=` /
  // `<=` etc. interpret "" as missing and return false. Authors
  // author typically nest `MODE == "指令"` etc. behind an `IF` arm
  // that we cannot evaluate accurately here — the better fail mode
  // is "fall through to ELSE" rather than "throw unsupported".
  if (v === "MODE") {
    const phase = (state as { menuPhase?: string }).menuPhase ?? "指令";
    return { text: phase, unsupported: [] };
  }
  if (v === "DISH_TYPE" || v === "DISH_DRG") {
    return { text: "", unsupported: [`unbound-system-var:${v}`] };
  }
  if (v === "DAY") {
    return { text: String(state.time?.dayIndex ?? 0), unsupported: [] };
  }
  if (v === "DAYEV") {
    return { text: "", unsupported: [`unbound-system-var:${v}`] };
  }
  if (v === "TIME") {
    return { text: String(state.time?.hourOfDay ?? 0), unsupported: [] };
  }
  if (v === "MASTER" || v === "PLAYER") {
    return { text: String(state.master?.charaNum ?? 0), unsupported: [] };
  }
  if (v === "TARGET") {
    return { text: String(charaNum ?? 0), unsupported: [] };
  }
  if (v === "RESULTS") {
    return { text: context.vm?.resolvedStringResults?.[0] ?? "", unsupported: [] };
  }
  if (v === "LOCALS") {
    return { text: context.vm?.resolvedStringLocals?.[0] ?? "", unsupported: [] };
  }
  // `前面指令` / `iRT` / 好感度 / etc. — author-named metrics
  // that the modern runtime never resolves. Return empty so the
  // comparison evaluates to false (literal `== "..."` against empty
  // fails; numeric comparisons also fail). Authors use these
  // inside additional guards that we cannot satisfy, so falling
  // through to ELSE is the correct fail-mode.
  return { text: "", unsupported: [`unbound-system-var:${v}`] };
}

type ResolvedVarScope = "TARGET" | "MASTER" | "GLOBAL" | number;

export function resolveVarScope(
  evaluateValue: EvaluateValue,
  scope: KojoVarScope,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
): { scope: ResolvedVarScope | null; unsupported: string[] } {
  if (typeof scope !== "object") return { scope, unsupported: [] };
  if (scope.kind === "local") {
    if (!context.vm || scope.index >= context.vm.locals.length) {
      return { scope: null, unsupported: [`LOCAL:${scope.index} subject`] };
    }
    return { scope: context.vm.locals[scope.index]!, unsupported: [] };
  }
  if (scope.kind === "arg") {
    if (scope.index >= args.length) {
      return { scope: null, unsupported: [`ARG:${scope.index} subject`] };
    }
    return { scope: args[scope.index]!, unsupported: [] };
  }
  if (scope.kind === "alias") {
    const direct = context.subjectAliases?.[scope.name];
    if (direct !== undefined) return { scope: direct, unsupported: [] };
    const local = context.vm?.namedLocals?.[scope.name];
    if (local !== undefined) return { scope: local, unsupported: [] };
    if (scope.name === "ASSI" || scope.name === "DISH_ASSI") {
      const assistant = state.dish?.assi;
      if (assistant !== undefined && assistant > 0) return { scope: assistant, unsupported: [] };
    }
    // Alice's personal pack exposes her own id through K17C_ID.  It is a
    // source-level alias, not a dynamic VM lookup; resolving it here keeps
    // `CFLAG:K17C_ID:*` and helper calls deterministic for static encounters.
    if (scope.name.toUpperCase() === "K17C_ID") return { scope: 17, unsupported: [] };
    return { scope: null, unsupported: [`subject-alias:${scope.name}`] };
  }
  const evaluated = evaluateValue(scope.value, charaNum, state, rng, args, context);
  return evaluated.unsupported.length > 0 || !Number.isSafeInteger(evaluated.value)
    ? { scope: null, unsupported: evaluated.unsupported.length > 0
        ? evaluated.unsupported
        : [`dynamic subject:${evaluated.value}`] }
    : { scope: evaluated.value, unsupported: [] };
}

/**
 * task #4: numeric-or-text comparison honouring the legacy eraTW
 * semantics for `system_var_compare`. When both sides parse cleanly
 * to integers the comparison is numeric; otherwise it is a
 * strict-equal string comparison. Both sides empty / unbound → return
 * false (the ELSE arm fires).
 */
export function compareBareString(actual: string, op: string, expected: string): boolean {
  const aNum = /^-?\d+$/.test(actual);
  const eNum = /^-?\d+$/.test(expected);
  if (aNum && eNum) return compareNumber(Number(actual), op, Number(expected));
  if (op === "==") return actual === expected;
  if (op === "!=") return actual !== expected;
  return false;
}

/**
 * task #4: helper for `CALLNAME:scope` and `NAME:scope`. Resolves the
 * canonical character number for a scope literal — `MASTER` /
 * `PLAYER` / `TARGET` / numeric / `[[name]]` symbol — and returns the
 * `charaNum` of the matching slot. Returns null when the scope can
 * not be resolved (so the caller can treat that as an empty binding
 * instead of an unsupported slot).
 */
function resolveCallNameTarget(
  scope: string,
  charaNum: number,
  state: Readonly<GameState>,
): number | null {
  if (scope === "MASTER" || scope === "PLAYER") return 0;
  if (scope === "TARGET") return charaNum;
  if (/^-?\d+$/.test(scope)) {
    const n = Number(scope);
    if (n === 0) return 0;
    return state.charas[n] ? n : null;
  }
  return null;
}
