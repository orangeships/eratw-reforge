/** Shared formatting for printed lines and labels. Draw choices in source order. */
import type { KojoLine, KojoStagedEffect } from "../types.js";
import {
  selectTextrAlternatives, substituteKojoCallNames, substituteKojoStateFormatters,
  substituteKojoStringLocals,
} from "../text-renderer.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { formatKojoNumbers } from "../numeric-text.js";
import type { KojoResolveContext } from "./context.js";
import { inlinePredicate, evaluateNamedLocalPredicate } from "./conditions.js";
import { evaluateValue, evaluatePredicate } from "./expressions.js";

const INLINE_CONDITIONAL_RE = /\\?@\s*([^?#@]+?)\s*\?\s*([^#@]*?)\s*#\s*([^@]*?)\s*\\?@/g;

function renderInlineConditionals(
  text: string,
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  unsupported: Set<string>,
  effects: KojoStagedEffect[],
  context: KojoResolveContext,
): string {
  if (!text.includes("@")) return text;
  // Form strings also allow an outer percent pair around a conditional.
  // Remove that pair only, keeping the inner formatter's own delimiters.
  const normalized = text.replace(/%(\\@[^@\r\n]*?\\@)%/g, (match, condition: string, start: number) => {
    // In %LEFT%\@ ... \@%RIGHT% the two signs belong to the adjoining
    // names. A genuine outer pair starts outside a percent formatter.
    return (text.slice(0, start).match(/%/g)?.length ?? 0) % 2 ? match : condition;
  });
  return normalized.replace(INLINE_CONDITIONAL_RE, (_all, cond: string, yes: string, no: string) => {
    // Inline `\@有主语?then#else\@` expressions are evaluated after the
    // source parser has already built the VM frame.  A bare named local is
    // therefore more specific than the generic system-variable fallback;
    // resolve it against that frame first so dispatcher locals do not become
    // `unbound-system-var` diagnostics merely because parsePredicate has no
    // declaration table at this late render stage.
    const inlineLocal = evaluateNamedLocalPredicate(cond, context);
    const evaluation = inlineLocal ?? evaluatePredicate(
      inlinePredicate(cond, context),
      charaNum,
      state,
      rng,
      args,
      context,
      effects,
    );
    for (const raw of evaluation.unsupported) unsupported.add(raw);
    return evaluation.value ? yes.trim() : no.trim();
  });
}

/** Render lines and menu labels in source order, using the current registers. */
export function renderLines(
  lines: readonly KojoLine[],
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  out: KojoLine[],
  unsupported: Set<string>,
  effects: KojoStagedEffect[],
  context: KojoResolveContext,
): void {
  for (const l of lines) {
    const selectedText = selectTextrAlternatives(l.text, rng);
    const conditionalText = renderInlineConditionals(
      selectedText,
      charaNum,
      state,
      rng,
      args,
      unsupported,
      effects,
      context,
    );
    const transformedText = context.lineTransform
      ? context.lineTransform(conditionalText)
      : conditionalText;
    // A caller can only opt out of a line when it knows that an authored
    // formatter cannot be restored. Treat that as unsupported for the
    // whole route: emitting the adjacent PRINT/PRINTL fragments would
    // otherwise fabricate a truncated sentence.
    if (transformedText === null) {
      unsupported.add("line transform");
      continue;
    }
    const renderOptions = {
      state,
      charaNum,
      rng,
      nameResolver: context.nameResolver,
      aliases: context.callNameAliases,
      masterName: context.masterName,
      targetName: context.targetName,
      numericLocals: context.vm?.locals,
      numericArgs: args,
      namedLocals: context.vm?.namedLocals,
      stringLocals: context.vm?.resolvedStringLocals,
      evaluateCondition: (raw: string) => {
        const evaluation = evaluatePredicate(
          inlinePredicate(raw, context),
          charaNum,
          state,
          rng,
          args,
          context,
          effects,
        );
        for (const detail of evaluation.unsupported) unsupported.add(detail);
        return evaluation.unsupported.length > 0 ? null : evaluation.value;
      },
    };
    const numericText = l.form.includes("FORM")
      ? formatKojoNumbers(transformedText, charaNum, context.vm?.namedLocals, context.symbols, expr => {
          const n = evaluateValue(expr, charaNum, state, rng, args, context);
          return n.unsupported.length ? null : n.value;
        }, unsupported)
      : transformedText;
    const rendered = substituteKojoCallNames(
      substituteKojoStateFormatters(
        substituteKojoStringLocals(
          substituteKojoCallNames(numericText, renderOptions),
          context.vm,
          state,
        ),
        renderOptions,
      ),
      renderOptions,
    );
    const text = context.frame && l.form.includes("FORM")
      ? rendered.replace(/%ARGS(?::(\d+))?%/gi, (_, slot: string | undefined) => context.stringArgs?.[Number(slot ?? 0)] ?? "")
      : rendered;
    const { hph, ...line } = l;
    out.push({ ...line, text: hph ? text.replaceAll("HPH", "❤").replaceAll("BPB", "///") : text });
  }
}
