/**
 * Vocabulary probe: what does an author actually have to type to write a kojo?
 *
 * The editor's component/statement vocabulary should cover the forms that
 * appear most, not the ones that are easy to model. This scans upstream with
 * the source-structure layer (which already classifies return/call/assignment)
 * and ranks each editable form by frequency.
 *
 * Read-only. Output: modernization/out/kojo-vocabulary-<target>.json
 *
 * Run: cd web && npx tsx --tsconfig tsconfig.node.json ../modernization/scripts/probe-kojo-vocabulary.ts [targetDir]
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { scanKojoSource } from "../importer/kojo-source/index.js";
import { readXmlText } from "../importer/encoding/read-text.js";
import { buildReturn, isKnownState, parseState, SELECTOR_PRESETS } from "../../web/app/creator/source/states.js";
import { parseCondition } from "../../web/app/creator/source/conditions.js";

const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const DEFAULT_TARGET = path.join(REPO, "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上");
const ERB = /\.(erb|erh|erhex)$/i;

async function collect(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await collect(full, out);
    else if (ERB.test(entry.name)) out.push(full);
  }
  return out;
}

/** Digits become `#` so `CFLAG:TARGET:2` and `CFLAG:TARGET:99` are one form. */
function normalize(text: string): string {
  return text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
}

class Tally {
  readonly counts = new Map<string, number>();
  add(key: string, sample?: string): void {
    const record = this.counts.get(key) ?? 0;
    this.counts.set(key, record + 1);
    if (sample && !this.samples.has(key)) this.samples.set(key, sample);
  }
  readonly samples = new Map<string, string>();
  entries(): Array<[string, number]> {
    return [...this.counts.entries()].sort((a, b) => b[1] - a[1]);
  }
  total(): number {
    let sum = 0;
    for (const value of this.counts.values()) sum += value;
    return sum;
  }
}

function report(tally: Tally, label: string, limit = 20): void {
  const rows = tally.entries();
  const total = tally.total();
  console.log(`\n${label}（共 ${total} 处，${rows.length} 种写法）`);
  let cumulative = 0;
  for (const [key, count] of rows.slice(0, limit)) {
    cumulative += count;
    console.log(`  ${String(count).padStart(8)}  ${((cumulative / total) * 100).toFixed(1).padStart(5)}%  ${key.slice(0, 76)}`);
  }
}

async function main(): Promise<void> {
  const positional = process.argv.slice(2).find(arg => !arg.startsWith("--"));
  const target = positional ? path.resolve(positional) : DEFAULT_TARGET;
  const coverageOnly = process.argv.includes("--coverage");
  const files = (await collect(target)).sort();

  const returns = new Tally();
  const calls = new Tally();
  const assignments = new Tally();
  const selectors = new Tally();
  const misc = new Tally();
  let anchorsTotal = 0;
  // Coverage: can the current editor vocabulary *write* this statement?
  const coverage = { return: { total: 0, covered: 0 }, assignment: { total: 0, covered: 0 }, selectcase: { total: 0, covered: 0 } };
  const uncovered = new Tally();
  const predicates = new Tally();
  const predicateCoverage = { total: 0, covered: 0 };

  for (const file of files) {
    const text = await readXmlText(file);
    const scanned = scanKojoSource(path.relative(REPO, file), text, "utf-8");
    anchorsTotal += scanned.anchors.length;
    for (const anchor of scanned.anchors) {
      const line = anchor.raw.split(/\r?\n/, 1)[0]!.replace(/^\s+/, "");
      if (anchor.kind === "return") {
        returns.add(normalize(line).toUpperCase());
        coverage.return.total++;
        try { buildReturn(line.replace(/^RETURNF?\s*/i, "").trim()); coverage.return.covered++; } catch { /* outside the vocabulary */ }
      } else if (anchor.kind === "call") calls.add(normalize(line).toUpperCase());
      else if (anchor.kind === "assignment") {
        const left = line.split(/('=|\+=|-=|\*=|\/=|%=|\+\+|--|=)/, 1)[0]!.trim();
        assignments.add(normalize(left).toUpperCase());
        coverage.assignment.total++;
        const spec = parseState(line);
        if (spec && isKnownState(spec)) coverage.assignment.covered++;
        else uncovered.add(normalize(left).toUpperCase());
      } else if (anchor.kind === "if" || anchor.kind === "elseif" || anchor.kind === "sif") {
        const expression = line.replace(/^(?:ELSE)?(?:IF|SIF)\s+/i, "").trim();
        predicateCoverage.total++;
        if (parseCondition(expression)) predicateCoverage.covered++;
        else predicates.add(normalize(expression).slice(0, 60));
      } else if (anchor.kind === "selectcase") {
        selectors.add(normalize(line).toUpperCase());
        coverage.selectcase.total++;
        const selector = line.replace(/^SELECTCASE\s+/i, "").trim();
        if (/^RAND\s*:/i.test(selector)) coverage.selectcase.covered++;                    // 随机差分
        else if (SELECTOR_PRESETS.some(([id]) => id.toUpperCase() === selector.toUpperCase())) coverage.selectcase.covered++;
        else {
          const spec = parseState(`${selector} = 0`);
          if (spec && isKnownState(spec)) coverage.selectcase.covered++;                  // 按数值分档
        }
      } else if (["setcolor", "resetcolor", "wait", "setbit", "clearbit", "varset", "label", "raw"].includes(anchor.kind)) {
        misc.add(anchor.kind);
      }
    }
  }

  if (coverageOnly) {
    console.log(`target: ${path.relative(REPO, target)}  files=${files.length}`);
    const pct = (part: { total: number; covered: number }) => part.total ? `${((part.covered / part.total) * 100).toFixed(1)}%` : "n/a";
    console.log("\n词汇覆盖率（当前编辑器能“写出来”的比例）");
    console.log(`  返回 RETURN     ${coverage.return.covered}/${coverage.return.total}  ${pct(coverage.return)}`);
    console.log(`  赋值           ${coverage.assignment.covered}/${coverage.assignment.total}  ${pct(coverage.assignment)}`);
    console.log(`  分档 SELECTCASE ${coverage.selectcase.covered}/${coverage.selectcase.total}  ${pct(coverage.selectcase)}`);
    console.log(`  条件 IF/ELSEIF ${predicateCoverage.covered}/${predicateCoverage.total}  ${pct(predicateCoverage)}`);
    console.log("\n条件里认不出来的写法（top 15）");
    report(predicates, "未覆盖的条件", 15);
    console.log("\n赋值里还没覆盖的写法（top 12，用于决定下一批词汇）");
    report(uncovered, "未覆盖的赋值目标", 12);
    return;
  }

  console.log(`target: ${path.relative(REPO, target)}`);
  console.log(`files=${files.length} anchors=${anchorsTotal}`);
  report(returns, "RETURN（返回）");
  report(assignments, "赋值（状态写入）");
  report(calls, "CALL（调用）");
  report(selectors, "SELECTCASE（分档选择）");
  report(misc, "其它可编辑语句", 12);

  const suffix = path.basename(target).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24);
  const outFile = path.join(REPO, `modernization/out/kojo-vocabulary${suffix ? `-${suffix}` : ""}.json`);
  await fs.writeFile(outFile, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    target: path.relative(REPO, target).replace(/\\/g, "/"),
    files: files.length,
    anchors: anchorsTotal,
    return: Object.fromEntries(returns.entries()),
    assignment: Object.fromEntries(assignments.entries()),
    call: Object.fromEntries(calls.entries()),
    selectcase: Object.fromEntries(selectors.entries()),
    misc: Object.fromEntries(misc.entries()),
  }, null, 2)}\n`, "utf8");
  console.log(`\nwrote ${path.relative(REPO, outFile)}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
