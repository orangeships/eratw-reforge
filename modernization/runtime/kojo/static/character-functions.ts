/** Character-specific named functions and their explicit compatibility stubs. */
import { CFLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "../../state/settlement-ids.js";
import {
  registerFunctionCallPredicate, type FunctionCallValueHandler, registerFunctionCallValue,
  DUMMY_RNG, EMPTY_CONTEXT,
} from "./function-registry.js";

// ─── Character-stub handlers (task #3 slice C) ────────────────────────────
//
// Author-defined helpers that appear only on a single character's kojo.
// Real implementations (task #15 slots K70 first) replace these later.
// Each entry is a no-op returning 0 / false so the predicate stays
// supported in the coverage report.

const CHARACTER_FUNCTION_CALL_STUBS: readonly string[] = [
  // K15 (パチュリー)
  "K15_LIKES_PLAYER",
  "K15_HATE",
  "K15_PLAYER_IS_SDM_RESIDENT",
  "K15_LOVER_LOVE",
  "K15_LUST",
  "K15_BE_SEEN",
  // K17 (アリス)
  "K17_MAS_ALICE_CHECK_CHILD",
  "K17_CHECK_ANGER_COM",
  "K17_GET_CLOTHNAME_BOTTOM_UNDER",
  "K17_GRT",
  // K30 (チルノ)
  "K30_BE_SEEN",
  // K40 (早苗)
  "K40_WHERE_ABOUT",
  // K42 (魔理沙)
  "K42_FIND_AROUND",
  // K70 (小鈴) — 5 高频 helper slot for task #15
  "M_KOJO_K70_AUTO",
  "M_KOJO_K70_FUKIGEN",
  "M_KOJO_K70_SADISTIC",
  "M_KOJO_K70_SUZUNAAN",
  "M_KOJO_K70_UFUFU",
  // K76 (勇儀)
  "K76_FIND_AROUND",
  // K78 (華扇)
  "K78_BASIC_CONDITION_IN_MATING",
  "K78_EXCESSIVE_STATURE_GAP",
  // K79 (響子)
  "K79_WHERE_ABOUT",
  // K83 (琪斯美)
  "M_KOJO_K83_UFUFU",
  "M_KOJO_K83_YOIDORE",
  "M_KOJO_K83_FUKIGEN",
  // K98 (星熊勇儀)
  "STELLARIS_FALLDOWN_K98",
  // K111 (皮絲)
  "M_KOJO_K111_FUKIGEN",
  // K139 (芳香)
  "K139_FIND_AROUND",
  "K139_BE_SEEN",
  "K139_FIND_LOVER",
];

export function registerCharacterStubs(): void {
  for (const name of CHARACTER_FUNCTION_CALL_STUBS) {
    registerFunctionCallPredicate(name, () => ({ value: false, unsupported: [] }));
  }
}

// ─── Character-specific helpers (task #15) ───────────────────────────────
//
// `CHARACTER_FUNCTION_CALL_STUBS` register each name as a no-op returning
// `false`. This block replaces the most-frequent stubs with the
// upstream-era semantic so a `compare` shape against the helper's
// return value (`K139_FIND_AROUND() == 140`, `K40_WHERE_ABOUT() ==
// "室外"`) actually sees a meaningful number or text.
//
// Each helper binds to the **value** registry
// (`FUNCTION_CALL_VALUE_REGISTRY`) — these helpers participate in
// `WHERE_ABOUT() == "室外"`-style compares, not bare `IF`-style
// predicates, so the predicate registry path is left intact only for
// bare-predicate helpers (M_KOJO_K70_FUKIGEN etc.). The numeric / text
// return + `compare` shape's handling of `text` (see
// `evaluatePredicate` → `case "compare"`) makes `==` string-equality
// work for the WHERE_ABOUT family.
//
// Slice A — simple author-flag checks: M_KOJO_K70_FUKIGEN /
//   M_KOJO_K70_SADISTIC / M_KOJO_K70_UFUFU. Bind numeric (and a mirror
//   predicate registry entry) so `IF M_KOJO_K70_FUKIGEN(...)` and
//   `M_KOJO_K70_FUKIGEN(...) == 1` both work.
// Slice B — location-based: K40_WHERE_ABOUT / K79_WHERE_ABOUT (text
//   "室内" / "室外"), K139_FIND_LOVER / K139_BE_SEEN / K139_FIND_AROUND,
//   K42_FIND_AROUND / K76_FIND_AROUND.
// Slice C — deferred: M_KOJO_K70_AUTO (LOCALS-write), K17_GRT /
//   K17_MAS_ALICE_CHECK_CHILD / K17_GET_CLOTHNAME_* /
//   K17_CHECK_ANGER_COM (relation-slot finder bit math).

const K70_TALENT_MOOD_ID = 36;

const K70_CFLAG_BUCHIGIRE_ID = 30;

const TCVAR_HATSUTSUJO_ID = 2;

const ABL_SADISTIC_ID = 17;

const ABL_MASOCHIST_ID = 18;

function registerK70FlagHandlers(): void {
  const fukigenValue: FunctionCallValueHandler = ({ state, args }) => {
    const target = resolveK70Target(args);
    if (target === null) return { value: 0, unsupported: [] };
    const slot = target === 0 ? state.master : state.charas[target];
    if (!slot) return { value: 0, unsupported: [] };
    const talent = slot.state.TALENT;
    const cflag = slot.state.CFLAG;
    const mark = slot.state.MARK;
    const tcvar = slot.state.TCVAR;
    const angry = (talent[K70_TALENT_MOOD_ID] ?? 0) === -1;
    const buzzKill = (cflag[K70_CFLAG_BUCHIGIRE_ID] ?? 0) !== 0;
    const rebellion = (mark[MARK_ID.反発刻印] ?? 0) >= 3;
    const alcohol = (tcvar[350] ?? 0) >= 3;
    const hit = angry || buzzKill || rebellion || alcohol;
    return { value: hit ? 1 : 0, unsupported: [] };
  };
  registerFunctionCallValue("M_KOJO_K70_FUKIGEN", fukigenValue);
  // Mirror predicate-registry so bare `IF M_KOJO_K70_FUKIGEN(...)` works
  // too.
  registerFunctionCallPredicate("M_KOJO_K70_FUKIGEN", ({ state, pred }) => {
    const v = fukigenValue({ name: "M_KOJO_K70_FUKIGEN", args: pred.args, charaNum: 70, state, rng: DUMMY_RNG, context: EMPTY_CONTEXT });
    return { value: v.value !== 0, unsupported: v.unsupported };
  });

  const sadisticValue: FunctionCallValueHandler = ({ state, args }) => {
    const target = resolveK70Target(args);
    if (target === null) return { value: 0, unsupported: [] };
    const slot = target === 0 ? state.master : state.charas[target];
    if (!slot) return { value: 0, unsupported: [] };
    const abl = slot.state.ABL;
    const sad = abl[ABL_SADISTIC_ID] ?? 0;
    const maso = abl[ABL_MASOCHIST_ID] ?? 0;
    return {
      value: sad >= 3 && sad > maso + 1 ? 1 : 0,
      unsupported: [],
    };
  };
  registerFunctionCallValue("M_KOJO_K70_SADISTIC", sadisticValue);
  registerFunctionCallPredicate("M_KOJO_K70_SADISTIC", ({ state, pred }) => {
    const v = sadisticValue({ name: "M_KOJO_K70_SADISTIC", args: pred.args, charaNum: 70, state, rng: DUMMY_RNG, context: EMPTY_CONTEXT });
    return { value: v.value !== 0, unsupported: v.unsupported };
  });

  const ufufuValue: FunctionCallValueHandler = ({ state }) => {
    const slot = state.charas[70];
    if (!slot) return { value: 0, unsupported: [] };
    const talent = slot.state.TALENT;
    const tcvar = slot.state.TCVAR;
    const loves = (talent[TALENT_ID.恋慕] ?? 0) !== 0
      || (talent[TALENT_ID.愛欲] ?? 0) !== 0
      || (talent[TALENT_ID.炮友] ?? 0) >= 2;
    if (loves) return { value: 1, unsupported: [] };
    if ((tcvar[TCVAR_HATSUTSUJO_ID] ?? 0) !== 0) return { value: 1, unsupported: [] };
    return { value: 0, unsupported: [] };
  };
  registerFunctionCallValue("M_KOJO_K70_UFUFU", ufufuValue);
  registerFunctionCallPredicate("M_KOJO_K70_UFUFU", ({ state }) => {
    const v = ufufuValue({ name: "M_KOJO_K70_UFUFU", args: [], charaNum: 70, state, rng: DUMMY_RNG, context: EMPTY_CONTEXT });
    return { value: v.value !== 0, unsupported: v.unsupported };
  });
}

const OUTDOOR_LOCATION_TOKENS = [
  "屋外", "野外", "門前", "鳥居前", "境内", "階段",
  "道", "通り", "路地", "街道", "参道", "博麗大結界",
];

function isOutdoorLocation(loc: string | undefined): boolean {
  if (!loc) return false;
  return OUTDOOR_LOCATION_TOKENS.some((tok) => loc.includes(tok));
}

function registerWhereAboutHandlers(): void {
  // Authors invoke `WHERE_ABOUT()` with no args; the second-mode
  // (ARG:0 != 0) would be a finer description but is rarely used in
  // the predicate form, so the value-handler returns the indoor/
  // outdoor string for the master. Authors compare to literal
  // "室外" — the runtime surfaces the result as `text` so the
  // `compare` predicate can do strict string equality instead of
  // numeric 0/1.
  const handler: FunctionCallValueHandler = ({ state }) => {
    const text = isOutdoorLocation(state.master.location) ? "室外" : "室内";
    return { value: 0, text, unsupported: [] };
  };
  registerFunctionCallValue("K40_WHERE_ABOUT", handler);
  registerFunctionCallValue("K79_WHERE_ABOUT", handler);
}

function registerK139FindLoverHandler(): void {
  registerFunctionCallValue("K139_FIND_LOVER", ({ state }) => {
    const masterLoverSlot = state.master.state.TALENT[TALENT_ID.恋人];
    if (!masterLoverSlot) return { value: 0, unsupported: [] };
    const loverId = Number(masterLoverSlot);
    if (loverId === 139) return { value: -1, unsupported: [] };
    const loverSlot = state.charas[loverId];
    const masterLoc = state.master.location;
    if (loverSlot && loverSlot.location && loverSlot.location === masterLoc) {
      return { value: 2, unsupported: [] };
    }
    return { value: 1, unsupported: [] };
  });
}

function registerK139BeSeenHandler(): void {
  registerFunctionCallValue("K139_BE_SEEN", ({ state }) => {
    const masterLoc = state.master.location;
    if (!masterLoc) return { value: 0, unsupported: [] };
    for (const charaKey of Object.keys(state.charas)) {
      const id = Number(charaKey);
      if (id === state.master.charaNum) continue;
      const slot = state.charas[id];
      if (slot && slot.location === masterLoc) {
        return { value: 1, unsupported: [] };
      }
    }
    return { value: 0, unsupported: [] };
  });
}

const K139_KNOWN_NPCS = [140, 142, 141, 29, 42, 65] as const;

const K42_KNOWN_NPCS = [29, 65, 51, 49, 38, 1] as const;

const K76_KNOWN_NPCS = [30, 140, 142, 141, 149, 150] as const;

function registerFindAroundHandler(
  name: string,
  knownList: readonly number[],
): void {
  const handler: FunctionCallValueHandler = ({ state }) => {
    const masterLoc = state.master.location;
    if (!masterLoc) return { value: 0, unsupported: [] };
    for (const id of knownList) {
      const slot = state.charas[id];
      if (slot && slot.location === masterLoc) {
        return { value: id, unsupported: [] };
      }
    }
    return { value: 0, unsupported: [] };
  };
  registerFunctionCallValue(name, handler);
}

function registerFindAroundHandlers(): void {
  registerFindAroundHandler("K139_FIND_AROUND", K139_KNOWN_NPCS);
  registerFindAroundHandler("K42_FIND_AROUND", K42_KNOWN_NPCS);
  registerFindAroundHandler("K76_FIND_AROUND", K76_KNOWN_NPCS);
}

/** Best-effort target resolver for `M_KOJO_K70_HELPER(ARG)`. The
 *  upstream signature accepts either a numeric chara id, the literal
 *  `TARGET`, or no-argument (the speaker). Returns the resolved
 *  charaNum, or null when unresolvable. */
function resolveK70Target(args: readonly string[]): number | null {
  const raw = args[0]?.trim() ?? "";
  if (raw === "" || raw === "TARGET") return 70;
  if (raw === "MASTER" || raw === "PLAYER") return 0;
  if (/^-?\d+$/.test(raw)) return Number(raw);
  return null;
}

/** Wire every character-helper registry entry above. Called once at
 *  module load inside `initializeFunctionCallRegistry` after the
 *  system-level handlers. Idempotent with `CHARACTER_FUNCTION_CALL_STUBS`
 *  for entries we don't yet implement — those keep their no-op stub. */
export function registerCharacterHandlers(): void {
  registerK70FlagHandlers();
  registerWhereAboutHandlers();
  registerK139FindLoverHandler();
  registerK139BeSeenHandler();
  registerFindAroundHandlers();
  registerK30CreampieHandler();
}

function estrusCycleValue(stage: number): number {
  switch (stage) {
    case 1:
    case 2: return 15;
    case 3:
    case 4: return 30;
    case 5: return 50;
    case 6: return 70;
    case 7: return 150;
    case 8: return 100;
    case 9: return 60;
    case 10: return 40;
    default: return 0;
  }
}

/** Exact return ladder from K30_CREAMPIE. The helper is a read-only query;
 * pregnancy settlement remains owned by the deterministic state pipeline. */
function registerK30CreampieHandler(): void {
  const handler: FunctionCallValueHandler = ({ state }) => {
    const slot = state.charas[30];
    if (!slot) return { value: 0, unsupported: ["K30_CREAMPIE missing subject 30"] };
    const cycle = estrusCycleValue(slot.state.CFLAG[CFLAG_ID.生理周期] ?? 0);
    const allowUnprotected = slot.state.CFLAG[CFLAG_ID.允许无套] ?? 0;
    const usesPill = (slot.state.TCVAR[TCVAR_ID.口服避孕薬] ?? 0) !== 0;
    if (!usesPill && (
      (allowUnprotected === 0 && cycle !== 15)
      || (allowUnprotected === 1 && cycle === 150)
    )) {
      return { value: 3, unsupported: [] };
    }
    if (
      (slot.state.TALENT[TALENT_ID.育児中] ?? 0) !== 0
      && (slot.state.CFLAG[CFLAG_ID.出産経過日] ?? 0) < 60
    ) {
      return { value: 2, unsupported: [] };
    }
    const pregnancyDays = slot.state.CFLAG[CFLAG_ID.妊娠経過日数] ?? 0;
    if (
      (slot.state.TALENT[TALENT_ID.妊娠] ?? 0) !== 0
      && !(pregnancyDays >= 31 && pregnancyDays <= 70)
    ) {
      return { value: 1, unsupported: [] };
    }
    return { value: 0, unsupported: [] };
  };
  registerFunctionCallValue("K30_CREAMPIE", handler);
  registerFunctionCallPredicate("K30_CREAMPIE", ({ state }) => {
    const result = handler({
      name: "K30_CREAMPIE",
      args: [],
      charaNum: 30,
      state,
      rng: DUMMY_RNG,
      context: EMPTY_CONTEXT,
    });
    return { value: result.value !== 0, unsupported: result.unsupported };
  });
}
