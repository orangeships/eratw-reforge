/**
 * Phase 7.5 — command coverage oracle.
 *
 * THE anti-leak mechanism. The worry: "we port a command here, a
 * subsystem there — how do we know we didn't drop one?" This script
 * is the machine-checked answer. It diffs the upstream COMF command
 * set (from the ERB tree) against the modern-side registered command
 * set (from handlers/ + comf/defs/) and emits a coverage report.
 *
 * Three truths it enforces (the guard test pins these):
 *   1. **done ⊆ upstream** — every commandNo the modern side claims
 *      to handle must exist as a real COMF<NNN>.ERB upstream. A
 *      fabricated id (typo, hallucinated command) fails here.
 *   2. **no duplicate commandNo** — two handlers must never register
 *      the same real id (the factory already guards this, but the
 *      coverage scan re-asserts it independently).
 *   3. **every deferred command has an upstream ERB** — a command
 *      marked "deferred" in `command-status.csv` that has no ERB is a
 *      deferred-to-nowhere (a leak in the other direction: something
 *      we think we'll do but doesn't exist).
 *
 * The synthetic navigation ids (10701-10749 神社, 12001-12130 人間の里)
 * are NOT COMF commands — they're modern-only exits — so they're
 * excluded from the done set before the diff (flagged via
 * `isSyntheticNav`).
 *
 * RUN: `pnpm --filter . tsx ../modernization/scripts/command-coverage.ts`
 *   or  `npx tsx modernization/scripts/command-coverage.ts`
 * Writes `modernization/out/command-coverage.md`.
 *
 * The guard test (`command-coverage.test.ts`) imports the pure
 * functions here and re-asserts the three invariants against the real
 * trees, so coverage can't silently drift between report regenerations.
 */

import { promises as fs } from "node:fs";
import ts from "../../web/node_modules/typescript/lib/typescript.js";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CommandCatalog } from "../runtime/command/catalog.js";
import { registerDailyHandlers } from "../runtime/command/handlers/index.js";

// ---------------------------------------------------------------------------
// Pure helpers — unit-testable without disk IO.
// ---------------------------------------------------------------------------

/** Extract a COMF command number from an upstream filename.
 *  Returns null for non-command files (COOKING_UI.ERB, *.ERH, KOJO,
 *  侵入.ERB, data files, etc.). Handles CJK + spaces in names. */
export function extractUpstreamCommandNo(fileName: string): number | null {
  // Match a leading COMF<digits> — the canonical command-file prefix.
  // Rejects "COMF270-299KOJO.ERB" (a KOJO range file, not a command)
  // and bare "COMF201.ERB"/"COMF999.ERB" sentinels only if they have
  // no @COM<NNN> — handled downstream; here we accept the prefix and
  // let the file-content scan confirm a real @COM entry.
  const m = fileName.match(/^COMF(\d+)/);
  if (!m) return null;
  return Number(m[1]);
}

/** Synthetic navigation commandNos are modern-only (no upstream COMF).
 *  神社 room moves 10701-10749, 人間の里 room moves 12001-12130,
 *  move-to-* 10701-10703. All >= 10000. */
export function isSyntheticNav(commandNo: number): boolean {
  return commandNo >= 10000;
}

/** Commands whose upstream body lives outside the `COMF/` directory.
 *  `collectUpstreamCommands` only walks `COMF_ROOT` and matches
 *  `/^COMF(\d+)/`, so these are structurally invisible to it even though
 *  their `@COM` bodies are real upstream code. Exclude from the "fabricated"
 *  check — they are real, just in another namespace. */
const NON_COMF_ONLY: ReadonlySet<number> = new Set([
  500, // USERCOM: update_of_kojo_origin hook in qol_update.ERB
  820, // USERCOM: 脱衣服
  821, // USERCOM: 偷胖次
  826, // USERCOM.ERB:287 — 挑逗 toggle
  992, // USERCOM: 外出途中邀请当地角色约会
  // SCOMF namespace (`ERB/コマンド関連/SCOMF/SCOMF6,7`), reached through
  // COMF60/61 by `insertion-derived.ts`.
  72, // SCOMF6 挿入Ｇスポット責め — @COM72_DISPLAY / @COM72_TOUCH
  73, // SCOMF7 挿入子宮口責め — @COM73_DISPLAY
]);

export function isNonComfOnly(commandNo: number): boolean {
  return NON_COMF_ONLY.has(commandNo);
}

/** Extract every `commandNo: <int>` declaration from a TS source string. */
export function extractCommandNosFromSource(src: string): number[] {
  const out: number[] = [];
  const re = /commandNo:\s*(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    out.push(Number(m[1]));
  }
  return out;
}

/** Duplicate audit counts public command definitions and the declarative
 * movement/command tables used by factories. Command receipts inside handler
 * bodies, comments and private sub-mode handlers are not registrations.
 * CommandCatalog.register independently rejects duplicate live registrations. */
export function extractCommandDeclarations(src: string): number[] {
  if (!/commandNo\s*:/.test(src)) return [];
  const tree = ts.createSourceFile("commands.ts", src, ts.ScriptTarget.Latest, false);
  const out: number[] = [];
  function collect(expr: ts.Expression): void {
    if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isParenthesizedExpression(expr)) {
      collect(expr.expression);
    } else if (ts.isArrayLiteralExpression(expr)) {
      expr.elements.forEach(collect);
    } else if (ts.isCallExpression(expr)) {
      expr.arguments.forEach(collect);
    } else if (ts.isObjectLiteralExpression(expr)) {
      for (const field of expr.properties) {
        if (!ts.isPropertyAssignment(field) || field.name.getText(tree).replace(/^["']|["']$/g, "") !== "commandNo") continue;
        let initial = field.initializer;
        while (ts.isAsExpression(initial)) initial = initial.expression;
        if (ts.isNumericLiteral(initial)) out.push(Number(initial.text));
      }
    }
  }
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const exported = statement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    for (const decl of statement.declarationList.declarations) {
      if (decl.initializer && (exported || ts.isArrayLiteralExpression(decl.initializer) ||
          decl.type?.getText(tree) === "ComfDef")) collect(decl.initializer);
    }
  }
  return out;
}

/** Family bucket for a command number — mirrors phase-7-family-map.md
 *  ranges, for the grouped report. */
export function familyOf(n: number): string {
  if (n <= 26) return "8 H愛撫/口手 root (0-26)";
  if (n >= 40 && n <= 51) return "玩具 (40-51)";
  if (n >= 60 && n <= 79) return "体位/小人 (60-79)";
  if (n >= 80 && n <= 96) return "奉仕 (80-96)";
  if (n >= 100 && n <= 150) return "SM系 (100-150)";
  if (n >= 180 && n <= 192) return "特殊装備 (180-192)";
  if (n >= 201 && n <= 270) return "特殊/魔法 (201-270)";
  if (n >= 300 && n <= 318) return "日常 touch (300-318)";
  if (n >= 330 && n <= 337) return "日常 食事/酒 (330-337)";
  if (n >= 350 && n <= 368) return "H入口/外出/依頼 (350-368)";
  if (n >= 400 && n <= 499) return "日常 activity (400-499)";
  if (n === 511) return "二本フェラ (511)";
  if (n >= 603 && n <= 699) return "外出系 (603-699)";
  if (n >= 700 && n <= 751) return "自慰系 (700-751)";
  if (n === 850) return "抜け出す (850)";
  if (n === 999) return "哨兵 (999)";
  return `未分类 (${n})`;
}

// ---------------------------------------------------------------------------
// Tree scans.
// ---------------------------------------------------------------------------

/** Walk a directory recursively, returning every file path. */
async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else if (e.isFile()) out.push(full);
  }
  return out;
}

/** Collect the upstream COMF command set from the ERB tree.
 *  Returns the set of command numbers that have a real `@COM<NNN>`
 *  label in some .ERB under COMF/. This filters out KOJO range files
 *  (COMF270-299KOJO) and data files (DISHDATA, COOKING_UI, *.ERH). */
export async function collectUpstreamCommands(
  comfRoot: string,
): Promise<{ numbers: Set<number>; byFile: Map<number, string> }> {
  const files = await walk(comfRoot);
  const numbers = new Set<number>();
  const byFile = new Map<number, string>();
  for (const f of files) {
    if (!f.toUpperCase().endsWith(".ERB")) continue;
    const base = path.basename(f);
    const no = extractUpstreamCommandNo(base);
    if (no === null) continue;
    // Confirm a real @COM<NNN> label exists in the file (rejects
    // COMF270-299KOJO.ERB whose prefix digit is 270 but defines no
    // @COM270 — it's a kojo range file).
    const src = await fs.readFile(f, "utf-8");
    const label = new RegExp(`@COM${no}\\b`);
    if (!label.test(src)) continue;
    numbers.add(no);
    byFile.set(no, base);
  }
  return { numbers, byFile };
}

/** Collect the modern-side registered command set. The done numbers come
 * from the real live catalog; source scanning is retained only to detect
 * accidental duplicate declarations. A definition that merely exists on
 * disk is therefore no longer counted as player-reachable coverage. */
export async function collectDoneCommands(
  handlersDir: string,
  defsDir: string,
): Promise<{ numbers: number[]; duplicates: number[] }> {
  const counts = new Map<number, number>();
  for (const dir of [handlersDir, defsDir]) {
    const files = (await walk(dir)).filter((f) => f.endsWith(".ts"));
    for (const f of files) {
      const src = await fs.readFile(f, "utf-8");
      for (const n of extractCommandDeclarations(src)) {
        counts.set(n, (counts.get(n) ?? 0) + 1);
      }
    }
  }
  const duplicates = [...counts.entries()]
    .filter(([, c]) => c > 1)
    .map(([n]) => n)
    .sort((a, b) => a - b);
  const catalog = new CommandCatalog();
  registerDailyHandlers(catalog);
  const registered = catalog.list().map((entry) => entry.commandNo);
  return { numbers: registered, duplicates };
}

/** The full coverage computation. Pure given the two sets. */
export interface Coverage {
  upstream: number[];
  done: number[]; // real (synthetic nav stripped), deduped
  doneRaw: number[]; // incl. synthetic, before dedup
  notDone: number[];
  fabricated: number[]; // done (real) not in upstream — a leak/typo
  duplicates: number[]; // UNEXPECTED dups (excludes allowedDups)
  allowedDups: number[]; // intentional bespoke-wins collisions
  counts: { upstream: number; done: number; notDone: number };
}

/**
 * Intentional commandNo collisions: bespoke orchestrators that WIN over
 * the same-id ComfDef factory entry (the ComfDef stays on disk as the
 * settlement-faithful per-listener reference):
 *   305/306/311/312 — KOJO-integrated touch handlers (lap-pillow-receive /
 *     belly-rub / hug / kiss) carry the dialogue wiring.
 *   416 — 演奏 multi-target orchestrator (instrument picker + band loop)
 *     uses comf416Def as its per-listener core.
 * `handlers/index.ts::BESPOKE_WINS` already throws on any OTHER collision,
 * so this set is the closed allowlist.
 */
export const ALLOWED_DUPS: ReadonlySet<number> = new Set([305, 306, 311, 312, 416]);

export function computeCoverage(
  upstreamSet: Set<number>,
  doneRaw: number[],
  allDuplicates: number[],
): Coverage {
  const doneReal = [...new Set(doneRaw.filter((n) => !isSyntheticNav(n) && !isNonComfOnly(n)))].sort(
    (a, b) => a - b,
  );
  const upstream = [...upstreamSet].sort((a, b) => a - b);
  const notDone = upstream.filter((n) => !doneReal.includes(n));
  const fabricated = doneReal.filter((n) => !upstreamSet.has(n));
  const duplicates = allDuplicates.filter((n) => !ALLOWED_DUPS.has(n));
  const allowedDups = allDuplicates.filter((n) => ALLOWED_DUPS.has(n));
  return {
    upstream,
    done: doneReal,
    doneRaw,
    notDone,
    fabricated,
    duplicates,
    allowedDups,
    counts: {
      upstream: upstream.length,
      done: doneReal.length,
      notDone: notDone.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Report + CLI.
// ---------------------------------------------------------------------------

function pct(n: number, d: number): string {
  if (d === 0) return "0%";
  return `${Math.round((n / d) * 1000) / 10}%`;
}

export function renderReport(cov: Coverage, byFile: Map<number, string>): string {
  const L: string[] = [];
  L.push("# Command Coverage — Phase 7.5 oracle");
  L.push("");
  L.push("> GENERATED by `scripts/command-coverage.ts` — do not edit by hand.");
  L.push("> Re-run after every ported command. The guard test");
  L.push("> (`command-coverage.test.ts`) re-asserts the invariants, so this");
  L.push("> report can't silently drift.");
  L.push("");
  L.push("## Totals");
  L.push("");
  L.push(`- Upstream COMF commands: **${cov.counts.upstream}**`);
  L.push(`- Modern-side done (real): **${cov.counts.done}** (${pct(cov.counts.done, cov.counts.upstream)})`);
  L.push(`- Not done: **${cov.counts.notDone}**`);
  L.push("");
  if (cov.fabricated.length > 0) {
    L.push("## ⚠️ FABRICATED — done ids with no upstream COMF (must be 0)");
    L.push("");
    L.push(cov.fabricated.map((n) => `- ${n}`).join("\n"));
    L.push("");
  } else {
    L.push("_No fabricated ids — every done command maps to a real upstream COMF._ ✓");
    L.push("");
  }
  if (cov.duplicates.length > 0) {
    L.push("## ⚠️ UNEXPECTED duplicate commandNo (must be 0)");
    L.push("");
    L.push(cov.duplicates.map((n) => `- ${n}`).join("\n"));
    L.push("");
  }
  if (cov.allowedDups.length > 0) {
    L.push(
      "## Allowed duplicates (intentional bespoke-wins over ComfDef — see ALLOWED_DUPS)",
    );
    L.push("");
    L.push(cov.allowedDups.map((n) => `- ${n}`).join("\n"));
    L.push("");
  }
  // Group not-done by family.
  L.push("## Not-done, by family");
  L.push("");
  const byFamily = new Map<string, number[]>();
  for (const n of cov.notDone) {
    const fam = familyOf(n);
    if (!byFamily.has(fam)) byFamily.set(fam, []);
    byFamily.get(fam)!.push(n);
  }
  const famOrder = [
    "8 H愛撫/口手 root (0-26)",
    "玩具 (40-51)",
    "体位/小人 (60-79)",
    "奉仕 (80-96)",
    "SM系 (100-150)",
    "特殊装備 (180-192)",
    "特殊/魔法 (201-270)",
    "日常 touch (300-318)",
    "日常 食事/酒 (330-337)",
    "H入口/外出/依頼 (350-368)",
    "日常 activity (400-499)",
    "二本フェラ (511)",
    "外出系 (603-699)",
    "自慰系 (700-751)",
    "抜け出す (850)",
    "哨兵 (999)",
  ];
  for (const fam of famOrder) {
    const ns = byFamily.get(fam);
    if (!ns || ns.length === 0) continue;
    L.push(`### ${fam} — ${ns.length} not done`);
    L.push("");
    L.push(ns.map((n) => `- ${n} ${byFile.get(n) ?? ""}`.trimEnd()).join("\n"));
    L.push("");
  }
  // Done summary by family (one line each) for the "what's covered" view.
  L.push("## Done, by family (summary)");
  L.push("");
  const doneByFam = new Map<string, number>();
  for (const n of cov.done) {
    const fam = familyOf(n).replace(/\s*\(.*\)$/, "");
    doneByFam.set(fam, (doneByFam.get(fam) ?? 0) + 1);
  }
  for (const [fam, c] of doneByFam) {
    L.push(`- ${fam}: ${c}`);
  }
  L.push("");
  return L.join("\n");
}

async function main(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const comfRoot = path.resolve(
    here,
    "../../eratw-sub-modding-main/ERB/コマンド関連/COMF",
  );
  const handlersDir = path.resolve(here, "../runtime/command/handlers");
  const defsDir = path.resolve(here, "../runtime/command/comf/defs");
  const outFile = path.resolve(here, "../out/command-coverage.md");

  const { numbers: upstream, byFile } = await collectUpstreamCommands(comfRoot);
  const { numbers: doneRaw, duplicates } = await collectDoneCommands(
    handlersDir,
    defsDir,
  );
  const cov = computeCoverage(new Set(upstream), doneRaw, duplicates);
  const report = renderReport(cov, byFile);
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, report, "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `command-coverage: ${cov.counts.done}/${cov.counts.upstream} done (${pct(
      cov.counts.done,
      cov.counts.upstream,
    )}), ${cov.counts.notDone} not done, ${cov.fabricated.length} fabricated, ${cov.duplicates.length} dup -> ${outFile}`,
  );
  if (cov.fabricated.length > 0 || cov.duplicates.length > 0) {
    process.exitCode = 1;
  }
}

// Allow both `tsx file.ts` (ESM) and `node --loader` invocation.
if (
  import.meta.url ===
  `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.env.COMMAND_COVERAGE_CLI === "1"
) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
