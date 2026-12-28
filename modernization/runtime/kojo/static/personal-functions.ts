/** Register original personal dialogue helpers with their source-specific guards. */
import { minorikoChange } from "../personal-voice.js";
import {
  eikiJobName, minorikoArmExposed, minorikoSweaty, sanaeEvent, TRAIN_BY_KOJO_NAME,
} from "../personal-dialogue.js";
import { MAXPANTS } from "../../state/panty-collection.js";
import { isWiseman } from "../../state/original-bond.js";
import { substituteKojoStateFormatters } from "../text-renderer.js";
import { getTflag, TFLAG_ID } from "../../state/tflag.js";
import {
  BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, MARK_ID, SAVEDATA_KEY, TALENT_ID, TCVAR_ID, TEQUIP_ID,
} from "../../state/settlement-ids.js";
import { progressKey, readKojoProgress, validKojoProgress } from "../../state/kojo-progress.js";
import {
  counterPersonality, eikiDialogueScore, eikiOutfit, eikiReaction, authoredVisit,
  inMountainBuilding, k15Bedroom, k15CohabitState, k15InPrivatePlace, k38Bracket, k111Earth,
  transitCount,
} from "../authored-conditions.js";
import { betweenTime } from "../../world/work/visit.js";
import { alcoholFace, alcoholIntoxication, alcoholPrice } from "../../state/alcohol.js";
import { locationToRoomId, roomIdToLocation } from "../../world/room-id-location.js";
import { KOJO_ITEM_TYPES } from "../formatter-data.generated.js";
import { ITEM_NAMES } from "../../state/item-names.generated.js";
import { dateTravelMinutes } from "../../world/date-travel-time.js";
import { shirahu } from "../../world/assemble-for-meal.js";
import { nudityCheckOf, charaHolidayOf, currentClothesSetOf } from "../../state/portrait-outfit-context.js";
import { estrusCategory } from "../../state/estrus-cycle.js";
import { isNoRainLocation } from "../../weather/region-system.js";
import { OMANEKIBEYA_ID } from "../../world/omaneki.js";
import { readTequip } from "../../state/tequip.js";
import { DEFAULT_KOJO_SYMBOLS, resolveKojoSymbol } from "../symbol-table.js";
import { findTouchTarget } from "../../state/touch-state.js";
import { relationOf } from "../../world/relation.js";
import type { GameState } from "../../state/game-state.js";
import {
  bathCheck, canManageHomeGarden, MAIN_MAP_ID, PLAYER_BASE_ENTRANCE_ROOM_ID, inHome,
  mapIdOfLocation,
} from "../../world/location-predicates.js";
import { isHeat, isGardenValid } from "../../state/incense.js";
import { eikiReplacement } from "../../state/eiki-collection.js";
import { ITEM_ID } from "../../state/items.js";
import { currentRegionWeather } from "../../weather/region-override.js";
import { timeZoneOf } from "../../world/time-of-day.js";
import { datePartyAt } from "../../world/date-party.js";
import { getUwakiHistory } from "../../state/uwaki.js";
import { festivalNow } from "../../world/calendar.js";
import { parsePredicate } from "../../../importer/kojo/parser.js";
import {
  hashResolvedString, type ValueEvaluation, type EvaluateValue, type EvaluatePredicate,
} from "./context.js";
import { readVar } from "./variables.js";
import {
  type FunctionCallValueHandler, registerFunctionCallValue, resolveValueSubject,
  resolveValueArgument, registerNumericHelper,
} from "./function-registry.js";

export function registerOriginalDialogueHelpers(
  evaluateValue: EvaluateValue,
  evaluatePredicate: EvaluatePredicate,
): void {
  const ok = (n: number | boolean): ValueEvaluation => ({ value: Number(n), unsupported: [] });
  const fail = (name: string): ValueEvaluation => ({ value: 0, unsupported: [name + ": missing context or unsupported arguments"] });
  const subjectOf = (c: Parameters<FunctionCallValueHandler>[0], defaultId?: number) => {
    const id = !c.args[0] && defaultId !== undefined ? defaultId
      : resolveValueArgument(c.args[0], 0, c.runtimeArgs, c.charaNum, c.state, c.context);
    return id === null ? undefined : id === 0 ? c.state.master : c.state.charas[id];
  };
  // Location queries re-use the predicates that own the corresponding actions.
  const currentPosition = (args: readonly string[]) =>
    args.length === 1 && /^(?:CFLAG:(?:MASTER|PLAYER|0):(?:現在位置|当前位置)|ROOM)$/.test(args[0]!);
  registerNumericHelper("家庭菜園可", c => currentPosition(c.args)
    ? ok(canManageHomeGarden(c.state)) : fail(c.name));
  registerNumericHelper("DATE_PARTY", c => currentPosition(c.args)
    ? ok(datePartyAt(c.state.master.location, c.state)) : fail(c.name));
  registerNumericHelper("IS_NO_RAIN", c => c.args.length === 1 && /^AT_AREA\((MASTER|PLAYER|0)\)$/.test(c.args[0]!)
    ? ok(isNoRainLocation(c.state.master.location)) : fail(c.name));
  registerNumericHelper("PLACE_SENTO", c => {
    if (!currentPosition(c.args)) return fail(c.name);
    const id = locationToRoomId(c.state.master.location);
    return id === null ? fail(c.name) : ok(id === 223 ? 2 : id === 934 ? 9 : 0);
  });
  registerNumericHelper("TIME_REQUIRED", c => {
    if (c.args.length !== 2 || c.args.some(n => !/^\d+$/.test(n))) return fail(c.name);
    const minutes = dateTravelMinutes(Number(c.args[0]), Number(c.args[1]), c.state, c.state.dateSession?.partner ?? c.charaNum);
    return minutes === null ? fail(c.name) : ok(minutes);
  });
  for (const name of ["GET_ENTRANCE", "ROAD_TO"]) registerNumericHelper(name, c => {
    const home = c.state.homeLocation ?? c.state.master.homeLocation;
    const base = home ? mapIdOfLocation(home) : MAIN_MAP_ID;
    const raw = c.args[0];
    const map = raw === "MAIN_MAP" ? base : raw && /^\d+$/.test(raw) ? Number(raw) : null;
    if (c.args.length !== 1 || map === null || map < 0 || map > 11) return fail(name);
    if (name === "ROAD_TO") return ok(map * 100 + 97);
    if (base === null) return fail(name);
    const entrance = base === map ? PLAYER_BASE_ENTRANCE_ROOM_ID[map] : map * 100 + 10;
    return entrance === undefined ? fail(name) : ok(entrance);
  });
  registerNumericHelper("NUDITYCHECK", c => {
    const slot = subjectOf(c);
    return c.args.length === 1 && slot ? ok(nudityCheckOf(slot)) : fail(c.name);
  });
  registerNumericHelper("MASTER_BODY_K40", c => {
    if (c.args.length) return fail(c.name);
    const trait = c.state.master.state.TALENT;
    const build = trait[TALENT_ID.体型] ?? 0;
    return ok(build < 0 ? -1 : build === 0 && trait[TALENT_ID.性別] !== 2 ? 0 : 1);
  });
  registerNumericHelper("K77_KNOW_WEIRDTEA", c => {
    const slot = c.state.charas[77];
    if (c.charaNum !== 77 || !slot || c.args.length) return fail(c.name);
    const attempts = slot.state.CFLAG[CFLAG_ID.K77_特殊茶次数] ?? 0;
    const known = slot.state.CFLAG[CFLAG_ID.K77_识破次数] ?? 0;
    if (![attempts, known].every(n => Number.isSafeInteger(n) && n >= 0 && n < 1e6)) return fail(c.name);
    // The source reads COUNT (outer loop) rather than TEA_COUNT. A direct
    // COM has no surrounding loop, so only KNOWING_COUNT is a forced pass.
    if (known >= 5) return ok(true);
    const trait = slot.state.TALENT;
    const bonus = trait[TALENT_ID.恋人] || trait[TALENT_ID.恋慕] ? 3
      : trait[TALENT_ID.思慕] || trait[TALENT_ID.炮友] ? 2 : trait[TALENT_ID.愛欲] ? 0 : 1;
    if (!bonus) return ok(false);
    const prob = () => known >= attempts || 1 + c.rng.int(attempts + bonus) > attempts - known;
    return ok(prob() && (!c.state.master.state.TALENT[TALENT_ID.調合知識] || prob()));
  });
  registerNumericHelper("K30_KIMESEKU", c => {
    const slot = c.state.charas[30];
    if (!slot || c.charaNum !== 30 || c.args.length) return fail(c.name);
    const { CFLAG, TALENT, MARK } = slot.state;
    // Reject only on necessary conditions. The optional interactive scene
    // needs a separate answer before any item or action can be committed.
    if ((!CFLAG[CFLAG_ID.诶嘿嘿] && (c.state.items?.[ITEM_ID.媚薬] ?? 0) < 2)
      || (TALENT[TALENT_ID.心情] ?? 0) < 0 || MARK[MARK_ID.反発刻印] || !TALENT[TALENT_ID.恋慕]
      || c.state.flagStore[FLAG_ID.潜伏] || CFLAG[CFLAG_ID.妊娠自覚状態]
      || (CFLAG[CFLAG_ID.信頼度] ?? 0) < 2000 || !charaHolidayOf(slot, c.state.time.tickValue % 1440, false)
      || eikiOutfit(c.state, slot)) return ok(false);
    return fail(c.name);
  });
  registerNumericHelper("K77_PROB", c => {
    if (c.args.length !== 2 || c.args.some(n => !/^\d{1,6}$/.test(n))) return fail(c.name);
    const wins = Number(c.args[0]), count = Number(c.args[1]);
    if (!count) return fail(c.name);
    return ok(wins >= count || 1 + c.rng.int(count) > count - wins);
  });
  registerNumericHelper("K88_KYOKO_DIFF_BODYSIZE", c => {
    if (c.args.length > 2) return fail(c.name);
    const first = subjectOf(c, c.charaNum);
    const secondId = !c.args[1] || c.args[1] === "-1" ? 0
      : resolveValueSubject(c.args[1], c.charaNum, c.state, c.context);
    const second = secondId === null ? undefined : secondId === 0 ? c.state.master : c.state.charas[secondId];
    return first && second ? ok((second.state.TALENT[TALENT_ID.体型] ?? 0) - (first.state.TALENT[TALENT_ID.体型] ?? 0)) : fail(c.name);
  });
  registerNumericHelper("K142_APHRODISIAC_SALIVA", c => {
    const slot = c.state.charas[142];
    if (c.args.length || !slot) return fail(c.name);
    const setting = slot.state.CFLAG[CFLAG_ID.K142_唾液设定];
    if (setting !== 1) return ok(setting === 2);
    const nonhuman = evaluateValue({ kind: "is_nonhuman", subject: { kind: "number", value: 0 } },
      c.charaNum, c.state, c.rng, c.runtimeArgs ?? [], c.context);
    return nonhuman.unsupported.length ? nonhuman : ok(!nonhuman.value);
  });
  registerNumericHelper("K60_PARSEE_TOO_JEALOUS_FOR_SEX", c => {
    const slot = c.state.charas[60];
    if (c.args.length || !slot) return fail(c.name);
    const { TALENT: traits, MARK: marks, CFLAG: flags } = slot.state;
    const virgin = ((traits[TALENT_ID.性別] ?? 0) & 1) && traits[TALENT_ID.処女];
    if (traits[TALENT_ID.恋慕] || marks[MARK_ID.快楽刻印] === 3 || isHeat(c.state, slot) ||
        ((flags[CFLAG_ID.K60_临时许可] ?? 0) & 1) || virgin) return ok(false);
    // K60_2_functions:3863–3887 tests !THINKS_IS_VIRGIN again with OR.
    // The outer guard proves it, but the original still draws resistance.
    c.rng.int(100);
    return ok([0, 1].includes(flags[CFLAG_ID.K60_崩溃] ?? 0));
  });
  registerNumericHelper("K60_PUBIC_HAIR_IS_HAIRY", c => {
    const slot = c.state.charas[60];
    return !c.args.length && slot ? ok([1, 2, 5].includes(slot.state.CFLAG[CFLAG_ID.K60_体毛设定] ?? 0)) : fail(c.name);
  });
  registerNumericHelper("K60_YOU_ARE_CHEATING_ON_YOUR_LOVER_WITH_PARSEE", c => {
    const player = c.state.master.state.TALENT;
    const parsee = c.state.charas[60];
    if (c.args.length || !parsee) return fail(c.name);
    if (!player[TALENT_ID.恋人] || player[TALENT_ID.左拥右抱] || parsee.state.TALENT[TALENT_ID.恋人] ||
        !shirahu(c.state, parsee)) return ok(false);
    return ok(Object.values(c.state.charas).some(slot => slot.charaNum > 0 &&
      slot.state.TALENT[TALENT_ID.恋人] && getUwakiHistory(c.state, slot.charaNum, 60) !== 2));
  });
  registerFunctionCallValue("ESTRUS_CATEGORY", c => {
    const slot = subjectOf(c);
    if (!slot || !c.args.length || c.args.length > 2 || !/^-?\d{1,6}$/.test(c.args[1] ?? "0")) return fail(c.name);
    const text = slot.state.TCVAR[TCVAR_ID.強制排卵] ? "排卵诱发剂生效中" :
      estrusCategory(slot.state.CFLAG[CFLAG_ID.生理周期], Number(c.args[1] ?? 0));
    return { text, value: hashResolvedString(text), unsupported: [] };
  });
  registerFunctionCallValue("GET_JOBNAME", c => {
    if (c.args.length !== 1 || subjectOf(c)?.charaNum !== 30) return fail(c.name);
    const text = eikiJobName(c.state.time.tickValue);
    return { text, value: hashResolvedString(text), unsupported: [] };
  });
  registerFunctionCallValue("NAME_FROM_PLACE", c => {
    if (c.args.length < 1 || c.args.length > 2 || c.args.some(arg => /[%\r\n]/.test(arg))) return fail(c.name);
    const token = "%NAME_FROM_PLACE(" + c.args.join(",") + ")%";
    const text = substituteKojoStateFormatters(token, c);
    return text === token ? fail(c.name) : { text, value: hashResolvedString(text), unsupported: [] };
  });
  registerNumericHelper("BETWEENTIME", c => {
    const minute = (expression: string | undefined): number | null => {
      if (!expression) return null;
      let result = 0;
      for (const term of expression.split(/\s*\+\s*/)) {
        if (/^\d{1,4}$/.test(term)) { result += Number(term); continue; }
        const match = /^CFLAG:(?:(\d+|TARGET|MASTER):)?(起床時間|来訪時間|帰宅時間|就寝時間|清醒劑)$/.exec(term);
        if (!match) return null;
        const subject = resolveValueSubject(match[1], c.charaNum, c.state, c.context);
        const slot = subject === null ? null : subject === 0 ? c.state.master : c.state.charas[subject];
        if (!slot) return null;
        result += slot.state.CFLAG[CFLAG_ID[match[2] as keyof typeof CFLAG_ID]] ?? 0;
      }
      return result;
    };
    const a = minute(c.args[0]), b = minute(c.args[1]);
    return c.args.length === 2 && a !== null && b !== null
      ? ok(betweenTime(a, b, c.state.time.tickValue % 1440)) : fail(c.name);
  });
  registerNumericHelper("VISIT", c => {
    const slot = subjectOf(c);
    return slot && c.args.length === 1 ? ok(authoredVisit(c.state, slot)) : fail(c.name);
  });
  registerNumericHelper("IN_HOME", c => {
    // IN_HOME() passes ARG=0. MINROOM() is MAIN_MAP * 100 + 1.
    if (!c.args.length || c.args[0] === "0") return ok(0);
    const room = c.args.length === 1 && /^\d+$/.test(c.args[0]!) ? roomIdToLocation(Number(c.args[0])) : null;
    return room ? ok(inHome(room)) : fail(c.name);
  });
  registerNumericHelper("IS_IN_BUILDING", c => {
    const subject = resolveValueSubject(c.args[1] || "MASTER", c.charaNum, c.state, c.context);
    const slot = subject === null ? null : subject === 0 ? c.state.master : c.state.charas[subject];
    const room = slot && locationToRoomId(slot.location);
    if (!room || c.args.length > 2 || !/^(?:811|830|831|854)$/.test(c.args[0] ?? "")) return fail(c.name);
    const result = inMountainBuilding(c.state, Number(c.args[0]), room);
    return result === null ? fail(c.name) : ok(result);
  });
  registerNumericHelper("CHECK_CHARA", c => {
    const slot = c.args[0] === "CHR" ? c.state.charas[c.context.vm?.namedLocals?.CHR ?? -1] : subjectOf(c);
    if (!slot || !c.args.length || c.args.length > 2) return fail(c.name);
    const talent = slot.state.TALENT;
    switch (c.args[1] ?? '"存在"') {
      case '"存在"': return ok(!slot.state.CFLAG[CFLAG_ID.出禁]);
      case '"陥落"': return ok([TALENT_ID.思慕, TALENT_ID.恋慕, TALENT_ID.愛欲, TALENT_ID.恋人, TALENT_ID.炮友].some(id => !!talent[id]));
      case '"人类"': return ok(talent[TALENT_ID.人类] ?? 0);
      case '"妖怪"': return ok(talent[TALENT_ID.妖怪] ?? 0);
      case '"蓬莱人"': return ok(talent[TALENT_ID.追加種族] === 4);
      default: return fail(c.name);
    }
  });
  for (const [helper, owner] of [
    ["CIRNO_CHECKPANTS", 14], ["K15_CHECK_STOLEN_PANTIES", 15], ["K17_CHECK_输送胖次", 17], ["K43_CHECK_STOLEN_PANTIES", 43],
  ] as const) registerNumericHelper(helper, c => {
    const id = c.args.length === 0 ? owner :
      resolveValueArgument(c.args[0], 0, c.runtimeArgs, c.charaNum, c.state, c.context);
    return id !== null && id > 0 && id < 200 && c.args.length <= 1 ? ok(transitCount(c.state, id)) : fail(c.name);
  });
  registerNumericHelper("K15_NUMBER_OF_PEOPLE", c => !c.args.length
    ? ok(Object.values(c.state.charas).filter(s => s.location === c.state.master.location).length) : fail(c.name));
  registerNumericHelper("K15_SAME_LOCATION_AS", c => {
    const who = subjectOf(c);
    return c.args.length === 1 && who && c.state.charas[15] ? ok(who.location === c.state.charas[15].location) : fail(c.name);
  });
  for (const [name, fn] of [["K15_BED_ROOM", k15Bedroom], ["K15_COHABIT_STATE", k15CohabitState]] as const) {
    registerNumericHelper(name, c => {
      const n = !c.args.length ? fn(c.state) : null;
      return n === null ? fail(c.name) : ok(n);
    });
  }
  registerNumericHelper("K15_IN_PRIVATE_PLACE", c => {
    const result = !c.args.length ? k15InPrivatePlace(c.state) : null;
    return result === null ? fail(c.name) : ok(result);
  });
  registerNumericHelper("K15_PLAYER_LOVER_REMILIA", c => c.state.charas[16] && !c.args.length
    ? ok(c.state.charas[16].state.TALENT[TALENT_ID.恋人] ?? 0) : fail(c.name));
  registerNumericHelper("关系_514", c => {
    const owner = c.state.charas[38];
    const subject = c.args[0] === "0" ? owner : subjectOf(c, 38);
    return owner && subject && c.args.length <= 1 ? ok(k38Bracket(owner, subject)) : fail(c.name);
  });
  registerNumericHelper("素質計算", c => {
    const slot = subjectOf(c);
    return slot && c.args.length === 1 ? ok(counterPersonality(slot, c.state.master)) : fail(c.name);
  });
  registerNumericHelper("K76_DRUNK", c => c.state.charas[76] && !c.args.length
    ? ok(alcoholIntoxication(c.state, 76)) : fail(c.name));
  registerNumericHelper("K30_NIGHT_PIECE", c => {
    const pending = c.state.charas[30]?.state.TCVAR[TCVAR_ID.K30_保管] ?? 0;
    const piece = c.charaNum === 30 && !c.args.length && pending < 0 ? eikiReplacement(c.state, c.rng) : null;
    return piece === null ? fail(c.name) : ok(piece);
  });
  registerNumericHelper("K30_TRY_HARASS", c => {
    const slot = c.state.charas[30];
    return !c.args.length && slot ? ok(eikiReaction(c.state, slot, c.state.turnContext?.selectCom ?? c.context.commandNo ?? 0, c.rng))
      : fail(c.name);
  });
  registerNumericHelper("K30_PUSH_DOWN", c => {
    const slot = c.state.charas[30];
    return !c.args.length && slot ? ok(eikiDialogueScore(c.state, slot, c.state.turnContext?.selectCom ?? c.context.commandNo ?? 0))
      : fail(c.name);
  });
  registerNumericHelper("TIME_PROGRESS", c => {
    const field = /^TCVAR:(?:(MASTER|TARGET|\d+|\[\[[^\]]+\]\]):)?(空腹時刻|甜点空腹時刻)$/.exec(c.args[0] ?? "");
    if (!field || c.args.length !== 1) return fail(c.name);
    const id = resolveValueSubject(field[1] ?? "TARGET", c.charaNum, c.state, c.context);
    if (id === null) return fail(c.name);
    const slot = id === 0 ? c.state.master : c.state.charas[id];
    const clock = field[2] === "空腹時刻" ? TCVAR_ID.空腹時刻 : TCVAR_ID.甜点空腹時刻;
    return slot ? ok(Math.max(0, c.state.time.tickValue - (slot.state.TCVAR[clock] ?? 0))) : fail(c.name);
  });
  registerFunctionCallValue("M_KOJO_K111_ONAYAMI_POT", c => {
    // K111_依頼.ERB:1425. The chosen positions are local scratch values.
    // Preserve both incorrect draws without allowing an unbounded retry.
    const vm = c.context.vm;
    if (c.charaNum !== 111 || !vm || !["6,14", "7,9", "1,9"].includes(c.args.join(","))) return fail(c.name);
    const [correct, wrong] = c.args.map(Number);
    const answer = c.rng.int(3) + 1;
    const good = c.rng.int(correct!) + 1;
    let previous = 0;
    for (let i = 1; i <= 3; i++) {
      let index = good;
      if (i !== answer) {
        index = c.rng.int(wrong!) + 11;
        for (let retry = 0; retry < 16 && previous === index; retry++) index = c.rng.int(wrong!) + 11;
        if (previous === index) index = 11 + ((index - 10) % wrong!);
        previous = index;
      }
      vm.result[10 + i] = index;
    }
    return ok(answer);
  });
  registerNumericHelper("M_KOJO_K111_HOUSE", c => {
    const subject = /^CFLAG:(MASTER|111|\[\[皮絲\]\]):現在位置$/.exec(c.args[0] ?? "");
    const owner = c.state.charas[111];
    const slot = subject?.[1] === "MASTER" ? c.state.master : owner;
    const room = slot && (locationToRoomId(slot.location) ?? slot.state.CFLAG[CFLAG_ID.現在位置]);
    if (!subject || !owner || !room || c.args.length !== 1) return fail(c.name);
    const home = owner.state.CFLAG[CFLAG_ID.初期位置] || (owner.homeLocation && locationToRoomId(owner.homeLocation));
    if (room === home) return ok(1);
    if (mapIdOfLocation(c.state.master.location) !== 10) return ok(room === OMANEKIBEYA_ID);
    return ok(room === 1016 ? 3 : room >= 1060 && room <= 1072 ? 2 : 0);
  });
  registerNumericHelper("M_KOJO_K111_EARTH", c => {
    if (c.args.length !== 1 || !/^CFLAG:(?:111|\[\[皮絲\]\]):現在位置$/.test(c.args[0]!)) return fail(c.name);
    const slot = c.state.charas[111];
    const room = slot && locationToRoomId(slot.location);
    return room ? ok(k111Earth(c.state, room)) : fail(c.name);
  });
  registerNumericHelper("K77_GETNO_ANOTHERONE", c => {
    const [limit = "2", self = "77"] = c.args;
    if (c.args.length > 2 || !/^\d+$/.test(limit) || !/^\d+$/.test(self)) return fail(c.name);
    if (Number(limit) < 2) return ok(0);
    const members = Object.values(c.state.charas).filter(slot => slot.location === c.state.master.location);
    return ok(members.slice(0, Number(limit)).find(slot => slot.charaNum !== Number(self))?.charaNum ?? 0);
  });
  registerFunctionCallValue("GET_DAY", c => {
    const day = !c.args.length || c.args[0] === "DAY" || c.args[0] === "0" ? c.state.time.dayIndex : Number(c.args[0]);
    return c.args.length <= 1 && Number.isSafeInteger(day) && day >= 0
      ? { value: 0, text: "日月火水木金土"[day % 7]!, unsupported: [] } : fail(c.name);
  });
  for (const fn of ["K17_GET_CLOTHNAME_TOP", "K17_GET_CLOTHNAME_TOP_UNDER", "K17_GET_CLOTHNAME_BOTTOM", "K17_GET_CLOTHNAME_BOTTOM_UNDER", "K17_AP_FINISH"]) {
    registerFunctionCallValue(fn, c => {
      const token = "%" + fn + "(" + c.args.join(",") + ")%";
      const text = substituteKojoStateFormatters(token, c);
      return text === token ? fail(c.name) : { value: 0, text, unsupported: [] };
    });
  }
  registerFunctionCallValue("ALCOHOL_FACE", c => {
    const slot = subjectOf(c);
    return slot && c.args.length === 1 ? { value: 0, text: alcoholFace(c.state, slot.charaNum), unsupported: [] } : fail(c.name);
  });
  registerNumericHelper("CHARA_HOLIDAY", c => {
    const slot = subjectOf(c);
    if (!slot || c.args.length > 2 || !/^[01]$/.test(c.args[1] ?? "0")) return fail(c.name);
    return ok(charaHolidayOf(slot, c.state.time.tickValue % 1440, c.args[1] === "1"));
  });
  registerNumericHelper("CURRENT_CLOTHES_SET", c => {
    const slot = subjectOf(c);
    if (!slot || c.args.length > 1) return fail(c.name);
    const temp = slot.state.CFLAG[CFLAG_ID.衣装一時変更] ?? 0;
    // A custom wardrobe (100/1000) requires METH reconstruction. The
    // portrait's last-resort default is not an authoritative story gate.
    if (!slot.state.TCVAR[TCVAR_ID.EVENT_CLOTHING_SET] && !(temp >= 1 && temp <= 99) &&
      (temp === 100 || slot.state.CFLAG[CFLAG_ID.基本服装SET] === 1000)) return fail(c.name);
    return ok(currentClothesSetOf(slot));
  });
  registerNumericHelper("WITH_恋人", c => {
    const slot = subjectOf(c, 0);
    if (!slot || c.args.length > 1) return fail(c.name);
    return ok(Object.values(c.state.charas).filter(other => other.location === slot.location &&
      other.state.TALENT[TALENT_ID.恋人]).length);
  });
  registerNumericHelper("IS_WISEMAN", c => c.args.length ? fail(c.name) : ok(isWiseman(c.state)));
  registerNumericHelper("K11_VIRGINLOSSTODAY", c => {
    const slot = c.state.charas[11];
    return slot && !c.args.length ? ok(slot.state.TCVAR[TCVAR_ID.K11_当日记录] ?? 0) : fail(c.name);
  });
  registerNumericHelper("CIRNO_ENVY", c => {
    if (c.args.length) return fail(c.name);
    const candidates = Object.values(c.state.charas).filter(slot => slot.charaNum !== 14 &&
      (slot.state.CFLAG[CFLAG_ID.好感度] ?? 0) >= 1000 && slot.state.TALENT[TALENT_ID.恋人]);
    return ok(candidates.length ? candidates[c.rng.int(candidates.length)]!.charaNum : -1);
  });
  registerNumericHelper("CIRNO_RAND", c => {
    if (c.args[0] !== "1" || c.args.length > 10) return fail(c.name);
    let length = 11;
    for (const arg of c.args.slice(1)) {
      const guard = /^(?:TALENT|CFLAG|EXP):[\p{L}\d_]+$/u.test(arg) ? arg + " > 0" : arg;
      const part = evaluatePredicate(parsePredicate(guard, c.context.symbols), c.charaNum,
        c.state as GameState, c.rng, c.runtimeArgs ?? [], c.context, c.context.effectSink ?? []);
      if (part.unsupported.length) return { value: 0, unsupported: part.unsupported };
      if (part.value) length--;
    }
    return ok(c.rng.int(length) === 0);
  });
  registerNumericHelper("K11_ISNAKED", c => {
    const clothes = c.state.charas[c.charaNum]?.state.EQUIP;
    if (!clothes || c.charaNum !== 11 || c.args.length) return fail(c.name);
    return ok(![EQUIP_SLOT.上身衣服１, EQUIP_SLOT.上身衣服２, EQUIP_SLOT.連衣裙,
      EQUIP_SLOT.和服, EQUIP_SLOT.外搭].some(id => clothes[id]));
  });
  registerNumericHelper("CHECK_NUDE", c => {
    const slot = subjectOf(c);
    if (!slot || c.args.length !== 1) return fail(c.name);
    // IMAGE.ERB:898 checks the displayed outfit, including the face-only
    // portrait rule and the bubble-bath exception for the room override.
    const upper = readTequip(slot, TEQUIP_ID.上半身着衣状況);
    const lower = readTequip(slot, TEQUIP_ID.下半身着衣状況);
    return ok((!upper && (!!c.state.flagStore[FLAG_ID.立絵種類] || !lower)) ||
      (inHome(slot.location) && bathCheck(c.state, slot.location) && !getTflag(c.state, TFLAG_ID.泡風呂)));
  });
  registerNumericHelper("CHECK_ENEMY", c => {
    if (c.charaNum !== 16 || c.args.length) return fail(c.name);
    // K16/10:8688 scans the roster in slot order, excluding the speaker.
    const follower = Object.values(c.state.charas).find(s =>
      s.charaNum > 0 && s.charaNum !== 16 && s.state.CFLAG[CFLAG_ID.同行]);
    return ok(follower?.charaNum ?? 0);
  });
  registerNumericHelper("ITEMTYPE", c => {
    const arg = c.args[0] ?? "";
    if (c.args.length !== 1 || !/^(?:TFLAG:193|\d{1,4})$/.test(arg)) return fail(c.name);
    const id = arg === "TFLAG:193" ? getTflag(c.state, TFLAG_ID.SELECTCOM的分岐) : Number(arg);
    const item = ITEM_NAMES[id];
    return item === undefined ? fail(c.name) : ok(KOJO_ITEM_TYPES[item] ?? 0);
  });
  registerNumericHelper("ALC_ID", c => {
    // COM332 has already mapped COM_STR to a bottle before consuming it.
    const id = getTflag(c.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐);
    return c.args.length === 1 && c.args[0] === "COM_STR" && alcoholPrice(id) !== undefined
      ? ok(id) : fail(c.name);
  });
  registerNumericHelper("GETPERCENT", c => {
    if (!/^BASE:酒気,MAXBASE:酒気(?:,[01])?$/.test(c.args.join(","))) return fail(c.name);
    const stats = c.state.charas[c.charaNum]?.state;
    if (!stats) return fail(c.name);
    const value = (stats.BASE[BASE_ID.酒気] ?? 0) * 100;
    const divisor = stats.MAXBASE[BASE_ID.酒気] ?? 0;
    if (!divisor || !value) return ok(0);
    const adjustment = c.args[2] === "1" ? Math.sign(value) * Math.trunc(divisor / 2) : 0;
    return ok(Math.trunc((value + adjustment) / divisor));
  });
  registerNumericHelper("SUMARRAY", c => {
    const [array, first, last] = c.args;
    if (c.args.length !== 3) return fail(c.name);
    if (array === "PANTS_TEMP:COUNT:0" && first === "0" && last === "MAXPANTS") {
      const owner = c.context.vm?.namedLocals?.COUNT;
      if (!Number.isSafeInteger(owner) || owner! < 0 || owner! > 255) return fail(c.name);
      let sum = 0;
      for (let i = 0; i < MAXPANTS; i++) sum += c.state.pantsTemp?.[owner!]?.[i] ?? 0;
      return ok(sum);
    }
    const ref = /^(TCVAR|NOWEX):(\d{1,3}):0$/.exec(array ?? "");
    if (!ref || !/^\d{1,4}$/.test(first!) || !/^\d{1,4}$/.test(last!)) return fail(c.name);
    const owner = Number(ref[2]), begin = Number(first), end = Number(last);
    if (owner !== 0 && !c.state.charas[owner] || end < begin || end - begin > 512) return fail(c.name);
    let sum = 0;
    for (let i = begin; i < end; i++) {
      const part = readVar(ref[1] as "TCVAR" | "NOWEX", owner, i, c.charaNum, c.state);
      if (part === null) return fail(c.name);
      sum += part;
    }
    return ok(sum);
  });
  registerNumericHelper("FINDELEMENT", c => {
    if (c.args.join(",") !== "ITEM,1,101,111") return fail(c.name);
    for (let id = 101; id < 111; id++) if (c.state.items?.[id] === 1) return ok(id);
    return ok(-1);
  });
  registerNumericHelper("TOINT", c => {
    if (c.args.length !== 1 || c.args[0] !== "TEXTR(LOCALS)") return fail(c.name);
    const value = c.context.vm?.resolvedStringLocals?.[0];
    if (!value || value.length > 1024 || !/^[\s\d/]+$/.test(value)) return fail(c.name);
    const choices = value.split("/").map(x => x.trim()).filter(Boolean);
    if (!choices.length || choices.some(x => !/^\d{1,9}$/.test(x))) return fail(c.name);
    return ok(Number(choices[c.rng.int(choices.length)]));
  });
  registerNumericHelper("TS_K40", c => {
    // M_KOJO_K40_コマンド.ERB:21936. Private six-hour dialogue timers.
    // Do not share TCVAR:356 with game logic or store a timestamp in a VM global.
    if (c.charaNum !== 40 || c.args.length !== 1 || !/^(?:0|60|81|82|800)$/.test(c.args[0]!)) return fail(c.name);
    const field = "TIME_STAMP_" + c.args[0];
    const key = progressKey(c.state, 40, field);
    const sink = c.context.effectSink;
    if (!key || !sink) return fail(c.name);
    const stamp = (id: string) => {
      const name = "TIME_STAMP_" + id;
      const address = progressKey(c.state, 40, name);
      for (let i = sink.length - 1; i >= 0; i--) {
        const effect = sink[i]!;
        if (effect.kind === "dialogue-progress" && effect.charaNum === 40 && effect.key === address) return Number(effect.value);
      }
      return Number(readKojoProgress(c.state, 40, name) ?? 0);
    };
    const now = c.state.time.tickValue;
    const minute = now % 1440;
    const dayStart = now - minute;
    const previous = stamp(c.args[0]!);
    if (previous > dayStart && now <= previous + 360) return ok(false);
    if (!c.context.probeReadonly) {
      const value = dayStart + Math.max(1, minute);
      if (!validKojoProgress(40, key, value)) return fail(c.name);
      sink.push({ kind: "dialogue-progress", charaNum: 40, key, value, line: 0 });
    }
    return ok(true);
  });
  registerNumericHelper("MAXARRAY", c => {
    if (c.args.length !== 3 || !c.state.charas[c.charaNum]) return fail(c.name);
    const owner = /^TCVAR(?::(\d+):0)?$/.exec(c.args[0]!);
    const start = Number(c.args[1]), stop = Number(c.args[2]);
    if (!owner || !Number.isSafeInteger(start) || !Number.isSafeInteger(stop) || start < 0 ||
        stop > 10000 || stop <= start || stop - start > 512) return fail(c.name);
    const slot = c.state.charas[Number(owner[1] ?? c.charaNum)];
    if (!slot) return fail(c.name);
    let highest = -Infinity;
    for (let i = start; i < stop; i++) highest = Math.max(highest, slot.state.TCVAR[i] ?? 0);
    return ok(highest);
  });
  registerNumericHelper("CIRNO_FESTIVAL", c => {
    const f = festivalNow(c.state.time);
    if (c.args.length > 1 || !/^[01]$/.test(c.args[0] ?? "0")) return fail(c.name);
    return ok(f === "元旦" || (c.args[0] === "1"
      ? ["女兒節", "兔子之日"].includes(f)
      : ["七夕", "萬聖節", "情人節", "平安夜", "聖誕節", "大晦日"].includes(f)));
  });
  registerNumericHelper("ISHEAT", c => {
    const slot = subjectOf(c);
    if (!slot || c.args.length !== 1) return fail(c.name);
    return ok(isHeat(c.state, slot));
  });
  registerNumericHelper("ISGARDENVALID", c => {
    const slot = subjectOf(c);
    return slot && c.args.length === 1 ? ok(isGardenValid(c.state, slot)) : fail(c.name);
  });
  registerFunctionCallValue("OTENKI_KAGEROU", c => {
    if (c.args.length !== 1 || c.args[0] !== "DAY:2") return fail(c.name);
    const { weatherIndex: w, rainbowIndex } = currentRegionWeather(c.state);
    const season = c.state.time.season ?? 1;
    const base = season * 100 + ([3, 4].includes(timeZoneOf(c.state.time.tickValue)) ? 10 : 20);
    if (rainbowIndex === 1) return ok(base);
    if (season === 4 && rainbowIndex === 2) return ok(base + 9);
    if (w === 0 || w === 1) return ok(base + 1);
    if (w === 2 || w === 3) return ok(base + 2);
    if ([4, 6, 7].includes(w)) return ok(base + 3);
    if (w === 5) return ok(base + 4);
    if (season === 4 && w >= 8 && w <= 13) return ok(base + (w === 9 ? 6 : 5));
    // No RETURN in OTENKI_KAGEROU for unseasonable snow or special
    // weather. The author supplies a CASEELSE greeting for RESULT=0.
    return ok(0);
  });
  registerNumericHelper("K78_DARKENED_NIPPLES", c => {
    const who = c.args[0] === "0" || !c.args.length ? c.state.charas[c.charaNum] : subjectOf(c);
    return who && c.args.length <= 1 ? ok(minorikoChange(who.state)) : fail(c.name);
  });
  registerNumericHelper("K17_GET_DOLL", c => {
    const alice = c.state.charas[17];
    if (!alice || c.args.length > 1 || !/^(?:-2|-1|0|1|2|K17C_上海|K17C_蓬莱)$/.test(c.args[0] ?? "0")) return fail(c.name);
    if ((alice.state.CFLAG[CFLAG_ID.K17_人形口上设置] ?? 0) < 0) return ok(0);
    const requested = c.args[0] === "K17C_上海" ? 1 : c.args[0] === "K17C_蓬莱" ? 2 : Number(c.args[0] ?? 0);
    const present = [c.state.master, ...Object.values(c.state.charas)];
    // FINDCHARA filters out dolls already instantiated as characters.
    const ids = [1, 2].filter(id => (requested <= 0 || id === requested) &&
      !present.some(who => who.callName === (id === 1 ? "上海" : "蓬莱")));
    if (c.context.vm) c.context.vm.result[1] = ids.length;
    const mask = ids.reduce((n, id) => n | id, 0);
    if (!mask || requested >= 0) return ok(mask);
    if (requested === -2) return ok(ids[0]!);
    for (let i = 0; i < 32; i++) {
      const id = c.rng.int(3);
      if (mask & id) return ok(id);
    }
    // Deterministic test sources may always return zero.
    return ok(ids[0]!);
  });
  registerNumericHelper("K78_ARMPIT_EXPOSURE", c => {
    const slot = c.args[0] === "0" ? c.state.charas[c.charaNum] : subjectOf(c);
    if (!slot || c.args.length > 2 || !/^[01]$/.test(c.args[1] ?? "0")) return fail(c.name);
    return ok(minorikoArmExposed(slot, c.args[1] === "1"));
  });
  const k78Sweat: FunctionCallValueHandler = c => {
    const slot = c.args[0] === "0" ? c.state.charas[c.charaNum] : subjectOf(c);
    if (!slot || c.args.length > 1) return fail(c.name);
    const { TCVAR, CFLAG } = slot.state;
    if ((TCVAR[TCVAR_ID.媚薬] ?? 0) > 0 || TCVAR[TCVAR_ID.発情]) return ok(2);
    return ok((CFLAG[CFLAG_ID.風呂] ?? 0) >= (c.state.time.season === 2 ? 1000 : 2500));
  };
  registerNumericHelper("K78_ARMPIT_SWEAT", k78Sweat);
  registerNumericHelper("K78_SWEATY_UNDERARMS", c => {
    const sweat = k78Sweat(c);
    if (!sweat.value) return sweat;
    const slot = c.args[0] === "0" ? c.state.charas[c.charaNum] : subjectOf(c);
    return slot ? ok(minorikoSweaty(slot)) : fail(c.name);
  });
  registerNumericHelper("EVENT_CHECK_K31", c => {
    const slot = c.state.charas[31];
    if (c.args.length !== 1 || !slot || !/^\d+$/.test(c.args[0]!)) return fail(c.name);
    return ok(sanaeEvent(slot.state.CFLAG, Number(c.args[0])));
  });
  registerNumericHelper("K73_CRAND", c => {
    // K73_1_函数:137–185 filters the index space before a single draw.
    // The guards are evaluated in order, even for a one-entry pool.
    const count = Number(c.args[0]);
    if (!Number.isSafeInteger(count) || count <= 0 || count > 63 || c.args.length < 3 ||
        c.args.length > 17 || c.args.length % 2 !== 1) return fail(c.name);
    const eligible = new Set(Array.from({ length: count }, (_, index) => index));
    for (let i = 1; i < c.args.length; i += 2) {
      const range = /^"(\d+)(?:TO(\d+))?"$/.exec(c.args[i]!);
      if (!range || Number(range[1]) > Number(range[2] ?? range[1])) return fail(c.name);
      let expression = c.args[i + 1]!;
      if (/^DAILY_EV28_壁ドン\s*&&\s*[^|]+$/.test(expression)) {
        if (!c.state.dlcSavedata?.[SAVEDATA_KEY.DAILY_EV28_壁ドン]) expression = "0";
        else expression = expression.replace(/^DAILY_EV28_壁ドン\s*&&\s*/, "");
      }
      const result = evaluatePredicate(parsePredicate(expression, c.context.symbols), c.charaNum,
        c.state as GameState, c.rng, c.runtimeArgs ?? [], c.context, c.context.effectSink ?? []);
      if (result.unsupported.length) return { value: 0, unsupported: result.unsupported };
      if (result.value || (i - 1) / 2 >= count) continue;
      for (let j = Number(range[1]); j <= Math.min(count - 1, Number(range[2] ?? range[1])); j++) eligible.delete(j);
    }
    if (!eligible.size) return fail(c.name);
    return ok([...eligible][c.rng.int(eligible.size)]!);
  });
  registerNumericHelper("K73_LIVETOGETHER", c => {
    const who = c.state.charas[73];
    if (!who || c.args.length) return fail(c.name);
    const room = (slot: typeof who) => slot.homeLocation ??
      roomIdToLocation(slot.state.CFLAG[CFLAG_ID.初期位置] ?? -1);
    const base = c.state.homeLocation ?? room(c.state.master);
    const home = room(who);
    if (!base || !home || mapIdOfLocation(base) === null || mapIdOfLocation(home) === null) return fail(c.name);
    return ok(home === base ? 2 : mapIdOfLocation(base) === mapIdOfLocation(home) ? 1 : 0);
  });
  for (const name of ["K73_NET_TOGETHER", "K73_BESTIE_LOVE"]) registerNumericHelper(name, c => {
    const owner = c.state.charas[73];
    const love = name === "K73_BESTIE_LOVE";
    const talent = love ? resolveKojoSymbol(DEFAULT_KOJO_SYMBOLS, "TALENT", /^"([^"]+)"$/.exec(c.args[0] ?? "")?.[1] ?? "") : 0;
    if (!owner || c.args.length !== Number(love) || talent === null) return fail(name);
    let mask = 0;
    for (const [bit, id] of [40, 63, 93].entries()) {
      const other = c.state.charas[id];
      if (other && (love ? relationOf(73, id, c.state) > 0 && other.state.TALENT[talent] : other.location === owner.location)) mask |= 1 << bit;
    }
    return ok(mask);
  });
  for (const name of ["IS_SELECTCOM", "IS_PREVCOM"]) registerNumericHelper(name, c => {
    const selected = name === "IS_SELECTCOM" ? c.state.turnContext?.selectCom ?? c.context.commandNo : c.state.turnContext?.prevCom;
    const commands = /^"([^"]+)"$/.exec(c.args[0] ?? "")?.[1]?.split("/").map(n => TRAIN_BY_KOJO_NAME[n]);
    if (selected === undefined || !commands || commands.some(n => typeof n !== "number") || c.args.length > 2 ||
        (c.args[1] ?? "0") !== "0") return fail(name);
    return ok(commands.includes(selected));
  });
  registerNumericHelper("MASTER_POSE", c => {
    const part = (raw: string | undefined) => {
      if (!raw) return null;
      if (/^\d$/.test(raw)) return Number(raw);
      if (/^SET_[A-Z]+$/.test(raw)) return resolveKojoSymbol(DEFAULT_KOJO_SYMBOLS, "CONST", raw);
      const count = /^COUNT:(\d+)$/.exec(raw);
      if (!count) return null;
      const index = Number(count[1]);
      return c.context.repeatCounters?.[index] ?? c.context.vm?.namedArrays?.COUNT?.[index] ?? null;
    };
    const target = part(c.args[0]), actor = part(c.args[1]);
    if (target === null || target < 0 || target > 9 || actor === null || actor < 0 || actor > 9 ||
        c.args.length > 3 || !/^[0-3]$/.test(c.args[2] ?? "0")) return fail(c.name);
    // 0 cannot occur as an active actor part. Do not match empty slots.
    if (actor === 0) return ok(0);
    return ok(findTouchTarget(c.state, actor, target || undefined, Number(c.args[2] ?? 0)) ?? 0);
  });
  registerFunctionCallValue("M_KOJO_K70_ALCOHOL_FACE", c => {
    const slot = c.state.charas[70];
    if (!slot || c.args.length !== 1 || !/^TCVAR:(?:\[\[小铃\]\]|70):382$/.test(c.args[0]!)) return fail(c.name);
    const value = slot.state.TCVAR[TCVAR_ID.K70_饮酒前酒气] ?? 0;
    const unit = Math.trunc((slot.state.MAXBASE[BASE_ID.酒気] ?? 0) / 10);
    return { value: 0, text: value <= 2 ? "清醒" : value <= unit * 5 ? "微醺" : value <= unit * 8 ? "醉酒" : "不省人事", unsupported: [] };
  });
  registerFunctionCallValue("GET_MAPNAME", c => {
    const arg = c.args[0] ?? "";
    const map = arg === "GET_MAPID(CFLAG:MASTER:現在位置)" ? mapIdOfLocation(c.state.master.location) : arg;
    if (map === null || c.args.length !== 1 || !/^(?:\d+|MAIN_MAP)$/.test(String(map))) return fail(c.name);
    const token = "%GET_MAPNAME(" + map + ")%";
    const text = substituteKojoStateFormatters(token, c);
    return text === token ? fail(c.name) : { value: 0, text, unsupported: [] };
  });
}
