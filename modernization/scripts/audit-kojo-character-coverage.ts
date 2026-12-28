import { readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { createBrowserKojoRouter, type BrowserKojoBundle } from "../../web/app/game/kojo-router.js";
import { createNativeDialogueRouter } from "../runtime/kojo/native-dialogue.js";
import { createSunnyNativeDialoguePack } from "../runtime/kojo/native-packs/sunny.js";
import { createSuikaMomoNativeDialoguePack } from "../runtime/kojo/native-packs/suika-momo.js";
import type { CharacterDialoguePack } from "../runtime/kojo/native-dialogue.js";
import type { SunnyNativeDialogueAssets } from "../runtime/kojo/native-packs/sunny-assets.js";
import {
  createGeneratedNativeDialoguePack,
  type GeneratedNativeDialogueAssets,
  type SharedCounterDialogueAssets,
  type SharedEventDialogueAssets,
  type SharedMarkDialogueAssets,
  type SharedPalamDialogueAssets,
  type SharedSpEventDialogueAssets,
} from "../runtime/kojo/native-packs/generated-assets.js";
import { createAunnOverseasNativeDialoguePack } from "../runtime/kojo/native-packs/aunn-overseas.js";
import type { Rng } from "../runtime/command/types.js";
import type { KojoNode, KojoResolution, PalamKojoKind } from "../runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../runtime/state/game-state.js";
import { TALENT_ID } from "../runtime/state/settlement.js";
import { beginKojoExecutionFrame } from "../runtime/state/tflag.js";
import { CommandCatalog } from "../runtime/command/catalog.js";
import { registerDailyHandlers } from "../runtime/command/handlers/index.js";
import { collectUpstreamCommands } from "./command-coverage.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const webGameDir = path.join(repoRoot, "web/app/game");
const indexPath = path.join(repoRoot, "modernization/out/kojo-index.json");

type RouteFamily = "COMMAND" | "EVENT" | "SP_EVENT" | "ENCOUNTER" | "MARK" | "COUNTER" | "PALAM";

interface IndexedVariant {
  variantCode?: string;
  label?: string;
  commands?: Record<string, unknown>;
  events?: Record<string, unknown>;
  spEvents?: Record<string, unknown>;
  encounter?: unknown;
  mark?: unknown;
  counters?: Record<string, unknown>;
  palams?: Record<string, unknown>;
}

interface KojoIndex {
  variants: Record<string, IndexedVariant[]>;
}

interface RouteResult {
  family: RouteFamily;
  key: string;
  sourceHasText: boolean;
  resolution: KojoResolution;
  sampleCounts: Record<KojoResolution["status"], number>;
  everUnsupported: boolean;
  diagnostics: string[];
}

interface FamilySummary {
  total: number;
  sourceTextRoutes: number;
  withText: number;
  resolved: number;
  partial: number;
  gated: number;
  unsupported: number;
  notAuthored: number;
}

interface CharacterCoverageReport {
  charaNum: number;
  variantCode: string;
  variantLabel: string;
  indexedRoutes: number;
  routerCallableRoutes: number;
  deferredScomRoutes: number;
  sourceTextRoutes: number;
  withText: number;
  resolved: number;
  partial: number;
  gated: number;
  unsupported: number;
  notAuthored: number;
  family: Partial<Record<RouteFamily, FamilySummary>>;
  topUnsupported: Array<{ detail: string; routes: number }>;
  routes: Array<{
    family: RouteFamily;
    key: string;
    status: KojoResolution["status"];
    sourceHasText: boolean;
    withText: boolean;
    lineCount: number;
    effectCount: number;
    everUnsupported: boolean;
    sampleCounts: Record<KojoResolution["status"], number>;
    diagnostics: string[];
  }>;
}

interface ShrineVariantSpec {
  charaNum: number;
  indexVariantCode: string;
  runtimeVariantId: string;
  assetFile: string;
  packKind: "generated" | "sunny" | "suika-momo" | "aunn-overseas";
}

const SHRINE_VARIANTS: readonly ShrineVariantSpec[] = [
  { charaNum: 1, indexVariantCode: "", runtimeVariantId: "0", assetFile: "hakurei-reimu.native-dialogue.json", packKind: "generated" },
  { charaNum: 1, indexVariantCode: "1", runtimeVariantId: "1", assetFile: "hakurei-reimu-variant-1.native-dialogue.json", packKind: "generated" },
  { charaNum: 1, indexVariantCode: "2", runtimeVariantId: "2", assetFile: "hakurei-reimu-variant-2.native-dialogue.json", packKind: "generated" },
  { charaNum: 1, indexVariantCode: "3", runtimeVariantId: "3", assetFile: "hakurei-reimu-variant-3.native-dialogue.json", packKind: "generated" },
  { charaNum: 2, indexVariantCode: "", runtimeVariantId: "0", assetFile: "hakurei-rukoto.native-dialogue.json", packKind: "generated" },
  { charaNum: 4, indexVariantCode: "", runtimeVariantId: "0", assetFile: "mima.native-dialogue.json", packKind: "generated" },
  { charaNum: 5, indexVariantCode: "", runtimeVariantId: "0", assetFile: "sunny.native-dialogue.json", packKind: "sunny" },
  { charaNum: 6, indexVariantCode: "", runtimeVariantId: "0", assetFile: "luna.native-dialogue.json", packKind: "generated" },
  { charaNum: 7, indexVariantCode: "", runtimeVariantId: "0", assetFile: "star.native-dialogue.json", packKind: "generated" },
  { charaNum: 9, indexVariantCode: "", runtimeVariantId: "0", assetFile: "yumemi.native-dialogue.json", packKind: "generated" },
  { charaNum: 10, indexVariantCode: "", runtimeVariantId: "0", assetFile: "suika.native-dialogue.json", packKind: "generated" },
  { charaNum: 10, indexVariantCode: "1", runtimeVariantId: "1", assetFile: "suika-momo.native-dialogue.json", packKind: "suika-momo" },
  { charaNum: 57, indexVariantCode: "", runtimeVariantId: "0", assetFile: "kokoro.native-dialogue.json", packKind: "generated" },
  { charaNum: 71, indexVariantCode: "", runtimeVariantId: "0", assetFile: "shinmyoumaru.native-dialogue.json", packKind: "generated" },
  { charaNum: 120, indexVariantCode: "", runtimeVariantId: "0", assetFile: "aunn.native-dialogue.json", packKind: "generated" },
  { charaNum: 120, indexVariantCode: "1", runtimeVariantId: "1", assetFile: "aunn-overseas-source.native-dialogue.json", packKind: "aunn-overseas" },
  { charaNum: 159, indexVariantCode: "", runtimeVariantId: "0", assetFile: "hakurei-former-reimu.native-dialogue.json", packKind: "generated" },
];

const PROFILES = ["base", "affection", "lover"] as const;
const TFLAG_193_VALUES = [0, -1, 1, 2, 3, 4] as const;
const RNG_SEEDS = [0, 1, 2, 3] as const;

function seededRng(seed: number): Rng {
  return {
    next: () => 0,
    int: (max) => (max > 0 ? seed % max : 0),
    pick: <T>(values: readonly T[]) => values[0]!,
  };
}

function stateFor(
  charaNum: number,
  variantCode: string,
  profile: (typeof PROFILES)[number],
  tflag193: number,
  scomNo?: number,
  commandNo?: number,
): GameState {
  const target = emptyCharaSlotState();
  if (profile !== "base") {
    target.TALENT[TALENT_ID.思慕] = 1;
    target.TALENT[TALENT_ID.恋慕] = 1;
    target.ABL[9] = 10;
    target.CFLAG[2] = profile === "lover" ? 50_000 : 10_000;
  }
  if (profile === "lover") {
    target.TALENT[TALENT_ID.恋人] = 1;
  }

  const state: GameState = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: {
      charaNum: 0,
      callName: "KojoCoverageAuditMaster",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas: {
      [charaNum]: {
        charaNum,
        callName: `K${charaNum}`,
        location: "神社:居間",
        state: target,
      },
    },
    flagStore: {},
    tflagStore: { 193: tflag193, ...(scomNo === undefined ? {} : { 50: scomNo }) },
    turnContext: {
      tflags: { 193: tflag193, ...(scomNo === undefined ? {} : { 50: scomNo }) },
      selectCom: commandNo ?? 0,
      prevCom: 0,
      result: [],
      locals: [],
    },
    money: 0,
    eventLog: [],
    selectedKojoVariants: { [charaNum]: variantCode || "0" },
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
  if (commandNo !== undefined) {
    const frame = beginKojoExecutionFrame(state, 0, charaNum, commandNo);
    // The real command pipeline creates both namespace snapshots before
    // authored kojo runs. Empty maps mean a produced namespace whose ERB
    // array slots currently contain their default zero values; omitting the
    // per-character map would instead mean the producer never ran.
    frame.sourceByChara = { 0: {}, [charaNum]: {} };
    frame.nowExByChara = { 0: {}, [charaNum]: {} };
  }
  return state;
}

function score(resolution: KojoResolution): number {
  if (resolution.lines.length > 0) {
    return resolution.status === "resolved" ? 6 : 5;
  }
  switch (resolution.status) {
    case "gated": return 4;
    case "unsupported": return 3;
    case "partial": return 2;
    default: return 1;
  }
}

function emptySampleCounts(): Record<KojoResolution["status"], number> {
  return {
    resolved: 0,
    partial: 0,
    gated: 0,
    unsupported: 0,
    "not-authored": 0,
  };
}

/** True when the parsed upstream body contains at least one printable line
 * on any branch. This is a static authored-text denominator, independent of
 * whether the bounded sample matrix happens to satisfy that branch. */
function hasAuthoredLine(node: KojoNode | undefined): boolean {
  if (!node) return false;
  switch (node.type) {
    case "lines": return node.lines.some((line) => line.text.length > 0);
    case "seq": return node.children.some(hasAuthoredLine);
    case "if": return node.arms.some((arm) => hasAuthoredLine(arm.body));
    case "rand": return node.cases.some(hasAuthoredLine);
    case "call":
    case "for":
    case "repeat":
    case "while":
      return hasAuthoredLine(node.body);
    case "select":
      return node.cases.some((candidate) => hasAuthoredLine(candidate.body)) ||
        hasAuthoredLine(node.defaultCase);
    case "choice": return node.options.some((option) => hasAuthoredLine(option.body));
    case "input": return node.options.some((option) => hasAuthoredLine(option.body));
    case "break":
    case "goto":
    case "continue":
    case "local-set":
    case "result-set":
    case "return":
    case "effect":
    case "unsupported-effect":
      return false;
  }
}

function sampleRoute(
  charaNum: number,
  variantCode: string,
  resolve: (state: GameState, rng: Rng) => KojoResolution,
  scomNo?: number,
  commandNo?: number,
): Pick<RouteResult, "resolution" | "sampleCounts" | "everUnsupported" | "diagnostics"> {
  let best: KojoResolution | undefined;
  const sampleCounts = emptySampleCounts();
  const diagnostics = new Set<string>();
  for (const profile of PROFILES) {
    for (const tflag193 of TFLAG_193_VALUES) {
      for (const seed of RNG_SEEDS) {
        const resolution = resolve(
          stateFor(charaNum, variantCode, profile, tflag193, scomNo, commandNo),
          seededRng(seed),
        );
        sampleCounts[resolution.status]++;
        for (const detail of [
          ...resolution.unsupportedPredicates,
          ...resolution.unsupportedEffects,
          ...resolution.diagnostics.map((diagnostic) => diagnostic.detail),
        ]) diagnostics.add(detail);
        if (!best || score(resolution) > score(best)) best = resolution;
      }
    }
  }
  return {
    resolution: best!,
    sampleCounts,
    everUnsupported: sampleCounts.unsupported > 0,
    diagnostics: [...diagnostics],
  };
}

function summarize(results: readonly RouteResult[]): CharacterCoverageReport["family"] {
  const summary: CharacterCoverageReport["family"] = {};
  for (const family of [...new Set(results.map((result) => result.family))]) {
    const selected = results.filter((result) => result.family === family);
    summary[family] = {
      total: selected.length,
      sourceTextRoutes: selected.filter((result) => result.sourceHasText).length,
      withText: selected.filter((result) => result.resolution.lines.length > 0).length,
      resolved: selected.filter((result) => result.resolution.status === "resolved").length,
      partial: selected.filter((result) => result.resolution.status === "partial").length,
      gated: selected.filter((result) => result.resolution.status === "gated").length,
      unsupported: selected.filter((result) => result.resolution.status === "unsupported").length,
      notAuthored: selected.filter((result) => result.resolution.status === "not-authored").length,
    };
  }
  return summary;
}

function parseTarget(argument: string): { kind: PalamKojoKind; detail: string | undefined } {
  const separator = argument.indexOf(":");
  return {
    kind: argument.slice(0, separator) as PalamKojoKind,
    detail: argument.slice(separator + 1) || undefined,
  };
}

function auditCharacter(
  bundle: BrowserKojoBundle,
  index: KojoIndex,
  charaNum: number,
  variantCode: string,
  packs: readonly CharacterDialoguePack[],
  assets: GeneratedNativeDialogueAssets,
  sharedCounter: SharedCounterDialogueAssets,
  sharedEvent: SharedEventDialogueAssets,
  sharedPalam: SharedPalamDialogueAssets,
  sharedSpEvent: SharedSpEventDialogueAssets,
  sharedMark: SharedMarkDialogueAssets,
): CharacterCoverageReport {
  const variant = index.variants[String(charaNum)]?.find(
    (candidate) => (candidate.variantCode ?? "") === variantCode,
  );
  if (!variant) throw new Error(`No index variant ${charaNum}/${variantCode || "default"}`);

  const router = createNativeDialogueRouter(
    createBrowserKojoRouter(bundle),
    packs,
  );
  const results: RouteResult[] = [];
  const add = (
    family: RouteFamily,
    key: string,
    resolve: (state: GameState, rng: Rng) => KojoResolution,
    sourceNodes: readonly (KojoNode | undefined)[],
    scomNo?: number,
    commandNo?: number,
  ) => {
    results.push({
      family,
      key,
      sourceHasText: sourceNodes.some(hasAuthoredLine),
      ...sampleRoute(charaNum, variantCode, resolve, scomNo, commandNo),
    });
  };

  for (const key of Object.keys(variant.commands ?? {})) {
    const isScom = key.startsWith("SCOM:");
    if (!key.startsWith("COM:") && !isScom) continue;
    const commandNo = Number(key.slice(isScom ? 5 : 4));
    add(
      "COMMAND",
      key,
      (state, rng) => router.collectDetailed!(charaNum, commandNo, state, rng),
      [(isScom ? assets.byScom : assets.byCom)[String(commandNo)]],
      isScom ? commandNo : undefined,
      commandNo,
    );
  }
  for (const key of Object.keys(variant.events ?? {})) {
    const arm = Number(key.slice("EVENT:".length));
    add(
      "EVENT",
      key,
      (state, rng) => router.resolveEventKojoDetailed!(charaNum, arm, state, rng),
      [assets.byEvent[String(arm)], assets.sharedEventArms?.includes(arm) ? sharedEvent.byArm[String(arm)] : undefined],
    );
  }
  for (const key of Object.keys(variant.spEvents ?? {})) {
    const subid = Number(key.slice("SP_EVENT:".length));
    add(
      "SP_EVENT",
      key,
      (state, rng) => router.resolveSpEventKojoDetailed!(charaNum, subid, state, rng),
      [
        assets.bySpEvent[String(subid)],
        assets.sharedSpEventSubids?.includes(subid) ? sharedSpEvent.bySubid[String(subid)] : undefined,
      ],
      undefined,
      0,
    );
  }
  if (variant.encounter) {
    add(
      "ENCOUNTER",
      "ENCOUNTER",
      (state, rng) => router.resolveEncounterKojoDetailed!(charaNum, state, rng),
      [assets.encounter],
    );
  }
  if (variant.mark) {
    add("MARK", "MARK", (state, rng) => {
      const options = ([1, 2, 3] as const).map((level) =>
        router.resolveMarkKojoDetailed!(charaNum, level, state, rng),
      );
      return options.sort((left, right) => score(right) - score(left))[0]!;
    }, [assets.mark, assets.sharedMarkArms?.length ? sharedMark.sourceBody : undefined], undefined, 0);
  }
  for (const key of Object.keys(variant.counters ?? {})) {
    const action = Number(key);
    add(
      "COUNTER",
      key,
      (state, rng) => router.resolveCounterKojoDetailed!(charaNum, action, state, rng),
      [
        assets.byCounter[String(action)],
        assets.sharedCounterActions?.includes(action) ? sharedCounter.byAction[String(action)] : undefined,
      ],
      undefined,
      0,
    );
  }
  for (const key of Object.keys(variant.palams ?? {})) {
    const target = parseTarget(key);
    add("PALAM", key, (state, rng) =>
      router.resolvePalamKojoDetailed!(charaNum, target.kind, target.detail, state, rng),
      [
        assets.byPalam[key],
        assets.sharedPalamArms?.includes(target.kind) ? sharedPalam.byArm[target.kind] : undefined,
      ],
      undefined,
      0,
    );
  }

  const diagnostics = new Map<string, Set<string>>();
  for (const result of results) {
    for (const detail of result.diagnostics) {
      const routes = diagnostics.get(detail) ?? new Set<string>();
      routes.add(`${result.family}:${result.key}`);
      diagnostics.set(detail, routes);
    }
  }

  return {
    charaNum,
    variantCode: variantCode || "0",
    variantLabel: variant.label ?? "初始",
    indexedRoutes:
      Object.keys(variant.commands ?? {}).length +
      Object.keys(variant.events ?? {}).length +
      Object.keys(variant.spEvents ?? {}).length +
      Number(Boolean(variant.encounter)) +
      Number(Boolean(variant.mark)) +
      Object.keys(variant.counters ?? {}).length +
      Object.keys(variant.palams ?? {}).length,
    routerCallableRoutes: results.length,
    deferredScomRoutes: 0,
    sourceTextRoutes: results.filter((result) => result.sourceHasText).length,
    withText: results.filter((result) => result.resolution.lines.length > 0).length,
    resolved: results.filter((result) => result.resolution.status === "resolved").length,
    partial: results.filter((result) => result.resolution.status === "partial").length,
    gated: results.filter((result) => result.resolution.status === "gated").length,
    unsupported: results.filter((result) => result.resolution.status === "unsupported").length,
    notAuthored: results.filter((result) => result.resolution.status === "not-authored").length,
    family: summarize(results),
    topUnsupported: [...diagnostics.entries()]
      .map(([detail, routes]) => ({ detail, routes: routes.size }))
      .sort((left, right) => right.routes - left.routes || left.detail.localeCompare(right.detail))
      .slice(0, 20),
    routes: results.map((result) => ({
      family: result.family,
      key: result.key,
      status: result.resolution.status,
      sourceHasText: result.sourceHasText,
      withText: result.resolution.lines.length > 0,
      lineCount: result.resolution.lines.length,
      effectCount: result.resolution.effects.length,
      everUnsupported: result.everUnsupported,
      sampleCounts: result.sampleCounts,
      diagnostics: result.diagnostics,
    })),
  };
}

async function main(): Promise<void> {
  const [
    bundleRaw,
    indexRaw,
    sharedCounterAssetRaw,
    sharedEventAssetRaw,
    sharedPalamAssetRaw,
    sharedSpEventAssetRaw,
    sharedMarkAssetRaw,
    ...variantAssetRaws
  ] = await Promise.all([
    readFile(path.join(webGameDir, "kojo.bundle.json"), "utf8"),
    readFile(indexPath, "utf8"),
    readFile(path.join(webGameDir, "shared-counter.native-dialogue.json"), "utf8"),
    readFile(path.join(webGameDir, "shared-event.native-dialogue.json"), "utf8"),
    readFile(path.join(webGameDir, "shared-palam.native-dialogue.json"), "utf8"),
    readFile(path.join(webGameDir, "shared-spevent.native-dialogue.json"), "utf8"),
    readFile(path.join(webGameDir, "shared-mark.native-dialogue.json"), "utf8"),
    ...SHRINE_VARIANTS.map((spec) => readFile(path.join(webGameDir, spec.assetFile), "utf8")),
  ]);
  const bundle = JSON.parse(bundleRaw) as BrowserKojoBundle;
  const index = JSON.parse(indexRaw) as KojoIndex;
  const sharedCounter = JSON.parse(sharedCounterAssetRaw) as SharedCounterDialogueAssets;
  const sharedEvent = JSON.parse(sharedEventAssetRaw) as SharedEventDialogueAssets;
  const sharedPalam = JSON.parse(sharedPalamAssetRaw) as SharedPalamDialogueAssets;
  const sharedSpEvent = JSON.parse(sharedSpEventAssetRaw) as SharedSpEventDialogueAssets;
  const sharedMark = JSON.parse(sharedMarkAssetRaw) as SharedMarkDialogueAssets;
  const variantAssets = variantAssetRaws.map((raw) => JSON.parse(raw));

  const packs = SHRINE_VARIANTS.map((spec, index) => {
    const asset = variantAssets[index]!;
    switch (spec.packKind) {
      case "sunny":
        return createSunnyNativeDialoguePack(asset as SunnyNativeDialogueAssets);
      case "suika-momo":
        return createSuikaMomoNativeDialoguePack(
          asset as GeneratedNativeDialogueAssets,
          sharedCounter,
          sharedEvent,
          sharedPalam,
          sharedSpEvent,
          sharedMark,
        );
      case "aunn-overseas":
        return createAunnOverseasNativeDialoguePack(
          asset as GeneratedNativeDialogueAssets,
          sharedCounter,
          sharedEvent,
          sharedPalam,
          sharedSpEvent,
          sharedMark,
        );
      case "generated":
        return createGeneratedNativeDialoguePack(
          spec.charaNum,
          spec.runtimeVariantId,
          asset as GeneratedNativeDialogueAssets,
          sharedCounter,
          sharedEvent,
          sharedPalam,
          sharedSpEvent,
          sharedMark,
        );
    }
  });
  const reports = SHRINE_VARIANTS.map((spec, assetIndex) =>
    auditCharacter(
      bundle,
      index,
      spec.charaNum,
      spec.indexVariantCode,
      packs,
      variantAssets[assetIndex] as GeneratedNativeDialogueAssets,
      sharedCounter,
      sharedEvent,
      sharedPalam,
      sharedSpEvent,
      sharedMark,
    ),
  );
  const indexedCommandRoutes = reports.flatMap((report) => report.routes.flatMap((route) => {
      const match = /^COM:(\d+)$/.exec(route.key);
      return match ? [{ charaNum: report.charaNum, variantCode: report.variantCode, commandNo: Number(match[1]) }] : [];
    }));
  const indexedCommandNos = new Set(indexedCommandRoutes.map((route) => route.commandNo));
  const upstreamCommands = await collectUpstreamCommands(path.join(
    repoRoot,
    "eratw-sub-modding-main/ERB/コマンド関連/COMF",
  ));
  const catalog = new CommandCatalog();
  registerDailyHandlers(catalog);
  const upstreamReachable = [...indexedCommandNos].filter((commandNo) => upstreamCommands.numbers.has(commandNo));
  const commandReachability = {
    distinctIndexedCommandNos: indexedCommandNos.size,
    upstreamReachableCommandNos: upstreamReachable.length,
    registeredReachableCommandNos: upstreamReachable.filter((commandNo) => catalog.has(commandNo)).length,
    indexedCommandRoutes: indexedCommandRoutes.length,
    upstreamReachableCommandRoutes: indexedCommandRoutes.filter((route) => upstreamCommands.numbers.has(route.commandNo)).length,
    registeredReachableCommandRoutes: indexedCommandRoutes.filter(
      (route) => upstreamCommands.numbers.has(route.commandNo) && catalog.has(route.commandNo),
    ).length,
    missingReachableCommandNos: upstreamReachable.filter((commandNo) => !catalog.has(commandNo)).sort((a, b) => a - b),
    dormantCommandNosWithoutUpstreamComf: [...indexedCommandNos]
      .filter((commandNo) => !upstreamCommands.numbers.has(commandNo))
      .sort((a, b) => a - b),
  };
  const payload = {
    scope: "hakurei-shrine-authored-variants",
    profiles: [...PROFILES],
    tflag193Values: [...TFLAG_193_VALUES],
    rngSeeds: [...RNG_SEEDS],
    samplesPerRoute: PROFILES.length * TFLAG_193_VALUES.length * RNG_SEEDS.length,
    totals: {
      variants: reports.length,
      indexedRoutes: reports.reduce((sum, report) => sum + report.indexedRoutes, 0),
      routerCallableRoutes: reports.reduce((sum, report) => sum + report.routerCallableRoutes, 0),
      sourceTextRoutes: reports.reduce((sum, report) => sum + report.sourceTextRoutes, 0),
      withText: reports.reduce((sum, report) => sum + report.withText, 0),
      resolved: reports.reduce((sum, report) => sum + report.resolved, 0),
      gated: reports.reduce((sum, report) => sum + report.gated, 0),
      unsupported: reports.reduce((sum, report) => sum + report.unsupported, 0),
      everUnsupported: reports.reduce(
        (sum, report) => sum + report.routes.filter((route) => route.everUnsupported).length,
        0,
      ),
    },
    commandReachability,
    reports,
  };
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  const markdown = renderMarkdown(payload);
  const jsonPath = path.join(repoRoot, "modernization/docs/KOJO-HAKUREI-SHRINE-EXECUTABLE-COVERAGE.json");
  const markdownPath = path.join(repoRoot, "modernization/docs/KOJO-HAKUREI-SHRINE-EXECUTABLE-COVERAGE.md");

  if (process.argv.includes("--check")) {
    const [currentJson, currentMarkdown] = await Promise.all([
      readFile(jsonPath, "utf8"),
      readFile(markdownPath, "utf8"),
    ]);
    if (currentJson !== json || currentMarkdown !== markdown) {
      throw new Error("Hakurei Shrine executable coverage artifacts are stale");
    }
  } else {
    await Promise.all([
      writeFile(jsonPath, json, "utf8"),
      writeFile(markdownPath, markdown, "utf8"),
    ]);
  }
  console.log(
    `audit-kojo-character-coverage: ${payload.totals.withText}/${payload.totals.indexedRoutes} with text, ` +
    `${payload.totals.sourceTextRoutes} routes contain source text, ` +
    `${payload.totals.resolved} resolved, ${payload.totals.unsupported} unsupported, ` +
    `${payload.totals.everUnsupported} ever unsupported`,
  );
  console.log(
    `command reachability: ${commandReachability.registeredReachableCommandNos}/` +
    `${commandReachability.upstreamReachableCommandNos} upstream-reachable COM ids registered; ` +
    `${commandReachability.missingReachableCommandNos.length} missing, ` +
    `${commandReachability.dormantCommandNosWithoutUpstreamComf.length} dormant without COMF`,
  );
}

function renderMarkdown(payload: {
  samplesPerRoute: number;
  totals: {
    variants: number;
    indexedRoutes: number;
    routerCallableRoutes: number;
    sourceTextRoutes: number;
    withText: number;
    resolved: number;
    gated: number;
    unsupported: number;
    everUnsupported: number;
  };
  commandReachability: {
    distinctIndexedCommandNos: number;
    upstreamReachableCommandNos: number;
    registeredReachableCommandNos: number;
    indexedCommandRoutes: number;
    upstreamReachableCommandRoutes: number;
    registeredReachableCommandRoutes: number;
    missingReachableCommandNos: number[];
    dormantCommandNosWithoutUpstreamComf: number[];
  };
  reports: CharacterCoverageReport[];
}): string {
  const lines = [
    "# Hakurei Shrine Kojo Executable Coverage",
    "",
    "Generated by `pnpm.cmd run audit-hakurei-shrine-kojo`.",
    "",
    `Each indexed route is sampled ${payload.samplesPerRoute} times across relationship, command-context, and deterministic RNG profiles. ` +
      "`withText` means at least one sampled state produced visible authored text; it is not branch closure.",
    "",
    "## Totals",
    "",
    "| Metric | Value |",
    "|---|---:|",
    `| Variants | ${payload.totals.variants} |`,
    `| Indexed routes | ${payload.totals.indexedRoutes} |`,
    `| Router-callable routes | ${payload.totals.routerCallableRoutes} |`,
    `| Routes containing authored source text | ${payload.totals.sourceTextRoutes} |`,
    `| Routes with sampled text | ${payload.totals.withText} |`,
    `| Routes with a sampled resolved path | ${payload.totals.resolved} |`,
    `| Routes gated in every sampled path | ${payload.totals.gated} |`,
    `| Routes unsupported in every sampled path | ${payload.totals.unsupported} |`,
    `| Routes unsupported in at least one sampled path | ${payload.totals.everUnsupported} |`,
    "",
    "## Command reachability",
    "",
    "This compares indexed personal COM routes with real upstream `@COM` implementations and the live modern command catalog.",
    "",
    `- Distinct indexed COM ids: **${payload.commandReachability.distinctIndexedCommandNos}**`,
    `- Upstream-reachable COM ids: **${payload.commandReachability.upstreamReachableCommandNos}**`,
    `- Registered upstream-reachable COM ids: **${payload.commandReachability.registeredReachableCommandNos}**`,
    `- Registered upstream-reachable route instances: **${payload.commandReachability.registeredReachableCommandRoutes}/${payload.commandReachability.upstreamReachableCommandRoutes}**`,
    `- Missing reachable ids: ${payload.commandReachability.missingReachableCommandNos.length > 0 ? payload.commandReachability.missingReachableCommandNos.join(", ") : "none"}`,
    `- Dormant personal-route ids without an upstream COMF entry: ${payload.commandReachability.dormantCommandNosWithoutUpstreamComf.join(", ") || "none"}`,
    "",
    "## Variants",
    "",
    "| Character | Variant | Routes | Source text | Sampled text | Resolved | Gated | Unsupported | Ever unsupported |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...payload.reports.map((report) =>
      `| ${report.charaNum} | ${report.variantCode} | ${report.indexedRoutes} | ${report.sourceTextRoutes} | ${report.withText} | ${report.resolved} | ${report.gated} | ${report.unsupported} | ${report.routes.filter((route) => route.everUnsupported).length} |`,
    ),
    "",
    "## Highest-impact diagnostics by variant",
    "",
  ];
  for (const report of payload.reports) {
    lines.push(`### K${report.charaNum}/${report.variantCode}`, "");
    if (report.topUnsupported.length === 0) {
      lines.push("No unsupported diagnostic was observed in the sample matrix.", "");
      continue;
    }
    lines.push("| Routes | Diagnostic |", "|---:|---|");
    for (const entry of report.topUnsupported.slice(0, 10)) {
      lines.push(`| ${entry.routes} | \`${entry.detail.replaceAll("|", "\\|").replaceAll("`", "'")}\` |`);
    }
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
