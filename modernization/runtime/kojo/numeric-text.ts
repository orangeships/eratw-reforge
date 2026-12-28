import { parseKojoNumericText } from "../../importer/kojo/parser.js";
import { DEFAULT_KOJO_SYMBOLS, mergeKojoSymbolTables, SCOPED_KOJO_SYMBOLS, type KojoSymbolTables } from "./symbol-table.js";
import type { KojoValue } from "./types.js";

/** Evaluate source markup before substituting names and saved strings. They
 * are display data, never code. Numeric expressions share the predicate AST. */
export function formatKojoNumbers(
  text: string, charaNum: number, locals: Record<string, number> | undefined,
  symbols: KojoSymbolTables | undefined, evaluate: (expr: KojoValue) => number | null,
  unsupported: Set<string>,
): string {
  if (!text.includes("{") && !text.includes("%FORMAT_VERSION(") && !text.includes("TOSTR(")) return text;
  const tables = symbols ?? DEFAULT_KOJO_SYMBOLS;
  const scope = {
    ...mergeKojoSymbolTables(tables, SCOPED_KOJO_SYMBOLS[charaNum]),
    namedLocals: new Set(Object.keys(locals ?? {})),
  };
  const number = (source: string) => {
    const raw = source.trim();
    const invert = raw.startsWith("!");
    const expr = parseKojoNumericText(invert ? raw.slice(1) : raw, scope);
    const value = expr && evaluate(expr);
    if (value === null || !Number.isSafeInteger(value)) {
      unsupported.add("PRINTFORM: " + raw);
      return 0;
    }
    return invert ? Number(!value) : value;
  };
  // fromEN/MISC.ERB:1452 and K31_UPDATE:75–76. K31 deliberately uses
  // zero-padded minor versions, unlike the three-component EN formatter.
  return text
    .replace(/%FORMAT_VERSION\(([^%\r\n()]+)\)%/g, (_, expr: string) => {
      const v = number(expr);
      return [Math.trunc(v / 100), Math.trunc(v % 100 / 10), v % 10].join(".");
    })
    .replace(/%"([^"%]*)"\s*\+\s*TOSTR\(([\p{L}_\d]+)\)\s*\+\s*"\."\s*\+\s*TOSTR\(([\p{L}_\d]+),\s*"D2"\)%/gu,
      (_, label: string, major: string, minor: string) => label + number(major) + "." + String(number(minor)).padStart(2, "0"))
    .replace(/\{([^{}\r\n,]+?)(?:,\s*(\d{1,2}))?\}/g, (_, source: string, width?: string) =>
      String(number(source)).padStart(Number(width ?? 0), " "))
    // Keep the literal percent sign distinct from a second %TOKEN%
    // when adjacent PRINTFORMs are joined (K70's before → after table).
    .replace(/\\%/g, "％");
}
