// Phase 2.3-kojo read-only survey for ERB/口上・メッセージ関連/.
//
// Inverse of survey-erb-encoding.mjs: that one EXCLUDES the kojo dir,
// this one is focused on it. Walks the whole subtree and prints:
//
//   1. Inventory counts (total files, ERB/ERH, M_KOJO, generic, non-canonical).
//   2. Encoding tally (BOM types + no-BOM clean-UTF-8 / not-UTF-8 split).
//   3. Per-depth dir counts (chara / variant / subvariant / depth-4+).
//   4. M_KOJO regex coverage: how many of the 2182 M_KOJO_K<num>_* files
//      match the proposed regex, and which do not.
//
// Output: a one-shot summary on stdout. No files are written.
//
// Usage:
//   node modernization/scripts/survey-kojo.mjs <kojoRoot>
//   (default: ../eratw-sub-modding-main/ERB/口上・メッセージ関連 relative to repo root)

import fs from "node:fs";
import path from "node:path";

const KOJO_RE = /^M_KOJO_(K\d+(?:_\d+)*|KX)_(.+)\.(?:ERB|erb)$/i;

const root = process.argv[2] ?? "eratw-sub-modding-main/ERB/口上・メッセージ関連";
const absRoot = path.resolve(root);
if (!fs.existsSync(absRoot)) {
  console.error(`[survey-kojo] root not found: ${absRoot}`);
  process.exit(1);
}

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.isFile()) out.push(p);
  }
  return out;
}

const all = walk(absRoot);
const byDepth = new Map();
for (const f of all) {
  const rel = path.relative(absRoot, f);
  const d = rel.split(path.sep).length - 1;
  byDepth.set(d, (byDepth.get(d) ?? 0) + 1);
}

// --- 1. inventory ---------------------------------------------------------
const sourceExt = (f) => /\.(ERB|erb|ERH|erh)$/i.test(f);
const sources = all.filter(sourceExt);
const mKojo = sources.filter((f) => /M_KOJO_/i.test(path.basename(f)));
const mKojoKnum = mKojo.filter((f) => /M_KOJO_K\d+(?:_\d+)*_/i.test(path.basename(f)));
const mKojoKx = mKojo.filter((f) => /M_KOJO_KX_/i.test(path.basename(f)));
const generic = sources.filter((f) => !/M_KOJO_/i.test(path.basename(f)) && f.includes("口上・メッセージ関連" + path.sep) && /EVENT_MESSAGE|KOJO_MESSAGE|COMMON_KOJO|AUTO_AEGI|STAND_COM|TINKO_TYPE/.test(path.basename(f)));
const nonCanonical = sources.filter((f) => /M_KOJO_/i.test(path.basename(f)) && !KOJO_RE.test(path.basename(f)));

console.log("=== 1. inventory ===");
console.log(`total files in kojo dir       : ${all.length}`);
console.log(`source files (.ERB/.ERH any) : ${sources.length}`);
console.log(`  M_KOJO_* (any)              : ${mKojo.length}`);
console.log(`  M_KOJO_K<num>_*             : ${mKojoKnum.length}`);
console.log(`  M_KOJO_KX_*                 : ${mKojoKx.length}`);
console.log(`  non-M_KOJO generic          : ${generic.length}`);
console.log(`  M_KOJO_* not matching regex : ${nonCanonical.length}`);
console.log("");

// --- 2. encoding tally ---------------------------------------------------
let bomUtf8 = 0, bomUtf16le = 0, bomUtf16be = 0, bomNone = 0;
let noBomAscii = 0, noBomUtf8 = 0, noBomBad = 0;
for (const f of sources) {
  const buf = fs.readFileSync(f);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    bomUtf8++;
    continue;
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) { bomUtf16le++; continue; }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) { bomUtf16be++; continue; }
  bomNone++;
  // no BOM: try to decode as UTF-8 lenient, count U+FFFD
  const dec = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  const replacementCount = (dec.match(/�/g) ?? []).length;
  const isAscii = /^[\x09\x0a\x0d\x20-\x7e]*$/.test(dec);
  if (replacementCount === 0 && isAscii) noBomAscii++;
  else if (replacementCount === 0) noBomUtf8++;
  else noBomBad++;
}
console.log("=== 2. encoding tally ===");
console.log(`UTF-8 BOM        : ${bomUtf8}`);
console.log(`UTF-16 LE BOM    : ${bomUtf16le}`);
console.log(`UTF-16 BE BOM    : ${bomUtf16be}`);
console.log(`no BOM, ASCII    : ${noBomAscii}`);
console.log(`no BOM, UTF-8    : ${noBomUtf8}`);
console.log(`no BOM, NOT UTF-8: ${noBomBad}`);
console.log("");

// --- 3. per-depth dir counts ---------------------------------------------
console.log("=== 3. files per depth (relative to kojo root) ===");
const depthEntries = [...byDepth.entries()].sort((a, b) => a[0] - b[0]);
for (const [d, n] of depthEntries) console.log(`depth ${d} : ${n}`);
console.log("");

// --- 4. regex coverage ---------------------------------------------------
const matched = mKojo.filter((f) => KOJO_RE.test(path.basename(f)));
const unmatched = mKojo.filter((f) => !KOJO_RE.test(path.basename(f)));
console.log("=== 4. M_KOJO regex coverage ===");
console.log(`matched   : ${matched.length} / ${mKojo.length}`);
console.log(`unmatched : ${unmatched.length}`);
if (unmatched.length > 0 && unmatched.length < 30) {
  console.log("unmatched examples:");
  for (const f of unmatched.slice(0, 30)) {
    console.log(`  ${path.relative(absRoot, f)}`);
  }
}
console.log("");

// --- 5. per-chara M_KOJO file counts ------------------------------------
const perChara = new Map();
for (const f of mKojoKnum) {
  const rel = path.relative(absRoot, f);
  const m = rel.match(/個人口上\/(\d+)\s+([^/\\]+)/);
  if (!m) continue;
  const key = `${m[1]} ${m[2]}`;
  perChara.set(key, (perChara.get(key) ?? 0) + 1);
}
const sortedChara = [...perChara.entries()].sort((a, b) => b[1] - a[1]);
console.log("=== 5. top 10 charas by M_KOJO file count ===");
for (const [k, n] of sortedChara.slice(0, 10)) console.log(`${n.toString().padStart(4)}  ${k}`);
console.log(`... and ${sortedChara.length - 10} more charas`);
console.log("");

// --- 6. failures (non-canonical) -----------------------------------------
console.log("=== 6. non-canonical M_KOJO files (regex miss) ===");
for (const f of unmatched.slice(0, 50)) {
  console.log(`  ${path.relative(absRoot, f)}`);
}
if (unmatched.length > 50) console.log(`  ... and ${unmatched.length - 50} more`);
console.log("");
console.log("[survey-kojo] done");
