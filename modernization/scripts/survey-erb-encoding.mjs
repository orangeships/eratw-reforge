// Phase 2.3 read-only encoding survey for ERB/ tree.
// Walks an ERB/ root, skipping 口上・メッセージ関連 (the per-character kojo
// directory, ~2360 files / 90% of @-lines, excluded by user direction).
//
// For each *.ERB / *.ERH / *.ERHEX file we tally:
//   - BOM type (UTF-8 / UTF-16 LE / UTF-16 BE / none)
//   - For no-BOM files, whether the whole file decodes cleanly as UTF-8
//     (lenient decode, then count U+FFFD — fatal-mode on a 4 KiB window
//     misfires when byte 4095 sits inside a multi-byte char)
//
// Output: a one-shot summary on stdout. No files are written.
//
// Usage:
//   node modernization/scripts/survey-erb-encoding.mjs <erbRoot>
//   (default: ../eratw-sub-modding-main/ERB relative to repo root)

import fs from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set(["口上・メッセージ関連"]);
const EXTS = new Set([".erb", ".erh", ".erhex"]);

const root = process.argv[2] ?? "eratw-sub-modding-main/ERB";
const absRoot = path.resolve(root);
if (!fs.existsSync(absRoot)) {
  console.error(`[survey] root not found: ${absRoot}`);
  process.exit(1);
}

const files = [];
/** @param {string} dir */
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (EXTS.has(ext)) files.push(path.join(dir, entry.name));
    }
  }
}
walk(absRoot);

const tally = {
  total: files.length,
  utf8Bom: 0,
  utf16LeBom: 0,
  utf16BeBom: 0,
  noBomAsciiOnly: 0,
  noBomCleanUtf8: 0,
  noBomNotUtf8: 0,
  empty: 0,
};
const notUtf8Samples = [];

const lenientUtf8 = new TextDecoder("utf-8"); // inserts U+FFFD on bad bytes

for (const f of files) {
  let buf;
  try {
    buf = fs.readFileSync(f);
  } catch (e) {
    notUtf8Samples.push(`[read-error] ${path.relative(absRoot, f)}: ${e.message}`);
    continue;
  }
  if (buf.length === 0) { tally.empty++; continue; }

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    tally.utf8Bom++;
    continue;
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    tally.utf16LeBom++;
    continue;
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    tally.utf16BeBom++;
    continue;
  }

  // No BOM. ASCII-only is a degenerate UTF-8.
  let allAscii = true;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] >= 0x80) { allAscii = false; break; }
  }
  if (allAscii) { tally.noBomAsciiOnly++; continue; }

  // Whole-file lenient decode; clean if no replacement chars appeared.
  const text = lenientUtf8.decode(buf);
  if (text.indexOf("�") === -1) {
    tally.noBomCleanUtf8++;
  } else {
    tally.noBomNotUtf8++;
    if (notUtf8Samples.length < 20) {
      notUtf8Samples.push(path.relative(absRoot, f));
    }
  }
}

console.log("=== Phase 2.3 ERB encoding survey ===");
console.log(`root: ${absRoot}`);
console.log(`skip: ${[...SKIP_DIRS].join(", ")}`);
console.log(`exts: ${[...EXTS].join(", ")}`);
console.log("");
console.log(`total files          : ${tally.total}`);
console.log(`empty                : ${tally.empty}`);
console.log(`UTF-8 BOM            : ${tally.utf8Bom}`);
console.log(`UTF-16 LE BOM        : ${tally.utf16LeBom}`);
console.log(`UTF-16 BE BOM        : ${tally.utf16BeBom}`);
console.log(`no BOM, ASCII only   : ${tally.noBomAsciiOnly}`);
console.log(`no BOM, clean UTF-8  : ${tally.noBomCleanUtf8}`);
console.log(`no BOM, NOT UTF-8    : ${tally.noBomNotUtf8}`);
if (notUtf8Samples.length) {
  console.log("");
  console.log(`first ${notUtf8Samples.length} non-UTF-8 (Shift-JIS / GB18030 candidates):`);
  for (const s of notUtf8Samples) console.log(`  - ${s}`);
}
