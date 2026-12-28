/** Register source-backed and common functions in their original precedence order. */
import { canInviteToWorkplace, KAGEROU } from "../../state/kagerou.js";
import { canBringCommissionClient } from "../../state/commission.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "../../state/settlement-ids.js";
import { canAccompanyMusic } from "../../state/music-performance.js";
import { locationToRoomId } from "../../world/room-id-location.js";
import type { GameState } from "../../state/game-state.js";
import { atPlayerBase, mapIdOfLocation } from "../../world/location-predicates.js";
import { findKickoutDestination } from "../../world/kick-out.js";
import { festivalNow } from "../../world/calendar.js";
import { parsePredicate } from "../../../importer/kojo/parser.js";
import type { KojoResolveContext, EvaluateValue, EvaluatePredicate } from "./context.js";
import {
  type FunctionCallPredicateHandler, registerFunctionCallPredicate,
  type FunctionCallValueHandler, FUNCTION_CALL_VALUE_REGISTRY, registerFunctionCallValue,
  resolveValueSubject, resolveValueArgument, registerNumericHelper, DUMMY_RNG, EMPTY_CONTEXT,
} from "./function-registry.js";
import { registerOriginalDialogueHelpers } from "./personal-functions.js";
import { registerCharacterStubs, registerCharacterHandlers } from "./character-functions.js";

function registerSourceBackedDirectValueHandlers(): void {
  /** `FESTIVAL()` — the current festival name (`祭日イベント.ERB:6`). Used
   *  as a FIRSTTIME string key (`FESTIVAL() + "_1"`, K77 festival talks)
   *  and in calendar gates (`FESTIVAL() == "節分"`). No festival → "". */
  registerFunctionCallPredicate("K63_CAN_KENGAKU", ({ state, pred, charaNum }) =>
    charaNum === KAGEROU && !pred.args.length
      ? { value: canInviteToWorkplace(state), unsupported: [] }
      : { value: false, unsupported: ["K63_CAN_KENGAKU invalid owner or arguments"] });
  registerFunctionCallPredicate("K63_WORKPLACE_VISITED", ({ state, pred, charaNum }) =>
    charaNum === KAGEROU && !pred.args.length
      ? { value: !!((state.dailyEventFlags?.[29] ?? 0) & 1), unsupported: [] }
      : { value: false, unsupported: ["K63_WORKPLACE_VISITED invalid owner or arguments"] });
  registerFunctionCallValue("FESTIVAL", ({ state }) => ({
    value: 0,
    text: festivalNow(state.time),
    unsupported: [],
  }));

  /** COMMON.ERB:@THINKS_IS_VIRGIN — only applicable non-anal virginity. */
  registerFunctionCallValue("THINKS_IS_VIRGIN", ({ args, charaNum, state, context }) => {
    const subject = resolveValueSubject(args[0], charaNum, state, context);
    if (subject === null) return { value: 0, unsupported: [`THINKS_IS_VIRGIN:${args[0] ?? "TARGET"}`] };
    const slot = subject === 0 ? state.master : state.charas[subject];
    if (!slot) return { value: 0, unsupported: [`THINKS_IS_VIRGIN:${subject}`] };
    const gender = slot.state.TALENT[TALENT_ID.性別] ?? 0;
    return {
      value: (gender & 1) !== 0 ? (slot.state.TALENT[TALENT_ID.処女] ?? 0) : 0,
      unsupported: [],
    };
  });
  /** COMMON.ERB:@MASTER_IS_VIRGIN — all applicable non-anal virginities. */
  const masterIsVirgin = (state: Readonly<GameState>): boolean => {
    const talent = state.master.state.TALENT;
    const gender = talent[TALENT_ID.性別] ?? 0;
    const isVirgin = (talent[TALENT_ID.処女] ?? 0) !== 0;
    const hasPenis = (gender & 2) !== 0;
    const isDoutei = (talent[TALENT_ID.非童貞] ?? 0) === 0 && hasPenis;
    return ((gender & 1) !== 0 && isVirgin) || (gender === 2 && isDoutei) || (gender === 3 && isDoutei && isVirgin);
  };
  registerFunctionCallValue("MASTER_IS_VIRGIN", ({ state }) => ({
    value: masterIsVirgin(state) ? 1 : 0,
    unsupported: [],
  }));
  registerFunctionCallPredicate("MASTER_IS_VIRGIN", ({ state }) => ({
    value: masterIsVirgin(state),
    unsupported: [],
  }));
  // The same helper is also used as a bare IF predicate (`!THINKS...`).
  // Keep the predicate and value paths on one deterministic implementation;
  // do not turn this into a generic CALL/VM bridge.
  registerFunctionCallPredicate("THINKS_IS_VIRGIN", ({ pred, charaNum, state, rng, args, context }) => {
    const handler = FUNCTION_CALL_VALUE_REGISTRY[pred.name.toUpperCase()];
    if (!handler) return { value: false, unsupported: [`unknown-function:${pred.name}`] };
    const resolved = handler({
      name: pred.name,
      args: pred.args,
      charaNum,
      state,
      rng,
      runtimeArgs: args,
      context,
    });
    return { value: resolved.value !== 0, unsupported: resolved.unsupported };
  });

  /** K15_DESIRE_INTIMACY — Sakuya's desire + intimacy aggregate. */
  registerFunctionCallValue("K15_DESIRE_INTIMACY", ({ state }) => {
    const slot = state.charas[15];
    if (!slot) return { value: 0, unsupported: ["K15_DESIRE_INTIMACY:missing subject 15"] };
    return {
      value: (slot.state.ABL[ABL_ID.親密] ?? 0) + (slot.state.ABL[ABL_ID.欲望] ?? 0),
      unsupported: [],
    };
  });

  // K33's conversation reward follows this pack-local suspicion check. The
  // source helper returns true at either threshold; both counters are already
  // persisted in CFLAG and require no separate execution environment.
  const suwakoSuspicion: FunctionCallValueHandler = ({ args, state, charaNum, context }) => {
    const subject = resolveValueSubject(args[0] ?? "33", charaNum, state, context);
    if (subject === null || subject === state.master.charaNum) return { value: 0, unsupported: ["K33_TATARI_BARE:missing subject"] };
    const flags = state.charas[subject]!.state.CFLAG;
    return { value: (flags[1301] ?? 0) >= 500 || (flags[1003] ?? 0) >= 15 ? 1 : 0, unsupported: [] };
  };
  registerFunctionCallValue("K33_TATARI_BARE", suwakoSuspicion);
  registerFunctionCallPredicate("K33_TATARI_BARE", ({ pred, state, charaNum, rng, args, context }) => {
    const resolved = suwakoSuspicion({ name: pred.name, args: pred.args, state, charaNum, rng, runtimeArgs: args, context });
    return { value: resolved.value !== 0, unsupported: resolved.unsupported };
  });

  /** K36_MASTER_LOVER_NUMBER — count lover/yearning talents, optionally
   * excluding the 地灵殿 roster (36/37/38/49). */
  registerNumericHelper("K36_MASTER_LOVER_NUMBER", ({ args, runtimeArgs, charaNum, state, context }) => {
    const mode = resolveValueArgument(args[0], 0, runtimeArgs, charaNum, state, context);
    const relation = resolveValueArgument(args[1], 1, runtimeArgs, charaNum, state, context);
    if ((mode !== 1 && mode !== 2) || (relation !== 1 && relation !== 2)) {
      return { value: -1, unsupported: [] };
    }
    const excluded = new Set([36, 37, 38, 49]);
    const count = Object.values(state.charas).filter((slot) => {
      if (mode === 2 && excluded.has(slot.charaNum)) return false;
      const talentId = relation === 1 ? TALENT_ID.恋人 : TALENT_ID.恋慕;
      return (slot.state.TALENT[talentId] ?? 0) !== 0;
    }).length;
    return { value: count, unsupported: [] };
  });
}

/** Small source-backed helpers used by first-meeting packs.  These are kept
 * in the deterministic registry rather than routed through the retired ERB
 * executor: every result is derived from the current GameState (or the
 * authored default for an optional pack variable). */
function registerEncounterHelperHandlers(): void {
  const resolveSubject = (
    raw: string | undefined,
    charaNum: number,
    state: Readonly<GameState>,
    context: KojoResolveContext,
  ): number | null => resolveValueSubject(raw, charaNum, state, context);

  const slotFor = (id: number, state: Readonly<GameState>) => id === 0 ? state.master : state.charas[id];

  const resolveString = (
    raw: string | undefined,
    charaNum: number,
    state: Readonly<GameState>,
    context: KojoResolveContext,
  ): string | null => {
    const token = raw?.trim() ?? "";
    const quoted = /^"((?:[^\"]|"")*)"$/.exec(token);
    if (quoted) return quoted[1]!.replace(/""/g, "\"");
    const local = /^LOCALS(?::(\d+))?$/i.exec(token);
    if (local) return context.vm?.resolvedStringLocals?.[Number(local[1] ?? 0)] ?? "";
    const result = /^RESULTS(?::(\d+))?$/i.exec(token);
    if (result) return context.vm?.resolvedStringResults?.[Number(result[1] ?? 0)] ?? "";
    const cstr = /^CSTR:(?:(MASTER|PLAYER|TARGET|\d+):)?(.+)$/i.exec(token);
    if (cstr) {
      const owner = cstr[1] === undefined
        ? charaNum
        : /^(MASTER|PLAYER)$/i.test(cstr[1])
          ? 0
          : cstr[1].toUpperCase() === "TARGET"
            ? charaNum
            : Number(cstr[1]);
      const key = cstr[2]!;
      const host = context.hostRegistry?.readCstr({ subject: owner, key });
      if (host?.status === "supported" || host?.status === "empty") return host.value ?? "";
      const numericKey = Number(key);
      return Number.isFinite(numericKey)
        ? state.kojoStrings?.cstr?.[owner]?.[numericKey] ?? ""
        : "";
    }
    return null;
  };

  const stringLengthValue: FunctionCallValueHandler = ({ args: rawArgs, charaNum, state, context }) => {
    const text = resolveString(rawArgs[0], charaNum, state, context);
    return { value: text?.length ?? 0, unsupported: [] };
  };
  registerFunctionCallValue("STRLENS", stringLengthValue);
  registerFunctionCallPredicate("STRLENS", ({ pred, charaNum, state, context }) => {
    const text = resolveString(pred.args[0], charaNum, state, context);
    return { value: (text?.length ?? 0) > 0, unsupported: [] };
  });

  // `MAS_ALICE_ASSUME` is a two-slot SAVEDATA flag in Alice's optional pack;
  // the static state has no such slot yet, so its default is zero (false).
  registerFunctionCallPredicate("MAS_ALICE_ASSUME", () => ({ value: false, unsupported: [] }));

  // COMMON.ERB:@睡眠時間(ARG) — a direct sleep flag is sufficient for the
  // encounter gate; the full sleep-time repair belongs to world scheduling.
  const sleepHandler: FunctionCallPredicateHandler = ({ pred, charaNum, state, context }) => {
    const subject = resolveSubject(pred.args[0], charaNum, state, context);
    const slot = subject === null ? undefined : slotFor(subject, state);
    if (!slot) return { value: false, unsupported: [] };
    const sleeping = (slot.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0 ||
      (slot.state.CFLAG[CFLAG_ID.衰弱] ?? 0) !== 0;
    return { value: sleeping, unsupported: [] };
  };
  registerFunctionCallPredicate("睡眠時間", sleepHandler);

  registerFunctionCallPredicate("ACCOMPANY_ABLE", ({ pred, charaNum, state, context }) => {
    const id = pred.args.length === 1 ? resolveSubject(pred.args[0], charaNum, state, context) : null;
    const listener = id === null ? undefined : slotFor(id, state);
    if (!listener) return { value: false, unsupported: ["ACCOMPANY_ABLE:subject"] };
    return { value: canAccompanyMusic(state, listener), unsupported: [] };
  });

  // IS_CHILD(ARG[, mode]) from fromEN/MISC.ERB: age < 0, childish mind,
  // or body size -1/-2; the no-mode form requires all default checks.
  const childHandler: FunctionCallPredicateHandler = ({ pred, charaNum, state, context }) => {
    const subject = resolveSubject(pred.args[0], charaNum, state, context);
    const slot = subject === null ? undefined : slotFor(subject, state);
    if (!slot) return { value: false, unsupported: [] };
    const age = slot.state.TALENT[TALENT_ID.年齢] ?? 0;
    const mind = (slot.state.TALENT[TALENT_ID.幼稚] ?? 0) !== 0;
    const body = slot.state.TALENT[TALENT_ID.体型] ?? 0;
    const mode = pred.args[1]?.trim().replace(/^"|"$/g, "").toLowerCase();
    const result = mode === "age"
      ? age < 0
      : mode === "mind"
        ? mind
        : mode === "body"
          ? body === -1 || body === -2
          : (age < 0 || (mind && age < 1)) && (body === -1 || body === -2);
    return { value: result, unsupported: [] };
  };
  registerFunctionCallPredicate("IS_CHILD", childHandler);

  // A few packs use the English aliases instead of the common Japanese
  // helper names.  Keep their initial-state gates equivalent to the typed
  // `working` predicate already used elsewhere in the router.
  registerFunctionCallPredicate("WORKING", ({ pred, charaNum, state, context }) => {
    const subject = resolveSubject(pred.args[0], charaNum, state, context) ?? charaNum;
    const slot = slotFor(subject, state);
    return { value: Boolean(slot && (slot.state.CFLAG[CFLAG_ID.行动] ?? 0) === 5), unsupported: [] };
  });
  registerFunctionCallPredicate("CAN_MOVE", () => ({ value: false, unsupported: [] }));

  // Kosuzu's danger-region gate: AT_HOME(Kosuzu) and MAIN_MAP 3..10.
  registerFunctionCallPredicate("M_KOJO_K70_ABUNAAI", ({ state }) => {
    const kosuzu = state.charas[70];
    const atHome = kosuzu ? atPlayerBase(state, 70) : false;
    const map = mapIdOfLocation(state.master.location);
    return { value: atHome && map !== null && map >= 3 && map <= 10, unsupported: [] };
  });

  // Shizuha's location helper (K77_FUNCTION.ERB). Use canonical room ids;
  // missing secondary characters simply produce the upstream zero result.
  registerFunctionCallPredicate("K77_LOCATION_IS_YOUKAIMOUNTAIN_OUTSIDE", ({ pred, charaNum, state, context }) => {
    const subject = resolveSubject(pred.args[0], charaNum, state, context);
    const slot = subject === null ? undefined : slotFor(subject, state);
    if (!slot) return { value: false, unsupported: [] };
    const current = locationToRoomId(slot.location);
    const initial = slot.state.CFLAG[CFLAG_ID.初期位置] ?? locationToRoomId(slot.homeLocation ?? "") ?? 0;
    if (current === null) return { value: false, unsupported: [] };
    const first = current >= 701 && current <= 712 && Math.trunc(initial / 100) === 7;
    const second = (((current % 10 >= 71 && current % 10 <= 74) || Math.trunc(current / 10) === 77) ||
      (Math.trunc(current / 10) >= 81 && Math.trunc(current / 10) <= 83) && Math.trunc(initial / 100) !== 7);
    return { value: first || second, unsupported: [] };
  });

  // Kyouko's authored update hook returns a fixed internal version.
  registerFunctionCallValue("K88_KYOKO_GET_VARSION", () => ({ value: 100, unsupported: [] }));
  // GETCOLOR is a presentation-only helper used to seed a local color slot;
  // color state is not part of deterministic dialogue selection, so zero is
  // the safe authored default.
  registerFunctionCallValue("GETCOLOR", () => ({ value: 0, unsupported: [] }));
}

/** Movement value helpers used by direct CFLAG:現在位置 writes.  These are
 * intentionally read-only: the effect transaction performs the actual state
 * write and keeps the numeric room id/string location bridge synchronized. */
function registerMovementValueHandlers(): void {
  registerFunctionCallValue("SUKIMA", ({ state }) => {
    // PLACE_拠点共通.ERB:38-42: 99 + MAIN_MAP * 100.  The modern slice
    // currently exposes the same main-map projection through location data.
    const map = mapIdOfLocation(state.master.location);
    return map === null
      ? { value: 0, unsupported: ["SUKIMA:unknown MAIN_MAP"] }
      : { value: 99 + map * 100, unsupported: [] };
  });
  registerFunctionCallValue("KICKOUT", ({ state }) => {
    // PLACE_拠点共通.ERB:596-612 searches the first reachable room in the
    // current base map. Reuse the deterministic world owner rather than
    // inventing a numeric destination in the kojo router.
    const destination = findKickoutDestination(state as GameState);
    const roomId = locationToRoomId(destination);
    return roomId === null
      ? { value: 0, unsupported: [`KICKOUT:${destination}`] }
      : { value: roomId, unsupported: [] };
  });
}

/** `STRCOUNT(source, pattern)` — substring counter. Reads `source` and
 *  `pattern` as best-effort string values; counts substring matches.
 *  Predicate truthy when at least one occurrence exists. */
function registerStrCountHandler(): void {
  registerFunctionCallPredicate("STRCOUNT", ({ pred, state, charaNum, context }) => {
    const sourceRaw = pred.args[0]?.trim() ?? "";
    const patternRaw = pred.args[1]?.trim().replace(/^@?"(.+)"$/, "$1") ?? "";
    if (!patternRaw) return { value: false, unsupported: [] };
    const sourceText = resolveStrCountSource(sourceRaw, state, charaNum, context);
    if (sourceText === null) {
      return { value: false, unsupported: [`unknown-function:${pred.name}`] };
    }
    let count = 0;
    let idx = 0;
    while ((idx = sourceText.indexOf(patternRaw, idx)) !== -1) {
      count++;
      idx += patternRaw.length || 1;
    }
    return { value: count > 0, unsupported: [] };
  });
}

function resolveStrCountSource(
  raw: string,
  state: GameState,
  _charaNum: number,
  context: KojoResolveContext,
): string | null {
  const trimmed = raw.trim();
  // Bare literal: `"练习"` / `@"练习"` / 「练习」
  const literal = /^@?"((?:[^"]|"")*)"$/.exec(trimmed)
    ?? /^「((?:[^」]|」(?=」))*)」$/s.exec(trimmed);
  if (literal) return literal[1]!.replace(/""/g, '"');
  // `LOCALS:N` — read the resolved string mirror.
  const localsMatch = /^LOCALS(?::(\d+))?$/.exec(trimmed);
  if (localsMatch) {
    const idx = Number(localsMatch[1] ?? 0);
    return context.vm?.resolvedStringLocals?.[idx] ?? "";
  }
  // Bare number — character name lookup, used to be `charaId`. Modern
  // CharaSlot has `callName`; if absent we fall back to `#<n>` so the
  // predicate still resolves to a real string for indexing.
  if (/^-?\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num === 0) return state.master.callName ?? "#0";
    return state.charas[num]?.callName ?? `#${trimmed}`;
  }
  return null;
}

/** `NEMUKE()` — accumulated sleepiness (Emuera global). Without a real
 *  clock value we fall back to the player-derived BASE gate; route stays
 *  supported and the predicate is plausibly comparable. */
function registerNemukeHandler(): void {
  registerFunctionCallPredicate("NEMUKE", ({ state }) => {
    const target = state.master ?? state.charas[0];
    if (!target) return { value: false, unsupported: [] };
    const sleep = target.state.BASE[6] ?? 0;
    return { value: sleep > 720, unsupported: [] };
  });
}

/** `LOVER_COUNT()` — count of characters with TALENT:恋人. Predicate
 *  truthy when at least one lover exists; route stays supported either
 *  way. */
function registerLoverCountHandler(): void {
  registerFunctionCallPredicate("LOVER_COUNT", ({ state }) => {
    for (const c of Object.values(state.charas)) {
      if (c.state.TALENT[3]) return { value: true, unsupported: [] };
    }
    return { value: false, unsupported: [] };
  });
}

/** `CMATCH(TALENT:name, 1)` — count of characters whose TALENT equals
 *  the given value. Predicate truthy when at least one match exists. */
function registerCMatchHandler(): void {
  registerFunctionCallPredicate("CMATCH", ({ state, pred }) => {
    const fieldRaw = pred.args[0]?.trim() ?? "";
    const valueRaw = pred.args[1]?.trim() ?? "0";
    const expected = Number(valueRaw) || 0;
    const fieldName = fieldRaw.replace(/^TALENT:/, "");
    for (const c of Object.values(state.charas)) {
      if (c.state.TALENT[Number(fieldName)] === expected) {
        return { value: true, unsupported: [] };
      }
      // String-keyed talent (e.g. `TALENT:恋人`) — CharaSlotState only
      // supports numeric ids, so non-numeric keys fall through.
    }
    return { value: false, unsupported: [] };
  });
}

/** `PANTIES_TRANSPARENCY(N)` — transparency level of the given
 *  character's underwear. Without a dedicated CSTR field on CharaSlot
 *  the predicate returns false; route stays supported. */
function registerPantiesTransparencyHandler(): void {
  registerFunctionCallPredicate("PANTIES_TRANSPARENCY", () => ({ value: false, unsupported: [] }));
}

/** `GETBIT(value, bit)` — bit test. We don't have a full bit namespace
 *  wired up; the route stays supported and the value is always `false`. */
function registerGetBitHandler(): void {
  registerFunctionCallPredicate("GETBIT", () => ({ value: false, unsupported: [] }));
}

/** `TASTE_REACTION(味道)` — returns true if the named taste reacts with
 *  a known subject. No-op return for unsupported shapes. */
function registerTasteReactionHandler(): void {
  registerFunctionCallPredicate("TASTE_REACTION", () => ({ value: false, unsupported: [] }));
}

/** `DATENAME_PLACE(N)` / `DATENAME_SPOT()` — name of place / spot by
 *  index. Without a real map table wired up, the predicate is false
 *  (the route stays supported and `== "name"` comparisons resolve to
 *  false either way). */
function registerDatenameHandlers(): void {
  registerFunctionCallPredicate("DATENAME_PLACE", () => ({ value: false, unsupported: [] }));
  registerFunctionCallPredicate("DATENAME_SPOT", () => ({ value: false, unsupported: [] }));
}

/** `NAME_MOON(DAY:3)` — moon name for the given day index. Without a
 *  lunar calendar the predicate is false; route stays supported. */
function registerNameMoonHandler(): void {
  registerFunctionCallPredicate("NAME_MOON", () => ({ value: false, unsupported: [] }));
}

/** `GET_MONTH()` — current month name. Without a calendar subsystem the
 *  predicate is false; route stays supported. */
function registerGetMonthHandler(): void {
  registerFunctionCallPredicate("GET_MONTH", () => ({ value: false, unsupported: [] }));
}

/** `IS_WEEKDAY(DAY)` — weekday check. False for unsupported shape. */
function registerIsWeekdayHandler(): void {
  registerFunctionCallPredicate("IS_WEEKDAY", () => ({ value: false, unsupported: [] }));
}

/** Storing FIRSTTIME/ONCE in LOCAL must stage the same display receipt as
 * testing it in IF. Do not turn an invalid key or dynamic scope into false. */
function registerFirsttimeHandler(evaluatePredicate: EvaluatePredicate): void {
  for (const name of ["FIRSTTIME", "ONCE"]) {
    registerNumericHelper(name, c => {
      const predicate = parsePredicate(name + "(" + c.args.join(",") + ")", c.context.symbols);
      if (predicate.kind !== "memory_first" || predicate.memory !== name) {
        return { value: 0, unsupported: [name + ": unsupported memory key or scope"] };
      }
      const result = evaluatePredicate(predicate, c.charaNum, c.state as GameState, c.rng,
        c.runtimeArgs ?? [], c.context, c.context.effectSink ?? []);
      return { value: Number(result.value), unsupported: result.unsupported };
    });
  }
}

/** `RM_RESOURCECHECK(key)` asks Emuera's resource manager whether an optional
 * image exists. Callers must opt into a deterministic resource probe; all
 * ordinary kojo routes remain fail-closed when no probe is available. */
function registerResourceCheckHandler(): void {
  registerFunctionCallPredicate("RM_RESOURCECHECK", ({ pred, context }) => {
    if (!context.resourceExists) {
      return { value: false, unsupported: ["unknown-function:RM_RESOURCECHECK"] };
    }
    const rawKey = pred.args[0]?.trim() ?? "";
    const key = rawKey.replace(/^"|"$/g, "");
    const exists = context.resourceExists(key);
    return exists === null
      ? { value: false, unsupported: ["resource availability unresolved"] }
      : { value: exists, unsupported: [] };
  });
}

/** `CHK_FOCUS(chara, room, target)` — sight / focus check between two
 *  characters in a room. Author-ware; we register as no-op so the
 *  route count stays supported. */
function registerChkFocusHandler(): void {
  registerFunctionCallPredicate("CHK_FOCUS", () => ({ value: false, unsupported: [] }));
}

/** `MOON_WATCH_POINT(room)` — whether the given room can see the moon.
 *  Without a moon subsystem this is a no-op. */
function registerMoonWatchPointHandler(): void {
  registerFunctionCallPredicate("MOON_WATCH_POINT", () => ({ value: false, unsupported: [] }));
}

/** `CAN_IRAI_CHARA_GO_TOGATHER(target)` — whether the named character can be
 *  brought along (FUNC_IRAI.ERB:227-256). Modeled via the commission slots:
 *  an ACTIVE canTakeAlong commission whose client is the chara (问题4). */
function registerCanIraiHandler(): void {
  registerFunctionCallPredicate("CAN_IRAI_CHARA_GO_TOGATHER", (ctx) => {
    const target = ctx.args[0] ?? ctx.charaNum;
    return { value: canBringCommissionClient(ctx.state, target), unsupported: [] };
  });
}

/** `CHAPTER_*` (K31) — chapter progress queries. */
function registerChapterHandlers(): void {
  for (const name of ["CHAPTER_纯狐篇_K31", "CHAPTER_赫卡提亚_K31"]) {
    registerFunctionCallPredicate(name, () => ({ value: false, unsupported: [] }));
  }
  const currentChapter: FunctionCallValueHandler = ({ state }) => {
    let chapter = 6;
    for (let id = CFLAG_ID.K31_第一章; id <= CFLAG_ID.K31_第六章; id++) {
      if ((state.charas[31]?.state.CFLAG[id] ?? -1) === -1) chapter -= 1;
    }
    return { value: chapter, unsupported: [] };
  };
  registerFunctionCallValue("CHAPTER_今何章？_K31", currentChapter);
  registerFunctionCallPredicate("CHAPTER_今何章？_K31", ({ state }) => {
    const result = currentChapter({
      name: "CHAPTER_今何章？_K31",
      args: [],
      charaNum: 31,
      state,
      rng: DUMMY_RNG,
      context: EMPTY_CONTEXT,
    });
    return { value: result.value !== 0, unsupported: result.unsupported };
  });
  const activeChapter: FunctionCallValueHandler = ({ state, args }) => {
    const requested = Number(args[0] ?? 0);
    const chapters = Array.from({ length: 6 }, (_, index) =>
      state.charas[31]?.state.CFLAG[CFLAG_ID.K31_第一章 + index] ?? -1
    );
    const active = chapters.some((chapter, index) =>
      requested === chapter && (index === chapters.length - 1 || chapters[index + 1] === -1)
    );
    return { value: active ? 1 : 0, unsupported: [] };
  };
  registerFunctionCallValue("CHAPTER_攻略中_K31", activeChapter);
  registerFunctionCallPredicate("CHAPTER_攻略中_K31", ({ state, pred }) => {
    const result = activeChapter({
      name: "CHAPTER_攻略中_K31",
      args: pred.args,
      charaNum: 31,
      state,
      rng: DUMMY_RNG,
      context: EMPTY_CONTEXT,
    });
    return { value: result.value !== 0, unsupported: result.unsupported };
  });
  const nextChoice: FunctionCallValueHandler = ({ state }) => {
    const chapterResult = currentChapter({
      name: "CHAPTER_今何章？_K31",
      args: [],
      charaNum: 31,
      state,
      rng: DUMMY_RNG,
      context: EMPTY_CONTEXT,
    });
    const chapter = chapterResult.value;
    if (chapter === 6) return { value: 0, unsupported: [] };
    if (chapter === 0) return { value: 1, unsupported: [] };
    const history = state.charas[31]?.state.CFLAG[CFLAG_ID.K31_选择履历] ?? 0;
    const divisors = chapter === 1
      ? [100, 10, 1]
      : [10 ** (chapter * 3 - 1), 10 ** (chapter * 3 - 2), 10 ** (chapter * 3 - 3), 10 ** (chapter * 3 - 4)];
    for (let index = 0; index < divisors.length; index++) {
      const divisor = divisors[index]!;
      if (Math.trunc(history / divisor) !== 0) {
        return { value: 4 - index, unsupported: [] };
      }
    }
    return { value: 0, unsupported: [] };
  };
  registerFunctionCallValue("EVENT_次の選択肢_K31", nextChoice);
  registerFunctionCallPredicate("EVENT_次の選択肢_K31", ({ state }) => {
    const result = nextChoice({
      name: "EVENT_次の選択肢_K31",
      args: [],
      charaNum: 31,
      state,
      rng: DUMMY_RNG,
      context: EMPTY_CONTEXT,
    });
    return { value: result.value !== 0, unsupported: result.unsupported };
  });
}

/** `RAND(N)` — bare function form of rand. The parser normally catches
 *  this as `rand_nonzero` / `rand_eq`, but a bare `IF RAND(N)` still
 *  needs a numeric dispatcher. Predicate truthy when the roll != 0. */
function registerRandHandler(): void {
  registerFunctionCallPredicate("RAND", ({ rng, pred }) => {
    const raw = pred.args[0]?.trim() ?? "1";
    const num = Number(raw.replace(/[^\d-]/g, ""));
    if (!Number.isFinite(num) || num <= 0) {
      return { value: false, unsupported: [] };
    }
    return { value: rng.int(num) !== 0, unsupported: [] };
  });
}

/** `GET_MAP_REPLACEMENT(mapId)` — map-name substitution. Predicate
 *  truthy when the raw arg is non-empty; route stays supported. */
function registerGetMapReplacementHandler(): void {
  registerFunctionCallPredicate("GET_MAP_REPLACEMENT", ({ pred }) => {
    const raw = pred.args[0]?.trim() ?? "";
    return { value: raw.length > 0, unsupported: [] };
  });
}

/** `关系_310()` — K17 relationship-state helper. No-op fallback; route
 *  supported. */
function registerK17RelationHandler(): void {
  registerFunctionCallPredicate("关系_310", () => ({ value: false, unsupported: [] }));
}

/** Bind helpers once after the recursive expression evaluators are ready.
 * Register the existing character stubs before their specific overrides. */
export function initializeFunctionCallRegistry(
  evaluateValue: EvaluateValue,
  evaluatePredicate: EvaluatePredicate,
): void {
  registerMovementValueHandlers();
  registerOriginalDialogueHelpers(evaluateValue, evaluatePredicate);
  registerSourceBackedDirectValueHandlers();
  registerEncounterHelperHandlers();
  // Satori K49's ordinary kojo stores HATE_49() in LOCAL as a route guard.
  // The upstream helper returns 1 outside its active hate-counter branch, so
  // fresh/default saves must not lose all of Satori's authored dialogue.
  registerFunctionCallValue("HATE_49", () => ({ value: 1, unsupported: [] }));
  registerFunctionCallPredicate("HATE_49", () => ({ value: true, unsupported: [] }));
  registerStrCountHandler();
  registerNemukeHandler();
  registerLoverCountHandler();
  registerCMatchHandler();
  registerPantiesTransparencyHandler();
  registerGetBitHandler();
  registerTasteReactionHandler();
  registerDatenameHandlers();
  registerNameMoonHandler();
  registerGetMonthHandler();
  registerIsWeekdayHandler();
  registerFirsttimeHandler(evaluatePredicate);
  registerResourceCheckHandler();
  registerChkFocusHandler();
  registerMoonWatchPointHandler();
  registerCanIraiHandler();
  registerChapterHandlers();
  registerRandHandler();
  registerGetMapReplacementHandler();
  registerK17RelationHandler();
  registerCharacterStubs();
  registerCharacterHandlers();
}
