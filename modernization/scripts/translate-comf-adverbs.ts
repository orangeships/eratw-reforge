/**
 * Repair script round 2: translate the English adverb `word` values in
 * touch-class comf defs. translate-comf-narration.ts only handled the
 * narration template strings; the `const word = ...` triple-string is its
 * own statement and needs a separate pass.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFS_DIR = "modernization/runtime/command/comf/defs";

const ADVERB_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  // comf302 / comf308 / comf335
  [/\bc\.outcome === 1 \? "warmly" : c\.outcome === -1 \? "awkwardly" : "gently"/g,
    'c.outcome === 1 ? "温柔地" : c.outcome === -1 ? "笨拙地" : "轻轻"'],
  [/\bc\.outcome === 1 \? "happily" : c\.outcome === -1 \? "awkwardly" : "calmly"/g,
    'c.outcome === 1 ? "幸福地" : c.outcome === -1 ? "尴尬地" : "静静"'],
  [/\bc\.outcome === 1 \? "playfully" : c\.outcome === -1 \? "too hard" : "lightly"/g,
    'c.outcome === 1 ? "调皮地" : c.outcome === -1 ? "用力地" : "轻轻"'],
  [/\bc\.outcome === 1 \? "playfully" : c\.outcome === -1 \? "clumsily" : "lightly"/g,
    'c.outcome === 1 ? "调皮地" : c.outcome === -1 ? "笨拙地" : "轻轻"'],
  [/\bc\.outcome === 1 \? "tenderly" : c\.outcome === -1 \? "clumsily" : "carefully"/g,
    'c.outcome === 1 ? "温柔地" : c.outcome === -1 ? "笨拙地" : "小心翼翼"'],
  [/\bc\.outcome === 1 \? "captivated" : c\.outcome === -1 \? "stumbled through" : "read"/g,
    'c.outcome === 1 ? "声情并茂地" : c.outcome === -1 ? "磕磕巴巴地" : "认真"'],
  // comf331 — three-armed ternary with all-string literal list
  [/\bc\.outcome === 1 \? "smoothly served" : c\.outcome === -1 \? "uneasily poured" : "served"/g,
    'c.outcome === 1 ? "流畅地" : c.outcome === -1 ? "不安地" : ""'],
  // comf363 / comf416 single-arm adverb ternaries
  [/\bc\.outcome === 1 \? "beautifully performed" : c\.outcome === -1 \? "stumbled through a performance" : "performed"/g,
    'c.outcome === 1 ? "出色地" : c.outcome === -1 ? "磕磕绊绊地" : ""'],
];

let totalHits = 0;
for (const entry of readdirSync(DEFS_DIR)) {
  if (!entry.startsWith("comf") || !entry.endsWith(".ts")) continue;
  const path = join(DEFS_DIR, entry);
  const original = readFileSync(path, "utf8");
  let next = original;
  let hits = 0;
  for (const [pattern, replacement] of ADVERB_MAP) {
    next = next.replace(pattern, () => {
      hits += 1;
      return replacement;
    });
  }
  if (hits > 0) {
    writeFileSync(path, next, "utf8");
    console.log(`[ok ] ${entry}  ${hits} adverb(s) translated`);
    totalHits += hits;
  }
}
console.log(`\n${totalHits} adverb ternaries translated.`);