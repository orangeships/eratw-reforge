/**
 * Phase 6B — build-kojo-index.
 *
 * Scans every character variant's ERB files for @-func declarations
 * and builds a lightweight `kojo-index.json` that maps
 * (charaNum, variantCode, commandNo) → ERB file + line range.
 *
 * Output (`modernization/out/`):
 *   - `kojo-index.json` — ~50-150KB, the full `KojoCommandIndex`.
 *     Mirrored to `web/app/game/` for the player build.
 *
 * Replaces `build-kojo.ts` (Phase 6 pre-compile approach, now abandoned).
 *
 * Run: `pnpm build:kojo-index [--project-root <root>] [--charas 1,2,...] [--all]`
 * (default: all indexed personal-kojo characters; use `--charas` for a narrow
 * local rebuild)
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { portableKojoJson } from "./portable-kojo-json.js";
import { checkedKojoPath, decodeKojoFile, isStudioKojoExport, sourceVersion } from "../runtime/kojo/source-file.js";
import { linkKojoVariantSources } from "../runtime/kojo/source-linker.js";
import type { FuncLocation, IraiSceneLocation } from "../runtime/kojo/types.js";
import { buildCommonMessageIndex } from "../importer/kojo/common-message-index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(here, "../out");
const KOJO_MANIFEST = path.join(OUT_DIR, "kojos.json");
const EVENT_MANIFEST = path.join(OUT_DIR, "event-messages.json");

const INDEX_OUT = path.join(OUT_DIR, "kojo-index.json");
const INDEX_MIRROR = path.resolve(here, "../../web/app/game/kojo-index.json");

// ── Manifest types ──────────────────────────────────────────────────

interface ManifestChara {
  chara: { charaNum: number; charaDirName: string };
  files: Array<{ relPath: string; fileName: string }>;
  otherErbFiles?: string[];
}

interface KojoManifest {
  projectRoot: string;
  charas: ManifestChara[];
}

interface EventFuncEntry { name: string; line: number; signature: string }
interface EventFileEntry { relPath: string; fileName: string; atFuncs: EventFuncEntry[] }
interface EventManifest { entries: EventFileEntry[] }

// ── Output types ────────────────────────────────────────────────────

interface VariantIndex {
  /** Numeric selector index: "" = default (0), "1".."4". */
  variantCode: string;
  /** `RESULTS:1` from the dispatch func body ("初始" default). */
  label: string;
  /** `RESULTS:2` from the dispatch func body ("无简介" default). */
  description: string;
  /** Name infix (`RESULTS` slot 0) the variant injects into its body
   *  func names, e.g. "" (default) or "_少女之梦". */
  resultsSuffix: string;
  files: string[];
  /** Command key → func location. Key format "COM:300" / "SCOM:60". */
  commands: Record<string, FuncLocation>;
  catchAll?: FuncLocation;
  events?: Record<string, FuncLocation>;
  successes?: Record<string, FuncLocation>;
  minigames?: Record<string, FuncLocation>;
  dailyEvents?: Record<string, FuncLocation>;
  /** SP_EVENT funcs keyed `"SP_EVENT:{subid}"` (DAYEVENT scenario subid). */
  spEvents?: Record<string, FuncLocation>;
  /** Authored `M_KOJO[_variant]_CHECK_K{n}_DAYEVENT_COND` return hook. */
  dayEventCondition?: FuncLocation;
  /** Authored `M_KOJO[_variant]_CHECK_K{n}_IRAI_BLOCKED` return hook. */
  iraiBlocked?: FuncLocation;
  /** First-meeting (初対面) greeting func. */
  encounter?: FuncLocation;
  /** Private-room description func (`@K{n}{infix}_ROOM_DESCRIPTION`). */
  roomDescription?: FuncLocation;
  mark?: FuncLocation;
  /** COUNTER reaction bodies keyed by the upstream `TCVAR:20` action id.
   *  Wrapper funcs that only call a same-name `_1` body are resolved to that
   *  body so the runtime does not need to emulate CALL just to emit dialogue. */
  counters?: Record<number, FuncLocation>;
  /** IRAI commission branches: source selector -> role -> exact scene. */
  irai?: Record<string, Record<string, Record<string, IraiSceneLocation>>>;
}

/** One variant discovered from a dispatch func `@M_KOJO_K{n}[_{i}](ARG)`
 *  (UpdateMenus.ERB UPDATE_PAGE_2). The dispatch body declares the
 *  variant's name infix (`RESULTS`), label (`RESULTS:1`) and description
 *  (`RESULTS:2`) — the single source of truth for variant identity. */
interface DispatchVariant {
  /** Numeric selector index (0 for the no-suffix default). */
  selectorIndex: number;
  /** "" for default, "1".."4" otherwise. */
  variantCode: string;
  /**
   * Name infix(es) from `RESULTS` slot 0. Normally one per dispatch (e.g.
   * "" or "_少女之梦"), but some authors write a conditional second
   * `RESULTS = _XXX` behind an `SIF` switch (e.g. 小恶魔魅影之花:
   * `RESULTS = _魅影之花` then `SIF CFLAG:…==1 → RESULTS = _BE`). Both
   * infixes can appear in real body funcs, so we keep every uncommented
   * one and route all of them to this variantCode.
   */
  infixes: string[];
  label: string;
  description: string;
}

interface EventMsgIndex {
  filePath: string;
  funcName: string;
  lineStart: number;
  lineEnd: number;
}

interface KojoCommandIndex {
  generatedAt: string;
  charaNums: number[];
  variants: Record<number, VariantIndex[]>;
  eventMessages: Record<number, EventMsgIndex>;
}

// ── Regex patterns ──────────────────────────────────────────────────

/** Matches a personal kojo body @-func: `@M_KOJO[_variant]_MESSAGE_{COM,SCOM,CUSTOM_COM,CUSTOM_SCOM}_K{n}_{cmd}_1`
 *  Group 1 = variant suffix (may be empty), Group 2 = COM type prefix,
 *  Group 3 = charaNum, Group 4 = commandNo. */
// Only commands whose 4.980 COMF consumes a personal decision. Exclude
// default-zero templates, which are identical to a missing SUCCESS hook.
const SUCCESS_COMMANDS = new Set([
  300, 301, 302, 303, 304, 305, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316,
  331, 332, 333, 334, 335, 336, 352, 356, 358, 363, 405, 406, 414, 415, 416,
]);
const KOJO_SUCCESS_RE = /^@M_KOJO(.*?)_SUCCESS_COM_K(\d+)_(\d+)(?:\s*\([^)]*\))?\s*(?:;.*)?$/i;
const KOJO_MINIGAME_RE = /^@M_KOJO(.*?)_MESSAGE_COM_K(\d+)_(SUIKA|MUSHI_BATTLE|DANMAKU)(?:\s*\([^)]*\))?\s*(?:;.*)?$/;
const KOJO_BODY_RE = /^@M_KOJO(.*?)_MESSAGE_(COM|SCOM|CUSTOM_COM|CUSTOM_SCOM)_K(\d+)_(\d+)_1$/;

/** Matches a personal kojo catch-all: `@M_KOJO[_variant]_MESSAGE_COM_K{n}_00`
 *  Group 1 = variant suffix, Group 2 = charaNum. */
const KOJO_CATCHALL_RE = /^@M_KOJO(.*?)_MESSAGE_COM_K(\d+)_00$/;

/** Matches a personal kojo EVENT-arm @-func: `@M_KOJO[_variant]_EVENT_K{n}_{arm}`
 *  (dispatched upstream by `KOJO_MESSAGE_SEND("EVENT",arm,...)` via
 *  `TRYCALLFORM M_KOJO{suffix}_EVENT_K{N}_{arm}`). arm 1=encounter,
 *  2=おはよう(morning), 3=おやすみ(night). Group 1 = variant suffix,
 *  Group 2 = charaNum, Group 3 = arm. Unlike COM-body declarations (which
 *  carry no signature), EVENT-arm declarations carry `(ARG,ARG:1)` on the
 *  @-line, so the regex tolerates an optional trailing argument list.
 *  Phase 8 朝夜挨拶. */
const KOJO_EVENT_RE = /^@M_KOJO(.*?)_EVENT_K(\d+)_(\d+)(?:\s*\([^)]*\))?$/;

/** Matches `KOJO_MESSAGE_SEND("DAILY", id, target)` personal bodies. */
const KOJO_DAILY_EVENT_RE =
  /^@M_KOJO(.*?)_DAILY_EVENT_K(\d+)_(\d+)(?:\s*\([^)]*\))?$/;

/** Matches a personal kojo SP_EVENT @-func: `@M_KOJO[_variant]_SPEVENT_K{n}_{subid}`
 *  (dispatched upstream by `KOJO_MESSAGE_SEND("SP_EVENT",subid,target,...)`
 *  via `TRYCALLFORM M_KOJO{suffix}_SPEVENT_K{N}_{subid}(ARG:3,ARG:4)`,
 *  KOJO_MESSAGE.ERB:99). Unlike EVENT (keyed by arm 1-7), SP_EVENT is keyed
 *  by `ARG:1` = the scenario subid (DAYEVENT scenario enum 1..13: day lewd
 *  1-3, day normal 4-8, night lewd 9-10, night normal 11-13). arm 4=昼淫 /
 *  5=昼普 / 6=夜淫 / 7=夜普 is the *category*, but the dispatch func name
 *  carries only the subid. Group 1 = variant suffix, Group 2 = charaNum,
 *  Group 3 = subid. Tolerates the `(ARG,ARG:1)` signature. DAYEVENT slice. */
const KOJO_SPEVENT_RE = /^@M_KOJO(.*?)_SPEVENT_K(\d+)_(\d+)(?:\s*\([^)]*\))?$/;

/** Matches the per-character DAYEVENT condition hook. The `_CHECK` marker is
 * part of the hook family, not the variant suffix: `M_KOJO_CHECK` belongs to
 * the default variant while `M_KOJO_EGG_CHECK` belongs to the `_EGG` variant.
 * `DAYEVENT_COND` returns the upstream -1/0/1/2 eligibility value. */
const KOJO_DAYEVENT_COND_RE =
  /^@M_KOJO(.*?)_CHECK_K(\d+)_DAYEVENT_COND(?:\s*\([^)]*\))?(?:\s*;.*)?$/;

/** Matches the per-character IRAI generation gate. `ARG` is the local
 * request id (not the composite client*1000+request id). */
const KOJO_IRAI_BLOCKED_RE =
  /^@M_KOJO(.*?)_CHECK_K(\d+)_IRAI_BLOCKED(?:\s*\([^)]*\))?(?:\s*;.*)?$/;

/** Matches a personal kojo ENCOUNTER (初対面) @-func:
 *  `@M_KOJO[_variant]_ENCOUNTER_K{n}` (dispatched upstream by
 *  `KOJO_MESSAGE_SEND("ENCOUNTER",0,C_ID,1,0)` via
 *  `TRYCALLFORM M_KOJO%RESULTS%_ENCOUNTER_K{NO:TARGET}`, KOJO_MESSAGE.ERB:63).
 *  This is the first-meeting greeting played once from `@SYOTAIMEN` when
 *  `CFLAG:面識 == 0`. Unlike EVENT/SP_EVENT there is no arm/subid — one func
 *  per (chara, variant). Group 1 = variant suffix, Group 2 = charaNum. */
const KOJO_ENCOUNTER_RE = /^@M_KOJO(.*?)_ENCOUNTER_K(\d+)(?:\s*\([^)]*\))?$/;

/** Matches a personal kojo private-room description @-func:
 *  `@K{n}{infix}_ROOM_DESCRIPTION` (no M_KOJO prefix; dispatched upstream by
 *  `@情景描写` → `TRYCCALLFORM K{NO:KROOM_DESC}%RESULTS%_ROOM_DESCRIPTION`,
 *  ANOTHER_TALK.ERB:1023). The body builds the room's ambient description in
 *  `LOCALS` — the prose shown when the player is inside the chara's own room.
 *  Group 1 = charaNum, Group 2 = variant infix (leading underscore or empty). */
const KOJO_ROOM_DESC_RE = /^@K(\d+)(.*?)_ROOM_DESCRIPTION(?:\s*\([^)]*\))?$/;

/** Matches a personal kojo UPDATE @-func.
 *
 *  `@M_KOJO[_variant]_UPDATE_K{n}` (dispatched upstream by
 *  `qol_update.ERB@UPDATE_OF_KOJO_ORIGIN` via TRYCALLFORM on
 *  `M_KOJO{suffix}_UPDATE_K{LOCAL}` from the shop UPDATE menu). The body
 *  is author-authored setup Q&A for new saves; usually guarded by a
 *  per-character `CFLAG:VERSION` check so it fires once per save. */
const KOJO_UPDATE_RE = /^@M_KOJO(.*?)_UPDATE_K(\d+)(?:\s*\([^)]*\))?$/;

/** Matches personal MARK acquisition kojo:
 *  `@M_KOJO{infix}_MESSAGE_MARKCNG_K{n}`. The similarly named
 *  `...MARKCNG_MESSAGECHECK_K{n}` dispatcher gate is intentionally excluded. */
const KOJO_MARK_RE =
  /^@M_KOJO(.*?)_MESSAGE_MARKCNG_K(\d+)(?:\s*\([^)]*\))?$/;

/** Matches a personal COUNTER reaction body. The upstream dispatcher keys
 *  this family by `TCVAR:20`:
 *  `M_KOJO{infix}_MESSAGE_COUNTER_K{n}_{action}`. Most authored wrapper
 *  funcs immediately CALL an `_1` suffix body; Pass B records both and picks
 *  that body only when the wrapper explicitly delegates to it. */
const KOJO_COUNTER_RE =
  /^@M_KOJO(.*?)_MESSAGE_COUNTER_K(\d+)_(\d+)(_1)?(?:\s*\([^)]*\))?$/;

/** PALAM has two source-verified key shapes. A/A2 use the exact textual
 *  ejaculation detail (notably `00` and `0` are distinct upstream keys);
 *  B/B2/C/D/E/F have no detail suffix. Both may have an `_1` delegate body. */
const KOJO_PALAM_DETAIL_RE =
  /^@M_KOJO(.*?)_MESSAGE_PALAMCNG_(A2|A)_K(\d+)_(\d+)(_1)?(?:\s*\([^)]*\))?$/;
const KOJO_PALAM_SIMPLE_RE =
  /^@M_KOJO(.*?)_MESSAGE_PALAMCNG_(B2|B|C|D|E|F)_K(\d+)(_1)?(?:\s*\([^)]*\))?$/;

/** IRAI helper functions are selected by the generic dispatcher before their
 * role/scene string branches. The selector is a numeric local id or an
 * authored commission name; generic `..._IRAI_K{n}` wrappers deliberately do
 * not match because their dynamic CALL chain cannot be safely flattened. */
const KOJO_IRAI_RE =
  /^@M_KOJO(.*?)_IRAI_(.+)_K(\d+)(?:\s*\([^)]*\))?$/;

/** Matches a personal kojo DIARY (日記) EXIST gate @-func.
 *
 *  Upstream naming convention: `@DIARY{infix}_K{N}_EXIST` — DIARY lives in
 *  its OWN namespace (NOT under M_KOJO). Dispatched by KOJO_MESSAGE.ERB:824
 *  `TRYCALLFORM DIARY%RESULTS%_K{N}_EXIST` where RESULTS is the variant
 *  infix. Returns RESULT nonzero iff the chara has a diary for the
 *  current context. The infix can be empty (default) or any of the
 *  per-variant identifiers (e.g. `_1`, `_Deter`, `_EGG`, `_NK`,
 *  `_ORTHODOX`, `_机翻更新版`). Group 1 = infix, Group 2 = charaNum.
 *  Faithful to COMF406 日記を読む dispatch.
 *
 *  Two shapes observed upstream:
 *    `@DIARY_K6_EXIST` (infix empty)
 *    `@DIARY_1_K73_EXIST` (infix `_1`)
 *  Both share the suffix `_K{N}_EXIST`. We capture infix as anything
 *  before the literal `_K{N}_EXIST` anchor. */
const KOJO_DIARY_EXIST_RE = /^@DIARY(.*?)_K(\d+)_EXIST$/;

/** Matches a personal kojo DIARY TEXT @-func with a 3-arg signature:
 *  `@DIARY{infix}_K{n}_TEXT_K{n}(PAGENUM, MODE, PAGECOUNT)` (dispatched
 *  upstream by KOJO_MESSAGE.ERB:835 `CALLFORM DIARY%RESULTS%_TEXT_K{N}(
 *  ARG:3, ARGS:2, ARG:4)`). Pages are addressed via `RESULT = pageNo`
 *  set inside the body — there is one TEXT func per (chara, variant),
 *  with branches by page.
 *
 *  Upstream signature variation: `(PAGENUM, MODE, PAGECOUNT)` (with
 *  parens) OR `, PAGENUM, MODE, PAGECOUNT` (no parens, just trailing
 *  args). Both are accepted. Group 1 = infix, Group 2 = charaNum. */
const KOJO_DIARY_TEXT_RE = /^@DIARY(.*?)_TEXT_K(\d+)(?:\s*[,(].*)?$/;

/** Matches a personal kojo DIARY BEFORE_CHECK / AFTER_CHECK hook @-func:
 *  `@DIARY{infix}_{BEFORE|AFTER}_CHECK_K{n}` — infix first, hook name
 *  next, K{n} LAST (different ordering from EXIST/TEXT/HAPPEN where
 *  K{n} is near the front). Group 1 = infix, Group 2 = charaNum. */
const KOJO_DIARY_HOOK_RE = /^@DIARY(.*?)_(BEFORE_CHECK|AFTER_CHECK)_K(\d+)$/;

/** Matches a personal kojo DIARY `_HAPPEN` body @-func:
 *  `@DIARY{infix}_K{n}_{page}_HAPPEN` (no signature). Triggered by
 *  BEFORE_CHECK to decide if page N should fire today (RESULT:1=2 auto,
 *  =3 player-only; RESULT:2=1 repeat; faithful to 灵梦 M_KOJO_K1_2_
 *  日記（簡易版）.ERB:86-95). Group 1 = infix, Group 2 = charaNum,
 *  Group 3 = page number. */
const KOJO_DIARY_HAPPEN_RE = /^@DIARY(.*?)_K(\d+)_(\d+)_HAPPEN$/;

/** Matches any personal kojo @-func (for line-range scanning).
 *  Two namespaces: `@M_KOJO` (COM/SP_EVENT/EVENT/ENCOUNTER body funcs)
 *  and `@DIARY` (DIARY EXIST/TEXT/HAPPEN/CHECK family — separate
 *  namespace, dispatched upstream by `DIARY%RESULTS%_K{N}_EXIST`
 *  form names, NOT by `M_KOJO%RESULTS%`). The DIARY family doesn't
 *  share the M_KOJO infix ↔ variantCode map uniformly (some authors
 *  put DIARY funcs under the default infix even when their M_KOJO
 *  bodies live under a variant), so we treat the DIARY prefix as
 *  part of the same scan and resolve infix via the same infixToCode
 *  table downstream. */
const KOJO_ANY_RE = /^@(?:M_KOJO|DIARY|K\d+.*_ROOM_DESCRIPTION)/;

/** Matches the variant DISPATCH func `@M_KOJO_K{n}[_{i}](ARG…)` — the
 *  function UpdateMenus.ERB UPDATE_PAGE_2 `TRYCALLFORM`s to enumerate a
 *  character's selectable kojo variants. Group 1 = charaNum, Group 2 =
 *  selector index 1-4 (absent → default 0). The `(` is required so this
 *  never matches a body/topic func (`@M_KOJO_K{n}_{i}_something` does not
 *  exist as a func; bodies are `@M_KOJO{infix}_MESSAGE_…`). The selector
 *  index is restricted to a single digit 1-4 (FOR P2_LOOP:1,0,5) so an
 *  overloaded numeric file/topic suffix (e.g. K38_514) is never mistaken
 *  for a variant. */
const KOJO_DISPATCH_RE = /^@M_KOJO_K(\d+)(?:_([1-4]))?\s*\(/;
// The Studio emits a stand-alone dispatcher and a direct command body.
// Keep the extension out of the upstream 0..4 selector and wrapper rules.
const STUDIO_DISPATCH_RE = /^@M_KOJO_K(\d+)_([1-9]\d{0,2})\s*\(/;
const STUDIO_DIRECT_BODY_RE = /^@M_KOJO(_[A-Za-z][A-Za-z0-9_]*)_MESSAGE_(COM)_K(\d+)_(\d+)$/;

const KOJO_SUBDIR = ["ERB", "口上・メッセージ関連"];

// ── Helpers ─────────────────────────────────────────────────────────

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]!);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

async function readJson<T>(p: string): Promise<T> {
  return JSON.parse(await fs.readFile(p, "utf-8")) as T;
}

async function rosterFilter(): Promise<Set<number> | null> {
  if (process.argv.includes("--all")) return null;
  const idx = process.argv.indexOf("--charas");
  if (idx >= 0 && process.argv[idx + 1]) {
    return new Set(process.argv[idx + 1]!.split(",").map((s) => Number(s.trim())).filter(Number.isFinite));
  }
  return null;
}

// ── Scanning ────────────────────────────────────────────────────────

/** Clean an era RESULTS string for display: strip `@"…"`/`"…"` quoting,
 *  turn `<br>` into newlines, drop `\@` escapes and trailing whitespace. */
function cleanEraString(value: string): string {
  let out = value.trim();
  if (out.startsWith('@"') && out.endsWith('"')) out = out.slice(2, -1);
  else if (out.startsWith('"') && out.endsWith('"')) out = out.slice(1, -1);
  return out
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\@/g, "")
    .replace(/\s+$/gm, "")
    .trim();
}

/** Parse a `RESULTS[:slot] = value` assignment. `RESULTS =` (no slot) is
 *  slot 0 (the name infix); `RESULTS:1`/`RESULTS:2` are label/description.
 *  Returns null for non-assignments. */
function parseResults(line: string): { slot: number; value: string } | null {
  const m = /^RESULTS(?::(\d+))?\s*'?\s*=\s*(.*)$/i.exec(line.trim());
  if (!m) return null;
  return { slot: m[1] ? Number(m[1]) : 0, value: m[2] ?? "" };
}

/**
 * Read a dispatch func `@M_KOJO_K{n}[_{i}](ARG…)` at `declIdx` and pull its
 * variant identity from the body (UPDATE_PAGE_2's `TRYCALLFORM` target).
 * The body sets `RESULTS` (name infix), `RESULTS:1` (label), `RESULTS:2`
 * (description) before the next `@`-decl. Returns null if the decl doesn't
 * match this character.
 */
function extractDispatchVariant(
  lines: string[],
  declIdx: number,
  charaNum: number,
  studio = false,
): DispatchVariant | null {
  const m = (studio ? STUDIO_DISPATCH_RE : KOJO_DISPATCH_RE).exec(lines[declIdx]!.trim());
  if (!m || Number(m[1]) !== charaNum) return null;
  const selectorIndex = m[2] ? Number(m[2]) : 0;
  const infixes: string[] = [];
  let label = "";
  let description = "";
  for (let i = declIdx + 1; i < lines.length; i++) {
    const t = lines[i]!.trim();
    if (t.startsWith("@")) break; // next func body — stop
    if (t.startsWith(";")) continue; // skip comment lines outright
    const r = parseResults(t);
    if (!r) continue;
    // `RESULTS = _少女之梦` (or `""` → empty). Strip quoting so a literal
    // `RESULTS = ""` collapses to the same "" the body funcs carry.
    if (r.slot === 0) {
      const infix = cleanEraString(r.value);
      if (!infixes.includes(infix)) infixes.push(infix);
    } else if (r.slot === 1) label = r.value;
    else if (r.slot === 2) description = r.value;
  }
  // A dispatch may legally carry several `RESULTS =` (conditional variants).
  // Keep at least the empty-string default so a body with no infix routes here.
  if (infixes.length === 0) infixes.push("");
  return {
    selectorIndex,
    variantCode: selectorIndex === 0 ? "" : String(selectorIndex),
    infixes,
    label: cleanEraString(label) || (selectorIndex === 0 ? "初始" : "未命名口上"),
    description: cleanEraString(description) || "无简介",
  };
}

// ── Build ────────────────────────────────────────────────────────────

async function buildEventMessages(): Promise<Record<number, EventMsgIndex>> {
  const manifest = await readJson<EventManifest>(EVENT_MANIFEST);
  return buildCommonMessageIndex(manifest.entries);
}

/** A variant's accumulated routable funcs while scanning a character. */
interface VariantAcc {
  commands: Record<string, FuncLocation>;
  catchAll?: FuncLocation;
  events: Record<string, FuncLocation>;
  successes: Record<string, FuncLocation>;
  minigames: Record<string, FuncLocation>;
  dailyEvents: Record<string, FuncLocation>;
  spEvents: Record<string, FuncLocation>;
  dayEventCondition?: FuncLocation;
  iraiBlocked?: FuncLocation;
  /** First-meeting (初対面) greeting func — one per variant, no arm. */
  encounter?: FuncLocation;
  /** Private-room description func — `@K{n}{infix}_ROOM_DESCRIPTION`,
   *  one per variant, no arm. Dispatched by `@情景描写`. */
  roomDescription?: FuncLocation;
  update?: FuncLocation;
  /** Personal mark-acquisition reaction. */
  mark?: FuncLocation;
  /** Candidate outer COUNTER wrapper and optional delegated `_1` body, keyed
   *  by upstream `TCVAR:20`. Kept private to index construction. */
  counterCandidates: Record<number, {
    wrapper?: { loc: FuncLocation; delegatesToBody: boolean };
    body?: FuncLocation;
  }>;
  /** Selected routable COUNTER body, keyed by `TCVAR:20`. */
  counters: Record<number, FuncLocation>;
  /** Candidate PALAM outer function and direct `_1` body. Keys preserve the
   *  upstream phase/detail spelling (`A:00` and `A:0` differ). */
  palamCandidates: Record<string, {
    wrapper?: { loc: FuncLocation; delegatesToBody: boolean };
    body?: FuncLocation;
  }>;
  /** Selected PALAM body by source-verified phase/detail key. */
  palams: Record<string, FuncLocation>;
  /** IRAI source selector -> role -> exact scene body. */
  irai: Record<string, Record<string, Record<string, IraiSceneLocation>>>;
  /** Diary (日記) slice — EXIST gate + TEXT pages + optional hooks.
   *  Faithful to COMF406 日記を読む dispatch. */
  diaryExist?: FuncLocation;
  diaryText: Record<number, FuncLocation>;
  diaryBeforeCheck?: FuncLocation;
  diaryAfterCheck?: FuncLocation;
  /** Per-page HAPPEN triggers — keyed by page number (1-based).
   *  BEFORE_CHECK iterates pages and TRYCALLs each `_HAPPEN` to decide
   *  if the page should be queued. Faithful to upstream 灵梦's
   *  `MAX_DIARY_PAGE=100` + per-page HAPPEN pattern. */
  diaryHappens: Record<number, FuncLocation>;
  files: Set<string>;
}

function hasDirectDelegatedBodyCall(
  lines: readonly string[],
  lineStart: number,
  lineEnd: number,
  bodyName: string,
): boolean {
  const escaped = bodyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const callRe = new RegExp(
    `^\\s*(?:TRY)?CALL(?:FORM)?\\s+${escaped}(?:\\s*\\(|\\s*$)`,
    "i",
  );
  return lines.slice(lineStart, lineEnd).some((line) => callRe.test(line));
}

/** lineEnd = the line before the next @-func decl in the same file. */
function lineEndFor(boundaries: number[], declLine: number): number {
  for (const b of boundaries) if (b > declLine) return b - 1;
  return 999_999;
}

interface IraiSceneBranch {
  role: string;
  scene: string;
  sceneLineStart: number;
  sceneLineEnd: number;
}

interface IraiSelectFrame {
  expression: string;
  currentCase?: string;
  currentScene?: {
    scene: string;
    role: string;
    sceneLineStart: number;
  };
}

/**
 * Capture only the exact body selected by `SELECTCASE SCENE`, while retaining
 * the nearest `SELECTCASE ROLE` case. Parsing the outer string selectors as a
 * normal KOJO node would incorrectly turn them into random branches.
 */
function findIraiSceneBranches(
  lines: readonly string[],
  lineStart: number,
  lineEnd: number,
): IraiSceneBranch[] {
  const branches: IraiSceneBranch[] = [];
  const stack: IraiSelectFrame[] = [];
  const end = Math.min(lineEnd, lines.length);
  const selectRe = /^SELECTCASE\s+(.+?)\s*(?:;.*)?$/i;
  const caseRe = /^CASE\s+"([^"]*)"\s*(?:;.*)?$/i;

  const closeScene = (frame: IraiSelectFrame, endLine: number): void => {
    const current = frame.currentScene;
    if (!current) return;
    branches.push({ ...current, sceneLineEnd: endLine });
    frame.currentScene = undefined;
  };

  for (let index = lineStart; index < end; index += 1) {
    const text = lines[index]!.trim();
    const select = selectRe.exec(text);
    if (select) {
      stack.push({ expression: select[1]!.trim().toUpperCase() });
      continue;
    }

    if (/^ENDSELECT\b/i.test(text)) {
      const frame = stack.pop();
      if (frame?.expression === "SCENE") closeScene(frame, index + 1);
      continue;
    }

    const caseMatch = caseRe.exec(text);
    if (!caseMatch) continue;
    const frame = stack[stack.length - 1];
    if (!frame) continue;
    const value = caseMatch[1]!;
    if (frame.expression === "ROLE") {
      frame.currentCase = value;
      continue;
    }
    if (frame.expression !== "SCENE") continue;

    closeScene(frame, index + 1);
    const role = [...stack]
      .reverse()
      .find((candidate) => candidate.expression === "ROLE")
      ?.currentCase ?? "*";
    frame.currentScene = {
      scene: value,
      role,
      sceneLineStart: index + 2,
    };
  }

  return branches;
}

/**
 * Build the per-character variant index. Variant identity is AUTHORITATIVE
 * from dispatch funcs `@M_KOJO_K{n}[_{i}](ARG)` (UPDATE_PAGE_2), NOT from
 * file names: the file-name numeric suffix is overloaded (topic/subid, e.g.
 * `M_KOJO_K38_514`) and sometimes disagrees with the real selector index
 * (e.g. 依姫: `依姫/M_KOJO_K98_*` files implement the `@M_KOJO_K98_1`
 * variant). We discover variants from the dispatch func bodies (Pass A) and
 * then route every command/event func to its variant by name infix `RESULTS`
 * (Pass B), the same key upstream injects into `@M_KOJO{infix}_MESSAGE_…`.
 */
export async function buildCharaIndex(
  projectRoot: string,
  entry: ManifestChara,
  studioSources?: Record<string, string>,
): Promise<VariantIndex[]> {
  const charaNum = entry.chara.charaNum;
  const studioFiles = new Set<string>();

  // Read every M_KOJO ERB file for this character ONCE.
  const files: Array<{ relPath: string; lines: string[]; boundaries: number[]; contentFingerprint: string }> = [];
  for (const f of entry.files) {
    if (!/\.erb$/i.test(f.fileName)) continue;
    const fullPath = path.join(projectRoot, ...KOJO_SUBDIR, ...checkedKojoPath(f.relPath).split("/"));
    // Missing input is a failed rebuild. Do not publish an incomplete
    // variant as if the author had never supplied its functions.
    const source = decodeKojoFile(await fs.readFile(fullPath));
    const lines = source.text.split("\n");
    if (isStudioKojoExport(lines)) studioFiles.add(f.relPath);
    const boundaries: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.trim().charCodeAt(0) === 0x40 /* '@' */) boundaries.push(i + 1);
    }
    files.push({ relPath: f.relPath, lines, boundaries, contentFingerprint: sourceVersion(source) });
  }

  // ── Pass A: discover variants from dispatch funcs ──────────────────
  const variantsByCode = new Map<string, DispatchVariant>();
  const dispatcherFiles = new Map<string, string>();
  for (const { relPath, lines } of files) {
    const studio = studioFiles.has(relPath);
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i]!.trim();
      if (t.charCodeAt(0) !== 0x40) continue;
      const dv = extractDispatchVariant(lines, i, charaNum, studio);
      if (!dv) continue;
      const prior = dispatcherFiles.get(dv.variantCode);
      if (prior && (studio || studioFiles.has(prior))) {
        throw new Error(`K${charaNum}/${dv.variantCode} 口上版本冲突：${prior} 与 ${relPath}`);
      }
      if (!prior) {
        variantsByCode.set(dv.variantCode, dv);
        dispatcherFiles.set(dv.variantCode, relPath);
      }
    }
  }
  // Defensive: a character with body funcs but no dispatch func → default.
  if (variantsByCode.size === 0) {
    variantsByCode.set("", {
      selectorIndex: 0,
      variantCode: "",
      infixes: [""],
      label: "初始",
      description: "无简介",
    });
  }
  // Name infix → selector variantCode (for routing body funcs). A dispatch may
  // carry several infixes (conditional `RESULTS = _XXX`), each of which routes
  // real body funcs back to this variant, so map every one.
  const infixToCode = new Map<string, string>();
  for (const dv of variantsByCode.values()) {
    for (const infix of dv.infixes) {
      const existing = infixToCode.get(infix);
      if (existing !== undefined && existing !== dv.variantCode &&
          (studioFiles.has(dispatcherFiles.get(existing)!) || studioFiles.has(dispatcherFiles.get(dv.variantCode)!))) {
        throw new Error(`K${charaNum} 口上签名 ${infix} 冲突：${dispatcherFiles.get(existing)} 与 ${dispatcherFiles.get(dv.variantCode)}`);
      }
      if (!infixToCode.has(infix)) infixToCode.set(infix, dv.variantCode);
    }
  }

  // ── Pass B: route every command/event func to its variant by infix ─
  const accs = new Map<string, VariantAcc>();
  for (const code of variantsByCode.keys()) {
    accs.set(code, {
      commands: {},
      events: {},
      dailyEvents: {},
      successes: {},
      minigames: {},
      spEvents: {},
      counterCandidates: {},
      counters: {},
      palamCandidates: {},
      palams: {},
      irai: {},
      diaryText: {},
      diaryHappens: {},
      files: new Set(),
    });
  }

  for (const { relPath, lines, boundaries } of files) {
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i]!.trim();
      if (!KOJO_ANY_RE.test(t)) continue;
      const name = t.slice(1); // keep the `(ARG…)` signature like scanKojoFuncs
      const decoratedName = `@${name}`;
      const line = i + 1;
      const lineEnd = lineEndFor(boundaries, line);

      // Body func: @M_KOJO{infix}_MESSAGE_{COM,SCOM,…}_K{n}_{cmd}_1
      const bm = KOJO_BODY_RE.exec(decoratedName) ?? (studioFiles.has(relPath) ? STUDIO_DIRECT_BODY_RE.exec(decoratedName) : null);
      if (bm && Number(bm[3]) === charaNum) {
        const code = infixToCode.get(bm[1] ?? "");
        if (code === undefined) continue; // orphan infix — unreachable variant
        const acc = accs.get(code)!;
        const key = `${bm[2]}:${Number(bm[4])}`;
        if (!acc.commands[key]) {
          acc.commands[key] = { filePath: relPath, funcName: decoratedName, lineStart: line, lineEnd, comType: bm[2]!,
            ...(studioFiles.has(relPath) ? { strictCalls: true } : {}) };
          acc.files.add(relPath);
        }
        continue;
      }

      const success = KOJO_SUCCESS_RE.exec(decoratedName);
      if (success && Number(success[2]) === charaNum && SUCCESS_COMMANDS.has(Number(success[3]))) {
        const code = infixToCode.get(success[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const key = String(Number(success[3]));
        const substantive = lines.slice(line, lineEnd).some((raw) => {
          const stmt = raw.split(";")[0]!.trim();
          return stmt && !/^(?:#.*|RETURN(?:\s+0)?|TFLAG:(?:192|口上によるCOM成否判定|口上特殊補正)\s*=\s*0)$/i.test(stmt);
        });
        if (substantive && !acc.successes[key]) {
          acc.successes[key] = {
            filePath: relPath, funcName: decoratedName.split("(")[0]!.split(";")[0]!.trim(),
            lineStart: line, lineEnd, comType: "SUCCESS",
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // String-dispatched COM helpers, with personal variant infixes just
      // like the ordinary numbered COM bodies. Do not index orphan variants.
      const mini = KOJO_MINIGAME_RE.exec(decoratedName);
      if (mini && Number(mini[2]) === charaNum) {
        const code = infixToCode.get(mini[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const category = mini[3]!;
        // Only claim a duel hook once the corresponding command owner has
        // been checked against the original dispatcher. Other duel packs
        // keep their existing ownership (including the realtime patterns).
        if (category === "DANMAKU" && (mini[2] !== "68" || code !== "1")) continue;
        if (!acc.minigames[category]) {
          acc.minigames[category] = {
            filePath: relPath, funcName: decoratedName.split("(")[0]!.split(";")[0]!.trim(),
            lineStart: line, lineEnd, comType: category,
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // DAILY must be checked before the generic EVENT suffix: otherwise
      // `_DAILY_EVENT_` is misclassified as an EVENT route with infix
      // `_DAILY` and never reaches the dedicated scanner.
      const dm = KOJO_DAILY_EVENT_RE.exec(decoratedName);
      if (dm && Number(dm[2]) === charaNum) {
        const code = infixToCode.get(dm[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const key = `DAILY:${Number(dm[3])}`;
        if (!acc.dailyEvents[key]) {
          const cleanName = `M_KOJO${dm[1]}_DAILY_EVENT_K${dm[2]}_${dm[3]}`;
          acc.dailyEvents[key] = {
            filePath: relPath,
            funcName: `@${cleanName}`,
            lineStart: line,
            lineEnd,
            comType: "DAILY",
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // EVENT-arm: @M_KOJO{infix}_EVENT_K{n}_{arm}
      const em = KOJO_EVENT_RE.exec(decoratedName);
      if (em && Number(em[2]) === charaNum) {
        const code = infixToCode.get(em[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const key = `EVENT:${Number(em[3])}`;
        if (!acc.events[key]) {
          // Store the clean name WITHOUT the `(ARG,ARG:1)` signature —
          // parseFuncFromFile looks it up by name (AT_RE stops at `(`).
          const cleanName = `M_KOJO${em[1]}_EVENT_K${em[2]}_${em[3]}`;
          acc.events[key] = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "EVENT" };
          acc.files.add(relPath);
        }
        continue;
      }

      // SP_EVENT: @M_KOJO{infix}_SPEVENT_K{n}_{subid}
      const sm = KOJO_SPEVENT_RE.exec(decoratedName);
      if (sm && Number(sm[2]) === charaNum) {
        const code = infixToCode.get(sm[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const key = `SP_EVENT:${Number(sm[3])}`;
        if (!acc.spEvents[key]) {
          const cleanName = `M_KOJO${sm[1]}_SPEVENT_K${sm[2]}_${sm[3]}`;
          acc.spEvents[key] = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "SP_EVENT" };
          acc.files.add(relPath);
        }
        continue;
      }

      // ENCOUNTER (初対面): @M_KOJO{infix}_ENCOUNTER_K{n}
      const enc = KOJO_ENCOUNTER_RE.exec(decoratedName);
      if (enc && Number(enc[2]) === charaNum) {
        const code = infixToCode.get(enc[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.encounter) {
          const cleanName = `M_KOJO${enc[1]}_ENCOUNTER_K${enc[2]}`;
          acc.encounter = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "ENCOUNTER",
            ...(studioFiles.has(relPath) ? { strictCalls: true } : {}) };
          acc.files.add(relPath);
        }
        continue;
      }

      // ROOM_DESCRIPTION (私室描写): @K{n}{infix}_ROOM_DESCRIPTION
      const rdesc = KOJO_ROOM_DESC_RE.exec(decoratedName);
      if (rdesc && Number(rdesc[1]) === charaNum) {
        const code = infixToCode.get(rdesc[2] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.roomDescription) {
          const cleanName = `K${rdesc[1]}${rdesc[2]}_ROOM_DESCRIPTION`;
          acc.roomDescription = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "ROOM_DESCRIPTION" };
          acc.files.add(relPath);
        }
        continue;
      }

      // UPDATE: @M_KOJO{variant}_UPDATE_K{n}.
      const upd = KOJO_UPDATE_RE.exec(t);
      if (upd && Number(upd[2]) === charaNum) {
        const code = infixToCode.get(upd[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.update) {
          const cleanName = `M_KOJO${upd[1]}_UPDATE_K${upd[2]}`;
          acc.update = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "UPDATE" };
          acc.files.add(relPath);
        }
        continue;
      }

      // DAYEVENT_COND: @M_KOJO{variant}_CHECK_K{n}_DAYEVENT_COND. The
      // function family is a return-value hook rather than dialogue; retain
      // one location per variant so the runtime can evaluate it with the
      // current scenario and the string TYPE in ARGS.
      const dayEventCond = KOJO_DAYEVENT_COND_RE.exec(decoratedName);
      if (dayEventCond && Number(dayEventCond[2]) === charaNum) {
        const code = infixToCode.get(dayEventCond[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.dayEventCondition) {
          const cleanName = `M_KOJO${dayEventCond[1]}_CHECK_K${dayEventCond[2]}_DAYEVENT_COND`;
          acc.dayEventCondition = {
            filePath: relPath,
            funcName: `@${cleanName}`,
            lineStart: line,
            lineEnd,
            comType: "DAYEVENT_COND",
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // IRAI_BLOCKED: per-character request-generation gate. `ARG` is the
      // local request id and the returned 1 suppresses that candidate.
      const iraiBlocked = KOJO_IRAI_BLOCKED_RE.exec(decoratedName);
      if (iraiBlocked && Number(iraiBlocked[2]) === charaNum) {
        const code = infixToCode.get(iraiBlocked[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.iraiBlocked) {
          const cleanName = `M_KOJO${iraiBlocked[1]}_CHECK_K${iraiBlocked[2]}_IRAI_BLOCKED`;
          acc.iraiBlocked = {
            filePath: relPath,
            funcName: `@${cleanName}`,
            lineStart: line,
            lineEnd,
            comType: "IRAI_BLOCKED",
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // MARK acquisition: @M_KOJO{infix}_MESSAGE_MARKCNG_K{n}
      const mark = KOJO_MARK_RE.exec(decoratedName);
      if (mark && Number(mark[2]) === charaNum) {
        const code = infixToCode.get(mark[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.mark) {
          const cleanName = `M_KOJO${mark[1]}_MESSAGE_MARKCNG_K${mark[2]}`;
          acc.mark = {
            filePath: relPath,
            funcName: `@${cleanName}`,
            lineStart: line,
            lineEnd,
            comType: "MARK",
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // COUNTER: `TCVAR:20` action-id reactions. The upstream dispatcher
      // invokes the outer `..._{action}` form. When that wrapper explicitly
      // delegates to `..._{action}_1`, retain the inner body; otherwise keep
      // the outer function because it owns the authored text.
      const counter = KOJO_COUNTER_RE.exec(decoratedName);
      if (counter && Number(counter[2]) === charaNum) {
        const code = infixToCode.get(counter[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const action = Number(counter[3]);
        if (!Number.isFinite(action) || action < 0) continue;
        const cleanName = `M_KOJO${counter[1]}_MESSAGE_COUNTER_K${counter[2]}_${counter[3]}`;
        const loc: FuncLocation = {
          filePath: relPath,
          funcName: `@${cleanName}${counter[4] ?? ""}`,
          lineStart: line,
          lineEnd,
          comType: "COUNTER",
        };
        const candidate = acc.counterCandidates[action] ?? (acc.counterCandidates[action] = {});
        if (counter[4]) {
          candidate.body ??= loc;
        } else if (!candidate.wrapper) {
          candidate.wrapper = {
            loc,
            delegatesToBody: hasDirectDelegatedBodyCall(
              lines,
              line,
              lineEnd,
              `${cleanName}_1`,
            ),
          };
        }
        continue;
      }

      // PALAM message families. Phase A/A2 carries an exact detail string
      // selected by KOJO_MESSAGE_PALAMCNG_A2; the remaining phases are keyed
      // by phase alone. A wrapper is replaced only by a same-key `_1` body it
      // explicitly CALLs, matching the COUNTER rule above.
      const palamDetail = KOJO_PALAM_DETAIL_RE.exec(decoratedName);
      const palamSimple = KOJO_PALAM_SIMPLE_RE.exec(decoratedName);
      if (palamDetail || palamSimple) {
        const match = palamDetail ?? palamSimple!;
        const infix = match[1] ?? "";
        const kind = match[2]!;
        const indexedChara = Number(match[3]);
        if (indexedChara !== charaNum) continue;
        const code = infixToCode.get(infix);
        if (code === undefined) continue;
        const detail = palamDetail ? palamDetail[4]! : "";
        const isBody = palamDetail ? Boolean(palamDetail[5]) : Boolean(palamSimple![4]);
        const key = `${kind}:${detail}`;
        const cleanName = palamDetail
          ? `M_KOJO${infix}_MESSAGE_PALAMCNG_${kind}_K${match[3]}_${detail}`
          : `M_KOJO${infix}_MESSAGE_PALAMCNG_${kind}_K${match[3]}`;
        const loc: FuncLocation = {
          filePath: relPath,
          funcName: `@${cleanName}${isBody ? "_1" : ""}`,
          lineStart: line,
          lineEnd,
          comType: "PALAM",
        };
        const acc = accs.get(code)!;
        const candidate = acc.palamCandidates[key] ?? (acc.palamCandidates[key] = {});
        if (isBody) {
          candidate.body ??= loc;
        } else if (!candidate.wrapper) {
          candidate.wrapper = {
            loc,
            delegatesToBody: hasDirectDelegatedBodyCall(
              lines,
              line,
              lineEnd,
              `${cleanName}_1`,
            ),
          };
        }
        continue;
      }

      // IRAI: the generic dispatcher first resolves a numeric local-id or
      // authored-name helper, then that helper selects ROLE and SCENE with
      // strings. Index the selected leaf only; the runtime supplies those
      // strings explicitly instead of treating SELECTCASE as randomness.
      const irai = KOJO_IRAI_RE.exec(decoratedName);
      if (irai && Number(irai[3]) === charaNum) {
        const code = infixToCode.get(irai[1] ?? "");
        if (code === undefined) continue;
        const selector = irai[2]!.trim();
        if (selector.length === 0) continue;
        const routeKey = /^\d+$/.test(selector)
          ? `id:${Number(selector)}`
          : `name:${selector}`;
        const cleanName = `M_KOJO${irai[1]}_IRAI_${selector}_K${irai[3]}`;
        const acc = accs.get(code)!;
        for (const branch of findIraiSceneBranches(lines, line, lineEnd)) {
          const byRole = acc.irai[routeKey] ?? (acc.irai[routeKey] = {});
          const byScene = byRole[branch.role] ?? (byRole[branch.role] = {});
          if (byScene[branch.scene]) continue;
          byScene[branch.scene] = {
            filePath: relPath,
            funcName: `@${cleanName}`,
            lineStart: line,
            lineEnd,
            comType: "IRAI",
            sceneLineStart: branch.sceneLineStart,
            sceneLineEnd: branch.sceneLineEnd,
          };
          acc.files.add(relPath);
        }
        continue;
      }

      // DIARY EXIST gate: @DIARY{infix}_K{n}_EXIST  (DIARY namespace, NOT
      // under M_KOJO; matches upstream's separate `DIARY%RESULTS%_K{N}`
      // form name from KOJO_MESSAGE.ERB:824).
      const dex = KOJO_DIARY_EXIST_RE.exec(decoratedName);
      if (dex && Number(dex[2]) === charaNum) {
        const code = infixToCode.get(dex[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.diaryExist) {
          const cleanName = `DIARY${dex[1]}_K${dex[2]}_EXIST`;
          acc.diaryExist = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "DIARY_EXIST" };
          acc.files.add(relPath);
        }
        continue;
      }

      // DIARY TEXT page: @DIARY{infix}_TEXT_K{n}
      const dtx = KOJO_DIARY_TEXT_RE.exec(decoratedName);
      if (dtx && Number(dtx[2]) === charaNum) {
        const code = infixToCode.get(dtx[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        // Pages are 1-based (CHARA_DIARY_COM sets RESULT = pageNo via
        // SETBIT/CLEARBIT; upstream default page = 1). Allow any positive
        // integer; the resolver looks up `diaryText[page]`.
        // We don't know the page number at index time (it's a runtime
        // branch inside the TEXT body) — store as page 0 (sentinel "any").
        // The runtime resolver scans diaryText and picks pages by the
        // `page` arg passed in. To keep index-bundle alignment minimal,
        // store a single entry under key 0; the cache miss for any other
        // page just falls through to no-kojo. Faithful authors always
        // ship page 1 only.
        if (!acc.diaryText[0]) {
          const cleanName = `DIARY${dtx[1]}_TEXT_K${dtx[2]}`;
          acc.diaryText[0] = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "DIARY_TEXT" };
          acc.files.add(relPath);
        }
        continue;
      }

      // DIARY BEFORE/AFTER_CHECK hooks: @DIARY{infix}_{BEFORE|AFTER}_CHECK_K{n}
      const dhk = KOJO_DIARY_HOOK_RE.exec(decoratedName);
      if (dhk && Number(dhk[3]) === charaNum) {
        const code = infixToCode.get(dhk[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const hookKey = dhk[2] === "BEFORE_CHECK" ? "diaryBeforeCheck" : "diaryAfterCheck";
        if (!acc[hookKey]) {
          const cleanName = `DIARY${dhk[1]}_${dhk[2]}_K${dhk[3]}`;
          acc[hookKey] = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: `DIARY_${dhk[2]}` };
          acc.files.add(relPath);
        }
        continue;
      }

      // DIARY HAPPEN body: @DIARY{infix}_K{n}_{page}_HAPPEN
      const dhp = KOJO_DIARY_HAPPEN_RE.exec(decoratedName);
      if (dhp && Number(dhp[2]) === charaNum) {
        // K14's compact diary has an infixed EXIST/TEXT/BEFORE_CHECK
        // but plain numbered HAPPEN functions in the very same file.
        // Bind only to a unique local diary owner, never another variant.
        const local = !dhp[1] ? [...accs.entries()].filter(([, v]) =>
          v.diaryBeforeCheck?.filePath === relPath && v.diaryText[0]?.filePath === relPath) : [];
        const code = local.length === 1 ? local[0]![0] : infixToCode.get(dhp[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        const page = Number(dhp[3]);
        if (page <= 0 || !Number.isFinite(page)) continue;
        if (!acc.diaryHappens[page]) {
          const cleanName = `DIARY${dhp[1]}_K${dhp[2]}_${dhp[3]}_HAPPEN`;
          acc.diaryHappens[page] = { filePath: relPath, funcName: `@${cleanName}`, lineStart: line, lineEnd, comType: "DIARY_HAPPEN" };
          acc.files.add(relPath);
        }
        continue;
      }

      // Catch-all: @M_KOJO{infix}_MESSAGE_COM_K{n}_00
      const cm = KOJO_CATCHALL_RE.exec(decoratedName);
      if (cm && Number(cm[2]) === charaNum) {
        const code = infixToCode.get(cm[1] ?? "");
        if (code === undefined) continue;
        const acc = accs.get(code)!;
        if (!acc.catchAll) {
          const authored = lines.slice(line, lineEnd).some(row => row.trim() && !row.trimStart().startsWith(";"));
          acc.catchAll = {
            filePath: relPath, funcName: decoratedName, lineStart: line, lineEnd, comType: "CATCHALL",
            ...(authored ? { strictCalls: true } : { emptyCatchAll: true as const }),
          };
          acc.files.add(relPath);
        }
        continue;
      }
    }
  }

  // Select the real COUNTER body after all declarations have been scanned so
  // wrapper and `_1` declarations can live in either order or file.
  for (const acc of accs.values()) {
    for (const [key, candidate] of Object.entries(acc.counterCandidates)) {
      const action = Number(key);
      const loc = candidate.wrapper?.delegatesToBody && candidate.body
        ? candidate.body
        : candidate.wrapper?.loc;
      if (!loc || !Number.isFinite(action)) continue;
      acc.counters[action] = loc;
      acc.files.add(loc.filePath);
    }
    for (const [key, candidate] of Object.entries(acc.palamCandidates)) {
      const loc = candidate.wrapper?.delegatesToBody && candidate.body
        ? candidate.body
        : candidate.wrapper?.loc;
      if (!loc) continue;
      acc.palams[key] = loc;
      acc.files.add(loc.filePath);
    }
  }

  // Emit one VariantIndex per discovered variant, sorted by selector index.
  // Every dispatch-discovered variant is kept (faithful to UPDATE_PAGE_2:
  // a variant counts iff its dispatch `RETURN`s truthy, regardless of how
  // many command bodies it ships).
  const fingerprints = new Map(files.map((file) => [file.relPath, file.contentFingerprint]));
  const attachFingerprint = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(attachFingerprint); return; }
    const record = value as Record<string, unknown>;
    if (typeof record.filePath === "string") {
      const fingerprint = fingerprints.get(record.filePath);
      if (fingerprint) record.contentFingerprint = fingerprint;
    }
    Object.values(record).forEach(attachFingerprint);
  };
  const output = [...variantsByCode.values()]
    .sort((a, b) => a.selectorIndex - b.selectorIndex)
    .map((dv) => {
      const acc = accs.get(dv.variantCode)!;
      return {
        variantCode: dv.variantCode,
        label: dv.label,
        description: dv.description,
        resultsSuffix: dv.infixes[0] ?? "",
        files: [...acc.files].sort(),
        commands: acc.commands,
        catchAll: acc.catchAll,
        events: Object.keys(acc.events).length > 0 ? acc.events : undefined,
        successes: Object.keys(acc.successes).length ? acc.successes : undefined,
        minigames: Object.keys(acc.minigames).length ? acc.minigames : undefined,
        dailyEvents: Object.keys(acc.dailyEvents).length > 0 ? acc.dailyEvents : undefined,
        spEvents: Object.keys(acc.spEvents).length > 0 ? acc.spEvents : undefined,
        dayEventCondition: acc.dayEventCondition,
        iraiBlocked: acc.iraiBlocked,
        encounter: acc.encounter,
        roomDescription: acc.roomDescription,
        mark: acc.mark,
        update: acc.update,
        counters: Object.keys(acc.counters).length > 0 ? acc.counters : undefined,
        palams: Object.keys(acc.palams).length > 0 ? acc.palams : undefined,
        irai: Object.keys(acc.irai).length > 0 ? acc.irai : undefined,
        diaryExist: acc.diaryExist,
        diaryText: Object.keys(acc.diaryText).length > 0 ? acc.diaryText : undefined,
        diaryBeforeCheck: acc.diaryBeforeCheck,
        diaryAfterCheck: acc.diaryAfterCheck,
        diaryHappens: Object.keys(acc.diaryHappens).length > 0 ? acc.diaryHappens : undefined,
      };
    });
  output.forEach(attachFingerprint);
  // A helper need not have a conventional M_KOJO file name. Do not let
  // these auxiliary files claim entry points or change dispatch priority.
  for (const relative of entry.otherErbFiles ?? []) {
    if (!/\.erb$/i.test(relative)) continue;
    const relPath = checkedKojoPath("個人口上/" + entry.chara.charaDirName + "/" + relative);
    const source = decodeKojoFile(await fs.readFile(path.join(projectRoot, ...KOJO_SUBDIR, ...relPath.split("/"))));
    files.push({ relPath, lines: source.text.split("\n"), boundaries: [], contentFingerprint: sourceVersion(source) });
  }
  linkKojoVariantSources(charaNum, output, files);
  if (studioSources && studioFiles.size) {
    // Load the compiler only for projects with an actual Studio export.
    // Validate the very same source snapshot that produced each location.
    const { parseKojoSource } = await import("../runtime/kojo/source-parser.js");
    const { validateStudioKojoTree } = await import("../importer/kojo/validate-studio.js");
    const source = (filePath: string) => {
      const file = files.find(f => f.relPath === filePath);
      if (!file) throw new Error("缺少口上依赖 " + filePath);
      return { lines: file.lines, text: file.lines.join("\n"), byteFingerprint: file.contentFingerprint.split(":")[1] };
    };
    const verified = new Set<string>();
    const archive = new Set<string>();
    for (const variant of output) {
      const roots = [...Object.values(variant.commands), variant.encounter, ...Object.values(variant.successes ?? {})];
      for (const loc of roots) {
        if (!loc || !studioFiles.has(loc.filePath)) continue;
        if (dispatcherFiles.get(variant.variantCode) !== loc.filePath) {
          throw new Error(loc.filePath + " 的入口与工作台版本声明不匹配");
        }
        const linkedSources = Object.fromEntries(Object.keys(loc.callLinks ?? {}).map(file => [file, source(file)]));
        const tree = parseKojoSource(loc, charaNum, source(loc.filePath), { strictCalls: true, linkedSources });
        try {
          validateStudioKojoTree(tree);
        } catch (error) {
          throw new Error(loc.filePath + " " + loc.funcName + " 校验失败，" + String(error));
        }
        if (loc.comType !== "SUCCESS") verified.add(loc.filePath);
        archive.add(loc.filePath);
        for (const file of Object.keys(linkedSources)) archive.add(file);
      }
    }
    for (const file of studioFiles) {
      if (!verified.has(file)) throw new Error(file + " 未找到与工作台版本对应的命令或初见入口");
    }
    // A rejected edit can overwrite or move a previously valid file.
    // Preserve only the validated export closure in the development cache.
    for (const relative of archive) {
      const bytes = await fs.readFile(path.join(projectRoot, ...KOJO_SUBDIR, ...checkedKojoPath(relative).split("/")));
      if (sourceVersion(decodeKojoFile(bytes)) !== files.find(file => file.relPath === relative)?.contentFingerprint) {
        throw new Error(relative + " 在校验时发生了变化");
      }
      studioSources[relative] = bytes.toString("base64");
    }
  }
  return output;
}

async function indexCharacters(
  projectRoot: string, kojoManifest: KojoManifest, roster?: ReadonlySet<number> | null, studioSources?: Record<string, string>,
) {
  const variants: Record<number, VariantIndex[]> = {};
  const charaNums: number[] = [];
  for (const entry of kojoManifest.charas) {
    const charaNum = entry.chara.charaNum;
    if (roster && !roster.has(charaNum)) continue;
    const vis = await buildCharaIndex(projectRoot, entry, studioSources);
    if (!vis.length) continue;
    variants[charaNum] = vis;
    charaNums.push(charaNum);
  }
  return { variants, charaNums: charaNums.sort((a, b) => a - b) };
}

/** The watcher publishes a project-specific snapshot outside the player
 * assets. A failed scan can never leave a partially written live index. */
export async function buildDevKojoIndex(projectRoot: string, outDir: string): Promise<void> {
  const manifest = await readJson<KojoManifest>(path.join(outDir, "kojos.json"));
  const events = await readJson<EventManifest>(path.join(outDir, "event-messages.json"));
  const studioSources: Record<string, string> = {};
  const { variants, charaNums } = await indexCharacters(projectRoot, manifest, undefined, studioSources);
  if (!charaNums.length) throw new Error("empty development kojo index");
  const index = {
    generatedAt: new Date().toISOString(), projectRoot: path.resolve(projectRoot),
    ...(Object.keys(studioSources).length ? { studioSources } : {}),
    variants, charaNums, eventMessages: buildCommonMessageIndex(events.entries),
  };
  const target = path.join(outDir, "kojo-dev-index.json");
  const temp = target + "." + process.pid + ".tmp";
  await fs.writeFile(temp, JSON.stringify(index), "utf8");
  await fs.rename(temp, target);
}

// ── Main ─────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  // Repair only common prose without regenerating unrelated personal routes.
  if (process.argv.includes("--event-messages-only")) {
    const index = await readJson<KojoCommandIndex>(INDEX_OUT);
    index.eventMessages = await buildEventMessages();
    index.generatedAt = new Date().toISOString();
    const payload = await portableKojoJson(INDEX_MIRROR, index);
    await fs.writeFile(INDEX_OUT, payload, "utf-8");
    await fs.writeFile(INDEX_MIRROR, payload, "utf-8");
    console.log(`build-kojo-index: refreshed ${Object.keys(index.eventMessages).length} COM common-message entries`);
    return;
  }
  const roster = await rosterFilter();
  const kojoManifest = await readJson<KojoManifest>(KOJO_MANIFEST);

  const { variants, charaNums } = await indexCharacters(projectRoot, kojoManifest, roster);
  const packs = Object.values(variants).flat();
  const totalVariants = packs.length;
  const totalCommands = packs.reduce((sum, pack) => sum + Object.keys(pack.commands).length, 0);

  const eventMessages = await buildEventMessages();
  const generatedAt = new Date().toISOString();

  const index: KojoCommandIndex = {
    generatedAt,
    charaNums,
    variants,
    eventMessages,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.mkdir(path.dirname(INDEX_MIRROR), { recursive: true });

  const payload = await portableKojoJson(INDEX_MIRROR, index);
  await fs.writeFile(INDEX_OUT, payload, "utf-8");
  await fs.writeFile(INDEX_MIRROR, payload, "utf-8");

  const sizeKb = Math.round(Buffer.byteLength(payload) / 1024);
  const rosterLabel = roster ? ` [roster ${[...roster].join(",")}]` : " [ALL charas]";
  // eslint-disable-next-line no-console
  console.log(
    `build-kojo-index: ${charaNums.length} charas, ${totalVariants} variants, ` +
    `${totalCommands} command entries, ${Object.keys(eventMessages).length} event fallbacks ` +
    `→ kojo-index.json (${sizeKb} KB)${rosterLabel}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
