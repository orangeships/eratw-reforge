import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { YUUKA_CASES, YUUKA_COMMAND_CASES, YUUKA_STORY_CASES, oracleInputs, recordKojoCase } from "../oracle/kojo-4980-plan.js";
import { DIARY_BATCHES, diaryInputs } from "../oracle/kojo-4980-diary-plan.js";
import type { KojoOracleCase } from "../oracle/kojo-batch-protocol.js";
import { runKojoBatchOracle } from "../oracle/run-kojo-batch-oracle.js";
import { instrumentCommandCopy, instrumentStoryCopy, readCommandTrace, readStoryTrace } from "../oracle/kojo-4980-story-trace.js";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const upstream = resolve(repoRoot, "eratw-sub-modding-main");

async function snapshot<T>(options: string[], name: string, inputs: T, batches: readonly (readonly KojoOracleCase[])[]) {
  const goldenPath = resolve(repoRoot, "modernization/oracle/kojo-4980-" + name + ".golden.json");
  type Snapshot = { inputs: T; cases: ReturnType<typeof recordKojoCase>[] };
  const golden: Snapshot | undefined = options.includes("--record") ? undefined : JSON.parse(await readFile(goldenPath, "utf8"));
  if (options.includes("--record") || options.includes("--live")) {
    const capture: Snapshot = { inputs, cases: [] };
    for (const batch of batches) {
      const run = await runKojoBatchOracle(batch, {
        repoRoot, projectRoot: resolve(repoRoot, ".tmp-tools/kojo-oracle-" + name + "-4980"), checkLogic: true,
        captureLayout: name === "story",
        instrumentCopy: options.includes("--trace")
          ? project => (name === "commands" ? instrumentCommandCopy : instrumentStoryCopy)(repoRoot, project) : undefined,
      });
      capture.cases.push(...run.results.map((row, i) => recordKojoCase(batch[i], row)));
      console.log("Emuera", JSON.stringify({
        speaker: batch[0].targetCharaNum, cases: batch.length, preparationMs: Math.round(run.preparationMs),
        engineMs: Math.round(run.engineMs), removedWaitCount: run.removedWaitCount, forcedInputCount: run.forcedInputCount,
      }));
    }
    if (!golden) {
      await writeFile(goldenPath, JSON.stringify(capture, null, 2) + "\n");
      console.log("Recorded isolated Emuera results in", goldenPath);
      return;
    }
    if (!isDeepStrictEqual(capture, golden)) {
      const changed = capture.cases.filter((entry, i) => !isDeepStrictEqual(entry, golden.cases[i]));
      throw new Error("4.980 native snapshot or inputs changed. Cases " + changed.map(row => row.id).join(", "));
    }
  }

  if (!golden) return;
  if (!isDeepStrictEqual(inputs, golden.inputs)) throw new Error("4.980 sources, fixture plan or Emuera changed. Review before re-recording.");
  return golden;
}

async function main() {
  const options = process.argv.slice(2).filter(arg => arg !== "--");
  const story = options.includes("--story");
  const commands = options.includes("--commands");
  if (options.some(arg => !["--record", "--live", "--report", "--diary", "--story", "--trace", "--commands"].includes(arg)) ||
      (commands && (story || options.includes("--diary"))) ||
      (options.includes("--trace") && (!(story || commands) || !options.includes("--live") || options.includes("--record"))) ||
      (story && options.includes("--diary")) ||
      (options.includes("--report") && options.includes("--record"))) throw new Error("Unknown or conflicting 4.980 oracle options");
  const diary = options.includes("--diary");
  const reportPath = resolve(repoRoot, "modernization/docs/KOJO-4980-" + (diary ? "DIARY-" : story ? "STORY-" : commands ? "COMMANDS-" : "") + "DIFFERENTIAL.json");
  let report;
  if (diary) {
    const golden = await snapshot(options, "diary", diaryInputs(upstream), DIARY_BATCHES);
    if (!golden) return;
    report = await (await import("../oracle/kojo-4980-diary-replay.js")).runDiaryDifferential(golden, repoRoot);
  } else {
    const golden = await snapshot(options, commands ? "commands" : story ? "story" : "yuuka", oracleInputs(upstream, story, commands),
      [commands ? YUUKA_COMMAND_CASES : story ? YUUKA_STORY_CASES : YUUKA_CASES]);
    if (!golden) return;
    if (options.includes("--trace")) {
      // snapshot() compared every captured line, return and watched field
      // with the normal run before we accept the side-channel observation.
      const prefix = commands ? "commands" : "story";
      const traceProject = resolve(repoRoot, ".tmp-tools/kojo-oracle-" + prefix + "-4980");
      const tracePath = resolve(repoRoot, "modernization/oracle/kojo-4980-" + prefix + "-draw.json");
      const draw = await (commands ? readCommandTrace : readStoryTrace)(traceProject, golden);
      await writeFile(tracePath, JSON.stringify(draw, null, 2) + "\n");
      console.log("Recorded independently verified " + prefix + " draws", draw);
      return;
    }
    report = commands
      ? await (await import("../oracle/kojo-4980-commands-replay.js")).runCommandDifferential(golden, repoRoot)
      : await (await import("../oracle/kojo-4980-replay.js")).runYuukaDifferential(golden, repoRoot, story);
  }
  if (options.includes("--report")) await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log("4.980 differential", JSON.stringify(report.summary));
  if (report.problems.length) {
    console.error("First divergences", report.problems.slice(0, 8));
    process.exitCode = 1;
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
