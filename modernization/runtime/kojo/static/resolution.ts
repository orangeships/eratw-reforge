/** Finalize a complete walk without evaluating expressions or committing effects. */
import type {
  KojoDiagnostic, KojoLine, KojoNode, KojoStagedEffect, KojoResolution, PendingKojoChoice,
} from "../types.js";
import { validateKojoLines } from "../text-validation.js";

/**
 * Whether an UPDATE_K body contains player-visible interaction or a state
 * change.  A surprising number of upstream character files only declare an
 * empty hook (`RETURN 1`), sometimes behind SKIPSTART/SKIPEND.  Those hooks
 * are authoring placeholders, not initialization work, and must not produce a
 * fake "adjusting" step in the new-game screen.
 */
export function hasActionableKojoNode(node: KojoNode): boolean {
  switch (node.type) {
    case "lines":
      return node.lines.length > 0;
    case "seq":
      // `RETURN 1` terminates the upstream function. Some legacy files keep
      // later event bodies in the same source slice, so do not mistake those
      // unreachable lines for UPDATE_K work.
      for (const child of node.children) {
        if (hasActionableKojoNode(child)) return true;
        if (child.type === "return") return false;
      }
      return false;
    case "if":
      return node.arms.some((arm) => hasActionableKojoNode(arm.body));
    case "rand":
      return node.cases.some(hasActionableKojoNode);
    case "select":
      return node.cases.some((entry) => hasActionableKojoNode(entry.body))
        || (node.defaultCase !== null && hasActionableKojoNode(node.defaultCase));
    case "call":
    case "for":
    case "repeat":
    case "while":
      return hasActionableKojoNode(node.body);
    case "choice":
    case "input":
    case "diary-page-setting":
    case "effect":
    case "unsupported-effect":
      return true;
    case "break":
    case "goto":
    case "continue":
    case "local-set":
    case "result-set":
    case "return":
      return false;
  }
}

/** The distributed COM416 form includes an authoring checkbox and RETURN 1
 * even when nobody has written a single branch. Inspect the whole tree, not
 * just the path taken today. Character/roleplay gates run before this walk. */
function isBlankMusicTemplate(node: KojoNode): boolean {
  if (node.type !== "seq" || node.children.length !== 3) return false;
  const [toggle, body, end] = node.children;
  function emptyBranches(branch: KojoNode): boolean {
    // Only nested authoring slots qualify. Even an early RETURN, a local
    // assignment or an unreachable effect is enough to preserve the gate.
    if (branch.type === "seq") return branch.children.every(emptyBranches);
    if (branch.type === "if") return branch.arms.every(arm => emptyBranches(arm.body));
    if (branch.type === "select") return branch.cases.every(entry => emptyBranches(entry.body))
      && (!branch.defaultCase || emptyBranches(branch.defaultCase));
    return false;
  }
  return toggle?.type === "local-set" && toggle.op === "set" && toggle.target.kind === "slot"
    && toggle.target.index === 0 && toggle.value.kind === "number" && [0, 1].includes(toggle.value.value)
    && body?.type === "if" && emptyBranches(body)
    && end?.type === "return" && end.value?.kind === "number" && end.value.value === 1;
}

export function dialogueStatus(status: KojoResolution["status"], node: KojoNode, commandNo?: number, touched = false) {
  if (status !== "gated") return status;
  if (commandNo === 416) return isBlankMusicTemplate(node) ? "not-authored" : "gated";
  return touched ? "resolved" : "gated";
}

function labelForValidation(label: KojoLine): KojoLine {
  // A range like 20%～40% contains two literal signs, not an ERB token.
  // Normalize only for validation. Keep the displayed label unchanged.
  const text = label.text.replace(/(\d)%(?=\s*(?:[～~至到、，,或/–—-]\s*)?\d+(?:\.\d+)?%)/gu, "$1％");
  return { ...label, text };
}

export function finalizeResolution(
  lines: KojoLine[],
  effects: KojoStagedEffect[],
  unsupportedPredicates: Set<string>,
  unsupportedEffects: Set<string>,
  pending: PendingKojoChoice | null = null,
  menuLabels: KojoLine[] = [],
): KojoResolution {
  const predicateList = [...unsupportedPredicates];
  const effectList = [...unsupportedEffects];
  const coalescedLines: KojoLine[] = [];
  let pendingLine: KojoLine | undefined;
  for (const line of lines) {
    pendingLine = pendingLine
      ? { ...line, text: pendingLine.text + line.text, line: pendingLine.line }
      : { ...line };
    if (line.form.endsWith("L") || line.form.endsWith("W")) {
      coalescedLines.push(pendingLine);
      pendingLine = undefined;
    }
  }
  if (pendingLine) coalescedLines.push(pendingLine);
  const validLines: KojoLine[] = [];
  const textDiagnostics: KojoDiagnostic[] = validateKojoLines(menuLabels.map(labelForValidation));
  for (const line of coalescedLines) {
    const lineDiagnostics = validateKojoLines([line]);
    if (lineDiagnostics.length === 0) validLines.push(line);
    else textDiagnostics.push(...lineDiagnostics);
  }
  const diagnostics = [
    ...predicateList.map((detail) => ({
      code: "unsupported-predicate" as const,
      detail,
    })),
    ...effectList.map((detail) => ({
      code: "unsupported-effect" as const,
      detail,
    })),
    ...textDiagnostics,
  ];
  if (diagnostics.length > 0) {
    return {
      // An unsupported predicate/effect can make an ELSE line describe the
      // wrong branch. Keep diagnostics, but never display a partial route.
      status: "unsupported",
      lines: [],
      effects: [],
      unsupportedPredicates: predicateList,
      unsupportedEffects: effectList,
      diagnostics,
    };
  }
  // A script may open with a menu or ask again immediately after an answer.
  // The prompt is player-facing output even when no PRINT or effect precedes it.
  return {
    status: validLines.length > 0 || effects.length > 0 || pending?.options.length ? "resolved" : "gated",
    lines: validLines,
    effects,
    unsupportedPredicates: predicateList,
    unsupportedEffects: effectList,
    diagnostics: [],
  };
}
