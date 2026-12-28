/**
 * build-chara-move-spots — extract per-chara ODEKAKE 出現場所 whitelist from
 * upstream `CHARAMOVE_DATA_NN(7, P_ID)` and emit
 * `web/app/game/chara-move-spots.bundle.json`, consumed by
 * `runtime/world/chara-move-spots.ts::canAppearAtSpot`.
 *
 * Upstream shape (per chara, inside `@CHARAMOVE_DATA_NN(ARG, ARG:2)`):
 *
 *   CASE 7
 *       SELECTCASE ARG:2
 *           CASE 桜花道的鳥居, 神社境内, 神社走廊
 *               RETURN 1
 *           ; (no CASEELSE — absence = "never spawn here")
 *       ENDSELECT
 *
 * The names like `桜花道的鳥居` are `#DIM CONST` symbols from `ERB/DIM.ERH`
 * whose values are integer P_IDs (e.g. `神社境内 = 20`). We parse that file
 * once and resolve each CASE-arm name to its P_ID. Chara files that don't
 * define `CASE 7` (most non-numbered chara) get a missing entry — runtime
 * fallback returns `true` (= "no whitelist = global spots table decides"),
 * preserving prior behavior for those chara.
 *
 * CASE-arm shape quirks handled:
 *   - `TO` ranges: `CASE P27三妖精之家・大廳 TO P35三妖精之家・地下室` →
 *     inclusive list of every P_ID in the numeric range whose name resolves.
 *     (Skipped when neither endpoint resolves to a numeric P_ID — we don't
 *     grok symbolic ranges.)
 *   - comma-separated names: split, resolve each, dedupe.
 *   - inline `; ...` comments — stripped before the CASE arm list.
 *   - trailing `,` and whitespace — tolerated.
 *
 * Run via `pnpm build-chara-move-spots -- --project-root "<eraTW root>"`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fsp, readFileSync, readdirSync, statSync } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(
  here,
  "../../web/app/game/chara-move-spots.bundle.json",
);

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[+flagIdx + 1]) {
    return path.resolve(process.argv[flagIdx + 1]!);
  }
  if (process.env.ERA_TW_PROJECT_ROOT) {
    return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  }
  return path.resolve(here, "../../eratw-sub-modding-main");
}

// ---------------------------------------------------------------------------
// Spot name → P_ID table (parsed from ERB/DIM.ERH).
// ---------------------------------------------------------------------------

interface SpotEntry {
  /** Canonical upstream alias (mix of CN/JP — both appear in DIM.ERH and the
   *  `CHARAMOVE_DATA` CASE arms). */
  name: string;
  /** ODEKAKE / 拠点 場所 ID (`ARG`/`P_ID` in Emuera). */
  pId: number;
}

const SPOT_NAME_TO_PID = new Map<string, number>();
let ALL_SPOTS: SpotEntry[] = [];

async function loadSpotTable(projectRoot: string): Promise<SpotEntry[]> {
  const dimPaths = ["DIM.ERH", "DIM_als.ERH"].map((name) =>
    path.join(projectRoot, "ERB", name),
  );
  // Filter only the `場所` (P_ID) defines: `#DIM CONST <name> = <digits>` whose
  // value falls in the P_ID range [1, 2000] (above 2000 = STR-indexed text).
  // The numeric value of a `#DIM CONST 広場 = 210` matches a `P_ID`. Higher
  // job/talent/jobslot defines (>= 2000 e.g. `5000+`) are outside the encounter
  // spot domain — we ignore them.
  const re = /^\s*#DIM\s+CONST\s+(\S+)\s*=\s*(-?\d+)\s*$/gm;
  const table: SpotEntry[] = [];
  for (const dimPath of dimPaths) {
    const text = readFileSync(dimPath, "utf8").replace(/^﻿/, "");
    for (const m of text.matchAll(re)) {
      const name = m[1]!;
      const value = +m[2]!;
      if (value >= 1 && value < 2000) {
        table.push({ name, pId: value });
        SPOT_NAME_TO_PID.set(name, value);
      }
    }
  }
  ALL_SPOTS = table;
  return table;
}

// ---------------------------------------------------------------------------
// CHARAMOVE_DATA parser — extract CASE 7 spot list per chara.
// ---------------------------------------------------------------------------

const FILE_RE = /^Chara_data_(\d+)_.*\.ERB$/;
const FUNC_RE = /^@CHARAMOVE_DATA_(\d+)\b/;

/**
 * Find the line range of the SELECTCASE-ARG:2 nested under CASE 7 inside the
 * given function. Returns [start, endExclusive] line indices into `lines`,
 * or null if the function has no CASE 7 (most chara files).
 */
function findCase7Range(lines: string[], funcStart: number): {
  start: number;
  endExclusive: number;
} | null {
  // Top-level CASE 7 — match `		CASE 7` (Emuera one-tab indent inside
  // SELECTCASE ARG). We look only for CASE 7 directly inside this function's
  // SELECTCASE ARG, NOT inside nested SELECTCASE blocks.
  let depth = 0; // SELECTCASE depth (we walk through the outer ARG/ARG:2 first)
  let inArg2 = false;
  let case7Line = -1;
  let endSelectLine = -1;
  for (let i = funcStart + 1; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed === "SELECTCASE ARG") {
      depth++;
    } else if (trimmed === "SELECTCASE ARG:2") {
      if (depth === 1) {
        inArg2 = true;
        depth = 2;
        if (case7Line !== -1 && endSelectLine === -1) {
          // we already captured CASE 7, this ARG:2 belongs to CASE 8 — bail
          break;
        }
      } else {
        depth++;
      }
    } else if (
      trimmed === "ENDSELECT" &&
      case7Line !== -1 &&
      endSelectLine === -1
    ) {
      endSelectLine = i;
      break;
    } else if (/^CASE\s+7\s*(;.*)?$/.test(trimmed)) {
      case7Line = i;
    } else if (/^CASE\s+[89]/.test(trimmed) && case7Line !== -1) {
      // CASE 8/9 immediately after CASE 7 — no CASE 7 SELECTCASE; abort
      break;
    }
  }
  if (case7Line === -1 || endSelectLine === -1) return null;
  return { start: case7Line + 1, endExclusive: endSelectLine };
}

/** CASE 4 room move tendencies, narrowed to the ARG:2 room SELECTCASE. */
function findCase4Range(lines: string[], funcStart: number): {
  start: number;
  endExclusive: number;
} | null {
  const case4Line = lines.findIndex(
    (line, index) => index > funcStart && /^\tCASE\s+4\s*(?:;.*)?$/.test(line),
  );
  if (case4Line < 0) return null;
  const case7Line = lines.findIndex(
    (line, index) => index > case4Line && /^\tCASE\s+7\s*(?:;.*)?$/.test(line),
  );
  const sectionEnd = case7Line < 0 ? lines.length : case7Line;
  const selectLine = lines.findIndex(
    (line, index) => index > case4Line && index < sectionEnd && line.trim() === "SELECTCASE ARG:2",
  );
  if (selectLine < 0) return null;
  const endLine = lines.findIndex(
    (line, index) => index > selectLine && index < sectionEnd && /^\t\tENDSELECT\s*(?:;.*)?$/.test(line),
  );
  if (endLine < 0) return null;
  return { start: selectLine + 1, endExclusive: endLine };
}

function resolveCaseValues(raw: string): { ids: number[]; unresolved: string[] } {
  const ids = new Set<number>();
  const unresolved: string[] = [];
  for (const part of splitCommaTopLevel(raw)) {
    const range = /^(\S+)\s+TO\s+(\S+)$/i.exec(part.trim());
    if (range) {
      const low = resolveToken(range[1]!);
      const high = resolveToken(range[2]!);
      if (low === null || high === null) {
        unresolved.push(part.trim());
        continue;
      }
      for (let id = Math.min(low, high); id <= Math.max(low, high); id++) ids.add(id);
      continue;
    }
    const id = resolveToken(part);
    if (id === null) unresolved.push(part.trim());
    else ids.add(id);
  }
  return { ids: [...ids], unresolved };
}

/** Extract room ids whose CASE 4 result is negative (QOL excludes RESULT < 0). */
function parseCase4BlockedRooms(body: string[]): {
  roomIds: Set<number>;
  blocksAll: boolean;
  unresolved: string[];
  conditional: string[];
} {
  const roomIds = new Set<number>();
  const unresolved = new Set<string>();
  const conditional = new Set<string>();
  let blocksAll = false;
  let arm: { selector: string; lines: string[] } | null = null;
  const flush = () => {
    if (!arm) return;
    const code = arm.lines
      .map((line) => line.split(";")[0]!.trim())
      .filter(Boolean);
    const returns = code.flatMap((line) => {
      const match = /^RETURN\s+(-?\d+)\s*$/i.exec(line);
      return match ? [+match[1]!] : [];
    });
    const negatives = returns.filter((value) => value < 0);
    if (negatives.length > 0) {
      if (code.some((line) => /^(?:IF|ELSEIF|SIF)\b/i.test(line))) {
        // QOL_VISITOR_LOCATION_SELECTION runs only after MOVEMENT_SUB has set
        // CFLAG:現在位置 to MAXROOM. Satori's P901 exclusion is explicitly
        // conditional on still being in P905, so it cannot reject the QOL
        // destination during this selection pass.
        if (code.some((line) => /CFLAG:LOCAL:現在位置\s*==\s*P\d+/i.test(line))) {
          arm = null;
          return;
        }
        conditional.add(`${arm.selector}: ${code.filter((line) => /^(?:IF|ELSEIF|SIF)\b/i.test(line)).join(" | ")}`);
      } else if (returns.some((value) => value >= 0)) {
        conditional.add(`${arm.selector}: mixed RETURN values`);
      } else if (arm.selector === "CASEELSE") {
        blocksAll = true;
      } else {
        const parsed = resolveCaseValues(arm.selector);
        for (const id of parsed.ids) roomIds.add(id);
        for (const token of parsed.unresolved) unresolved.add(token);
      }
    }
    arm = null;
  };
  for (const raw of body) {
    let line = raw.trim();
    const comment = line.indexOf(";");
    if (comment >= 0) line = line.slice(0, comment).trim();
    if (!line) continue;
    if (/^CASEELSE\b/i.test(line)) {
      flush();
      arm = { selector: "CASEELSE", lines: [] };
    } else {
      const match = /^CASE\s+(.+)$/i.exec(line);
      if (match && !/^CASE\s+\d+\s*$/i.test(line)) {
        flush();
        arm = { selector: match[1]!.trim(), lines: [] };
      } else if (arm) {
        arm.lines.push(line);
      }
    }
  }
  flush();
  return { roomIds, blocksAll, unresolved: [...unresolved], conditional: [...conditional] };
}

function parseQolAreaDestinations(
  projectRoot: string,
): Record<string, { roomId: number; weight: number | "cleanliness" }[]> {
  const sourcePath = path.join(projectRoot, "ERB", "fromEN", "QOL", "QOL_VISITORS.ERB");
  const source = readFileSync(sourcePath, "utf8").replace(/^﻿/, "");
  const start = source.indexOf("@QOL_VISITOR_CHECK_AREA(");
  const end = source.indexOf("@QOL_VISITOR_ADD_LOCATION(", start + 1);
  if (start < 0 || end < 0) throw new Error(`QOL area table not found: ${sourcePath}`);
  const lines = source.slice(start, end).split(/\r?\n/);
  const result: Record<string, { roomId: number; weight: number | "cleanliness" }[]> = {};
  let areaId: number | null = null;
  for (const raw of lines) {
    let line = raw.trim();
    const comment = line.indexOf(";");
    if (comment >= 0) line = line.slice(0, comment).trim();
    if (!line) continue;
    const caseMatch = /^CASE\s+(.+)$/i.exec(line);
    if (caseMatch) {
      areaId = resolveToken(caseMatch[1]!.trim());
      if (areaId === null) throw new Error(`Unresolved QOL area: ${caseMatch[1]}`);
      result[String(areaId)] ??= [];
      continue;
    }
    const call = /^CALL\s+QOL_VISITOR_ADD_LOCATION\(\s*CHARA\s*,\s*([^,]+)\s*,\s*(.+)\s*\)$/i.exec(line);
    if (!call || areaId === null) continue;
    const roomId = resolveToken(call[1]!);
    if (roomId === null) throw new Error(`Unresolved QOL room: ${call[1]}`);
    const weightSource = call[2]!.trim();
    let weight: number | "cleanliness";
    if (/^\d+$/.test(weightSource)) weight = Number(weightSource);
    else if (/^\(?\s*10\s*\+\s*TALENT:CHARA:汚臭耐性\s*\*\s*-5\s*\)?\s*\/\s*2$/i.test(weightSource)) weight = "cleanliness";
    else throw new Error(`Unsupported QOL weight expression: ${weightSource}`);
    result[String(areaId)]!.push({ roomId, weight });
  }
  return result;
}

/** Resolve a single token from a CASE arm to its P_ID, or null if unresolvable.
 *  Forms accepted: `<name>`, `P<digits><name>`, `<digits>` (literal P_ID). */
function resolveToken(token: string): number | null {
  const t = token.trim();
  if (!t) return null;
  // Pure number?
  if (/^\d+$/.test(t)) return +t;
  // Strip a leading `P<digits>` prefix (e.g. `P15霊夢私室`).
  const pmatch = /^P(\d+)(.*)$/.exec(t);
  if (pmatch) {
    const pid = +pmatch[1]!;
    if (SPOT_NAME_TO_PID.has(t)) {
      // some files use `P335廃洋館・大廳` (P335 is the numeric P_ID and
      // 廃洋館・大廳 is the comment tail). We treat the suffix as a known
      // name and confirm with the numeric prefix.
      return pid;
    }
    // Numeric prefix alone might still be authoritative; check SPOT_NAME for
    // any entry where the numeric value is `pid` (uniqueness via ALL_SPOTS).
    return pid;
  }
  // Plain name lookup.
  const pid = SPOT_NAME_TO_PID.get(t);
  return pid ?? null;
}

/**
 * Parse one SELECTCASE ARG:2 body (from the line after `CASE 7` up to the
 * matching ENDSELECT). Return the deduped P_ID set of every name that the
 * arms `RETURN 1` on. CASEELSE explicitly marks "allow by default for this
 * chara" — represented here as the `wildcard: true` flag.
 *
 * Upstream semantic: when CHARAMOVE_DATA_NN(7, P_ID) returns falsy (no
 * matching CASE arm, no CASEELSE) the chara CANNOT spawn at that spot (this
 * is the entire reason the modern engine has the bug today). When it returns
 * truthy (matching CASE arm with `RETURN 1`, OR a CASEELSE default) it CAN.
 *
 * We split the two outcomes: a `Set<P_ID>` for explicit arms (allow list),
 * and a `wildcard` flag for `CASEELSE` (allow everywhere). Chara files with
 * only specific arms = `Set<P_ID>` only; chara files with CASEELSE only =
 * `wildcard` true (the runtime can short-circuit); chara with CASE 7 missing
 * entirely = no entry (runtime fallback = "no whitelist = global table").
 */
function parseCase7Arms(body: string[]): {
  spotSet?: Set<number>;
  wildcard?: boolean;
  unresolved?: string[];
} {
  const spotSet = new Set<number>();
  let hasArm = false;
  const unresolved = new Set<string>();

  // Accumulate every name in the CASE-arm chain — the upstream idiom puts
  // multiple names on the same `CASE` line with `RETURN 1` once per logical
  // arm. We just need to collect them: every arm that hasn't hit a different
  // return value belongs to the same allow list (RETURN 1 is the only CASE
  // branch used in the codebase today for CASE 7, but we still cope with
  // RETURN 0 etc.).
  for (const raw of body) {
    let line = raw.trim();
    if (!line || line.startsWith(";")) continue;
    // Strip inline `; ...` comments.
    const commentIdx = line.indexOf(";");
    if (commentIdx !== -1) line = line.slice(0, commentIdx).trim();
    if (!line) continue;

    if (line.startsWith("CASEELSE")) {
      return { wildcard: true };
    }

    // We're interested in CASE <names> lines (with or without trailing
    // RETURN).
    const caseMatch = /^CASE\s+(.+?)(?:\s*$|\s+(RETURN|RESULT|CALL|SIF|IF|RETURNIF))/i.exec(
      line,
    );
    if (!caseMatch) continue;
    const armsRaw = caseMatch[1]!;
    hasArm = true;
    // Split on commas at the top level.
    const parts = splitCommaTopLevel(armsRaw);
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      // `TO` range: `<lo> TO <hi>`.
      const toM = /^(\S+)\s+TO\s+(\S+)$/i.exec(trimmed);
      if (toM) {
        const lo = resolveToken(toM[1]!);
        const hi = resolveToken(toM[2]!);
        if (lo !== null && hi !== null && /^\d+$/.test(toM[1]!) && /^\d+$/.test(toM[2]!)) {
          for (let p = Math.min(lo, hi); p <= Math.max(lo, hi); p++) {
            spotSet.add(p);
          }
          continue;
        }
        if (lo !== null) unresolved.add(`<lo=${toM[1]} unresolved hi=${toM[2]}>`);
        if (hi !== null) unresolved.add(`<lo=${toM[1]} unresolved hi=${toM[2]}>`);
        continue;
      }
      const pid = resolveToken(trimmed);
      if (pid !== null) spotSet.add(pid);
      else unresolved.add(trimmed);
    }
  }
  if (!hasArm) return {};
  return { spotSet, unresolved: unresolved.size > 0 ? [...unresolved] : undefined };
}

/** Split `a, b, c TO d, e` into top-level parts — commas only, not the words
 *  inside `TO` ranges. Emuera CASE arms never nest anything but plain
 *  identifiers + `TO` so a comma-with-spaces split is sufficient. */
function splitCommaTopLevel(s: string): string[] {
  return s.split(",");
}

// ---------------------------------------------------------------------------
// Main pass: walk キャラデータ/Chara_data_<N>.ERB, parse, write bundle.
// ---------------------------------------------------------------------------

interface BundleShape {
  generatedAt: string;
  spotNames: { name: string; pId: number }[];
  /** Per-chara ODEKAKE whitelist. Missing key = no whitelist (= global). */
  byChara: Record<
    string,
    { pIds: number[]; wildcard: boolean } | { wildcard: true } | undefined
  >;
  /** CASE 4 rooms rejected by QOL_VISITOR_ADD_LOCATION (RESULT < 0). */
  blockedRoomsByChara: Record<string, { roomIds: number[]; all: boolean }>;
  /** Exact QOL_VISITOR_CHECK_AREA room/weight rows, keyed by area P_ID. */
  qolAreaDestinations: Record<string, { roomId: number; weight: number | "cleanliness" }[]>;
  stats: {
    charaFiles: number;
    charaWithCase7: number;
    wildcardChara: number;
    charaWithBlockedRooms: number;
    unresolvedNames: { charaNum: number; name: string }[];
    unresolvedBlockedRooms: { charaNum: number; name: string }[];
    conditionalBlockedRooms: { charaNum: number; rule: string }[];
  };
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const spots = await loadSpotTable(projectRoot);
  console.log(`[build-chara-move-spots] ${spots.length} spot names from DIM.ERH + DIM_als.ERH`);

  const charaDir = path.join(projectRoot, "ERB", "キャラデータ");
  const entries = readdirSync(charaDir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .filter((n) => FILE_RE.test(n))
    .sort();

  const byChara: BundleShape["byChara"] = {};
  const blockedRoomsByChara: BundleShape["blockedRoomsByChara"] = {};
  const unresolvedAll: { charaNum: number; name: string }[] = [];
  const unresolvedBlockedRooms: { charaNum: number; name: string }[] = [];
  const conditionalBlockedRooms: { charaNum: number; rule: string }[] = [];
  let case7Count = 0;
  let wildcardCount = 0;
  let blockedCharaCount = 0;

  for (const fname of files) {
    const charaNum = +FILE_RE.exec(fname)![1]!;
    const text = readFileSync(path.join(charaDir, fname), "utf8")
      .replace(/^﻿/, "");
    const lines = text.split(/\r?\n/);
    const funcMatch = lines
      .map((l, i) => ({ l, i }))
      .find(({ l }) => FUNC_RE.test(l));
    if (!funcMatch) continue;
    const case4Range = findCase4Range(lines, funcMatch.i);
    if (case4Range) {
      const blocked = parseCase4BlockedRooms(lines.slice(case4Range.start, case4Range.endExclusive));
      if (blocked.roomIds.size > 0 || blocked.blocksAll) {
        blockedRoomsByChara[String(charaNum)] = {
          roomIds: [...blocked.roomIds].sort((a, b) => a - b),
          all: blocked.blocksAll,
        };
        blockedCharaCount++;
      }
      for (const name of blocked.unresolved) unresolvedBlockedRooms.push({ charaNum, name });
      for (const rule of blocked.conditional) conditionalBlockedRooms.push({ charaNum, rule });
    }
    const range = findCase7Range(lines, funcMatch.i);
    if (!range) continue;
    const body = lines.slice(range.start, range.endExclusive);
    const parsed = parseCase7Arms(body);
    if (parsed.wildcard) {
      byChara[charaNum] = { wildcard: true };
      wildcardCount++;
      case7Count++;
      continue;
    }
    if (parsed.spotSet) {
      case7Count++;
      byChara[charaNum] = {
        pIds: [...parsed.spotSet].sort((a, b) => a - b),
        wildcard: false,
      };
      if (parsed.unresolved) {
        for (const n of parsed.unresolved) {
          unresolvedAll.push({ charaNum, name: n });
        }
      }
    }
  }

  if (unresolvedBlockedRooms.length || conditionalBlockedRooms.length) {
    throw new Error(
      `CASE 4 QOL exclusions need parser support: ${unresolvedBlockedRooms.length} unresolved room tokens, ${JSON.stringify(conditionalBlockedRooms.slice(0, 4))}`,
    );
  }
  const qolAreaDestinations = parseQolAreaDestinations(projectRoot);

  const bundle: BundleShape = {
    generatedAt: new Date().toISOString(),
    spotNames: [...ALL_SPOTS]
      .map((s) => ({ name: s.name, pId: s.pId }))
      .sort((a, b) => a.pId - b.pId),
    byChara,
    blockedRoomsByChara,
    qolAreaDestinations,
    stats: {
      charaFiles: files.length,
      charaWithCase7: case7Count,
      wildcardChara: wildcardCount,
      charaWithBlockedRooms: blockedCharaCount,
      unresolvedNames: unresolvedAll,
      unresolvedBlockedRooms,
      conditionalBlockedRooms,
    },
  };

  await fsp.writeFile(
    outFile,
    JSON.stringify(bundle, null, 2),
    "utf8",
  );
  console.log(
    `[build-chara-move-spots] wrote ${outFile}: ${case7Count}/${files.length} chara have CASE 7 (${wildcardCount} wildcard), ${blockedCharaCount} CASE 4 movement exclusions, ${Object.keys(qolAreaDestinations).length} QOL areas, ${unresolvedAll.length} unresolved CASE 7 names`,
  );
  for (const u of unresolvedAll.slice(0, 10)) {
    console.log(`  chara ${u.charaNum}: unresolved "${u.name}"`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
