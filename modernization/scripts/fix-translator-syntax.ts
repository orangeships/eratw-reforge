/**
 * Repair script for translate-comf-narration.ts: it accidentally converted
 * JS-statement-ending `;` into CJK `。` outside template literals. Restore
 * those semicolons; keep `。` that genuinely ends a template-literal value.
 *
 * Heuristic: a line whose trailing character is `。` AND whose content is
 * JS (contains an assignment or return, and the `。` is NOT inside a
 * quoted string in that line) — replace the trailing `。` with `;`.
 *
 * Idempotent.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFS_DIR = "modernization/runtime/command/comf/defs";
const FULL_STOP = "。";
let totalFixed = 0;

for (const entry of readdirSync(DEFS_DIR)) {
  if (!entry.startsWith("comf") || !entry.endsWith(".ts")) continue;
  const path = join(DEFS_DIR, entry);
  const original = readFileSync(path, "utf8");
  const lines = original.split(/\r?\n/);
  let fileHits = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!line.endsWith(FULL_STOP)) continue;
    // Must look like a JS statement: const/return/let/var assignment or
    // bare expression statement. Skip pure-comment lines.
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
    if (!/^(const|let|var|return|throw)\b|=/.test(trimmed)) continue;
    // Skip lines where the FULL_STOP is plausibly inside a string — heuristic:
    // count unescaped quotes on this line. If odd number of `"` before the last `。`,
    // the line ends inside a string → keep `。`. Use a simple scan.
    const upToStop = line.slice(0, line.lastIndexOf(FULL_STOP));
    const dquotes = (upToStop.match(/(?<!\\)"/g) ?? []).length;
    if (dquotes % 2 === 1) continue;
    // OK — the trailing FULL_STOP is a JS terminator that was mis-converted.
    lines[i] = line.slice(0, line.length - 1) + ";";
    fileHits += 1;
  }
  if (fileHits > 0) {
    writeFileSync(path, lines.join(original.includes("\r\n") ? "\r\n" : "\n"), "utf8");
    console.log(`[ok ] ${entry}  ${fileHits} terminator(s) restored`);
    totalFixed += fileHits;
  }
}

console.log(`\n${totalFixed} JS terminators restored across all files.`);