/**
 * Slice 9 (B) — build-kojo-bundle.
 *
 * Generalizes the reimu-only `build-reimu-kojo` to ALL interactable
 * characters, reusing the Phase-6 parser + the full `kojo-index.json`
 * (which already maps every (charaNum, variant, command) → ERB slice for
 * 90+ chars). For each bundled chara × each command that chara has a kojo
 * func for, we read the ERB slice, parse it into a KojoNode tree (with the
 * chara's callName substituted), and emit a browser bundle:
 *
 *   kojo.bundle.json = { byChara: { <charaNum>: { byCommand: { <cmd>: KojoNode },
 *                                              byScom: { <cmd>: KojoNode },
 *                                              byEventArm: { <arm>: KojoNode } } } }
 *
 * The browser router (App.tsx) selects COM/SCOM from TFLAG:50 and runs
 * `resolveKojoNode` against live state — same algorithm KojoCache uses
 * on Node, but baked at build time so the browser never needs `node:fs`.
 * `byEventArm` (Phase 8 朝夜挨拶) holds the 朝/夜挨拶 personal-kojo trees
 * (arm 2=おはよう, 3=おやすみ) so the browser can fire sleep↔wake greetings
 * without re-reading ERB; the router passes the `ARG` sub-id `args` so the
 * `IF ARG == n` branches resolve.
 *
 * This is NOT a re-parse of 2297 files from scratch — the parser and the
 * index are Phase-6 deliverables; this just bakes the default-variant trees
 * for the charas the Game Client actually instantiates into a static bundle.
 *
 * Run: `pnpm build-kojo-bundle`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { portableKojoJson } from "./portable-kojo-json.js";
import { parseKojoSource, kojoSourceError } from "../runtime/kojo/source-parser.js";
import { checkedKojoPath, decodeKojoFile, stableSourceFingerprint, type KojoSourceFile } from "../runtime/kojo/source-file.js";
import { parseCharaStatsDir } from "../importer/csv/chara-stats.js";
import type {
  KojoCommandIndex,
  VariantIndex,
  FuncLocation,
  IraiSceneLocation,
} from "../runtime/kojo/types.js";
import { expandCommandDialogueHelpers } from "../runtime/kojo/command-helpers.js";
import type { KojoNode } from "../runtime/kojo/types.js";
import type { KojoSymbolArtifact } from "../runtime/kojo/symbol-table.js";
import {
  loadKojoSymbolArtifact,
  writeKojoSymbolArtifact,
} from "./build-kojo-symbols.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const KOJO_SUBDIR = ["ERB", "口上・メッセージ関連"];

const indexFile = path.resolve(here, "../out/kojo-index.json");
const kojoManifestFile = path.resolve(here, "../out/kojos.json");
const charasFile = path.resolve(here, "../../web/app/game/charas.bundle.json");
const outFile = path.resolve(here, "../out/kojo.bundle.json");
const playerMirror = path.resolve(here, "../../web/app/game/kojo.bundle.json");
const catalogOutFile = path.resolve(here, "../out/kojo.catalog.bundle.json");
const catalogMirror = path.resolve(here, "../../web/app/game/kojo.catalog.bundle.json");
function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

/** Limit raw source residency to one character. This adapter supplies I/O
 * only; Worker, KojoCache and the baked tree all use the same compiler. */
export function createBundleKojoCompiler(
  projectRoot: string, charaNum: number, calleeName: string, symbolArtifact?: KojoSymbolArtifact,
) {
  const files = new Map<string, KojoSourceFile>();
  async function read(filePath: string): Promise<KojoSourceFile> {
    const cached = files.get(filePath);
    if (cached) return cached;
    const file = path.join(projectRoot, ...KOJO_SUBDIR, ...checkedKojoPath(filePath).split(/[\\/]/));
    const source = decodeKojoFile(await fs.readFile(file));
    const entry = { ...source, fingerprint: stableSourceFingerprint(source.text), lines: source.text.split("\n") };
    files.set(filePath, entry);
    return entry;
  }
  return async (loc: FuncLocation | IraiSceneLocation, captureFunctionResults = false, expandSameFileStaticCalls = false): Promise<KojoNode> => {
    try {
      const source = await read(loc.filePath);
      const linkedSources: Record<string, KojoSourceFile> = {};
      for (const filePath of Object.keys(loc.callLinks ?? {})) linkedSources[filePath] = await read(filePath);
      return parseKojoSource(loc, charaNum, source, {
        calleeName, symbolArtifact, captureFunctionResults, expandSameFileStaticCalls,
        linkedSources: loc.callLinks ? linkedSources : undefined,
      });
    } catch {
      return kojoSourceError(loc, "unreadable source or dependency");
    }
  };
}

interface VariantBundle {
  variantId: string;
  variantCode: string;
  label: string;
  resultsSuffix: string;
  description: string;
  byCommand: Record<number, KojoNode>;
  /** Personal SCOM trees selected by upstream TFLAG:50 dispatch. */
  byScom?: Record<number, KojoNode>;
  byCatchAll?: KojoNode;
  /** Phase 8 朝夜挨拶 — EVENT-arm personal-kojo trees (arm → body). */
  byEventArm?: Record<number, KojoNode>;
  /** DAILYEVENT personal-kojo trees (event id -> body). */
  byDailyEvent?: Record<number, KojoNode>;
  bySuccess?: Record<string, KojoNode>;
  byMinigame?: Record<string, KojoNode>;
  /** DAYEVENT slice — SP_EVENT personal-kojo trees (scenario subid → body).
   *  Dispatched by `KOJO_MESSAGE_SEND("SP_EVENT", subid, target, …)` →
   *  `M_KOJO{suffix}_SPEVENT_K{n}_{subid}(ARG:3,ARG:4)` (KOJO_MESSAGE.ERB:99). */
  bySpEvent?: Record<number, KojoNode>;
  /** Authored `DAYEVENT_COND` return hook for this character/variant. */
  byDayEventCondition?: KojoNode;
  /** Authored `IRAI_BLOCKED` return hook for this character/variant. */
  byIraiBlocked?: KojoNode;
  /** First-meeting (初対面) greeting tree (`M_KOJO{suffix}_ENCOUNTER_K{n}`).
   *  Dispatched by `KOJO_MESSAGE_SEND("ENCOUNTER",0,C_ID,1,0)` → played once
   *  from `@SYOTAIMEN` when `CFLAG:面識 == 0`. One tree per variant. */
  byEncounter?: KojoNode;
  /** Private-room description tree (`@K{n}{infix}_ROOM_DESCRIPTION`).
   *  Dispatched by `@情景描写` (ANOTHER_TALK.ERB:1023) when the player is
   *  inside the chara's own room. One tree per variant. */
  byRoomDescription?: KojoNode;
  /** Personal MARK acquisition reaction (`MESSAGE_MARKCNG`). */
  byMark?: KojoNode;
  /** Author setup hook fired from the shop UPDATE menu (upstream
   *  `qol_update.ERB@UPDATE_OF_KOJO_ORIGIN` → `M_KOJO{suffix}_UPDATE_K{N}`
   *  via `TRYCALLFORM`). One tree per variant, like encounter/mark. */
  byUpdate?: KojoNode;
  /** COUNTER reaction trees keyed by the upstream `TCVAR:20` action id. */
  byCounter?: Record<number, KojoNode>;
  /** PALAM reaction trees keyed by source-verified `phase:detail`. */
  byPalam?: Record<string, KojoNode>;
  /** IRAI commission leaves: source selector -> role -> exact scene. */
  byIrai?: Record<string, Record<string, Record<string, KojoNode>>>;
  /** Diary (日記) slice — EXIST gate + TEXT pages + optional hooks.
   *  `byDiaryExist` is the EXIST body (evaluated by `hasDiaryKojo` to
   *  decide "has diary"). `byDiaryText[page]` is the page-1 TEXT body
   *  (the index collapses pages to a single sentinel key 0 since pages
   *  are runtime branches inside the TEXT body, not separate funcs).
   *  Faithful to COMF406 日記を読む dispatch. */
  byDiaryExist?: KojoNode;
  byDiaryText?: Record<number, KojoNode>;
  byDiaryBeforeCheck?: KojoNode;
  byDiaryAfterCheck?: KojoNode;
  /** Per-page HAPPEN trigger trees (pageNum → body). BEFORE_CHECK iterates
   *  1..MAX and resolves each via `resolveDiaryHappen` to decide if
   *  the page should be queued today. */
  byDiaryHappens?: Record<number, KojoNode>;
}

interface CharaBundle extends VariantBundle {
  callName: string;
  defaultVariantId: string;
  variants: Record<string, VariantBundle>;
}

interface KojoManifest {
  charas: Array<{
    chara: { charaNum: number; charaName?: string; charaJpName?: string; charaDirName?: string };
  }>;
}

function buildCsvCallNames(
  entries: Array<{ id: number; callName?: string; name?: string }>,
): Map<number, string> {
  return new Map(
    entries
      .map((entry) => [
        entry.id,
        (entry.callName?.trim() || entry.name?.trim() || "").trim(),
      ] as const)
      .filter((entry): entry is readonly [number, string] => entry[1].length > 0),
  );
}

/** Variant id = the numeric selector index string. variantCode is "" for
 *  the default variant (selector 0) → id "0"; "1".."4" pass through. The
 *  label/description live on the VariantIndex (sourced from the dispatch
 *  func's `RESULTS:1`/`RESULTS:2` at index time), so the bundle no longer
 *  re-scans ERB for them, and there is no synthetic `default:N` id. */
function variantIdOf(variant: VariantIndex): string {
  return variant.variantCode === "" ? "0" : variant.variantCode;
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const symbolArtifact = await loadKojoSymbolArtifact(projectRoot);
  await writeKojoSymbolArtifact(symbolArtifact);
  const index = JSON.parse(await fs.readFile(indexFile, "utf-8")) as KojoCommandIndex;
  const kojoManifest = JSON.parse(await fs.readFile(kojoManifestFile, "utf-8")) as KojoManifest;
  const csvCallNames = buildCsvCallNames((await parseCharaStatsDir(path.join(projectRoot, "CSV"))).entries);
  const charas = JSON.parse(await fs.readFile(charasFile, "utf-8")) as Record<
    string,
    { callName?: string; name?: string }
  >;
  const manifestNames = new Map(
    kojoManifest.charas.map((entry) => [
      entry.chara.charaNum,
      entry.chara.charaJpName ?? entry.chara.charaName ?? entry.chara.charaDirName,
    ]),
  );

  // Faithful to UPDATE_PAGE_2: the selection catalog is based on the original
  // personal-kojo registry, not only the subset of NPCs currently instantiated
  // by the modern scene seed. The runtime bundle stays capped to the
  // currently instantiated characters until the remaining room mappings land.
  const catalogCharaNums = [...index.charaNums].sort((a, b) => a - b);
  const runtimeCharaNums = Object.keys(charas)
    .map(Number)
    .filter((n) => Number.isFinite(n) && index.variants[n])
    .sort((a, b) => a - b);

  // Guest-only speakers may be present in a modded/older save even if
  // their rooms aren't part of the current seed. Their activity trees
  // must not add map actors, normal commands or selectable variants.
  const guests = catalogCharaNums.filter(id => !runtimeCharaNums.includes(id) &&
    index.variants[id]?.some(v => Object.keys(v.minigames ?? {}).length > 0 || v.irai?.["id:16"]));
  const guestSpeakers: Record<number, CharaBundle> = {};
  const byChara: Record<number, CharaBundle> = {};
  const catalogByChara: Record<number, {
    callName: string;
    defaultVariantId: string;
    variants: Record<string, {
      variantId: string;
      variantCode: string;
      label: string;
      description: string;
      commandCount: number;
      eventCount: number;
      spEventCount: number;
    }>;
  }> = {};
  let totalCmds = 0;
  let charasWithKojo = 0;

  for (const charaNum of catalogCharaNums) {
    const variants = index.variants[charaNum];
    if (!variants || variants.length === 0) continue;
    const defaultIndex = Math.max(0, variants.findIndex((v) => v.variantCode === ""));
    const callName =
      csvCallNames.get(charaNum) ??
      charas[String(charaNum)]?.callName ??
      manifestNames.get(charaNum) ??
      variants[defaultIndex]?.label ??
      "对方";
    catalogByChara[charaNum] = {
      callName,
      defaultVariantId: variantIdOf(variants[defaultIndex]!),
      variants: {},
    };
    for (const variant of variants) {
      const variantId = variantIdOf(variant);
      catalogByChara[charaNum]!.variants[variantId] = {
        variantId,
        variantCode: variant.variantCode ?? "",
        label: variant.label || "初始",
        description: variant.description || "无简介",
        commandCount: Object.keys(variant.commands).length,
        eventCount: Object.keys(variant.events ?? {}).length,
        spEventCount: Object.keys(variant.spEvents ?? {}).length,
      };
    }
  }

  for (const charaNum of [...runtimeCharaNums, ...guests]) {
    const variants = index.variants[charaNum];
    if (!variants || variants.length === 0) continue;

    // Upstream uses CFLAG:口上セレクタ == 0 for the default pack. The
    // variantId IS that numeric selector ("0" for default, "1".."4"), so the
    // bundle key, the catalog key, and `selectedKojoVariants` all agree.
    const defaultIndex = Math.max(0, variants.findIndex((v) => v.variantCode === ""));
    const callName =
      csvCallNames.get(charaNum) ??
      charas[String(charaNum)]?.callName ??
      manifestNames.get(charaNum) ??
      variants[defaultIndex]?.label ??
      "对方";
    const parseLoc = createBundleKojoCompiler(projectRoot, charaNum, callName, symbolArtifact);
    const variantBundles: Record<string, VariantBundle> = {};

    for (const variant of variants) {
      const variantId = variantIdOf(variant);

      const bySuccess: Record<string, KojoNode> = {};
      for (const [command, loc] of Object.entries(variant.successes ?? {})) {
        const node = await parseLoc(loc);
        if (node) bySuccess[command] = node;
      }
      const byMinigame: Record<string, KojoNode> = {};
      for (const [category, loc] of Object.entries(variant.minigames ?? {})) {
        const node = await parseLoc(loc);
        if (node) byMinigame[category] = node;
      }
      const byIrai: Record<string, Record<string, Record<string, KojoNode>>> = {};
      for (const [selector, byRole] of Object.entries(variant.irai ?? {})) {
        // Only the standalone consultation shares the guest route table.
        if (guests.includes(charaNum) && selector !== "id:16" && selector !== "name:倾听烦恼！") continue;
        for (const [role, byScene] of Object.entries(byRole)) {
          for (const [scene, loc] of Object.entries(byScene)) {
            const node = await parseLoc(loc);
            if (!node) continue;
            (byIrai[selector] ??= {})[role] ??= {};
            byIrai[selector]![role]![scene] = node;
          }
        }
      }

      if (guests.includes(charaNum)) {
        variantBundles[variantId] = {
          variantId, variantCode: variant.variantCode ?? "", resultsSuffix: variant.resultsSuffix,
          label: variant.label || "初始", description: variant.description || "无简介",
          byCommand: {}, byMinigame, byIrai,
        };
        continue;
      }
      const byCatchAll = variant.catchAll && !variant.catchAll.emptyCatchAll
        ? await parseLoc(variant.catchAll) : undefined;
      const byCommand: Record<number, KojoNode> = {};
      const byScom: Record<number, KojoNode> = {};
      // Every command key in this variant ("COM:300" / "SCOM:60" → cmd 300/60).
      for (const [key, loc] of Object.entries(variant.commands)) {
        const [commandKind, rawCommandNo] = key.split(":");
        const cmd = Number(rawCommandNo);
        if (!Number.isFinite(cmd)) continue;
        const target = commandKind === "SCOM" || commandKind === "CUSTOM_SCOM"
          ? byScom
          : byCommand;
        if (target[cmd]) continue;
        const expandDialogueHelper = expandCommandDialogueHelpers(charaNum, cmd);
        const node = await parseLoc(loc, false, expandDialogueHelper);
        if (node) {
          target[cmd] = node;
          totalCmds++;
        }
      }

      // Phase 8 朝夜挨拶 — bake the EVENT-arm trees (arm 2 おはよう / 3 おやすみ,
      // plus the other personal-event arms) so the browser router can fire
      // sleep↔wake greetings. The `IF ARG == n` branches resolve at runtime
      // against the `args` the router passes; here we just store the body.
      const byEventArm: Record<number, KojoNode> = {};
      for (const [key, loc] of Object.entries(variant.events ?? {})) {
        const arm = Number(key.split(":")[1]);
        if (!Number.isFinite(arm)) continue;
        const node = await parseLoc(loc);
        if (node) byEventArm[arm] = node;
      }

      // DAYEVENT slice — bake the SP_EVENT trees (scenario subid → body) so
      // the router can fire night/morning subevent kojo. The `IF ARG == n`
      // (ARG:3) branches resolve at runtime; here we just store the body.
      const bySpEvent: Record<number, KojoNode> = {};
      for (const [key, loc] of Object.entries(variant.spEvents ?? {})) {
        const subid = Number(key.split(":")[1]);
        if (!Number.isFinite(subid)) continue;
        const node = await parseLoc(loc);
        if (node) bySpEvent[subid] = node;
      }



      const byDailyEvent: Record<number, KojoNode> = {};
      for (const [key, loc] of Object.entries(variant.dailyEvents ?? {})) {
        const eventId = Number(key.split(":")[1]);
        if (!Number.isFinite(eventId)) continue;
        const node = await parseLoc(loc);
        if (node) byDailyEvent[eventId] = node;
      }

      // DAYEVENT_COND is a return-value hook, not a dialogue route. Parse it
      // with the function-result capture enabled; the runtime supplies the
      // scenario as ARG and the day/night string as ARGS.
      const byDayEventCondition = variant.dayEventCondition
        ? await parseLoc(variant.dayEventCondition, true)
        : null;

      // IRAI_BLOCKED is a return-value hook. The runtime supplies the local
      // request id as bare ARG and treats a non-zero return as blocked.
      const byIraiBlocked = variant.iraiBlocked
        ? await parseLoc(variant.iraiBlocked, true)
        : null;

      // First-meeting (初対面) — bake the ENCOUNTER tree (one per variant) so
      // the router can play the greeting the first time master meets the chara.
      const byEncounter = variant.encounter
        ? await parseLoc(variant.encounter, false, true)
        : null;
      const byRoomDescription = variant.roomDescription
        ? await parseLoc(variant.roomDescription)
        : null;
      const byMark = variant.mark
        ? await parseLoc(variant.mark)
        : null;
      const byUpdate = variant.update
        ? await parseLoc(variant.update)
        : null;
      const byCounter: Record<number, KojoNode> = {};
      for (const [key, loc] of Object.entries(variant.counters ?? {})) {
        const action = Number(key);
        if (!Number.isFinite(action) || action < 0) continue;
        const node = await parseLoc(loc);
        if (node) byCounter[action] = node;
      }
      const byPalam: Record<string, KojoNode> = {};
      for (const [key, loc] of Object.entries(variant.palams ?? {})) {
        const node = await parseLoc(loc);
        if (node) byPalam[key] = node;
      }
      // Diary (日記) slice — bake EXIST gate + TEXT pages + optional hooks.
      // Faithful to COMF406 日記を読む dispatch.
      const byDiaryExist = variant.diaryExist
        ? await parseLoc(variant.diaryExist)
        : null;
      const byDiaryText: Record<number, KojoNode> = {};
      if (variant.diaryText) {
        for (const [key, loc] of Object.entries(variant.diaryText)) {
          const page = Number(key);
          if (!Number.isFinite(page)) continue;
          const node = await parseLoc(loc);
          if (node) byDiaryText[page] = node;
        }
      }
      const byDiaryBeforeCheck = variant.diaryBeforeCheck
        ? await parseLoc(variant.diaryBeforeCheck, true, true)
        : null;
      const byDiaryAfterCheck = variant.diaryAfterCheck
        ? await parseLoc(variant.diaryAfterCheck, true, true)
        : null;
      // Per-page HAPPEN trigger trees
      const byDiaryHappens: Record<number, KojoNode> = {};
      if (variant.diaryHappens) {
        for (const [key, loc] of Object.entries(variant.diaryHappens)) {
          const page = Number(key);
          if (!Number.isFinite(page) || page <= 0) continue;
          const node = await parseLoc(loc, true);
          if (node) byDiaryHappens[page] = node;
        }
      }

      if (
        !byCatchAll && Object.keys(byCommand).length === 0 &&
        Object.keys(byScom).length === 0 &&
        Object.keys(byEventArm).length === 0 &&
        Object.keys(byDailyEvent).length === 0 &&
        Object.keys(bySuccess).length === 0 &&
        Object.keys(byMinigame).length === 0 &&
        Object.keys(bySpEvent).length === 0 &&
        !byDayEventCondition &&
        !byIraiBlocked &&
        !byEncounter &&
        !byRoomDescription &&
        !byMark &&
        Object.keys(byCounter).length === 0 &&
        Object.keys(byPalam).length === 0 &&
        Object.keys(byIrai).length === 0 &&
        !byDiaryExist &&
        Object.keys(byDiaryText).length === 0 &&
        !byDiaryBeforeCheck &&
        !byDiaryAfterCheck &&
        Object.keys(byDiaryHappens).length === 0
      ) {
        continue;
      }

      variantBundles[variantId] = {
        variantId,
        variantCode: variant.variantCode ?? "",
        label: variant.label || "初始",
        resultsSuffix: variant.resultsSuffix,
        description: variant.description || "无简介",
        byCommand,
        ...(byCatchAll && { byCatchAll }),
        ...(Object.keys(byScom).length > 0 ? { byScom } : {}),
        ...(Object.keys(byEventArm).length > 0 ? { byEventArm } : {}),
        ...(Object.keys(byDailyEvent).length > 0 ? { byDailyEvent } : {}),
        ...(Object.keys(bySuccess).length > 0 ? { bySuccess } : {}),
        ...(Object.keys(byMinigame).length > 0 ? { byMinigame } : {}),
        ...(Object.keys(bySpEvent).length > 0 ? { bySpEvent } : {}),
        ...(byDayEventCondition ? { byDayEventCondition } : {}),
        ...(byIraiBlocked ? { byIraiBlocked } : {}),
        ...(byEncounter ? { byEncounter } : {}),
        ...(byRoomDescription ? { byRoomDescription } : {}),
        ...(byMark ? { byMark } : {}),
        ...(byUpdate ? { byUpdate } : {}),
        ...(Object.keys(byCounter).length > 0 ? { byCounter } : {}),
        ...(Object.keys(byPalam).length > 0 ? { byPalam } : {}),
        ...(Object.keys(byIrai).length > 0 ? { byIrai } : {}),
        ...(byDiaryExist ? { byDiaryExist } : {}),
        ...(Object.keys(byDiaryText).length > 0 ? { byDiaryText } : {}),
        ...(byDiaryBeforeCheck ? { byDiaryBeforeCheck } : {}),
        ...(byDiaryAfterCheck ? { byDiaryAfterCheck } : {}),
        ...(Object.keys(byDiaryHappens).length > 0 ? { byDiaryHappens } : {}),
      };
    }

    const defaultVariantId = variantIdOf(variants[defaultIndex]!);
    const fallbackVariant = variantBundles[defaultVariantId] ?? Object.values(variantBundles)[0];
    if (fallbackVariant) {
      const roster = guests.includes(charaNum) ? guestSpeakers : byChara;
      roster[charaNum] = {
        callName,
        ...fallbackVariant,
        defaultVariantId: fallbackVariant.variantId,
        variants: variantBundles,
      };
      if (roster === byChara) charasWithKojo++;
    }
  }

  const generatedAt = new Date().toISOString();
  const bundle = {
    generatedAt,
    charaNums: Object.keys(byChara).map(Number),
    byChara,
    guestSpeakers,
  };
  const catalog = {
    generatedAt,
    charaNums: Object.keys(catalogByChara).map(Number),
    byChara: catalogByChara,
  };
  const payload = JSON.stringify(bundle) + "\n";
  const catalogPayload = await portableKojoJson(catalogMirror, catalog);
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, payload, "utf-8");
  await fs.writeFile(playerMirror, payload, "utf-8");
  await fs.writeFile(catalogOutFile, catalogPayload, "utf-8");
  await fs.writeFile(catalogMirror, catalogPayload, "utf-8");
  // eslint-disable-next-line no-console
  const totalVariants = Object.values(byChara).reduce(
    (sum, chara) => sum + Object.keys(chara.variants).length,
    0,
  );
  console.log(
    `build-kojo-bundle: ${charasWithKojo} runtime charas / ${totalVariants} runtime variants / ${totalCmds} command trees / ` +
    `${Object.values(byChara).filter((c) => c.byEventArm).length} with event-arm greetings -> ${path.relative(process.cwd(), playerMirror)} ` +
    `(+ catalog ${Object.keys(catalogByChara).length} charas / ${path.relative(process.cwd(), catalogMirror)})`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
