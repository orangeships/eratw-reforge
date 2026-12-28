import type { ExtractedFunc } from "./extractor.js";
import type { KojoCallBinding, KojoNode, KojoValue } from "../../runtime/kojo/types.js";
import {
  parseKojoValue, parseStringTemplate, splitFunctionArguments, type ScopedKojoSymbols,
} from "./parser.js";

type Destination = KojoCallBinding["target"];

function destination(fn: ExtractedFunc, field: string): Destination | null {
  const arg = /^(ARGS?)(?::(\d+))?$/i.exec(field);
  if (arg) {
    const index = Number(arg[2] ?? 0);
    if (!Number.isSafeInteger(index) || index > 1023) return null;
    return { kind: arg[1]!.toUpperCase() === "ARGS" ? "args" : "arg", index };
  }
  // Direct writes through e.g. CFLAG or REF parameters would bypass the
  // transaction. Accept only explicit scalar procedure-local declarations.
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(field)) return null;
  for (const line of fn.body) {
    const def = /^#(DIMS?)\s+(?:DYNAMIC\s+)?([^\s=,]+)\s*$/i.exec(line.trim());
    if (def && def[2] === field) {
      return { kind: def[1]!.toUpperCase() === "DIMS" ? "named-string" : "named", name: field };
    }
  }
  return null;
}

function argument(raw: string, symbols: ScopedKojoSymbols): KojoValue | null {
  const quoted = /^(@?)"((?:[^"]|"")*)"$/u.exec(raw);
  if (quoted) {
    const value = quoted[2]!.replace(/""/g, '"');
    return quoted[1] ? { kind: "string-template", parts: parseStringTemplate(value) }
      : { kind: "string_literal", value };
  }
  const results = /^RESULTS(?::(\d+))?$/iu.exec(raw);
  if (results) return { kind: "string-template", parts: [{ kind: "results", index: Number(results[1] ?? 0) }] };
  return parseKojoValue(raw, symbols);
}

/** Keep arguments as expressions. Substituting text would re-evaluate RAND
 * at each use and change both evaluation order and the enclosing locals. */
export function makeKojoCallNode(
  callee: ExtractedFunc,
  args: readonly string[],
  body: KojoNode,
  line: number,
  symbols: ScopedKojoSymbols,
): KojoNode {
  const name = callee.name.replace(/^@/, "");
  const reject = (reason: string): KojoNode => ({
    type: "unsupported-effect", raw: "CALL " + name, line, reason,
  });
  const declaration = callee.signature?.slice(callee.name.length).trim() ?? "";
  const params = declaration.startsWith("(") && declaration.endsWith(")")
    ? splitFunctionArguments(declaration.slice(1, -1))
    : declaration.startsWith(",") ? splitFunctionArguments(declaration.slice(1))
      : declaration ? null : [];
  if (!params || params.length > 64 || args.length > params.length) {
    return reject("unsupported CALL signature or argument count");
  }
  const bindings: KojoCallBinding[] = [];
  const used = new Set<string>();
  for (const [i, param] of params.entries()) {
    const match = /^([^\s=]+)\s*(?:=\s*(.+))?$/u.exec(param);
    const target = match && destination(callee, match[1]!);
    if (!target) return reject("unsupported CALL parameter " + (i + 1));
    const key = target.kind + "/" + ("index" in target ? target.index : target.name);
    if (used.has(key)) return reject("duplicate CALL parameter " + (i + 1));
    used.add(key);
    const isString = target.kind === "args" || target.kind === "named-string";
    const provided = args[i]?.trim();
    const raw = provided || match[2]?.trim() || (isString ? '""' : "0");
    if (!provided && !/^(?:[+-]?\d+|"(?:[^"]|"")*")$/u.test(raw)) {
      return reject("non-literal CALL default " + (i + 1));
    }
    const value = argument(raw, symbols);
    if (!value) return reject("unsupported CALL argument " + (i + 1));
    bindings.push({ target, value });
  }
  return { type: "call", name, bindings, body, line };
}
