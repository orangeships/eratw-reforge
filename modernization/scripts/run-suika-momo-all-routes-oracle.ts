import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import {
  diffKojoMigrationCase,
  stripKojoOracleChoiceButtons,
  type ModernKojoCandidate,
} from "../oracle/kojo-migration-diff.js";
import { runKojoBatchOracle } from "../oracle/run-kojo-batch-oracle.js";
import {
  buildSuikaMomoAllRoutesOracleCases,
  type SuikaMomoRouteOracleCase,
} from "../oracle/suika-momo-all-routes-plan.js";
import type {
  KojoOracleCase,
  KojoOracleResult,
  KojoOracleStateRef,
  KojoOracleWatchResult,
} from "../oracle/kojo-batch-protocol.js";
import { createRng } from "../runtime/command/rng.js";
import type { Rng } from "../runtime/command/types.js";
import { applyKojoEffects } from "../runtime/kojo/effects.js";
import { createNativeDialogueRouter } from "../runtime/kojo/native-dialogue.js";
import { createSuikaMomoNativeDialoguePack } from "../runtime/kojo/native-packs/suika-momo.js";
import type { GeneratedNativeDialogueAssets, SharedCounterDialogueAssets, SharedEventDialogueAssets, SharedMarkDialogueAssets, SharedPalamDialogueAssets, SharedSpEventDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";
import type { DialogueRouter, KojoNode, KojoResolution } from "../runtime/kojo/types.js";
import { emptyCharaSlotState, type CharaSlotState, type GameState } from "../runtime/state/game-state.js";
import { CFLAG_ID } from "../runtime/state/settlement.js";
import { setCharaCstrTable } from "../runtime/state/chara-data.js";
import {
  beginKojoExecutionFrame,
  createTurnContext,
  getTflag,
  setTflag,
  TFLAG_ID,
} from "../runtime/state/tflag.js";

const root = resolve(import.meta.dirname, "../..");
const assetPath = resolve(root, "web/app/game/suika-momo.native-dialogue.json");
const sharedCounterAssetPath = resolve(root, "web/app/game/shared-counter.native-dialogue.json");
const sharedEventAssetPath = resolve(root, "web/app/game/shared-event.native-dialogue.json");
const sharedPalamAssetPath = resolve(root, "web/app/game/shared-palam.native-dialogue.json");
const sharedSpEventAssetPath = resolve(root, "web/app/game/shared-spevent.native-dialogue.json");
const sharedMarkAssetPath = resolve(root, "web/app/game/shared-mark.native-dialogue.json");
const reportPath = resolve(root, "modernization/out/suika-momo.all-routes.batch-oracle.json");
const RANDOM_ROUTE_SEED_LIMIT = 128;

const stubRouter: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
};

type RouteOutcome = "exact" | "ordered-subsequence" | "gated" | "unsupported" | "mismatch";

function createState(fixture: KojoOracleCase): GameState {
  const additionalCharas = Object.fromEntries(
    (fixture.additionalCharaNums ?? []).map((charaNum) => [
      charaNum,
      { charaNum, callName: `K${charaNum}`, location: "oracle", state: emptyCharaSlotState() },
    ]),
  );
  const state: GameState = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "主人公", location: "oracle", state: emptyCharaSlotState() },
    charas: {
      ...additionalCharas,
      [fixture.targetCharaNum]: {
        charaNum: fixture.targetCharaNum,
        callName: "萃香",
        location: "oracle",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    tflagStore: {},
    turnContext: createTurnContext(fixture.timing),
    money: 0,
    eventLog: [],
    selectedKojoVariants: { [fixture.targetCharaNum]: fixture.variantCode },
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
  state.charas[fixture.targetCharaNum]!.state.CFLAG[CFLAG_ID.口上セレクタ] = Number(fixture.variantCode);
  const frame = beginKojoExecutionFrame(state, 0, fixture.targetCharaNum, fixture.timing);
  for (const charaNum of [0, fixture.targetCharaNum, ...(fixture.additionalCharaNums ?? [])]) {
    frame.sourceByChara[charaNum] = {};
    frame.nowExByChara[charaNum] = {};
  }
  if (fixture.category === "SCOM") setTflag(state, TFLAG_ID.派生コマンド, fixture.timing);
  for (const entry of fixture.state) {
    if (entry.scope === "GLOBAL") {
      if (entry.namespace === "FLAG") state.flagStore[entry.id] = entry.value;
      else setTflag(state, entry.id, entry.value);
      continue;
    }
    const slot = entry.scope === "MASTER" ? state.master : state.charas[fixture.targetCharaNum]!;
    slot.state[entry.namespace as keyof CharaSlotState][entry.id] = entry.value;
  }
  return state;
}

/** The production CSTR bridge is a read-only imported table. Oracle cases
 * replace that table per candidate so an omitted key remains unresolved,
 * while an explicitly empty key is faithfully observable as empty. */
function installFixtureCstr(fixture: KojoOracleCase): void {
  const table: Record<number, { CSTR: Record<string, string> }> = {
    0: { CSTR: {} },
    [fixture.targetCharaNum]: { CSTR: {} },
  };
  for (const entry of fixture.stringState ?? []) {
    const subject = entry.scope === "MASTER" ? 0 : fixture.targetCharaNum;
    (table[subject] ??= { CSTR: {} }).CSTR[entry.key] = entry.value;
  }
  setCharaCstrTable(table);
}

function readRef(state: GameState, fixture: KojoOracleCase, ref: KojoOracleStateRef): number {
  if (ref.scope === "GLOBAL") {
    return ref.namespace === "TFLAG" ? getTflag(state, ref.id) : (state.flagStore[ref.id] ?? 0);
  }
  const slot = ref.scope === "MASTER" ? state.master : state.charas[fixture.targetCharaNum]!;
  return slot.state[ref.namespace as keyof CharaSlotState][ref.id] ?? 0;
}

function resolveModern(
  router: DialogueRouter,
  route: SuikaMomoRouteOracleCase,
  state: GameState,
  rng: Rng,
): KojoResolution {
  const fixture = route.fixture;
  switch (fixture.category) {
    case "COMMAND":
    case "SCOM":
      return router.collectDetailed!(fixture.targetCharaNum, fixture.timing, state, rng);
    case "EVENT":
      return router.resolveEventKojoDetailed!(fixture.targetCharaNum, fixture.timing, state, rng, [...fixture.args]);
    case "SP_EVENT":
      return router.resolveSpEventKojoDetailed!(fixture.targetCharaNum, fixture.timing, state, rng, [...fixture.args]);
    case "ENCOUNTER":
      return router.resolveEncounterKojoDetailed!(fixture.targetCharaNum, state, rng);
    case "MARK":
      return router.resolveMarkKojoDetailed!(fixture.targetCharaNum, route.markLevel ?? 1, state, rng);
    case "COUNTER":
      return router.resolveCounterKojoDetailed!(fixture.targetCharaNum, Number(route.routeKey.slice("COUNTER:".length)), state, rng);
    case "PALAM":
      return router.resolvePalamKojoDetailed!(
        fixture.targetCharaNum,
        route.palamKind!,
        route.palamDetail,
        state,
        rng,
        [...fixture.args],
      );
  }
}

function dispatcherReturn(route: SuikaMomoRouteOracleCase, resolution: KojoResolution): number {
  if (route.fixture.category === "ENCOUNTER") return 0;
  if (route.fixture.category === "PALAM" && (route.palamKind === "A" || route.palamKind === "A2")) return 0;
  return resolution.returnValue ?? 0;
}

function candidateForSeed(
  router: DialogueRouter,
  route: SuikaMomoRouteOracleCase,
  seed: number,
): ModernKojoCandidate {
  const fixture = route.fixture;
  installFixtureCstr(fixture);
  const beforeState = createState(fixture);
  const before = fixture.watch.map((ref): KojoOracleWatchResult => ({
    ...ref,
    before: readRef(beforeState, fixture, ref),
    after: readRef(beforeState, fixture, ref),
  }));
  const resolution = resolveModern(router, route, beforeState, createRng(seed));
  const afterState = resolution.status === "resolved"
    ? applyKojoEffects(beforeState, resolution.effects)
    : beforeState;
  return {
    seed,
    status: resolution.status,
    dispatcherReturn: dispatcherReturn(route, resolution),
    lines: resolution.lines.map((line) => line.text),
    watches: before.map((watch) => ({ ...watch, after: readRef(afterState, fixture, watch) })),
    unsupportedPredicates: resolution.unsupportedPredicates,
    unsupportedEffects: resolution.unsupportedEffects,
    diagnostics: resolution.diagnostics.map((entry) => `${entry.code}: ${entry.detail}`),
  };
}

function nodeUsesRng(node: KojoNode): boolean {
  let found = false;
  const visit = (value: unknown): void => {
    if (found || !value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (
      record.type === "rand" ||
      record.kind === "rand" ||
      record.kind === "rand_nonzero" ||
      record.kind === "rand_eq"
    ) {
      found = true;
      return;
    }
    for (const child of Object.values(record)) {
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(node);
  return found;
}

function sameWatches(left: readonly KojoOracleWatchResult[], right: readonly KojoOracleWatchResult[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function compareRoute(
  router: DialogueRouter,
  route: SuikaMomoRouteOracleCase,
  oracle: KojoOracleResult,
): {
  outcome: RouteOutcome;
  candidateCount: number;
  diff: ReturnType<typeof diffKojoMigrationCase>;
} {
  const candidateCount = nodeUsesRng(route.node) ? RANDOM_ROUTE_SEED_LIMIT : 1;
  const candidates = Array.from({ length: candidateCount }, (_, seed) => candidateForSeed(router, route, seed));
  const dialogueOracle = { ...oracle, lines: stripKojoOracleChoiceButtons(oracle.lines) };
  const gated = candidates.find((candidate) =>
    candidate.status === "gated" &&
    oracle.lines.length === 0 &&
    candidate.dispatcherReturn === oracle.dispatcherReturn &&
    sameWatches(candidate.watches, oracle.watches));
  const diff = diffKojoMigrationCase(dialogueOracle, candidates);
  if (diff.matched) return { outcome: diff.textMatch, candidateCount, diff };
  if (gated) return { outcome: "gated", candidateCount, diff };
  if (candidates.every((candidate) => candidate.status === "unsupported" || candidate.status === "partial")) {
    return { outcome: "unsupported", candidateCount, diff };
  }
  return { outcome: "mismatch", candidateCount, diff };
}

function smokeRoutes(routes: readonly SuikaMomoRouteOracleCase[]): SuikaMomoRouteOracleCase[] {
  const seen = new Set<string>();
  return routes.filter((route) => {
    if (seen.has(route.fixture.category)) return false;
    seen.add(route.fixture.category);
    return true;
  });
}

async function main(): Promise<void> {
  const started = performance.now();
  const [assetsRaw, sharedCounterAssetsRaw, sharedEventAssetsRaw, sharedPalamAssetsRaw, sharedSpEventAssetsRaw, sharedMarkAssetsRaw] = await Promise.all([
    readFile(assetPath, "utf8"),
    readFile(sharedCounterAssetPath, "utf8"),
    readFile(sharedEventAssetPath, "utf8"),
    readFile(sharedPalamAssetPath, "utf8"),
    readFile(sharedSpEventAssetPath, "utf8"),
    readFile(sharedMarkAssetPath, "utf8"),
  ]);
  const assets = JSON.parse(assetsRaw) as GeneratedNativeDialogueAssets;
  const sharedCounterAssets = JSON.parse(sharedCounterAssetsRaw) as SharedCounterDialogueAssets;
  const sharedEventAssets = JSON.parse(sharedEventAssetsRaw) as SharedEventDialogueAssets;
  const sharedPalamAssets = JSON.parse(sharedPalamAssetsRaw) as SharedPalamDialogueAssets;
  const sharedSpEventAssets = JSON.parse(sharedSpEventAssetsRaw) as SharedSpEventDialogueAssets;
  const sharedMarkAssets = JSON.parse(sharedMarkAssetsRaw) as SharedMarkDialogueAssets;
  const allRoutes = buildSuikaMomoAllRoutesOracleCases(assets);
  const routeArgument = process.argv.find((argument) => argument.startsWith("--route="))?.slice("--route=".length);
  const categoryArgument = process.argv.find((argument) => argument.startsWith("--category="))?.slice("--category=".length);
  const selectedRoutes = routeArgument
    ? allRoutes.filter((route) => route.routeKey === routeArgument)
    : categoryArgument
      ? allRoutes.filter((route) => route.fixture.category === categoryArgument)
      : allRoutes;
  const routes = process.argv.includes("--smoke") ? smokeRoutes(selectedRoutes) : selectedRoutes;
  if (routes.length === 0) throw new Error(`no Suika routes matched route=${String(routeArgument)} category=${String(categoryArgument)}`);
  const router = createNativeDialogueRouter(stubRouter, [
    createSuikaMomoNativeDialoguePack(
      assets,
      sharedCounterAssets,
      sharedEventAssets,
      sharedPalamAssets,
      sharedSpEventAssets,
      sharedMarkAssets,
    ),
  ]);

  const oracleStarted = performance.now();
  const oracleRun = await runKojoBatchOracle(routes.map((route) => route.fixture), { timeoutMs: 180_000 });
  const oracleCompleted = performance.now();
  const comparisons = oracleRun.results.map((oracle, index) => ({
    routeKey: routes[index]!.routeKey,
    category: routes[index]!.fixture.category,
    ...compareRoute(router, routes[index]!, oracle),
  }));
  const comparisonCompleted = performance.now();

  const outcomeCounts = Object.fromEntries(
    (["exact", "ordered-subsequence", "gated", "unsupported", "mismatch"] as const)
      .map((outcome) => [outcome, comparisons.filter((entry) => entry.outcome === outcome).length]),
  );
  const categoryCounts = Object.fromEntries(
    [...new Set(comparisons.map((entry) => entry.category))].map((category) => [
      category,
      {
        total: comparisons.filter((entry) => entry.category === category).length,
        matched: comparisons.filter((entry) => entry.category === category &&
          (entry.outcome === "exact" || entry.outcome === "ordered-subsequence" || entry.outcome === "gated")).length,
        unsupported: comparisons.filter((entry) => entry.category === category && entry.outcome === "unsupported").length,
        mismatch: comparisons.filter((entry) => entry.category === category && entry.outcome === "mismatch").length,
      },
    ]),
  );
  const report = {
    generatedAt: new Date().toISOString(),
    scope: process.argv.includes("--smoke")
      ? "one representative route per dispatcher category"
      : "all indexed K10 variant 1 routes, one representative state/path each",
    claim: "route-index scan; not exhaustive predicate, RNG, and input branch closure",
    provenance: {
      upstream: "eratw-sub-modding-main",
      dispatcher: "KOJO_MESSAGE_SEND",
      character: "K10",
      variant: "1",
      sourceAssetRoutes: assets.sourceRouteCount,
      productionRuntime: "native-dialogue asset (KojoVM not used)",
    },
    automation: {
      manualInputRequired: false,
      fixtureCount: routes.length,
      isolatedProject: oracleRun.projectRoot,
      removedWaitCount: oracleRun.removedWaitCount,
      forcedInputCount: oracleRun.forcedInputCount,
      randomRouteSeedLimit: RANDOM_ROUTE_SEED_LIMIT,
    },
    timingMs: {
      preparation: Math.round(oracleRun.preparationMs),
      engine: Math.round(oracleRun.engineMs),
      oracleTotal: Math.round(oracleCompleted - oracleStarted),
      modernComparison: Math.round(comparisonCompleted - oracleCompleted),
      endToEnd: Math.round(comparisonCompleted - started),
    },
    outcomeCounts,
    categoryCounts,
    comparisons,
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Suika all-route Oracle: ${routes.length} fixtures`);
  console.log(`Outcomes: ${JSON.stringify(outcomeCounts)}`);
  console.log(`Timing: preparation ${Math.round(oracleRun.preparationMs)} ms, engine ${Math.round(oracleRun.engineMs)} ms, modern diff ${Math.round(comparisonCompleted - oracleCompleted)} ms, end-to-end ${Math.round(comparisonCompleted - started)} ms`);
  console.log(`Report: ${reportPath}`);
  if (outcomeCounts.unsupported > 0 || outcomeCounts.mismatch > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
