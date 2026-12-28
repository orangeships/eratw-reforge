/**
 * Read a trace's ORIGINAL-GAME screen capture as clean, human-readable text.
 *
 * The raw `text99xx.txt` is unreadable by hand: the recorder (trace-state.ERB)
 * escapes every on-screen glyph-separator '|' to `<P>` and '#' to `<H>`, and
 * the file is one long '#'-joined line. This tool does what `unsanitizeScreen`
 * does in the parser, then prints each command's NEW screen lines, dropping the
 * emuera render markup (<shape>/<img>/<div>) and blank/ruler noise so you can
 * actually see what the original frontend rendered for each command.
 *
 * Usage:
 *   npx tsx modernization/oracle/show-screen.ts [txt9910.txt] [--raw]
 *   (no arg → newest trace in sav/; --raw → keep <shape>/<img> markup lines)
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseTrace } from "./trace.js";

const savDir = resolve(import.meta.dirname, "../../eratw-sub-modding-main/sav");

function pickNewest(dir: string): string {
  let best: { path: string; mtime: number } | null = null;
  for (const name of readdirSync(dir)) {
    const m = name.match(/^txt(99\d{2})\.txt$/i);
    if (!m) continue;
    const n = Number(m[1]);
    if (n < 9902 || n > 9999) continue;
    const p = resolve(dir, name);
    const mt = statSync(p).mtimeMs;
    if (!best || mt > best.mtime) best = { path: p, mtime: mt };
  }
  if (!best) throw new Error(`no trace file (txt99xx.txt) in ${dir}`);
  return best.path;
}

const args = process.argv.slice(2);
const raw = args.includes("--raw");
const fileArg = args.find((a) => !a.startsWith("--"));
const tracePath = fileArg
  ? (fileArg.includes("/") || fileArg.includes("\\") ? fileArg : resolve(savDir, fileArg))
  : pickNewest(savDir);

let text = readFileSync(tracePath, "utf-8");
if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

// emuera render directives the original engine draws as graphics, not text.
const MARKUP = /<(shape|img|div|\/div)\b/i;
const RULER = /^[\s*=━─-]+$/; // separator rulers / spacers, no real content

const steps = parseTrace(text);
console.log(`trace: ${tracePath}\nsteps: ${steps.length}\n`);

for (const s of steps) {
  const lines = s.newScreen ?? s.screen ?? [];
  const shown = lines
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => raw || (!MARKUP.test(l) && !RULER.test(l)));
  if (s.seq === 0 && shown.length === 0) continue;
  console.log(`── seq=${s.seq} com=${s.commandNo} tgt=${s.target} (${shown.length} 行) ──`);
  for (const l of shown) console.log(`  ${l}`);
  console.log("");
}
