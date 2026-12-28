/** Recursive numeric and string expressions. Gameplay-specific readers handle
 * their own value kinds and call back here only to evaluate a nested expression. */
import type { KojoStringValue, KojoValue, StringTemplatePart } from "../types.js";
import { eikiDiaryField } from "../personal-dialogue.js";
import { substituteKojoStateFormatters } from "../text-renderer.js";
import { readKojoProgress } from "../../state/kojo-progress.js";
import { readDiaryFlag, readMaxDiaryPage, readPageSet } from "../../state/diary.js";
import { findCharaCstr } from "../../state/chara-data.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { EXPLV, PALAMLV, expLevel, palamLevel, palamLv } from "../../state/settlement-math.js";
import { parseStringTemplate } from "../../../importer/kojo/parser.js";
import { type KojoResolveContext, hashResolvedString, type ValueEvaluation } from "./context.js";
import { readVar, resolveVarScope } from "./variables.js";
import { createPredicateEvaluator } from "./conditions.js";
import { evaluatePersonalValue } from "./personal-values.js";
import { evaluateCharacterValue } from "./character-values.js";
import { evaluateWorldValue } from "./world-values.js";
import { FUNCTION_CALL_PREDICATE_REGISTRY, FUNCTION_CALL_VALUE_REGISTRY } from "./function-registry.js";
import { initializeFunctionCallRegistry } from "./shared-functions.js";

export function evaluateStringValue(
  value: KojoStringValue,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
): { value: string; unsupported: string[] } {
  if (value.kind === "string") return { value: value.value, unsupported: [] };
  if (value.kind === "string-local-ref") {
    const resolved = value.name === undefined
      ? context.vm?.resolvedStringLocals?.[value.index ?? 0]
      : context.vm?.resolvedNamedStringLocals?.[value.name];
    return resolved === undefined
      ? { value: "", unsupported: [`${value.name ?? `LOCALS:${value.index ?? 0}`} unresolved`] }
      : { value: resolved, unsupported: [] };
  }
  if (value.kind === "string-result-ref") {
    const resolved = context.vm?.resolvedStringResults?.[value.index];
    return resolved === undefined
      // RESULTS is a transient string return slot.  A number of encounter
      // wrappers copy it into LOCALS only to make an optional label; an
      // untouched slot is the upstream empty string, not a reason to discard
      // the surrounding authored greeting.
      ? { value: "", unsupported: [] }
      : { value: resolved, unsupported: [] };
  }
  if (value.kind === "character-name-string") {
    const subject = evaluateValue(value.subject, charaNum, state as GameState, rng, args, context);
    if (subject.unsupported.length > 0) return { value: "", unsupported: subject.unsupported };
    const slot = subject.value === 0 ? state.master : state.charas[subject.value];
    const resolved = value.field === "NAME" ? slot?.name : slot?.callName;
    return resolved === undefined
      ? { value: "", unsupported: [`${value.field}:${subject.value}`] }
      : { value: resolved, unsupported: [] };
  }
  if (value.kind === "host-string") {
    const result = context.hostRegistry?.readString(value.name);
    return result?.status === "supported" || result?.status === "empty"
      ? { value: result.value ?? "", unsupported: [] }
      : { value: "", unsupported: [result?.detail ?? value.name] };
  }
  if (value.kind === "string-template") {
    const fragments: string[] = [];
    const unsupported: string[] = [];
    for (const part of value.parts) {
      const resolved = evaluateStringTemplatePart(part, charaNum, state, rng, context, args);
      for (const detail of resolved.unsupported) unsupported.push(detail);
      fragments.push(resolved.value);
    }
    return { value: fragments.join(""), unsupported };
  }
  const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
  if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value) || subject.value < 0) {
    return {
      value: "",
      unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`CSTR:${subject.value}:${value.key}`],
    };
  }
  if (context.hostRegistry) {
    const result = context.hostRegistry.readCstr({ subject: subject.value, key: value.key });
    return result.status === "supported" || result.status === "empty"
      ? { value: result.value ?? "", unsupported: [] }
      : { value: "", unsupported: [result.detail ?? `CSTR:${subject.value}:${value.key}`] };
  }
  const resolved = context.resolveCstr?.(subject.value, value.key) ?? findCharaCstr(subject.value, value.key);
  return resolved === undefined || resolved === null
    ? { value: "", unsupported: [`CSTR:${subject.value}:${value.key}`] }
    : { value: resolved, unsupported: [] };
}

/** Resolve one segmented part of a `string-template`. Mirrors the
 *  classification done by `parseStringTemplate` so each variant has a
 *  dedicated substitution path. Failures become unsupported diagnostics
 *  rather than empty strings, so the upstream route stays closed when
 *  a required helper is unavailable. */
function evaluateStringTemplatePart(
  part: StringTemplatePart,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  context: KojoResolveContext,
  args: readonly number[],
): { value: string; unsupported: string[] } {
  switch (part.kind) {
    case "string-conditional": {
      const test = evaluatePredicate(part.predicate, charaNum, state as GameState, rng, args, context, context.effectSink ?? []);
      if (test.unsupported.length) return { value: "", unsupported: test.unsupported };
      return evaluateStringValue({ kind: "string-template", parts: test.value ? part.yes : part.no },
        charaNum, state, rng, args, context);
    }
    case "literal":
      if (part.text === "%MUSHI_NAME%") {
        const name = context.vm?.resolvedNamedStringLocals?.MUSHI_NAME;
        return name === undefined
          ? { value: "", unsupported: ["MUSHI_NAME unbound"] }
          : { value: name, unsupported: [] };
      }
      if (part.text.startsWith("%") && part.text.endsWith("%")) {
        const name = part.text.slice(1, -1).replace(/:0$/, "");
        const values = context.vm?.resolvedNamedStringLocals;
        if (values && Object.prototype.hasOwnProperty.call(values, name)) return { value: values[name]!, unsupported: [] };
      }
      return { value: part.text, unsupported: [] };
    case "master-name":
      return { value: state.displayNames?.[part.observer]?.[0] || context.masterName || state.master.callName || "主角", unsupported: [] };
    case "callname": {
      const resolved = resolveCallNameForTemplate(part.scope, charaNum, state, context);
      return resolved === null
        ? { value: "", unsupported: [`CALLNAME:${part.scope}`] }
        : { value: resolved, unsupported: [] };
    }
    case "name": {
      const resolved = resolveNameForTemplate(part.scope, charaNum, state, context);
      return resolved === null
        ? { value: "", unsupported: [`NAME:${part.scope}`] }
        : { value: resolved, unsupported: [] };
    }
    case "locals-at-result": {
      const index = context.vm?.result[part.index];
      const value = index !== undefined && Number.isSafeInteger(index) && index >= 0 && index < 1024
        ? context.vm?.resolvedStringLocals?.[index] : undefined;
      return value === undefined
        ? { value: "", unsupported: [`LOCALS:(RESULT:${part.index}) unresolved`] }
        : { value, unsupported: [] };
    }
    case "locals": {
      const value = context.vm?.resolvedStringLocals?.[part.index];
      return value === undefined
        ? { value: "", unsupported: [`LOCALS:${part.index} unresolved`] }
        : { value, unsupported: [] };
    }
    case "results": {
      return { value: context.vm?.resolvedStringResults?.[part.index] ?? "", unsupported: [] };
    }
    case "string-arg": {
      const value = context.stringArgs?.[part.index];
      return value === undefined
        ? { value: "", unsupported: [`ARGS:${part.index} unresolved`] }
        : { value, unsupported: [] };
    }
    case "formatter": {
      if (part.name === "REPLACE" && part.args.join("/") === "LOCALS/♥/HPH") {
        const source = context.vm?.resolvedStringLocals?.[0];
        return source === undefined ? { value: "", unsupported: ["REPLACE: unbound LOCALS"] }
          : { value: source.replaceAll("♥", "HPH"), unsupported: [] };
      }
      if (part.name === "K17_RS" && part.source !== undefined && /^@?"(?:[^"\\]|\\.|"")*"$/.test(part.source)) {
        const inner = part.source.replace(/^@?"|"$/g, "");
        const expanded = evaluateStringValue({ kind: "string-template", parts: parseStringTemplate(inner) },
          charaNum, state, rng, [], context);
        if (expanded.unsupported.length > 0) return expanded;
        const words = expanded.value.split("/");
        return { value: words[rng.int(words.length)] ?? "", unsupported: [] };
      }
      if (part.name === "TEXTR" && part.args.length === 1) {
        const choices = part.args[0]!.replace(/^@/, "").split("/");
        // A selected argument can itself contain a name, e.g. K27's
        // MUSHI_BATTLE loss. Never evaluate a discarded alternative.
        const picked = choices[rng.int(choices.length)] ?? "";
        return picked.includes("%")
          ? evaluateStringValue({ kind: "string-template", parts: parseStringTemplate(picked) },
            charaNum, state, rng, [], context)
          : { value: picked, unsupported: [] };
      }
      const token = `%${part.name}(${part.source ?? part.args.join(",")})%`;
      const replacement = substituteKojoStateFormatters(token, {
        state,
        charaNum,
        rng,
        nameResolver: context.nameResolver,
        aliases: context.callNameAliases,
        masterName: context.masterName,
        targetName: context.targetName,
        namedLocals: context.vm?.namedLocals,
        numericArgs: args,
        numericLocals: context.vm?.locals,
        stringLocals: context.vm?.resolvedStringLocals,
      });
      if (replacement === token) {
        return { value: "", unsupported: [`formatter:${part.name}`] };
      }
      return { value: replacement, unsupported: [] };
    }
  }
}

/** Best-effort resolution of `%CALLNAME:scope%` against the runtime
 *  name resolver / aliases / fallback chain. Mirrors the regex used by
 *  `substituteKojoCallNames` but skips the string substitution step. */
function resolveCallNameForTemplate(scope: string, charaNum: number, state: Readonly<GameState>, context: KojoResolveContext): string | null {
  const masterName = context.masterName || state.master.callName || "主角";
  const targetName = context.targetName ?? `${charaNum}`;
  const trimmed = scope.trim();
  if (trimmed === "MASTER" || trimmed === "PLAYER" || trimmed === "0") return masterName;
  if (trimmed === "TARGET" || trimmed === "CHARA") return targetName;
  const alias = context.callNameAliases?.[trimmed];
  if (alias !== undefined) return alias;
  if (context.nameResolver) {
    const resolved = context.nameResolver(trimmed);
    if (resolved !== undefined) return resolved;
  }
  if (/^\[\[([^\]\r\n]+)\]\]$/.test(trimmed)) {
    const inner = trimmed.slice(2, -2);
    return context.nameResolver?.(inner) ?? inner;
  }
  if (/^\d+$/.test(trimmed)) {
    const chara = Number(trimmed);
    return context.nameResolver?.(chara) ?? `${chara}`;
  }
  return null;
}

function resolveNameForTemplate(scope: string, charaNum: number, state: Readonly<GameState>, context: KojoResolveContext): string | null {
  // NAME is functionally identical to CALLNAME for the resolution chain we
  // expose today. Kept as a separate seam so future NAME-specific helpers
  // (rare in the bundle) can plug in without a rewrite.
  return resolveCallNameForTemplate(scope, charaNum, state, context);
}

export function evaluateValue(
  value: KojoValue,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
): ValueEvaluation {
  switch (value.kind) {
    case "number":
      return { value: value.value, unsupported: [] };
    case "civil_time":
      return context.clock === undefined
        ? { value: 0, unsupported: ["GETTIME requires the dispatch clock"] }
        : { value: context.clock, unsupported: [] };
    case "linked-function":
      return context.evaluateLinked?.(value.node, args, context)
        ?? { value: 0, unsupported: ["missing expression host"] };
    case "dynamic_rand": {
      const max = evaluateValue(value.max, charaNum, state, rng, args, context);
      if (max.unsupported.length > 0) return max;
      if (!Number.isSafeInteger(max.value)) {
        return { value: 0, unsupported: [`RAND:${max.value}`] };
      }
      return { value: rng.int(Math.max(1, max.value)), unsupported: [] };
    }
    case "limit": {
      const candidate = evaluateValue(value.value, charaNum, state, rng, args, context);
      const min = evaluateValue(value.min, charaNum, state, rng, args, context);
      const max = evaluateValue(value.max, charaNum, state, rng, args, context);
      const unsupported = [...candidate.unsupported, ...min.unsupported, ...max.unsupported];
      if (unsupported.length > 0) return { value: 0, unsupported };
      return {
        value: Math.min(Math.max(candidate.value, min.value), max.value),
        unsupported: [],
      };
    }
    case "string_local":
      return context.vm
        ? { value: context.vm.stringLocals?.[value.index] ?? 0, unsupported: [] }
        : { value: 0, unsupported: [`LOCALS:${value.index} without VM`] };
    case "string_literal":
      // task #15: a bare `"…"` literal that survived the parser's
      // comparison fallback. Numeric value is always 0; the comparator
      // branch reads `text` for strict-equal string semantics against
      // helper-returned labels (`WHERE_ABOUT()` / `DATENAME_PLACE()`).
      return { value: 0, text: value.value, unsupported: [] };
    case "character_name": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return { value: 0, unsupported: subject.unsupported.length > 0
            ? subject.unsupported
            : [`${value.field}:${subject.value}`] };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      const text = value.field === "NAME" ? slot?.name : slot?.callName;
      return text === undefined
        ? { value: 0, unsupported: [`${value.field}:${subject.value}`] }
        : { value: 0, text, unsupported: [] };
    }
    case "named_string_local": {
      const vm = context.vm;
      if (!vm) return { value: 0, unsupported: [`#DIMS ${value.name} without VM`] };
      if (!Object.prototype.hasOwnProperty.call(vm.namedStringLocals ?? {}, value.name)) {
        // DIM.ERH:771 declares a blank command scratch string. An explicit
        // assignment in the current walk always wins over that default.
        if (value.name === "COM_STR") return { value: 0, text: "", unsupported: [] };
        const prior = readKojoProgress(state, charaNum, value.name);
        if (typeof prior === "string") return { value: hashResolvedString(prior), text: prior, unsupported: [] };
        return { value: 0, unsupported: [`#DIMS ${value.name} is unbound`] };
      }
      const text = vm.resolvedNamedStringLocals?.[value.name];
      return text === undefined
        ? { value: 0, unsupported: [`#DIMS ${value.name} has no string value`] }
        : { value: vm.namedStringLocals![value.name]!, text, unsupported: [] };
    }
    case "named_local": {
      // fromEN/DAYEVENT.ERB:14–15,45–46. Morning and night share the
      // current selection with their greetings. No second event roll.
      if (value.name === "DAYEVENT_TARGET") return { value: state.turnContext?.dayEvent?.target ?? 0, unsupported: [] };
      if (value.name === "DAYEVENT_SCENARIO") return { value: state.turnContext?.dayEvent?.scenario ?? 0, unsupported: [] };
      if (value.name === "gLineCount") return { value: 0, unsupported: [] };
      const named = context.vm?.namedLocals;
      if (named && Object.prototype.hasOwnProperty.call(named, value.name)) return { value: named[value.name]!, unsupported: [] };
      const prior = readKojoProgress(state, charaNum, value.name);
      if (typeof prior === "number") return { value: prior, unsupported: [] };
      // The ASCII dialogue renderer does not embed the legacy face widget.
      if (value.name === "顔絵付きメッセージ") return { value: 0, unsupported: [] };
      return { value: 0, unsupported: [`#DIM ${value.name} is unbound`] };
    }
    case "string-template":
      // The numeric `evaluateValue` path is reserved for arithmetic
      // expressions. A `string-template` RHS must go through
      // `evaluateStringValue` instead — the local-set dispatcher picks
      // the right path based on the target's kind. Reaching this branch
      // is a programmer error and is reported fail-closed.
      return { value: 0, unsupported: [`string-template routed through numeric evaluator`] };
    case "function-call-stub": {
      const handler = FUNCTION_CALL_VALUE_REGISTRY[value.name.toUpperCase()];
      if (!handler) return { value: 0, unsupported: [`unknown-function:${value.name}`] };
      return handler({ name: value.name, args: value.args, charaNum, state, rng, runtimeArgs: args, context });
    }
    case "line-count":
      // LINECOUNT is only used by authored setup text to clear a local
      // scratch buffer. The static walk has no mutable output cursor at parse
      // time, so zero is the faithful no-op value and never affects prose.
      return { value: 0, unsupported: [] };
    case "subject":
      return { value: value.scope === "MASTER" ? 0 : charaNum, unsupported: [] };
    case "subject_alias": {
      const resolved = resolveVarScope(
        evaluateValue,
        { kind: "alias", name: value.name },
        charaNum,
        state,
        rng,
        args,
        context,
      );
      return resolved.scope === null
        ? { value: 0, unsupported: resolved.unsupported }
        : { value: typeof resolved.scope === "number" ? resolved.scope : 0, unsupported: [] };
    }
    case "eiki_diary": {
      const text = charaNum === 30
        ? eikiDiaryField(state, context.vm?.namedLocals?.PAGENUM, value.field, context.masterName) : undefined;
      if (text === undefined) return { value: 0, unsupported: ["K30_DIARY_DATA missing or invalid page"] };
      if (!value.numeric) return { value: hashResolvedString(text), text, unsupported: [] };
      const n = text === "" ? 0 : /^-?\d+$/.test(text) ? Number(text) : NaN;
      return Number.isSafeInteger(n) ? { value: n, unsupported: [] }
        : { value: 0, unsupported: ["K30_DIARY_DATA invalid numeric field"] };
    }
    case "indirect_local": {
      const index = evaluateValue(value.index, charaNum, state, rng, args, context);
      if (index.unsupported.length) return index;
      if (index.text !== undefined || !Number.isSafeInteger(index.value) || index.value < 0 || index.value >= 1024) {
        return { value: 0, unsupported: ["invalid indirect LOCAL index"] };
      }
      return { value: context.vm?.locals[index.value] ?? state.turnContext?.locals[index.value] ?? 0, unsupported: [] };
    }
    case "named_array": {
      if (!context.vm) return { value: 0, unsupported: [`#DIM ${value.name} without VM`] };
      const index = evaluateValue(value.index, charaNum, state, rng, args, context);
      if (index.unsupported.length > 0 || !Number.isSafeInteger(index.value)) {
        return { value: 0, unsupported: index.unsupported.length > 0
            ? index.unsupported
            : [`#DIM ${value.name} index ${index.value}`] };
      }
      return { value: context.vm.namedArrays?.[value.name]?.[index.value] ?? 0, unsupported: [] };
    }
    case "var": {
      const scope = resolveVarScope(evaluateValue, value.scope, charaNum, state, rng, args, context);
      if (scope.scope === null) return { value: 0, unsupported: scope.unsupported };
      const resolved = readVar(value.ns, scope.scope, value.id, charaNum, state);
      return resolved === null
        ? { value: 0, unsupported: [`${value.ns}:${String(value.scope)}:${value.id}`] }
        : { value: resolved, unsupported: [] };
    }
    case "arg":
      return { value: args[value.index] ?? 0, unsupported: [] };
    case "turn":
      switch (value.field) {
        case "selectCom":
          return {
            value: state.turnContext?.selectCom ?? context.commandNo ?? 0,
            unsupported: [],
          };
        case "prevCom":
          return { value: state.turnContext?.prevCom ?? 0, unsupported: [] };
        case "result":
          return {
            value: context.vm?.result[value.index] ?? state.turnContext?.result[value.index] ?? 0,
            unsupported: [],
          };
        case "local":
          return {
            value: context.vm?.locals[value.index] ?? (context.callDepth ? 0 : state.turnContext?.locals[value.index]) ?? 0,
            unsupported: [],
          };
      }
    case "string_arg":
      return { value: 0, unsupported: [`ARGS:${value.index} used as a numeric value`] };
    case "diary_max_page": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value) || subject.value < 0) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`MAX_DIARY_PAGE:${subject.value}:0`],
        };
      }
      return { value: readMaxDiaryPage(state, subject.value), unsupported: [] };
    }
    case "diary_flag": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      const page = evaluateValue(value.page, charaNum, state, rng, args, context);
      const unsupported = [...subject.unsupported, ...page.unsupported];
      if (
        unsupported.length > 0 ||
        !Number.isSafeInteger(subject.value) || subject.value < 0 ||
        !Number.isSafeInteger(page.value) || page.value < 0
      ) {
        return {
          value: 0,
          unsupported: unsupported.length > 0 ? unsupported : [`DIARY:${subject.value}:${page.value}`],
        };
      }
      return { value: readDiaryFlag(state, subject.value, page.value), unsupported: [] };
    }
    case "diary_page_set": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      const slot = evaluateValue(value.slot, charaNum, state, rng, args, context);
      const unsupported = [...subject.unsupported, ...slot.unsupported];
      if (
        unsupported.length > 0 ||
        !Number.isSafeInteger(subject.value) || subject.value < 0 ||
        !Number.isSafeInteger(slot.value) || slot.value < 0
      ) {
        return {
          value: 0,
          unsupported: unsupported.length > 0 ? unsupported : [`PAGESET:${subject.value}:${slot.value}`],
        };
      }
      return { value: readPageSet(state, subject.value)[slot.value] ?? 0, unsupported: [] };
    }
    case "dynamic_var": {
      const scope = resolveVarScope(evaluateValue, value.scope, charaNum, state, rng, args, context);
      const id = evaluateValue(value.id, charaNum, state, rng, args, context);
      const unsupported = [...scope.unsupported, ...id.unsupported];
      if (scope.scope === null || unsupported.length > 0 || !Number.isSafeInteger(id.value)) {
        return { value: 0, unsupported: unsupported.length > 0 ? unsupported : [`${value.ns} dynamic index`] };
      }
      const resolved = readVar(value.ns, scope.scope, id.value, charaNum, state);
      return resolved === null
        ? { value: 0, unsupported: [`${value.ns}:${String(scope.scope)}:${id.value}`] }
        : { value: resolved, unsupported: [] };
    }
    case "host_array": {
      const evaluated = value.indices.map((index) =>
        evaluateValue(index, charaNum, state, rng, args, context)
      );
      const unsupported = evaluated.flatMap((entry) => entry.unsupported);
      if (unsupported.length > 0 || evaluated.some((entry) => !Number.isSafeInteger(entry.value))) {
        return { value: 0, unsupported: unsupported.length > 0 ? unsupported : [value.name] };
      }
      const result = context.hostRegistry?.readArray({
        name: value.name,
        indices: evaluated.map((entry) => entry.value),
      });
      return result?.status === "supported"
        ? { value: result.value ?? 0, unsupported: [] }
        : { value: 0, unsupported: [result?.detail ?? value.name] };
    }
    case "host_string_array": {
      const evaluated = value.indices.map((index) =>
        evaluateValue(index, charaNum, state, rng, args, context)
      );
      const unsupported = evaluated.flatMap((entry) => entry.unsupported);
      if (unsupported.length > 0 || evaluated.some((entry) => !Number.isSafeInteger(entry.value))) {
        return { value: 0, unsupported: unsupported.length > 0 ? unsupported : [value.name] };
      }
      const result = context.hostRegistry?.readStringArray?.({
        name: value.name,
        indices: evaluated.map((entry) => entry.value),
      });
      if (result?.status !== "supported" && result?.status !== "empty") {
        return { value: 0, unsupported: [result?.detail ?? value.name] };
      }
      const text = result.value ?? "";
      return { value: hashResolvedString(text), text, unsupported: [] };
    }
    case "string_count": {
      const source = evaluateStringValue(value.source, charaNum, state, rng, args, context);
      const pattern = evaluateStringValue(value.pattern, charaNum, state, rng, args, context);
      const unsupported = [...source.unsupported, ...pattern.unsupported];
      if (unsupported.length > 0) return { value: 0, unsupported };
      try {
        // Emuera accepts the inline `(?i)` flag; JavaScript exposes the same
        // behavior through the `i` constructor flag.
        const caseInsensitive = /^\(\?i\)/i.test(pattern.value);
        const sourcePattern = caseInsensitive ? pattern.value.slice(4) : pattern.value;
        const matches = source.value.match(new RegExp(sourcePattern, caseInsensitive ? "gi" : "g"));
        return { value: matches?.length ?? 0, unsupported: [] };
      } catch {
        return { value: 0, unsupported: [`STRCOUNT invalid regex: ${pattern.value}`] };
      }
    }
    case "in_range": {
      const candidate = evaluateValue(value.value, charaNum, state, rng, args, context);
      const min = evaluateValue(value.min, charaNum, state, rng, args, context);
      const max = evaluateValue(value.max, charaNum, state, rng, args, context);
      const unsupported = [...candidate.unsupported, ...min.unsupported, ...max.unsupported];
      return {
        value: unsupported.length === 0 && candidate.value >= min.value && candidate.value <= max.value ? 1 : 0,
        unsupported,
      };
    }
    case "abs": {
      const inner = evaluateValue(value.value, charaNum, state, rng, args, context);
      return inner.unsupported.length > 0
        ? inner
        : { value: Math.abs(inner.value), unsupported: [] };
    }
    case "minmax": {
      const values = value.values.map((part) =>
        evaluateValue(part, charaNum, state, rng, args, context)
      );
      const unsupported = values.flatMap((part) => part.unsupported);
      if (unsupported.length > 0) return { value: 0, unsupported };
      const numeric = values.map((part) => part.value);
      return {
        value: value.op === "min" ? Math.min(...numeric) : Math.max(...numeric),
        unsupported: [],
      };
    }
    case "conditional": {
      const condition = evaluatePredicate(
        value.condition,
        charaNum,
        state,
        rng,
        args,
        context,
        context.effectSink ?? [],
      );
      if (condition.unsupported.length > 0) {
        return { value: 0, unsupported: condition.unsupported };
      }
      return evaluateValue(
        condition.value ? value.whenTrue : value.whenFalse,
        charaNum,
        state,
        rng,
        args,
        context,
      );
    }
    case "string_find": {
      const source = evaluateStringValue(value.source, charaNum, state, rng, args, context);
      const pattern = evaluateStringValue(value.pattern, charaNum, state, rng, args, context);
      const unsupported = [...source.unsupported, ...pattern.unsupported];
      return unsupported.length > 0
        ? { value: -1, unsupported }
        : { value: source.value.indexOf(pattern.value), unsupported: [] };
    }
    case "cmatch": {
      const expected = evaluateValue(value.expected, charaNum, state, rng, args, context);
      if (expected.unsupported.length > 0) return expected;
      let count = 0;
      const subjects = [state.master, ...Object.values(state.charas)];
      for (const slot of subjects) {
        const actual = readVar(value.ns, slot.charaNum, value.id, charaNum, state);
        if (actual === null) return { value: 0, unsupported: [`CMATCH(${value.ns}:${value.id})`] };
        if (actual === expected.value) count++;
      }
      return { value: count, unsupported: [] };
    }
    case "ifrand": {
      const candidates: number[] = [];
      const deleted = new Set<number>();
      const unsupported: string[] = [];
      const addSpec = (rawSpec: string): boolean => {
        for (const rawPart of rawSpec.split(",")) {
          let part = rawPart.replaceAll(" ", "").replaceAll("　", "");
          if (!part) continue;
          const remove = part.startsWith("D");
          if (remove) part = part.slice(1);
          const range = /^(-?\d+)TO(-?\d+)$/i.exec(part);
          let values: number[];
          if (range) {
            const start = Number(range[1]);
            const end = Number(range[2]);
            values = Array.from(
              { length: Math.abs(end - start) + 1 },
              (_, index) => Math.min(start, end) + index,
            );
          } else if (/^-?\d+$/.test(part)) {
            values = [Number(part)];
          } else {
            return false;
          }
          if (remove) values.forEach((candidate) => deleted.add(candidate));
          else candidates.push(...values);
        }
        return true;
      };

      for (const group of value.groups) {
        const condition = evaluatePredicate(
          group.condition,
          charaNum,
          state,
          rng,
          args,
          context,
          [],
        );
        unsupported.push(...condition.unsupported);
        if (condition.unsupported.length === 0 && condition.value && !addSpec(group.spec)) {
          unsupported.push(`IFRAND invalid value spec: ${group.spec}`);
        }
      }
      if (unsupported.length > 0) return { value: 0, unsupported };
      const available = candidates.filter((candidate) => !deleted.has(candidate));
      if (available.length === 0) {
        return { value: 0, unsupported: ["IFRAND has no eligible candidates"] };
      }
      return { value: available[rng.int(available.length)] ?? available[0]!, unsupported: [] };
    }
    case "level_threshold": {
      const index = evaluateValue(value.index, charaNum, state, rng, args, context);
      if (index.unsupported.length) return index;
      const threshold = (value.table === "EXP" ? EXPLV : PALAMLV)[index.value];
      if (index.text !== undefined || !Number.isSafeInteger(index.value) || threshold === undefined) {
        return { value: 0, unsupported: [value.table + "LV: invalid threshold index"] };
      }
      return { value: threshold, unsupported: [] };
    }
    case "level_of": {
      const amount = evaluateValue(value.amount, charaNum, state, rng, args, context);
      const cap = evaluateValue(value.cap, charaNum, state, rng, args, context);
      if (amount.unsupported.length || cap.unsupported.length) return { value: 0, unsupported: [...amount.unsupported, ...cap.unsupported] };
      if (cap.text !== undefined || amount.text !== undefined || !Number.isSafeInteger(amount.value) ||
          !Number.isSafeInteger(cap.value) || cap.value < 0) return { value: 0, unsupported: ["invalid level arguments"] };
      const level = value.table === "EXP" ? expLevel : palamLevel;
      return { value: level(amount.value, cap.value), unsupported: [] };
    }
    case "palam_level":
      return { value: palamLv(value.level), unsupported: [] };
    case "rand":
      return { value: rng.int(Math.max(1, value.max)), unsupported: [] };
    case "get_bit": {
      const source = evaluateValue(value.value, charaNum, state, rng, args, context);
      const bit = evaluateValue(value.bit, charaNum, state, rng, args, context);
      const unsupported = [...source.unsupported, ...bit.unsupported];
      if (
        unsupported.length > 0 ||
        !Number.isSafeInteger(source.value) ||
        !Number.isInteger(bit.value) ||
        bit.value < 0 ||
        bit.value > 63
      ) {
        return {
          value: 0,
          unsupported:
            unsupported.length > 0
              ? unsupported
              : [`GETBIT(${source.value},${bit.value})`],
        };
      }
      const bits = BigInt.asUintN(64, BigInt(source.value));
      return {
        value: Number((bits >> BigInt(bit.value)) & 1n),
        unsupported: [],
      };
    }
    case "cstr": {
      const resolved = evaluateStringValue(value, charaNum, state, rng, args, context);
      return { value: 0, text: resolved.value, unsupported: resolved.unsupported };
    }
    case "gift_field": {
      // GET_GIFTDATA (贈り物.ERB:584). The modern ledger already holds the
      // decoded fields. Repacking a 17-digit ID would lose precision.
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length) return subject;
      if (!Number.isSafeInteger(subject.value) || (subject.value !== 0 && !state.charas[subject.value])) {
        return { value: 0, unsupported: ["missing gift owner"] };
      }
      const ledger = state.gifts?.[subject.value];
      const index = ledger?.[value.record];
      if (index === undefined) return { value: 0, unsupported: [] };
      const field = ledger?.records[index]?.[value.field];
      return field === undefined ? { value: 0, unsupported: ["missing gift record"] }
        : { value: field, unsupported: [] };
    }
    case "add": {
      const results = value.parts.map((part) =>
        evaluateValue(part, charaNum, state, rng, args, context)
      );
      // String `+`: when EVERY part resolves to a text label (e.g.
      // `FESTIVAL() + "_1"`, `DISHNAME + "foo"`), concatenate the texts so
      // the result carries a usable string key; string parts contribute 0
      // to the numeric value. Mixed numeric adds keep the plain sum and no
      // text. Non-fatal unsupported on any part is preserved.
      const allText = results.every((result) => result.text !== undefined);
      return {
        value: results.reduce((sum, result) => sum + result.value, 0),
        ...(allText ? { text: results.map((result) => result.text ?? "").join("") } : {}),
        unsupported: results.flatMap((result) => result.unsupported),
      };
    }
    case "binary": {
      const left = evaluateValue(value.left, charaNum, state, rng, args, context);
      const right = evaluateValue(value.right, charaNum, state, rng, args, context);
      const unsupported = [...left.unsupported, ...right.unsupported];
      if (unsupported.length > 0) return { value: 0, unsupported };
      switch (value.op) {
        case "&":
          return { value: left.value & right.value, unsupported: [] };
        case "|":
          return { value: left.value | right.value, unsupported: [] };
        case "*":
          return { value: left.value * right.value, unsupported: [] };
        case "/":
          return {
            value: right.value === 0 ? 0 : Math.trunc(left.value / right.value),
            unsupported: [],
          };
        case "%":
          return {
            value: right.value === 0 ? 0 : left.value % right.value,
            unsupported: [],
          };
        case "-":
          return { value: left.value - right.value, unsupported: [] };
      }
    }
    case "k120_helper":
    case "k60_attitude":
    case "k49_relationship":
    case "be_seen":
    case "find_lover":
    case "find_around":
    case "form_k113":
    case "k17_master_alice_child":
    case "k60_has_fucked_parsee":
    case "k70_helper":
    case "k83_helper":
    case "authored_state_helper":
    case "k15_helper":
    case "k30_check_hen_t":
    case "k30_drunk":
    case "k15_hate_anger":
    case "k2_helper":
    case "alice_read_index":
      return evaluatePersonalValue(value, charaNum, state, rng, args, context, evaluateValue);
    case "uwaki_history":
    case "exp_up":
    case "soaked_or_not":
    case "pregnancy_possible":
    case "nemuke":
    case "lover_count":
    case "taste_reaction":
    case "yogore":
    case "estrus_cycle":
    case "is_drunk":
    case "alcohol_taste":
    case "shirahu":
    case "otoko_girai":
    case "has_penis":
    case "gender_test":
    case "same_sex":
    case "virgin_test":
    case "fallen":
    case "angry":
    case "in_heat":
    case "is_lover":
    case "is_sexing":
    case "is_master":
    case "is_nonhuman":
    case "is_standing_sex":
    case "is_dating_with_player":
    case "erect":
    case "working":
    case "is_here":
    case "group_match":
    case "npc_affinity":
    case "target_count":
    case "chara_count":
    case "relationship_state":
    case "fill_rate":
      return evaluateCharacterValue(value, charaNum, state, rng, args, context, evaluateValue);
    case "item_price":
    case "dish_type":
    case "dish_name":
    case "room_data":
    case "dish_number":
    case "room_owner":
    case "activity":
    case "day":
    case "time":
    case "state":
    case "youbi_match":
    case "fishing_size":
    case "fishsize_record":
    case "fish_exp":
    case "weekday_test":
    case "get_month":
    case "moon_watch":
    case "name_moon":
    case "date_name":
    case "where_about":
    case "map_id":
    case "omaneki_beya":
    case "in_room_number":
    case "road_to":
    case "open_place":
    case "get_charahome":
    case "cannot_danmaku":
    case "weather_test":
    case "is_library":
    case "in_room":
    case "location_test":
    case "at_home":
    case "date_now":
    case "room_target":
    case "suika_setting":
      return evaluateWorldValue(value, charaNum, state, rng, args, context, evaluateValue);
  }
}

// Predicates and helper calls can themselves contain expressions. Bind the
// two recursive entry points once, after their supporting modules initialize.
export const evaluatePredicate = createPredicateEvaluator(evaluateValue);
initializeFunctionCallRegistry(evaluateValue, evaluatePredicate);

/** Whether the static router has a deterministic handler for a parsed
 * predicate function call. Coverage tooling uses the same registry so its
 * report cannot claim a helper is supported merely because its syntax parsed.
 */
export function isFunctionCallPredicateSupported(name: string): boolean {
  return Boolean(FUNCTION_CALL_PREDICATE_REGISTRY[name.toUpperCase()]);
}

export function isFunctionCallValueSupported(name: string): boolean {
  return Boolean(FUNCTION_CALL_VALUE_REGISTRY[name.toUpperCase()]);
}
