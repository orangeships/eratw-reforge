import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRng } from "../runtime/command/rng.js";
import type { Rng } from "../runtime/command/types.js";
import { applyKojoEffects } from "../runtime/kojo/effects.js";
import { createNativeDialogueRouter } from "../runtime/kojo/native-dialogue.js";
import { createSuikaMomoNativeDialoguePack } from "../runtime/kojo/native-packs/suika-momo.js";
import type { GeneratedNativeDialogueAssets, SharedCounterDialogueAssets, SharedEventDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";
import type { DialogueRouter, KojoResolution } from "../runtime/kojo/types.js";
import { emptyCharaSlotState, type CharaSlotState, type GameState } from "../runtime/state/game-state.js";
import { CFLAG_ID } from "../runtime/state/settlement.js";
import { createTurnContext, getTflag, setTflag } from "../runtime/state/tflag.js";
import { diffKojoMigrationCase, type ModernKojoCandidate } from "../oracle/kojo-migration-diff.js";
import type {
  KojoOracleCase,
  KojoOracleResult,
  KojoOracleStateRef,
  KojoOracleWatchResult,
} from "../oracle/kojo-batch-protocol.js";
import { runKojoBatchOracle } from "../oracle/run-kojo-batch-oracle.js";
import {
  SUIKA_MOMO_COM300_ORACLE_CASES,
  SUIKA_MOMO_CHARA_NUM,
  SUIKA_MOMO_VARIANT,
} from "../oracle/suika-momo-batch-plan.js";

const root = resolve(import.meta.dirname, "../..");
const assetPath = resolve(root, "web/app/game/suika-momo.native-dialogue.json");
const sharedCounterAssetPath = resolve(root, "web/app/game/shared-counter.native-dialogue.json");
const sharedEventAssetPath = resolve(root, "web/app/game/shared-event.native-dialogue.json");
const reportPath = resolve(root, "modernization/out/suika-momo.com300.batch-oracle.json");
const MODERN_SEED_LIMIT = 2048;

const stubRouter: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
};

function createState(fixture: KojoOracleCase): GameState {
  const state: GameState = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, callName: "主人公", location: "oracle", state: emptyCharaSlotState() },
    charas: {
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
  for (const entry of fixture.state) {
    if (entry.scope === "GLOBAL") {
      if (entry.namespace === "FLAG") state.flagStore[entry.id] = entry.value;
      else if (entry.namespace === "TFLAG") setTflag(state, entry.id, entry.value);
      continue;
    }
    const slot = entry.scope === "MASTER" ? state.master : state.charas[fixture.targetCharaNum]!;
    const namespace = entry.namespace as keyof CharaSlotState;
    slot.state[namespace][entry.id] = entry.value;
  }
  return state;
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
  fixture: KojoOracleCase,
  rng: Rng,
  state: GameState,
): KojoResolution {
  if (fixture.category !== "COMMAND") throw new Error(`pilot modern resolver only supports COMMAND, got ${fixture.category}`);
  if (!fixture.input) return router.collectDetailed!(fixture.targetCharaNum, fixture.timing, state, rng);
  const value = Number(fixture.input.value);
  return router.collectInteractive!(fixture.targetCharaNum, fixture.timing, state, rng, [value]);
}

function candidateForSeed(router: DialogueRouter, fixture: KojoOracleCase, seed: number): ModernKojoCandidate {
  const beforeState = createState(fixture);
  const before = fixture.watch.map((ref): KojoOracleWatchResult => ({
    ...ref,
    before: readRef(beforeState, fixture, ref),
    after: readRef(beforeState, fixture, ref),
  }));
  const resolution = resolveModern(router, fixture, createRng(seed), beforeState);
  const afterState = resolution.status === "resolved"
    ? applyKojoEffects(beforeState, resolution.effects)
    : beforeState;
  return {
    seed,
    status: resolution.status,
    dispatcherReturn: resolution.returnValue ?? null,
    lines: resolution.lines.map((line) => line.text),
    watches: before.map((watch) => ({ ...watch, after: readRef(afterState, fixture, watch) })),
    unsupportedPredicates: resolution.unsupportedPredicates,
    unsupportedEffects: resolution.unsupportedEffects,
    diagnostics: resolution.diagnostics.map((entry) => `${entry.code}: ${entry.detail}`),
  };
}

function sameResults(left: readonly KojoOracleResult[], right: readonly KojoOracleResult[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

async function main(): Promise<void> {
  const [assetsRaw, sharedCounterAssetsRaw, sharedEventAssetsRaw] = await Promise.all([readFile(assetPath, "utf8"), readFile(sharedCounterAssetPath, "utf8"), readFile(sharedEventAssetPath, "utf8")]);
  const assets = JSON.parse(assetsRaw) as GeneratedNativeDialogueAssets;
  const sharedCounterAssets = JSON.parse(sharedCounterAssetsRaw) as SharedCounterDialogueAssets;
  const sharedEventAssets = JSON.parse(sharedEventAssetsRaw) as SharedEventDialogueAssets;
  const router = createNativeDialogueRouter(stubRouter, [createSuikaMomoNativeDialoguePack(assets, sharedCounterAssets, sharedEventAssets)]);

  const first = await runKojoBatchOracle(SUIKA_MOMO_COM300_ORACLE_CASES);
  const second = await runKojoBatchOracle(SUIKA_MOMO_COM300_ORACLE_CASES);
  const deterministic = sameResults(first.results, second.results);
  const diffs = first.results.map((oracle, index) => {
    const fixture = SUIKA_MOMO_COM300_ORACLE_CASES[index]!;
    const candidates = Array.from(
      { length: MODERN_SEED_LIMIT },
      (_, seed) => candidateForSeed(router, fixture, seed),
    );
    return diffKojoMigrationCase(oracle, candidates);
  });
  const matched = deterministic && diffs.every((diff) => diff.matched);
  const report = {
    generatedAt: new Date().toISOString(),
    provenance: {
      upstream: "eratw-sub-modding-main",
      character: `K${SUIKA_MOMO_CHARA_NUM}`,
      variant: SUIKA_MOMO_VARIANT,
      sourceAssetRoutes: assets.sourceRouteCount,
      dispatcher: "KOJO_MESSAGE_SEND",
      productionRuntime: "modern deterministic native-dialogue asset (KojoVM not used)",
    },
    automation: {
      manualInputRequired: false,
      isolatedProject: first.projectRoot,
      instrumentation: {
        displayComImage: "temporary no-op host adapter",
        waitCommandsRewritten: first.removedWaitCount,
        waitRewrite: "PRINT...W -> PRINT...L in copied K10 kojo only; text/effects unchanged",
        inputs: "Emuera FLOWINPUT forced defaults",
      },
      fixtureCount: SUIKA_MOMO_COM300_ORACLE_CASES.length,
      consecutiveRuns: 2,
      deterministic,
      firstRunMs: { preparation: Math.round(first.preparationMs), engine: Math.round(first.engineMs) },
      secondRunMs: { preparation: Math.round(second.preparationMs), engine: Math.round(second.engineMs) },
      modernSeedCandidatesPerFixture: MODERN_SEED_LIMIT,
    },
    scope: {
      route: "K10 variant 1 COM300",
      claim: "path-equivalence pilot, not exhaustive K10 or COM300 branch coverage",
      cases: SUIKA_MOMO_COM300_ORACLE_CASES,
    },
    oracleResults: first.results,
    diffs,
    matched,
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Suika batch Oracle: ${diffs.filter((diff) => diff.matched).length}/${diffs.length} fixtures matched`);
  console.log(`Automatic rerun deterministic: ${deterministic ? "yes" : "no"}`);
  console.log(`Emuera: first ${Math.round(first.engineMs)} ms, repeat ${Math.round(second.engineMs)} ms`);
  console.log(`Report: ${reportPath}`);
  if (!matched) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
