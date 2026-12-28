import type { KojoOracleResult, KojoOracleWatchResult } from "./kojo-batch-protocol.js";

export interface ModernKojoCandidate {
  readonly seed: number;
  readonly status: string;
  readonly dispatcherReturn: number | null;
  readonly lines: readonly string[];
  readonly watches: readonly KojoOracleWatchResult[];
  readonly unsupportedPredicates?: readonly string[];
  readonly unsupportedEffects?: readonly string[];
  readonly diagnostics?: readonly string[];
}

export interface KojoMigrationCaseDiff {
  readonly caseId: string;
  readonly matched: boolean;
  readonly textMatch: "exact" | "ordered-subsequence" | "none";
  readonly matchingModernSeed?: number;
  readonly dispatcherReturnMatch: boolean;
  readonly oracleDispatcherReturn: number;
  readonly modernDispatcherReturn?: number | null;
  readonly oracleLines: readonly string[];
  readonly modernLines: readonly string[];
  readonly watchMismatches: readonly string[];
  readonly diagnostics: readonly string[];
}

export function normalizeKojoOracleLine(line: string): string {
  return line
    .replace(/\u00a0/g, " ")
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** PRINTBUTTON labels share Emuera display lines with following prose but are
 * rendered as separate controls by Browser/Tauri. Remove only leading button
 * groups before comparing the authored dialogue stream. */
export function stripKojoOracleChoiceButtons(lines: readonly string[]): string[] {
  return lines
    .map((line) => line.replace(/^(?:\[[^\]]*\])+/, "").trim())
    .filter(Boolean);
}

function normalized(lines: readonly string[]): string[] {
  return lines.map(normalizeKojoOracleLine).filter(Boolean);
}

function orderedSubsequence(needle: readonly string[], haystack: readonly string[]): boolean {
  if (needle.length === 0) return false;
  let cursor = 0;
  for (const line of haystack) {
    if (line === needle[cursor]) cursor++;
    if (cursor === needle.length) return true;
  }
  return false;
}

function candidateDiagnostics(candidate: ModernKojoCandidate): string[] {
  return [
    ...(candidate.unsupportedPredicates ?? []).map((value) => `unsupported predicate: ${value}`),
    ...(candidate.unsupportedEffects ?? []).map((value) => `unsupported effect: ${value}`),
    ...(candidate.diagnostics ?? []),
  ];
}

function refKey(value: KojoOracleWatchResult): string {
  return `${value.scope}:${value.namespace}:${value.id}`;
}

function compareWatches(
  oracle: readonly KojoOracleWatchResult[],
  modern: readonly KojoOracleWatchResult[],
): string[] {
  const modernByKey = new Map(modern.map((value) => [refKey(value), value]));
  const mismatches: string[] = [];
  for (const expected of oracle) {
    const actual = modernByKey.get(refKey(expected));
    if (!actual) {
      mismatches.push(`${refKey(expected)} missing from modern result`);
    } else if (actual.before !== expected.before || actual.after !== expected.after) {
      mismatches.push(
        `${refKey(expected)} oracle=${expected.before}->${expected.after} modern=${actual.before}->${actual.after}`,
      );
    }
  }
  return mismatches;
}

/** Match one real Emuera run against all deterministic modern RNG candidates.
 * RNG algorithms intentionally differ, so fidelity means the observed output
 * is one valid modern arm and its committed effects are identical. */
export function diffKojoMigrationCase(
  oracle: KojoOracleResult,
  candidates: readonly ModernKojoCandidate[],
): KojoMigrationCaseDiff {
  const oracleLines = normalized(oracle.lines);
  let best: {
    candidate: ModernKojoCandidate;
    mode: "exact" | "ordered-subsequence";
    watchMismatches: string[];
    dispatcherReturnMatch: boolean;
    diagnostics: string[];
  } | undefined;
  for (const candidate of candidates) {
    if (candidate.status !== "resolved") continue;
    const modernLines = normalized(candidate.lines);
    const mode = modernLines.length === oracleLines.length && modernLines.every((line, index) => line === oracleLines[index])
      ? "exact"
      : orderedSubsequence(modernLines, oracleLines)
        ? "ordered-subsequence"
        : undefined;
    if (!mode) continue;
    const watchMismatches = compareWatches(oracle.watches, candidate.watches);
    const dispatcherReturnMatch = candidate.dispatcherReturn === oracle.dispatcherReturn;
    const diagnostics = candidateDiagnostics(candidate);
    const mismatchCount = watchMismatches.length + (dispatcherReturnMatch ? 0 : 1) + diagnostics.length;
    const bestMismatchCount = best
      ? best.watchMismatches.length + (best.dispatcherReturnMatch ? 0 : 1) + best.diagnostics.length
      : Number.POSITIVE_INFINITY;
    if (!best || mismatchCount < bestMismatchCount || mismatchCount === bestMismatchCount && mode === "exact" && best.mode !== "exact") {
      best = { candidate, mode, watchMismatches, dispatcherReturnMatch, diagnostics };
    }
    if (mode === "exact" && mismatchCount === 0) break;
  }
  if (!best) {
    const representative = candidates.find((candidate) => candidate.status === "resolved") ?? candidates[0];
    return {
      caseId: oracle.id,
      matched: false,
      textMatch: "none",
      dispatcherReturnMatch: representative?.dispatcherReturn === oracle.dispatcherReturn,
      oracleDispatcherReturn: oracle.dispatcherReturn,
      modernDispatcherReturn: representative?.dispatcherReturn,
      oracleLines,
      modernLines: normalized(representative?.lines ?? []),
      watchMismatches: representative ? compareWatches(oracle.watches, representative.watches) : ["no modern candidates"],
      diagnostics: [
        "no modern RNG candidate reproduced the real Emuera text arm",
        ...(representative ? candidateDiagnostics(representative) : []),
      ],
    };
  }
  const diagnostics = [
    ...(!best.dispatcherReturnMatch
      ? [`dispatcher return: oracle=${oracle.dispatcherReturn} modern=${String(best.candidate.dispatcherReturn)}`]
      : []),
    ...best.diagnostics,
  ];
  return {
    caseId: oracle.id,
    matched: best.watchMismatches.length === 0 && diagnostics.length === 0,
    textMatch: best.mode,
    matchingModernSeed: best.candidate.seed,
    dispatcherReturnMatch: best.dispatcherReturnMatch,
    oracleDispatcherReturn: oracle.dispatcherReturn,
    modernDispatcherReturn: best.candidate.dispatcherReturn,
    oracleLines,
    modernLines: normalized(best.candidate.lines),
    watchMismatches: best.watchMismatches,
    diagnostics,
  };
}
