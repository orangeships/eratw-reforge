import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { createBrowserKojoRouter } from "../../web/app/game/kojo-router.js";
import { browserEntries } from "../oracle/kojo-browser-entries.js";
import { indexRoutes, probeRoute } from "../oracle/kojo-4980-routes.js";
import { callsInRoute, cohortFromIndex, generatedCalls, ownership, scanPersonalLibrary } from "../oracle/kojo-4980-sources.js";
import { loadKojoCommandIndex, readNodeKojoFileSync } from "../runtime/kojo/node-index.js";
import { KojoCache } from "../runtime/kojo/kojo-cache.js";

const root = fileURLToPath(new URL("../..", import.meta.url));
const upstream = resolve(root, "eratw-sub-modding-main");
const mirror = resolve(root, "web/app/game/kojo.bundle.json");
const indexPath = resolve(root, "modernization/out/kojo-index.json");
const commandsPath = resolve(root, "modernization/out/commands.json");
const cohortPath = resolve(root, "modernization/oracle/kojo-4980-risk-cohort.json");
const reportPath = resolve(root, "modernization/docs/KOJO-4980-EXECUTION-AUDIT.json");

type Counts = Record<string, number>;
function add(counts: Counts, key: string, amount = 1) { counts[key] = (counts[key] ?? 0) + amount; }
function observations() {
  return {
    noInvocation: {} as Counts, notAuthored: {} as Counts, unsupportedFirstDiagnostic: {} as Counts,
    riskyCrossFile: {} as Counts, riskyUnframedTargets: {} as Counts,
  };
}
function bucket() {
  return {
    indexed: 0, source: {} as Counts, absentTree: 0,
    browser: {} as Counts, cache: {} as Counts, attemptedPairs: 0, identicalPairs: 0,
    directCalls: 0, directTargets: {} as Counts, directEvidence: {} as Counts, crossFile: {} as Counts, crossFileRoutes: 0,
    missingFrameEvidenceRoutes: 0, routesWithFrames: 0, routesWithDiagnostics: 0,
    routesEnteringFrames: 0, frameEntries: 0, coVerifiedFrameRoutes: 0,
  };
}
type Bucket = ReturnType<typeof bucket>;
type Probe = ReturnType<typeof probeRoute>;
function resultSummary(result: Probe) {
  const output = result.output;
  return {
    outcome: result.outcome,
    lines: output && "lines" in output ? output.lines.length : 0,
    effects: output?.effects?.length ?? 0,
    ...(result.entered.length ? { entered: result.entered } : {}),
    diagnostic: output?.diagnostics?.[0]?.detail ?? result.error,
  };
}

async function hashFile(path: string) {
  const stream = createHash("sha256");
  for await (const chunk of createReadStream(path)) stream.update(chunk);
  return stream.digest("hex");
}

async function main() {
  const options = process.argv.slice(2).filter(x => x !== "--");
  const subset = options.find(arg => arg.startsWith("--speakers="))?.slice(11).split(",").map(Number);
  const previousIndex = options.find(arg => arg.startsWith("--verify-cohort="))?.slice(16);
  const check = options.includes("--check");
  if (options.some(arg => !/^--(?:check|speakers=\d+(?:,\d+)*|verify-cohort=.+)$/.test(arg)) || (subset && check)) {
    throw new Error("Use --speakers=49,68 for a read-only sample, --check for a full comparison, or --verify-cohort=<old index>");
  }
  const cohort: ReturnType<typeof cohortFromIndex> & { originalIndex: string } = JSON.parse(readFileSync(cohortPath, "utf8"));
  const roster = new Set(Object.keys(JSON.parse(readFileSync(resolve(root, "web/app/game/charas.bundle.json"), "utf8"))).map(Number));
  const library = await scanPersonalLibrary(upstream);
  if (previousIndex) {
    const originalIndex = await hashFile(previousIndex);
    const reproduced = cohortFromIndex(loadKojoCommandIndex(previousIndex), roster, library);
    if (!isDeepStrictEqual({ originalIndex, ...reproduced }, cohort)) throw new Error("Historical cohort differs");
    console.log("Verified pre-linker cross-file risk cohort", reproduced.strict.length, reproduced.expanded.length);
    return;
  }
  const versions = async () => ({ index: await hashFile(indexPath), bundle: await hashFile(mirror), commands: await hashFile(commandsPath) });
  const fingerprints = await versions();
  const index = loadKojoCommandIndex(indexPath);
  const catalog: { commandNo: number; kind: string; coreScope: string }[] = JSON.parse(readFileSync(commandsPath, "utf8")).commands;
  const commands = catalog.filter(c => c.kind === "COMF" && c.coreScope === "core" && c.commandNo > 0)
    .map(c => c.commandNo).sort((a, b) => Math.abs(300 - a) - Math.abs(300 - b) || a - b);
  const own = ownership(index);
  const catchAll = {
    indexed: 0, blank: 0, outsideRoster: [] as string[],
    sampled: {} as Record<string, { command?: number; blank: boolean; tree: boolean; browser: string; cache: string }>,
  };
  for (const [speaker, list] of Object.entries(index.variants)) for (const variant of list) {
    if (!variant.catchAll) continue;
    catchAll.indexed++;
    if (variant.catchAll.emptyCatchAll) catchAll.blank++;
    if (!roster.has(Number(speaker))) catchAll.outsideRoster.push("K" + speaker + "/" + (variant.variantCode || "0"));
  }
  const strict = new Set(cohort.strict), expanded = new Set(cohort.expanded);
  const outstanding = new Set(cohort.expanded);
  const all = bucket(), strictSample = bucket(), expandedSample = bucket();
  const reasons = { all: observations(), strictSample: observations(), expandedSample: observations() };
  const byCategory: Record<string, Bucket> = {}, riskBySpeaker: Record<string, Bucket> = {};
  const lexical: Counts = {}, inventory: Counts = {};
  for (const file of library.files.values()) for (const fn of file.functions.values()) {
    for (const call of fn.calls) add(lexical, call.op);
  }
  const riskRoutes: Record<string, unknown> = {};
  const differences: Record<string, unknown> = {};
  const emptyVariants: string[] = [];
  const missing = new Set([...roster].filter(id => {
    const vs = index.variants[id] ?? [];
    const empty = vs.filter(v => [...indexRoutes(v, undefined, false)].length === 0);
    emptyVariants.push(...empty.map(v => "K" + id + "/" + (v.variantCode || "0")));
    return vs.length > empty.length;
  }));
  let speakers = 0, guests = 0, variants = 0, guestVariants = 0, errors = 0;
  const details: string[] = [];
  for await (const { actor, speaker, roster: family } of browserEntries(mirror)) {
    if (subset && !subset.includes(speaker)) continue;
    const guest = family === "guestSpeakers";
    if (!guest && !missing.delete(speaker)) throw new Error("Unexpected regular speaker K" + speaker);
    if (guest) guests++; else speakers++;
    // The lazy cache retains parsed nodes. One instance per actor bounds the
    // working set while exercising the exact production read/parse path.
    const cache = new KojoCache(index, upstream, {
      readText: readNodeKojoFileSync, masterName: "主人公",
      nameResolver: number => number === speaker ? actor.callName : undefined,
    });
    const browser = createBrowserKojoRouter(guest ? { byChara: {}, guestSpeakers: { [speaker]: actor } } : { byChara: { [speaker]: actor } });
    for (const v of index.variants[speaker]) {
      const code = v.variantCode || "0";
      const uid = "K" + speaker + "/" + code;
      const built = actor.variants?.[code];
      if (!built && emptyVariants.includes(uid)) continue;
      if (!built) throw new Error("Missing Browser variant " + uid);
      if (guest) guestVariants++; else variants++;
      for (const route of indexRoutes(v, built, guest, commands)) {
        const key = uid + "/" + route.key;
        const loc = route.loc;
        const { calls, origin } = callsInRoute(library, loc);
        const kind = route.key.split(":")[0];
        const groups = [all, byCategory[kind] ??= bucket()];
        if (strict.has(key)) groups.push(strictSample);
        if (expanded.has(key)) {
          outstanding.delete(key);
          groups.push(expandedSample, riskBySpeaker[uid] ??= bucket());
        }
        const compare = calls.length ? generatedCalls(route.node) : undefined;
        const sites = calls.map(call => {
          add(inventory, call.op);
          if (call.op !== "CALL" || !call.name) return { ...call, scope: "other-syntax", evidence: undefined };
          const target = library.names.get(call.name);
          const scope = own(uid, loc.filePath, target);
          const evidence = compare!(call.name);
          for (const group of groups) {
            group.directCalls++;
            add(group.directTargets, scope);
            add(group.directEvidence, evidence);
            if (scope === "strict" || scope === "directory-candidate") add(group.crossFile, evidence);
          }
          return { ...call, scope, evidence, target: target ? [target.path, target.line] : undefined,
            write: target?.write, interaction: target?.interaction };
        });
        const cross = sites.filter(s => s.scope === "strict" || s.scope === "directory-candidate");
        const breakdowns = [reasons.all];
        if (strict.has(key)) breakdowns.push(reasons.strictSample);
        if (expanded.has(key)) breakdowns.push(reasons.expandedSample);
        for (const group of breakdowns) for (const site of cross) {
          if (!("write" in site && (site.write || site.interaction))) continue;
          add(group.riskyCrossFile, site.scope + "/" + site.evidence);
          if (site.evidence === "no-frame-evidence" && site.name) add(group.riskyUnframedTargets, site.name);
        }
        for (const group of groups) {
          group.indexed++;
          add(group.source, origin);
          if (!route.node) group.absentTree++;
          if (cross.length) group.crossFileRoutes++;
          if (cross.some(s => s.evidence === "no-frame-evidence")) group.missingFrameEvidenceRoutes++;
          if (cross.some(s => s.evidence === "frame")) group.routesWithFrames++;
        }
        const metadata = { key, file: loc.filePath, entry: loc.funcName, line: loc.lineStart, origin, tree: !!route.node,
          fallbackCommand: route.fallbackCommand };
        if (origin !== "active") {
          details.push(JSON.stringify(metadata));
          continue;
        }
        const b = probeRoute(browser, route, speaker, code, actor.callName ?? "对方");
        const c = probeRoute(cache, route, speaker, code, actor.callName ?? "对方");
        const compared = b.output !== null && c.output !== null;
        const same = compared && isDeepStrictEqual(b, c);
        if (b.error || c.error) errors++;
        for (const group of groups) {
          add(group.browser, b.outcome);
          add(group.cache, c.outcome);
          if (compared) group.attemptedPairs++;
          if (same) group.identicalPairs++;
          if (b.entered.length) group.routesEnteringFrames++;
          group.frameEntries += b.entered.length;
          if (b.entered.length && same) group.coVerifiedFrameRoutes++;
          if (b.output?.diagnostics?.length || c.output?.diagnostics?.length) group.routesWithDiagnostics++;
        }
        const browserView = resultSummary(b);
        const cacheView = resultSummary(c);
        if (kind === "CATCH_ALL") catchAll.sampled[uid] = {
          command: route.fallbackCommand, blank: !!loc.emptyCatchAll, tree: !!route.node, browser: b.outcome, cache: c.outcome,
        };
        for (const group of breakdowns) {
          if (b.outcome === "unsupported") add(group.unsupportedFirstDiagnostic, browserView.diagnostic ?? "missing diagnostic");
          if (b.outcome === "not-authored") add(group.notAuthored, route.key);
          if (b.outcome === "no-invocation") add(group.noInvocation, route.irai?.selector ?? route.key);
        }
        if (expanded.has(key)) {
          riskRoutes[key] = {
            original: strict.has(key) ? "strict" : "expanded",
            browser: b.outcome, cache: c.outcome, same, frames: cross.filter(s => s.evidence === "frame").length,
            entered: b.entered.length,
            unverified: cross.filter(s => s.evidence === "no-frame-evidence").length,
          };
        }
        if (!same && (compared || b.error || c.error || b.outcome !== c.outcome)) {
          differences[key] = [browserView, cacheView];
        }
        details.push(JSON.stringify({ ...metadata, sites, browser: browserView, cache: cacheView, compared, same }));
      }
    }
    if ((speakers + guests) % 25 === 0) console.log("Speakers", speakers + guests, "routes", all.indexed);
  }
  if (!subset && (missing.size || outstanding.size)) {
    throw new Error("Missing speakers or baseline routes " + [...missing, ...outstanding].slice(0, 8).join(", "));
  }
  if (!speakers && !guests) throw new Error("No indexed speakers audited");
  if (!isDeepStrictEqual(fingerprints, await versions())) throw new Error("Index or bundle changed during execution. Re-run against a consistent build.");
  const report = {
    schema: 1, fingerprints,
    scope: "One synthetic state per active indexed entry. Browser and KojoCache routing only. No gameplay, UI or Emuera equivalence implied.",
    callScope: "Direct literal CALL. No-frame-evidence includes host lowering and skipped calls. Directory ownership is audit-only.",
    source: { files: library.files.size, functions: library.declarations, lexical, indexedEntryOperations: inventory },
    speakers, guests, variants, guestVariants, emptyVariants, all, byCategory, strictSample, expandedSample,
    catchAll, reasons, riskBySpeaker, riskRoutes, differences, errors,
  };
  console.log(JSON.stringify({ speakers, guests, all, strictSample, expandedSample, errors }));
  if (!subset) {
    if (check) {
      if (!isDeepStrictEqual(JSON.parse(readFileSync(reportPath, "utf8")), report)) throw new Error("4.980 audit is stale");
    } else {
      writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
      writeFileSync(resolve(root, "modernization/out/kojo-4980-route-probes.jsonl"), details.join("\n") + "\n");
    }
  }
  if (errors || all.source["location-mismatch"] || Object.keys(differences).length) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
