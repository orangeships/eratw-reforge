/**
 * One-off: load a real text9902.txt trace from Emuera and run the full
 * replay+diff pipeline. Run with:
 *   npx tsx modernization/oracle/run-real-trace.ts
 *
 * Not a test (no assertions) — a diagnostic harness that prints the report.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { CommandCatalog } from "../runtime/command/index.js";
import { registerDailyHandlers } from "../runtime/command/handlers/index.js";
import { createNativeDialogueRouter } from "../runtime/kojo/native-dialogue.js";
import { createSunnyNativeDialoguePack } from "../runtime/kojo/native-packs/sunny.js";
import type { SunnyNativeDialogueAssets } from "../runtime/kojo/native-packs/sunny-assets.js";
import { createSuikaMomoNativeDialoguePack } from "../runtime/kojo/native-packs/suika-momo.js";
import type { GeneratedNativeDialogueAssets, SharedCounterDialogueAssets, SharedEventDialogueAssets, SharedMarkDialogueAssets, SharedPalamDialogueAssets, SharedSpEventDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";
import type { DialogueRouter } from "../runtime/kojo/types.js";
import { parseTrace } from "./trace.js";
import { assertTraceProvenance, getTraceProvenance } from "./trace-provenance.js";
import { replayAndDiff } from "./replay.js";
import type { Divergence } from "./golden-state.js";

const stubRouter: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
};

const repoRoot = resolve(import.meta.dirname, "../..");
const traceRouter = createNativeDialogueRouter(stubRouter, [
  createSunnyNativeDialoguePack(
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/sunny.native-dialogue.json"), "utf8")) as SunnyNativeDialogueAssets,
  ),
  createSuikaMomoNativeDialoguePack(
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/suika-momo.native-dialogue.json"), "utf8")) as GeneratedNativeDialogueAssets,
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/shared-counter.native-dialogue.json"), "utf8")) as SharedCounterDialogueAssets,
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/shared-event.native-dialogue.json"), "utf8")) as SharedEventDialogueAssets,
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/shared-palam.native-dialogue.json"), "utf8")) as SharedPalamDialogueAssets,
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/shared-spevent.native-dialogue.json"), "utf8")) as SharedSpEventDialogueAssets,
    JSON.parse(readFileSync(resolve(repoRoot, "web/app/game/shared-mark.native-dialogue.json"), "utf8")) as SharedMarkDialogueAssets,
  ),
]);

function buildCatalog(): CommandCatalog {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);
  return cat;
}

// Find the newest trace file in sav/: match txt9910..txt9999 (the auto-
// incrementing file range). Falls back to txt9902 (old single-file era).
const savDir = resolve(import.meta.dirname, "../../eratw-sub-modding-main/sav");
function pickNewestTrace(dir: string): string {
  const entries = readdirSync(dir);
  let best: { path: string; mtime: number } | null = null;
  for (const name of entries) {
    const m = name.match(/^txt(99\d{2})\.txt$/i);
    if (!m) continue;
    const num = Number(m[1]);
    // accept the auto-increment range (9910-9999) and the legacy 9902
    if (num < 9902 || num > 9999) continue;
    const p = resolve(dir, name);
    const mt = statSync(p).mtimeMs;
    if (!best || mt > best.mtime) best = { path: p, mtime: mt };
  }
  if (!best) throw new Error(`no trace file (txt99xx.txt) found in ${dir}`);
  return best.path;
}

interface ReplayCliArgs {
  tracePath?: string;
  expectedChara?: number;
  expectedVariant?: string;
}

function parseReplayCliArgs(args: string[]): ReplayCliArgs {
  const parsed: ReplayCliArgs = {};
  let positionalOnly = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") {
      positionalOnly = true;
    } else if (!positionalOnly && arg === "--expect-chara") {
      const value = Number(args[++i]);
      if (!Number.isInteger(value) || value < 0) throw new Error("--expect-chara requires a non-negative integer");
      parsed.expectedChara = value;
    } else if (!positionalOnly && arg === "--expect-variant") {
      const value = args[++i];
      if (!value) throw new Error("--expect-variant requires a variant code");
      parsed.expectedVariant = value;
    } else if (!positionalOnly && arg.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else if (!parsed.tracePath) {
      parsed.tracePath = arg;
    } else {
      throw new Error(`multiple trace paths supplied: ${parsed.tracePath}, ${arg}`);
    }
  }
  if ((parsed.expectedChara === undefined) !== (parsed.expectedVariant === undefined)) {
    throw new Error("--expect-chara and --expect-variant must be used together");
  }
  return parsed;
}

const cli = parseReplayCliArgs(process.argv.slice(2));
// Optional CLI arg: an explicit trace filename (e.g. `txt9912.txt`) or full
// path. No arg → newest in sav/.
const argPath = cli.tracePath;
const tracePath = argPath
  ? (argPath.includes("/") || argPath.includes("\\") ? argPath : resolve(savDir, argPath))
  : pickNewestTrace(savDir);
let raw = readFileSync(tracePath, "utf-8");
// strip BOM (Emuera writes UTF-8 with BOM)
if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);

const steps = parseTrace(raw);
console.log(`trace file: ${tracePath}`);
console.log(`parsed ${steps.length} steps`);
const provenance = getTraceProvenance(steps);
const recordedChars = provenance.characterIds.length ? provenance.characterIds.map((id) => `K${id}`).join(", ") : "none";
const recordedVariants = Object.entries(provenance.selectedKojoVariants)
  .map(([id, variant]) => `K${id}=${variant}`)
  .join(", ") || "none";
console.log(`baseline provenance: chars=${recordedChars}; selected variants=${recordedVariants}`);
if (cli.expectedChara !== undefined && cli.expectedVariant !== undefined) {
  assertTraceProvenance(steps, { charaNum: cli.expectedChara, variantCode: cli.expectedVariant });
  console.log(`provenance verified: K${cli.expectedChara} variant ${cli.expectedVariant}`);
}
console.log(
  steps
    .map((s) => `  seq=${s.seq} com=${s.commandNo} tgt=${s.target}`)
    .join("\n"),
);

// On-screen text capture (GETDISPLAYLINE): show each command's NEW screen lines
// — the actual text the original game printed for that command (角色行动口上/
// 场景描述/状态文字). Empty when the trace has no SCREEN capture.
const hasScreen = steps.some((s) => s.screen && s.screen.length);
if (hasScreen) {
  console.log("\n=== 原版屏幕输出 (每命令新增行) ===");
  for (const s of steps) {
    const lines = s.newScreen ?? s.screen ?? [];
    const shown = lines.map((l) => l.trim()).filter((l) => l.length > 0);
    if (s.seq === 0 && shown.length === 0) continue;
    console.log(`\nseq=${s.seq} com=${s.commandNo} tgt=${s.target}: ${shown.length} 行`);
    for (const l of shown) console.log(`  | ${l}`);
  }
} else {
  console.log("\n(此 trace 无屏幕捕获 — 旧录像或 GETDISPLAYLINE 未生效)");
}

const results = replayAndDiff(steps, {
  catalog: buildCatalog(),
  dialogueRouter: traceRouter,
});

// Known-noise filter: fields that can NEVER match and aren't porting bugs.
// Keep the library diff strict (tests depend on it); filter only in this
// diagnostic harness so the report shows actionable signal.
//   - CFLAG 6001/6002 = 每回合随机数/2: eraTW re-rolls per turn (different RNG
//     stream) → inherently non-reproducible. Not a bug.
// (EQUIP[*] = equipment namespace unmodeled — a real systemic defer, kept
//  visible so it's not forgotten. EX[16] = daily cleaning count — real gap,
//  kept visible.)
// CFLAG[300] 現在位置 is NO LONGER noise: the two-track bridge (room-id-location.ts)
// keeps it in sync with the location string on every move/scheduler step, and
// replay reconciles the 移動 destination from the golden after-state. A CFLAG[300]
// divergence now means a REAL position/scheduler mismatch — leave it visible.
const NOISE_PATHS = new Set(["master.CFLAG[6001]", "master.CFLAG[6002]"]);
function isNoise(d: Divergence): boolean {
  return NOISE_PATHS.has(d.path);
}

console.log("\n=== replay report (noise-filtered) ===");
for (const r of results) {
  const real = r.divergences.filter((d) => !isNoise(d));
  const noise = r.divergences.filter(isNoise);
  const head = `step seq=${r.seq} com=${r.commandNo} tgt=${r.target}`;
  if (real.length === 0) {
    console.log(`${head} ✓${noise.length ? `  (${noise.length} noise ignored)` : ""}`);
  } else {
    console.log(`${head} ✗  ${real.length} real divergence(s)${noise.length ? ` + ${noise.length} noise ignored` : ""}`);
    for (const d of real) {
      console.log(`  ${d.path}: eraTW=${d.expected} ours=${d.actual}`);
    }
  }
}

// Per-step divergence summary
console.log("\n=== divergence counts (real / noise) ===");
for (const r of results) {
  const real = r.divergences.filter((d) => !isNoise(d)).length;
  const noise = r.divergences.length - real;
  console.log(`seq=${r.seq} com=${r.commandNo}: ${real} real / ${noise} noise`);
}
