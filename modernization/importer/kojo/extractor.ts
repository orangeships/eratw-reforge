/**
 * Phase 6.1 — KojoExtractor.
 *
 * Pure function: take ERB text → list of `@FUNC_NAME` declarations and
 * their bodies. This is the BOTTOM layer of the KojoParser pipeline;
 * `parser.ts` consumes the body strings and turns them into the branch
 * tree (`parser-types.ts`).
 *
 * **Deliberate non-features** (deferred to later phases):
 *   - We don't try to resolve `$FUNCTION` or `%FUNCTION%` references —
 *     those live in `event-messages.ts`'s scope.
 *   - We don't track line numbers across continuation lines.
 *   - We don't dedupe @-funcs with the same name appearing multiple
 *     times in one file (eraTW never does that, but defensively we'd
 *     take the last one — we don't).
 *
 * Encoding: input is expected to already be a UTF-8 string (caller
 * decodes via `readCsvText` / `readErbText`). The extractor is encoding
 * agnostic.
 */

/** A single `@FUNC` block extracted from an ERB file. */
export interface ExtractedFunc {
  /** Full name including the leading `@`. */
  name: string;
  /** Original declaration including arguments, without trailing comments. */
  signature?: string;
  /** Original 1-based source coordinates for linked procedure diagnostics. */
  sourceLines?: number[];
  /** 1-based line number of the `@`-declaration. */
  declLine: number;
  /** Raw body lines (trimmed, comments stripped, blank lines removed),
   *  in source order. The last meaningful statement may be `RETURN n`
   *  or another `@FUNC` declaration. */
  body: string[];
}

/** Names can start with CJK (e.g. @日期差). Never match only a prefix. */
const AT_RE = /^@([^\s(,;]+)/u;

export function kojoFunctionName(declaration: string): string | undefined {
  return AT_RE.exec(declaration.trim())?.[1];
}

/** Strip an inline `;...` comment from a line, preserving leading
 *  whitespace so the parser can still detect indentation depth. */
function stripInlineComment(line: string, linked = false): string {
  const semi = line.indexOf(";");
  if (!linked || semi < 0) return semi < 0 ? line : line.slice(0, semi);
  // Native PRINT/PRINTFORM consume the remainder as text. In particular
  // a semicolon within an ASCII drawing is ink, not an ERB comment.
  if (/^PRINT(?:FORM|PLAINFORM|PLAIN)?[DS]?[LW]?\s/i.test(line)) return line;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"' && line[i - 1] !== "\\") quoted = !quoted;
    if (line[i] === ";" && !quoted) return line.slice(0, i);
  }
  return line;
}

/** Trim trailing whitespace (tabs / spaces / CR). */
function rtrim(line: string): string {
  return line.replace(/[\t ]+$/, "").replace(/\r$/, "");
}

/**
 * Scan ERB text and return one `ExtractedFunc` per `@FUNC` declaration.
 * The body of each func runs until the next `@`-declaration or EOF.
 * Blank lines and pure-comment lines inside the body are filtered out
 * (the parser only cares about executable lines).
 */
export function extractFuncs(text: string, options?: { linked: boolean; lineOffset?: number }): ExtractedFunc[] {
  const lines = text.split(/\r?\n/);
  const out: ExtractedFunc[] = [];
  let current: ExtractedFunc | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = rtrim(raw).trim();
    // Skip blank lines outside any func.
    if (trimmed.length === 0) continue;

    const name = kojoFunctionName(trimmed);
    if (name) {
      // Close out the previous func (if any).
      if (current) out.push(current);
      current = {
        name: "@" + name,
        signature: stripInlineComment(trimmed, options?.linked).trim(),
        ...(options?.linked && { sourceLines: [] }),
        declLine: (options?.lineOffset ?? 0) + i + 1,
        body: [],
      };
      // Some `@FUNC` declarations put the args on the same line; we
      // strip the comment but keep the args out of the body. The
      // first body line is the next non-empty, non-@-line.
      continue;
    }

    if (!current) continue; // text before the first `@` is module prelude

    // PRINTL and PRINTDL consume one separator. Its remaining tabs, full-width spaces
    // and trailing spaces are literal columns in upstream character art.
    const stripped = options?.linked && /^PRINTD?L[ \t]/i.test(raw.trimStart())
      ? raw.trimStart().replace(/\r$/, "")
      : stripInlineComment(trimmed, options?.linked).trim();
    if (stripped.length === 0) continue;
    current.body.push(stripped);
    current.sourceLines?.push((options?.lineOffset ?? 0) + i + 1);
  }

  if (current) out.push(current);
  return out;
}
