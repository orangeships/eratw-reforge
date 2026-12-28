/**
 * Round 5: repair remaining JS-terminator damage. Round 1's heuristic
 * missed lines like `${favorDelta}.`。` where the CJK period was outside
 * the template literal (the JS terminator) but the line did not match
 * `return|const|=|=`. Catch them by detecting `.\`。$` and `\`。$` at
 * line end and converting the trailing `。` back to `;`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFS_DIR = "modernization/runtime/command/comf/defs";
let totalFixed = 0;

for (const entry of readdirSync(DEFS_DIR)) {
  if (!entry.startsWith("comf") || !entry.endsWith(".ts")) continue;
  const path = join(DEFS_DIR, entry);
  const original = readFileSync(path, "utf8");
  const lines = original.split(/\r?\n/);
  let fileHits = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    // Patterns the prior pass missed:
    //   - `}.` followed by `。` — typical template-end + broken JS terminator
    //   - any line ending with `\`` followed by `。` (no JS terminator)
    if (line.endsWith("`。" )) {
      lines[i] = line.slice(0, -2) + "`;";
      fileHits += 1;
    } else if (/\}\$\{[^}]+\}\.\`．$/.test(line)) {
      // `}${favorDelta}.。` — should be `}${favorDelta}.。;` no,
      // actually `${favorDelta}.` is inside template, `。` is JS terminator
      lines[i] = line.slice(0, -1) + ";";
      fileHits += 1;
    } else if (/`．$/.test(line)) {
      // `\`。` — backtick-close followed by CJK period (JS terminator broken)
      lines[i] = line.slice(0, -1) + ";";
      fileHits += 1;
    }
  }
  if (fileHits > 0) {
    writeFileSync(path, lines.join(original.includes("\r\n") ? "\r\n" : "\n"), "utf8");
    console.log(`[ok ] ${entry}  ${fileHits} terminator(s) restored`);
    totalFixed += fileHits;
  }
}
console.log(`\n${totalFixed} JS terminators restored.`);