/**
 * Round 4: finalize remaining English narration. \b doesn't match CJK
 * boundaries, so use explicit delimiter classes that include CJK
 * punctuation and ASCII punctuation as endpoints.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFS_DIR = "modernization/runtime/command/comf/defs";

const PHRASE_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  // remaining english
  [/%CALLNAME:TARGET% serviced %CALLNAME:MASTER% — アナル奉仕/g, "%CALLNAME:TARGET%用肛门侍奉了%CALLNAME:MASTER% — アナル奉仕"],
  [/%CALLNAME:TARGET% licked %CALLNAME:MASTER%'s anus — アナル舐めされる/g, "%CALLNAME:TARGET%舔舐了%CALLNAME:MASTER%的肛门 — アナル舐めされる"],
  [/%CALLNAME:MASTER% performed anal caress on %CALLNAME:TARGET% — アナル愛撫/g, "%CALLNAME:MASTER%爱抚了%CALLNAME:TARGET%的肛门 — アナル愛撫"],
  [/%CALLNAME:MASTER% teased %CALLNAME:TARGET%'s nipples — 乳首責め/g, "%CALLNAME:MASTER%玩弄了%CALLNAME:TARGET%的乳头 — 乳首責め"],
  [/%CALLNAME:MASTER% spread %CALLNAME:TARGET%'s labia — 秘貝開帳/g, "%CALLNAME:MASTER%掰开了%CALLNAME:TARGET%的阴唇 — 秘貝開帳"],
  [/%CALLNAME:MASTER% ordered %CALLNAME:TARGET% to masturbate — 自慰/g, "%CALLNAME:MASTER%命令%CALLNAME:TARGET%自慰 — 自慰"],
  // position commands: "and %CALLNAME:TARGET%" → "与%CALLNAME:TARGET%"
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 正常位（相手主導）/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 正常位（相手主導）"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 相手主導後背位/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 相手主導後背位"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 相手主導後背位Ａ/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 相手主導後背位Ａ"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 正常位/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 正常位"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 後背位/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 後背位"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 正常位アナル/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 正常位アナル"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 後背位アナル/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 後背位アナル"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 騎乗位/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 騎乗位"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 騎乗位アナル/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 騎乗位アナル"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 対面座位/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 対面座位"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 背面座位/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 背面座位"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 対面座位アナル/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 対面座位アナル"],
  [/%CALLNAME:MASTER% and %CALLNAME:TARGET% — 背面座位アナル/g, "%CALLNAME:MASTER%与%CALLNAME:TARGET% — 背面座位アナル"],
];

interface FileChange { path: string; changes: number; }
const changes: FileChange[] = [];

for (const entry of readdirSync(DEFS_DIR)) {
  if (!entry.startsWith("comf") || !entry.endsWith(".ts")) continue;
  const path = join(DEFS_DIR, entry);
  const original = readFileSync(path, "utf8");
  let next = original;
  let hits = 0;
  for (const [pattern, replacement] of PHRASE_MAP) {
    next = next.replace(pattern, () => {
      hits += 1;
      return replacement;
    });
  }
  if (hits > 0) {
    writeFileSync(path, next, "utf8");
    changes.push({ path, changes: hits });
    console.log(`[ok ] ${entry}  ${hits} substitution(s)`);
  }
}

const total = changes.reduce((acc, c) => acc + c.changes, 0);
console.log(`\n${changes.length} files updated, ${total} substitutions total.`);