/**
 * P0 acceptance for the kojo source-structure layer.
 *
 *   --check   scan the whole corpus and assert the invariants
 *   --pilot   run one confined edit on a real file and write it to user-mods/
 *
 * Gates (see docs/KOJO-EDITOR-PLAN-2026-10-14.md):
 *   G1 every code line belongs to exactly one anchor        (hard: 100%)
 *   G2 the block stack never throws                         (hard: no crash)
 *   G3 openers that found their closer                      (metric: ≥99%)
 *   G4 render(scan(text)) === text, byte for byte           (hard: 100%)
 *   G5 a patch changes only the edited anchors' line span   (hard: 100%)
 *
 * Upstream is never written. `--pilot` output goes to user-mods/.
 *
 * Run: cd web && npx tsx --tsconfig tsconfig.node.json ../modernization/scripts/build-kojo-source-anchors.ts [--check|--pilot] [targetDir]
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { applyEdits, describePatch, render, scanKojoSource, STRUCTURAL_OPENERS, type KojoSourceFile } from "../importer/kojo-source/index.js";

const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const DEFAULT_TARGET = path.join(REPO, "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上");
const PILOT_FILE = path.join(DEFAULT_TARGET, "001 Reimu [霊夢]/霊夢/M_KOJO_K1_コマンド.ERB");
const MOD_ROOT = path.join(REPO, "user-mods/kojo");
const ERB = /\.(erb|erh|erhex)$/i;
const ENCODINGS = ["utf-8", "shift_jis", "gb18030"] as const;

interface Decoded { text: string; encoding: string }

/** Decode with the first encoding that survives a fatal decode; keep any BOM. */
function decode(buffer: Buffer): Decoded {
  for (const encoding of ENCODINGS) {
    try {
      return { text: new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(buffer), encoding };
    } catch { /* try the next encoding */ }
  }
  return { text: buffer.toString("utf8"), encoding: "utf-8" };
}

async function collect(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await collect(full, out);
    else if (ERB.test(entry.name)) out.push(full);
  }
  return out;
}

interface FileReport {
  file: string;
  bytes: number;
  codeLines: number;
  anchors: number;
  openers: number;
  pairedOpeners: number;
  opaque: number;
  issues: Record<string, number>;
  renderExact: boolean;
  anchorGaps: number;
  maxDepth: number;
  kinds: Record<string, number>;
}

async function analyze(file: string): Promise<{ report: FileReport; scanned: KojoSourceFile; text: string }> {
  const buffer = await fs.readFile(file);
  const { text, encoding } = decode(buffer);
  const rel = path.relative(REPO, file).replace(/\\/g, "/");
  const scanned = scanKojoSource(rel, text, encoding);

  // Gate G3 only measures story-structure blocks; data tables are exempt.
  const openers = scanned.anchors.filter(anchor => anchor.role === "block-open" && STRUCTURAL_OPENERS.has(anchor.kind.toUpperCase()));
  const issues: Record<string, number> = {};
  for (const issue of scanned.issues) issues[issue.code] = (issues[issue.code] ?? 0) + 1;
  const kinds: Record<string, number> = {};
  for (const anchor of scanned.anchors) kinds[anchor.kind] = (kinds[anchor.kind] ?? 0) + 1;

  return {
    text,
    scanned,
    report: {
      file: rel,
      bytes: buffer.length,
      codeLines: scanned.anchors.length,
      anchors: scanned.anchors.length,
      openers: openers.length,
      pairedOpeners: openers.filter(anchor => anchor.closer).length,
      opaque: scanned.anchors.filter(anchor => anchor.opaque).length,
      issues,
      renderExact: render(scanned) === text,
      anchorGaps: issues["anchor-gap"] ?? 0,
      maxDepth: scanned.anchors.reduce((max, anchor) => Math.max(max, anchor.depth), 0),
      kinds,
    },
  };
}

async function runCheck(target: string): Promise<void> {
  const files = (await collect(target)).sort();
  const reports: FileReport[] = [];
  const totals = { codeLines: 0, anchors: 0, openers: 0, pairedOpeners: 0, opaque: 0, anchorGaps: 0, renderMismatch: 0, crashed: 0 };
  const issueTotals: Record<string, number> = {};
  const kindTotals: Record<string, number> = {};

  for (const file of files) {
    try {
      const { report } = await analyze(file);
      reports.push(report);
      totals.codeLines += report.codeLines;
      totals.anchors += report.anchors;
      totals.openers += report.openers;
      totals.pairedOpeners += report.pairedOpeners;
      totals.opaque += report.opaque;
      totals.anchorGaps += report.anchorGaps;
      if (!report.renderExact) totals.renderMismatch++;
      for (const [code, n] of Object.entries(report.issues)) if (code !== "anchor-gap") issueTotals[code] = (issueTotals[code] ?? 0) + n;
      for (const [kind, n] of Object.entries(report.kinds)) kindTotals[kind] = (kindTotals[kind] ?? 0) + n;
    } catch (error) {
      totals.crashed++;
      console.error(`CRASH ${path.relative(REPO, file)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const suffix = path.basename(target).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24);
  const outFile = path.join(REPO, `modernization/out/kojo-source-anchors${suffix ? `-${suffix}` : ""}.json`);
  const pairing = totals.openers ? totals.pairedOpeners / totals.openers : 1;
  await fs.writeFile(outFile, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    target: path.relative(REPO, target).replace(/\\/g, "/"),
    gates: {
      G1_anchorGaps: totals.anchorGaps,
      G2_crashes: totals.crashed,
      G3_openerPairing: +pairing.toFixed(4),
      G4_renderMismatch: totals.renderMismatch,
    },
    totals,
    kinds: Object.fromEntries(Object.entries(kindTotals).sort((a, b) => b[1] - a[1])),
    issues: Object.fromEntries(Object.entries(issueTotals).sort((a, b) => b[1] - a[1])),
    worst: [...reports]
      .sort((a, b) => Object.values(b.issues).reduce((x, y) => x + y, 0) - Object.values(a.issues).reduce((x, y) => x + y, 0))
      .slice(0, 15)
      .map(report => ({ file: report.file, codeLines: report.codeLines, issues: report.issues, pairing: report.openers ? +(report.pairedOpeners / report.openers).toFixed(3) : 1 })),
  }, null, 2)}\n`, "utf8");

  console.log(`target: ${path.relative(REPO, target)}  files=${files.length}`);
  console.log(`anchors=${totals.anchors} openers=${totals.openers} opaque=${totals.opaque}`);
  console.log(`G1 anchor gaps        : ${totals.anchorGaps}  ${totals.anchorGaps === 0 ? "PASS" : "FAIL"}`);
  console.log(`G2 crashes            : ${totals.crashed}  ${totals.crashed === 0 ? "PASS" : "FAIL"}`);
  console.log(`G3 opener pairing     : ${(pairing * 100).toFixed(2)}%  ${pairing >= 0.99 ? "PASS" : "FAIL"}`);
  console.log(`G4 byte-exact render  : ${totals.renderMismatch} mismatching files  ${totals.renderMismatch === 0 ? "PASS" : "FAIL"}`);
  console.log("\nissue codes:");
  for (const [code, n] of Object.entries(issueTotals).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(7)}  ${code}`);
  console.log("\nanchor kinds (top 15):");
  for (const [kind, n] of Object.entries(kindTotals).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${String(n).padStart(8)}  ${kind}`);
  console.log(`\nwrote ${path.relative(REPO, outFile)}`);
}

async function runPilot(): Promise<void> {
  const file = PILOT_FILE;
  const { scanned, text } = await analyze(file);
  const rel = path.relative(REPO, file).replace(/\\/g, "/");
  console.log(`pilot: ${rel}`);
  console.log(`lines=${scanned.lines.length} anchors=${scanned.anchors.length} functions=${scanned.functions.length}`);
  console.log(`render exact: ${render(scanned) === text}`);

  const flagsetting = scanned.functions.find(fn => /FLAGSETTING/i.test(fn.name)) ?? scanned.functions[0];
  if (!flagsetting) { console.error("no function found"); return; }
  const inFunction = scanned.anchors.filter(anchor => flagsetting.anchorIds.includes(anchor.id));
  const first = inFunction.find(anchor => anchor.kind === "emit") ?? inFunction[0];
  if (!first) { console.error("no anchor found in pilot function"); return; }
  console.log(`pilot function=${flagsetting.name} first anchor=${first.role}/${first.kind} line=${first.startLine}`);

  // Demo A: replacing an anchor with its own text must be a no-op.
  const identity = applyEdits(scanned, [{ kind: "replace", anchorId: first.id, text: first.raw }]);
  console.log(`\nA identity patch: byte-identical=${identity.text === text} ok=${identity.verification.ok} changed=${identity.verification.changedLines.length}`);

  // Demo B: insert one comment line after the anchor; the diff must be exactly one line.
  const marker = "; kojo-source pilot";
  const inserted = applyEdits(scanned, [{ kind: "insert-after", anchorId: first.id, lines: [marker] }]);
  const diff = describePatch(scanned, inserted);
  const diffLineNumbers = inserted.verification.changedLines;
  console.log(`B confined insert: ok=${inserted.verification.ok} changedLines=${diffLineNumbers.length} stray=${inserted.verification.strayLines.length}`);
  console.log(`  diff entries=${diff.length} (text withheld; pass --show-text to print)`);
  if (process.argv.includes("--show-text")) for (const line of diff) console.log(`  ${line}`);

  const modDir = path.join(MOD_ROOT, "1-hakurei-reimu/kojo-studio-pilot/ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/霊夢");
  await fs.mkdir(modDir, { recursive: true });
  const targetName = path.basename(file);
  await fs.writeFile(path.join(modDir, targetName), inserted.text, "utf8");
  const relPaths = { source: rel, output: path.relative(REPO, path.join(modDir, targetName)).replace(/\\/g, "/") };
  await fs.writeFile(path.join(MOD_ROOT, "1-hakurei-reimu/kojo-studio-pilot/mod.json"), `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    engine: "kojo-source",
    anchorsVersion: 1,
    source: { file: relPaths.source, encoding: scanned.encoding, lines: scanned.lines.length },
    output: { file: relPaths.output },
    edits: [{ kind: "insert-after", anchorId: first.id, line: first.startLine, inserted: 1 }],
    install: "copy ERB/ over the matching path inside the game's ERB/口上・メッセージ関連/個人口上/ directory",
  }, null, 2)}\n`, "utf8");
  console.log(`\nwrote mod: ${relPaths.output}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter(arg => !arg.startsWith("--"));
  const target = args[0] ? path.resolve(args[0]) : DEFAULT_TARGET;
  if (process.argv.includes("--pilot")) await runPilot();
  else await runCheck(target);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
