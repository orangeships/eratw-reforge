import { extractFuncs, type ExtractedFunc } from "../../importer/kojo/extractor.js";
import { parseFunc } from "../../importer/kojo/parser.js";
import { bindStaticCallArguments } from "../../importer/kojo/static-call.js";
import { specializeYuukaArt } from "../../importer/kojo/yuuka-art.js";
import { makeKojoCallNode } from "../../importer/kojo/call-frame.js";
import { prepareDiaryFunction, resolveDiaryStaticCall } from "../../importer/kojo/diary-static.js";
import { DEFAULT_CONTEXT, type SubstituteContext } from "../../importer/kojo/substitute.js";
import {
  DEFAULT_KOJO_SYMBOLS, GLOBAL_KOJO_DECLARATIONS,
  SCOPED_KOJO_DECLARATIONS, SCOPED_KOJO_SYMBOLS,
  mergeKojoSymbolTables, type KojoSymbolArtifact,
} from "./symbol-table.js";
import { matchesSource, stableSourceFingerprint, type KojoSourceFile } from "./source-file.js";
import { buildKojoCallIndex, canonicalKojoName } from "./source-linker.js";
import type { FuncLocation, IraiSceneLocation, KojoNode } from "./types.js";
import { recordKojoPerformance } from "./performance.js";

export interface KojoParseOptions {
  calleeName?: string;
  captureFunctionResults?: boolean;
  expandSameFileStaticCalls?: boolean;
  /** In-memory authoring/audit inputs, or a reviewed closure from the index.
   * Worker requests carry the file locations only; the Worker loads them. */
  linkedSources?: Readonly<Record<string, string | KojoSourceFile>>;
  strictCalls?: boolean;
  /** A build can supply freshly imported symbols before writing the artifact. */
  symbolArtifact?: KojoSymbolArtifact;
}

function containsUnsupportedKojoNode(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if ((value as { type?: string }).type === "unsupported-effect") return true;
  return Object.values(value).some(containsUnsupportedKojoNode);
}

/** An indexed but unreadable route is authored. Keep a failing node in
 * BOTH caches instead of losing its provenance via an absent tree key. */
export function kojoSourceError(loc: FuncLocation, reason: string): KojoNode {
  return { type: "unsupported-effect", line: loc.lineStart, reason,
    raw: "KOJO_SOURCE " + loc.filePath + ":" + loc.lineStart + " " + loc.funcName };
}

const MAX_CALL_DEPTH = 16;
const MAX_EXPANDED_CALLS = 512;
const MAX_EXPANDED_LINES = 40_000;

/** Shared pure compiler: no I/O, GameState, RNG or committed effects. */
export function parseKojoSource(
  loc: FuncLocation | IraiSceneLocation,
  charaNum: number,
  source: KojoSourceFile,
  options: KojoParseOptions = {},
): KojoNode {
  const startedAt = performance.now();
  try {
    if (!matchesSource(source, loc.contentFingerprint)) return kojoSourceError(loc, "stale source fingerprint");
    const lines = source.lines ?? source.text.split("\n");
    const isIraiScene = "sceneLineStart" in loc && "sceneLineEnd" in loc;
    const declaration = lines[loc.lineStart - 1]?.trim();
    const wanted = canonicalKojoName(loc.funcName);
    if (!declaration?.startsWith("@") || !wanted || canonicalKojoName(declaration) !== wanted
        || loc.lineEnd < loc.lineStart) return kojoSourceError(loc, "stale function declaration");
    if (isIraiScene && (loc.sceneLineStart <= loc.lineStart || loc.sceneLineEnd < loc.sceneLineStart
        || loc.sceneLineEnd > Math.min(lines.length, loc.lineEnd) + 1)) {
      return kojoSourceError(loc, "invalid IRAI scene range");
    }
    const slice = isIraiScene
      ? [declaration, ...lines.slice(loc.sceneLineStart - 1, loc.sceneLineEnd - 1)]
      : lines.slice(loc.lineStart - 1, loc.lineEnd);
    const strict = options.strictCalls ?? loc.strictCalls ?? (options.linkedSources !== undefined);
    const [fn] = extractFuncs(slice.join("\n"), strict ? { linked: true, lineOffset: loc.lineStart - 1 } : undefined);
    if (!fn || canonicalKojoName(fn.name) !== wanted) return kojoSourceError(loc, "missing declaration");

    // Only TARGET is constant in a per-character tree. Keep MASTER and the
    // two IRAI aliases for runtime substitution.
    const ctx: SubstituteContext = {
      ...DEFAULT_CONTEXT,
      calleeName: options.calleeName ?? "对方",
      calleeCharaNum: charaNum,
      ...(isIraiScene ? { deferredCallNameAliases: ["CHARA", "CLIENT_ID"] } : {}),
    };
    const artifact = options.symbolArtifact;
    const effectiveSymbols = mergeKojoSymbolTables(
      artifact?.namespaces ?? DEFAULT_KOJO_SYMBOLS,
      (artifact ? artifact.scopedNamespaces : SCOPED_KOJO_SYMBOLS)?.[String(charaNum)],
    );
    const globals = artifact?.declarations ?? GLOBAL_KOJO_DECLARATIONS;
    const scoped = (artifact ? artifact.scopedDeclarations : SCOPED_KOJO_DECLARATIONS)?.[String(charaNum)];
    const linked = strict || !!loc.linkedHelpers?.length;
    const inputs = new Map<string, readonly string[]>([[loc.filePath, lines]]);
    if (linked) {
      const links = options.linkedSources ?? {};
      for (const path of Object.keys(loc.callLinks ?? {})) {
        if (!Object.hasOwn(links, path)) return kojoSourceError(loc, "missing source: " + path);
      }
      for (const [path, value] of Object.entries(links)) {
        if (path === loc.filePath) continue;
        const linked = typeof value === "string" ? { text: value } : value;
        if (!matchesSource(linked, loc.callLinks?.[path])) return kojoSourceError(loc, "stale dependency: " + path);
        inputs.set(path, linked.lines ?? linked.text.split("\n"));
      }
    }
    const functions = linked || options.expandSameFileStaticCalls ? buildKojoCallIndex(inputs, linked) : undefined;
    if (linked && functions?.get(wanted)?.length !== 1) {
      return kojoSourceError(loc, "ambiguous or inactive function declaration");
    }
    let expandedCalls = 0;
    let expandedLines = 0;
    const compile = (current: ExtractedFunc, visiting: ReadonlySet<string>, inFrame: boolean): KojoNode => parseFunc(current, ctx, {
      captureFunctionResults: inFrame || options.captureFunctionResults,
      strictCalls: inFrame,
      linkedHelpers: loc.linkedHelpers,
      symbols: effectiveSymbols,
      namedLocals: [...globals.numeric, ...(scoped?.numeric ?? [])],
      namedStringLocals: [...globals.string, ...(scoped?.string ?? [])],
      resolveStaticCall: functions
        ? (functionName, args, line, callerSymbols, expression = false) => {
            const name = canonicalKojoName(functionName);
            const candidates = functions.get(name);
            const callee = candidates?.[0]?.fn;
            if (expression && (!inFrame || !callee?.body.some(code => /^#FUNCTION\b/i.test(code)))) return null;
            if (inFrame || loc.linkedHelpers?.includes(name)) {
              const reject = (reason: string): KojoNode => ({ type: "unsupported-effect", line, raw: "CALL " + functionName, reason });
              // The nightly host owns opening/closing the reader.
              if (!expression && name === "EVENTEND_TSUBUYAKI" && loc.comType === "EVENT"
                  && charaNum === 68 && wanted.endsWith("_EVENT_K68_31")) return { type: "seq", children: [] };
              if (!callee) {
                const host = !expression && resolveDiaryStaticCall(functionName, args, line, callerSymbols ?? effectiveSymbols);
                return host || reject("unresolved CALL");
              }
              if (candidates!.length !== 1) return reject("ambiguous helper");
              if (visiting.has(name)) return reject("recursive helper");
              if (visiting.size >= MAX_CALL_DEPTH || ++expandedCalls > MAX_EXPANDED_CALLS ||
                  (expandedLines += callee.body.length) > MAX_EXPANDED_LINES) return reject("helper expansion budget exceeded");
              let target = callee;
              if (charaNum === 68 && name === "YUKA_AA" && candidates![0]!.filePath.endsWith("/M_KOJO_K68_2_字符画.ERB")) {
                const art = specializeYuukaArt(callee, args, key => {
                  const hits = functions.get(canonicalKojoName(key)) ?? [];
                  if (hits.some(entry => entry.filePath !== candidates![0]!.filePath)) return null;
                  return hits.map(entry => entry.fn);
                });
                if (!art) return reject("unverified art dispatcher or target");
                target = art;
              }
              const body = compile(target, new Set([...visiting, name]), true);
              return makeKojoCallNode(callee, args, body, line, callerSymbols ?? effectiveSymbols);
            }

            if (!options.expandSameFileStaticCalls) return null;
            // Preserve the established, explicitly reviewed inline adapters
            // on routes not yet migrated to isolated call frames.
            if (charaNum === 63 && current.name.includes("COM_K63_300") && name !== "K63_WEATHER") return null;
            if (callee && candidates!.length === 1 && !visiting.has(name)) {
              const body = compile(bindStaticCallArguments(callee, args), new Set([...visiting, name]), false);
              if (!containsUnsupportedKojoNode(body)) return body;
            }
            return resolveDiaryStaticCall(functionName, args, line, effectiveSymbols);
          }
        : undefined,
    }).body;
    const tree = compile(prepareDiaryFunction(fn, source.text, effectiveSymbols), new Set([wanted]), strict);
    if (tree.type === "seq" && tree.frame) {
      // A reply must never reuse the index of an answer from another
      // revision. Include helpers even if the entry itself did not change.
      const versions = [...inputs].map(([path, lines]) => [
        path, (path === loc.filePath ? loc.contentFingerprint : loc.callLinks?.[path])
          ?? stableSourceFingerprint(lines.join("\n")),
      ]).sort(([a], [b]) => a! < b! ? -1 : a! > b! ? 1 : 0);
      tree.frame.revision = stableSourceFingerprint(JSON.stringify([charaNum, wanted, versions]));
    }
    return tree;
  } catch (error) {
    return kojoSourceError(loc, "compilation failed: " + (error instanceof Error ? error.message : String(error)));
  } finally {
    recordKojoPerformance("parse", performance.now() - startedAt);
  }
}
