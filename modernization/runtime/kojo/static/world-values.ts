/** Time, location and activity queries in authored expressions. */
import type { KojoValue } from "../types.js";
import { getTflag, TFLAG_ID } from "../../state/tflag.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, SAVEDATA_KEY, TCVAR_ID } from "../../state/settlement-ids.js";
import { alcoholPrice } from "../../state/alcohol.js";
import { locationToRoomId, roomIdToLocation } from "../../world/room-id-location.js";
import { OMANEKIBEYA_ID } from "../../world/omaneki.js";
import { itemPrice } from "../../state/stall.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import {
  atPlayerBase, bathCheck, chkDateNow, inHome, inRoom, mapIdOfLocation, playerBaseOwner,
  openPlace, outRoof, placeFlagsOf,
} from "../../world/location-predicates.js";
import { currentRegionWeather } from "../../weather/region-override.js";
import { timeZoneOf } from "../../world/time-of-day.js";
import { odekakeDestinationForMap } from "../../world/odekake.js";
import { hasPlace, PLACE_FUTON, PLACE_MOON, PLACE_STUDY, PLACE_TRAINING } from "../../world/place-flags.js";
import { youbiMatch } from "../../world/calendar.js";
import type { KojoResolveContext, ValueEvaluation, EvaluateValue } from "./context.js";
import { slotForScope } from "./variables.js";

const FISH_SIZE_RANGE: Readonly<Record<number, readonly [max: number, min: number]>> = {
  1: [56, 25], 2: [40, 18], 3: [50, 25], 4: [70, 20], 5: [18, 10],
  6: [18, 10], 7: [36, 15], 8: [61, 15], 9: [300, 120], 10: [28, 12],
  11: [100, 65], 12: [18, 8], 13: [105, 35], 14: [65, 45], 15: [115, 80],
  16: [18, 10], 17: [35, 25], 18: [80, 50], 19: [120, 85], 20: [55, 20],
  22: [115, 55], 23: [200, 100], 24: [301, 100], 25: [45, 30], 26: [140, 70],
  27: [62, 25], 28: [220, 90], 29: [55, 25], 30: [400, 250], 31: [550, 300],
  32: [220, 120], 33: [18, 10], 34: [36, 15], 35: [50, 25], 36: [70, 20],
  37: [55, 25], 38: [65, 45], 39: [115, 80], 40: [220, 120],
};

/** Exact numeric part of `MOON_WATCH` (MOON_WATCH.ERB:7-149). The location
 * gate is read from the same generated PLACE_赏月/OUTROOF authority used by
 * the world runtime. */
function moonWatchValue(state: Readonly<GameState>, date: number, ignoreLocation: boolean): number {
  const minute = ((state.time.tickValue % 1440) + 1440) % 1440;
  const zone = timeZoneOf(state.time.tickValue);
  const weather = currentRegionWeather(state as GameState).weatherIndex;
  const location = state.master.location;
  const map = mapIdOfLocation(location);
  const canSeeMoon = ignoreLocation || (
    map !== 9 && map !== 10 && map !== 11 &&
    (hasPlace(placeFlagsOf(location), PLACE_MOON) || outRoof(state as GameState, location) !== 0)
  );
  if (zone < 5 || zone > 7 || weather >= 2 || !canSeeMoon) return -1;
  const inRanges = (...ranges: Array<readonly [number, number]>) =>
    ranges.some(([start, end]) => minute >= start && minute <= end);
  if (date === 1 || date === 31) return 1;
  if (date === 2) return inRanges([1140, 1200]) ? 2 : 0;
  if (date === 3) return inRanges([1140, 1260]) ? 3 : 0;
  if (date === 4 || date === 5) return inRanges([1140, 1320]) ? 4 : 0;
  if (date === 6 || date === 7) return inRanges([1140, 1380]) ? 4 : 0;
  if (date === 8) return inRanges([1140, 1440]) ? 5 : 0;
  if (date === 9 || date === 10) return inRanges([0, 60], [1140, 1440]) ? 6 : 0;
  if (date === 11 || date === 12) return inRanges([0, 120], [1140, 1440]) ? 6 : 0;
  if (date === 13) return inRanges([0, 180], [1140, 1440]) ? 7 : 0;
  if (date === 14) return inRanges([0, 210], [1140, 1440]) ? 8 : 0;
  if (date === 15) return 9;
  if (date === 16) return inRanges([0, 240], [1170, 1440]) ? 10 : 0;
  if (date >= 17 && date <= 19) return inRanges([0, 240], [1230, 1440]) ? 11 : 0;
  if (date >= 20 && date <= 22) return inRanges([0, 240], [1350, 1440]) ? 11 : 0;
  if (date === 23) return inRanges([0, 240]) ? 12 : 0;
  if (date >= 24 && date <= 26) return inRanges([60, 240]) ? 13 : 0;
  if (date >= 27 && date <= 29) return inRanges([120, 240]) ? 13 : 0;
  if (date === 30) return inRanges([180, 240]) ? 14 : 0;
  return 0;
}

type WorldValue = Extract<KojoValue, { kind:
  | "item_price" | "dish_type" | "dish_name" | "room_data" | "dish_number" | "room_owner" | "activity"
  | "day" | "time" | "state" | "youbi_match" | "fishing_size" | "fishsize_record" | "fish_exp"
  | "weekday_test" | "get_month" | "moon_watch" | "name_moon" | "date_name" | "where_about" | "map_id"
  | "omaneki_beya" | "in_room_number" | "road_to" | "open_place" | "get_charahome" | "cannot_danmaku"
  | "weather_test" | "is_library" | "in_room" | "location_test" | "at_home" | "date_now"
  | "room_target" | "suika_setting"
}>;

export function evaluateWorldValue(
  value: WorldValue,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
  evaluateValue: EvaluateValue,
): ValueEvaluation {
  switch (value.kind) {
    case "item_price": {
      const item = evaluateValue(value.item, charaNum, state, rng, args, context);
      if (item.unsupported.length > 0 || !Number.isSafeInteger(item.value)) {
        return {
          value: 0,
          unsupported: item.unsupported.length > 0 ? item.unsupported : [`ITEMPRICE:${item.value}`],
        };
      }
      return { value: alcoholPrice(item.value) ?? itemPrice(item.value), unsupported: [] };
    }
    case "dish_type":
      return state.dish
        ? { value: 0, text: state.dish.type, unsupported: [] }
        : { value: 0, unsupported: ["DISH_TYPE missing dish"] };
    case "dish_name":
      return state.dish
        ? { value: 0, text: state.dish.name, unsupported: [] }
        : { value: 0, unsupported: ["DISHNAME missing dish"] };
    case "room_data": {
      const room = evaluateValue(value.room, charaNum, state, rng, args, context);
      if (room.unsupported.length > 0) return room;
      const location = roomIdToLocation(room.value);
      return location
        ? { value: Number(placeFlagsOf(location)), unsupported: [] }
        : { value: 0, unsupported: [`ROOMDATA:${room.value}`] };
    }
    case "dish_number":
      return state.dish
        ? { value: state.dish[value.field], unsupported: [] }
        : { value: 0, unsupported: [`DISH_${value.field.toUpperCase()} missing dish`] };
    case "room_owner":
      return { value: playerBaseOwner(state) ?? 0, unsupported: [] };
    case "activity": {
      if (value.scope === "GLOBAL") {
        return { value: 0, unsupported: [`Activity_${value.field}:GLOBAL`] };
      }
      const subject =
        typeof value.scope === "number"
          ? value.scope
          : value.scope === "MASTER"
            ? 0
            : charaNum;
      const action = state.freeActions?.[subject];
      return {
        value: value.field === "type" ? (action?.type ?? 0) : (action?.remainingMinutes ?? 0),
        unsupported: [],
      };
    }
    case "day":
      switch (value.index) {
        case 0:
          return { value: state.time.dayIndex, unsupported: [] };
        case 2:
          return { value: state.time.season ?? 1, unsupported: [] };
        case 3:
          return { value: state.time.date ?? 1, unsupported: [] };
        default:
          return { value: 0, unsupported: [`DAY:${value.index}`] };
      }
    case "time":
      if (value.index === 0) {
        return {
          value: ((state.time.tickValue % 1440) + 1440) % 1440,
          unsupported: [],
        };
      }
      if (value.index === 5) {
        return { value: currentRegionWeather(state).weatherIndex, unsupported: [] };
      }
      if (value.index === 3) return { value: state.masterWakeMinute ?? 420, unsupported: [] };
      if (value.index === 7) return { value: currentRegionWeather(state).rainbowIndex, unsupported: [] };
      if (value.index === 2) return { value: timeZoneOf(state.time.tickValue), unsupported: [] };
      return { value: 0, unsupported: [`TIME:${value.index}`] };
    case "state":
      return {
        value: value.field === "money"
          ? state.money
          : value.field === "casino_chips"
            ? (state.casinoChips ?? 0)
            : (mapIdOfLocation(state.master.location) ?? 0),
        unsupported: [],
      };
    case "youbi_match": {
      const day = evaluateValue(value.day, charaNum, state, rng, args, context);
      if (day.unsupported.length > 0 || !Number.isSafeInteger(day.value)) {
        return {
          value: 0,
          unsupported: day.unsupported.length > 0 ? day.unsupported : [`YOUBI_MATCH(${day.value})`],
        };
      }
      return { value: youbiMatch(day.value, value.weekdays) ? 1 : 0, unsupported: [] };
    }
    case "fishing_size": {
      const fish = evaluateValue(value.fishId, charaNum, state, rng, args, context);
      if (fish.unsupported.length > 0) return fish;
      if (fish.value === 21) return { value: 5, unsupported: [] };
      const range = FISH_SIZE_RANGE[fish.value];
      return range
        ? { value: Math.max(rng.int(range[0]), range[1]), unsupported: [] }
        : { value: 0, unsupported: [] };
    }
    case "fishsize_record": {
      const fish = evaluateValue(value.fishId, charaNum, state, rng, args, context);
      return fish.unsupported.length > 0
        ? fish
        : { value: state.fishingGear?.bestSizes[fish.value] ?? 0, unsupported: [] };
    }
    case "fish_exp": {
      const fish = evaluateValue(value.fishId, charaNum, state, rng, args, context);
      return fish.unsupported.length > 0
        ? fish
        : { value: state.fishingGear?.catchCounts[fish.value] ?? 0, unsupported: [] };
    }
    case "weekday_test": {
      const day = evaluateValue(value.day, charaNum, state, rng, args, context);
      if (day.unsupported.length > 0) return day;
      const remainder = ((day.value % 7) + 7) % 7;
      const weekday = remainder >= 1 && remainder <= 5;
      return { value: (value.weekend ? !weekday : weekday) ? 1 : 0, unsupported: [] };
    }
    case "get_month": {
      const season = value.season
        ? evaluateValue(value.season, charaNum, state, rng, args, context)
        : { value: state.time.season ?? 1, unsupported: [] };
      if (season.unsupported.length > 0) return season;
      const names = ["无之月", "春之月", "夏之月", "秋之月", "冬之月"];
      const text = names[season.value];
      return text === undefined
        ? { value: 0, unsupported: [`GET_MONTH(${season.value})`] }
        : { value: season.value, text, unsupported: [] };
    }
    case "moon_watch": {
      const date = evaluateValue(value.date, charaNum, state, rng, args, context);
      const ignore = value.ignoreLocation
        ? evaluateValue(value.ignoreLocation, charaNum, state, rng, args, context)
        : { value: 0, unsupported: [] };
      const unsupported = [...date.unsupported, ...ignore.unsupported];
      return unsupported.length > 0
        ? { value: 0, unsupported }
        : { value: moonWatchValue(state, date.value, ignore.value !== 0), unsupported: [] };
    }
    case "name_moon": {
      const date = evaluateValue(value.date, charaNum, state, rng, args, context);
      if (date.unsupported.length > 0) return date;
      const moon = Math.max(moonWatchValue(state, date.value, false), 0);
      const names = ["", "朔月", "初月", "三日月", "上弦四分月", "上弦月", "上弦八分月", "十三夜", "待宵", "望月", "十六夜", "下弦八分月", "下弦八分月", "下弦月", "下弦四分月", "三十日月"];
      const text = (state.time.season ?? 1) === 3 && moon === 9
        ? "十五夜 -中秋的名月- "
        : names[moon];
      return text === undefined
        ? { value: 0, unsupported: [`NAME_MOON(${date.value})`] }
        : { value: moon, text, unsupported: [] };
    }
    case "date_name": {
      if (value.untranslated) {
        const mode = evaluateValue(value.untranslated, charaNum, state, rng, args, context);
        if (mode.unsupported.length > 0) return mode;
      }
      if (getTflag(state, TFLAG_ID.妄想中) === 1 && value.field === "place") {
        return { value: 1, text: "妄想", unsupported: [] };
      }
      const session = state.dateSession;
      if (!session) return { value: 0, text: "", unsupported: [] };
      if (value.field === "spot") {
        // `@DATENAME_SPOT` (DATE_CMN.ERB:29-37) returns "途中" while
        // `TFLAG:约会道中` is set. The road stage is retired, so this only
        // fires for a legacy save that still carries the flag.
        if (getTflag(state, TFLAG_ID.约会道中) !== 0) {
          return { value: 1, text: "道中", unsupported: [] };
        }
        const text = state.master.location.split(":").at(-1) ?? state.master.location;
        return { value: session.mapId, text, unsupported: [] };
      }
      const destination = odekakeDestinationForMap(session.mapId);
      const text = destination?.label ?? session.destination;
      return text
        ? { value: session.mapId, text, unsupported: [] }
        : { value: 0, unsupported: [`DATENAME_PLACE(${session.mapId})`] };
    }
    case "where_about": {
      const target = state.charas[charaNum];
      if (!target) return { value: 0, unsupported: ["WHERE_ABOUT missing target"] };
      const outdoor = outRoof(state, target.location) !== 0;
      return { value: outdoor ? 1 : 0, text: outdoor ? "室外" : "室内", unsupported: [] };
    }
    case "map_id": {
      const source = evaluateValue(value.value, charaNum, state, rng, args, context);
      if (source.unsupported.length > 0) return { value: 0, unsupported: source.unsupported };
      if (!Number.isSafeInteger(source.value)) {
        return { value: 0, unsupported: [`GET_MAPID(${source.value})`] };
      }
      return { value: Math.trunc(source.value / 100), unsupported: [] };
    }
    case "omaneki_beya":
      // PLACE_拠点共通.ERB:48-53: fixed main-map guest room (98).
      // The optional fantasy-map branch is outside the modern OMANEKI slice.
      return { value: OMANEKIBEYA_ID, unsupported: [] };
    case "in_room_number": {
      const room = evaluateValue(value.room, charaNum, state, rng, args, context);
      if (room.unsupported.length > 0 || !Number.isSafeInteger(room.value)) {
        return {
          value: 0,
          unsupported:
            room.unsupported.length > 0
              ? room.unsupported
              : [`IN_ROOM_NUMBER(${room.value})`],
        };
      }
      const slots = [state.master, ...Object.values(state.charas)];
      return {
        value: slots.filter((slot) => locationToRoomId(slot.location) === room.value).length,
        unsupported: [],
      };
    }
    case "road_to": {
      const mapId = evaluateValue(value.mapId, charaNum, state, rng, args, context);
      if (mapId.unsupported.length > 0 || !Number.isSafeInteger(mapId.value)) {
        return {
          value: 0,
          unsupported:
            mapId.unsupported.length > 0
              ? mapId.unsupported
              : [`ROAD_TO(${mapId.value})`],
        };
      }
      const roomId = 97 + mapId.value * 100;
      return Number.isSafeInteger(roomId)
        ? { value: roomId, unsupported: [] }
        : { value: 0, unsupported: [`ROAD_TO(${mapId.value})`] };
    }
    case "open_place": {
      const subject =
        value.scope === "MASTER"
          ? state.master
          : typeof value.scope === "number"
            ? state.charas[value.scope]
            : state.charas[charaNum];
      return subject
        ? { value: openPlace(state, subject.location), unsupported: [] }
        : { value: 0, unsupported: [`OPENPLACE(${String(value.scope)})`] };
    }
    case "get_charahome": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: -100,
          unsupported:
            subject.unsupported.length > 0
              ? subject.unsupported
              : [`GET_CHARAHOME(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: -100, unsupported: [`GET_CHARAHOME(${subject.value})`] };

      // COMMON.ERB:2437-2446 returns the numeric CFLAG:初期位置, with 0/99
      // treated as an address-less character. The modern slot also carries a
      // string-keyed homeLocation; use it only when the numeric bridge is not
      // populated, so old saves and narrow fixtures remain readable.
      const initial = slot.state.CFLAG[CFLAG_ID.初期位置];
      if (Number.isSafeInteger(initial)) {
        if (initial === 0 || initial === 99) return { value: -100, unsupported: [] };
        return { value: initial, unsupported: [] };
      }
      const roomId = slot.homeLocation ? locationToRoomId(slot.homeLocation) : null;
      if (roomId !== null) return { value: roomId, unsupported: [] };
      return { value: -100, unsupported: [`GET_CHARAHOME(${subject.value})`] };
    }
    case "cannot_danmaku": {
      const target = state.charas[charaNum];
      if (!target) return { value: 0, unsupported: ["CANNOT_DANMAKU(missing TARGET)"] };

      // 一般依頼12_懲らしめて！.ERB:190-208. This helper deliberately
      // reports the first ineligible reason, rather than a boolean.
      const location = state.master.location;
      if (
        atPlayerBase(state, 0) &&
        outRoof(state, location) === 0 &&
        !hasPlace(placeFlagsOf(location), PLACE_TRAINING)
      ) return { value: 1, unsupported: [] };
      if ((target.state.CFLAG[CFLAG_ID.行动] ?? 0) === 5) return { value: 2, unsupported: [] };
      if (
        (state.master.state.BASE[BASE_ID.気力] ?? 0) < 500 ||
        (state.master.state.BASE[BASE_ID.体力] ?? 0) < 500
      ) return { value: 3, unsupported: [] };
      if (
        (target.state.BASE[BASE_ID.気力] ?? 0) < 500 ||
        (target.state.BASE[BASE_ID.体力] ?? 0) < 500
      ) return { value: 4, unsupported: [] };
      if ((target.state.TCVAR[TCVAR_ID.弾幕勝負不能] ?? 0) !== 0) {
        return { value: 5, unsupported: [] };
      }
      return { value: 0, unsupported: [] };
    }
    case "weather_test": {
      const weather = currentRegionWeather(state).weatherIndex;
      const abnormalWeather = state.flagStore[FLAG_ID.異常気象] ?? 0;
      const badWeather = [4, 5, 6, 9, 12, 13, 14, 15].includes(weather) || [9, 10].includes(abnormalWeather);
      const storm = [5, 9, 13, 14, 15].includes(weather) || [9, 10].includes(abnormalWeather);
      return { value: (value.test === "bad_weather" ? badWeather : storm) ? 1 : 0, unsupported: [] };
    }
    case "is_library": {
      const place = evaluateValue(value.place, charaNum, state, rng, args, context);
      const permission = evaluateValue(value.permission, charaNum, state, rng, args, context);
      const unsupported = [...place.unsupported, ...permission.unsupported];
      if (
        unsupported.length > 0 ||
        !Number.isSafeInteger(place.value) ||
        !Number.isSafeInteger(permission.value)
      ) {
        return {
          value: 0,
          unsupported:
            unsupported.length > 0
              ? unsupported
              : [`IS_LIBRARY(${place.value},${permission.value})`],
        };
      }
      const location = roomIdToLocation(place.value);
      if (!location) return { value: 0, unsupported: [`IS_LIBRARY(${place.value})`] };
      if (!hasPlace(placeFlagsOf(location), PLACE_STUDY)) return { value: 0, unsupported: [] };
      // These are the unconditional library rooms in COMMON/COMF436. The
      // remaining study rooms have relationship/roleplay gates; permission=1
      // is the upstream escape hatch, otherwise fail closed until those gates
      // have an authoritative modern owner.
      const unconditional = new Set([48, 49, 50, 105, 126, 213, 222, 310]);
      if (unconditional.has(place.value) || permission.value !== 0) {
        return { value: place.value, unsupported: [] };
      }
      return { value: 0, unsupported: [`IS_LIBRARY(${place.value})`] };
    }
    case "in_room": {
      const slot = slotForScope(value.scope, charaNum, state);
      return slot
        ? { value: inRoom(state, slot.location), unsupported: [] }
        : { value: 0, unsupported: [`INROOM(${String(value.scope)}:現在位置)`] };
    }
    case "location_test": {
      const slot = slotForScope(value.scope, charaNum, state);
      if (!slot) {
        return { value: 0, unsupported: [`${value.test}(${String(value.scope)}:現在位置)`] };
      }
      const result =
        value.test === "bath" || value.test === "bathroom"
          ? bathCheck(state, slot.location)
          : value.test === "bedroom"
            ? hasPlace(placeFlagsOf(slot.location), PLACE_FUTON) ||
              locationToRoomId(slot.location) === OMANEKIBEYA_ID
          : value.test === "out_roof"
            ? outRoof(state, slot.location) !== 0
            : inHome(slot.location);
      return { value: result ? 1 : 0, unsupported: [] };
    }
    case "at_home": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isInteger(subject.value)) {
        return { value: 0, unsupported: subject.unsupported.length > 0 ? subject.unsupported : ["AT_HOME"] };
      }
      return { value: atPlayerBase(state, subject.value) ? 1 : 0, unsupported: [] };
    }
    case "date_now": {
      let mapId = evaluateValue(value.mapId, charaNum, state, rng, args, context);
      // EVENT_MESSAGE_COM_セクハラ's fork-authored date gate reads
      // `CFLAG:LOCAL:约会中` outside any loop — the upstream original reads
      // TARGET, and the static-route context has no LOCAL frame. Fall back
      // to the command TARGET instead of suppressing the whole route.
      if (
        mapId.unsupported.some((u) => u.startsWith("LOCAL:")) &&
        value.mapId.kind === "var" &&
        typeof value.mapId.scope === "object" &&
        value.mapId.scope.kind === "local"
      ) {
        mapId = evaluateValue(
          { ...value.mapId, scope: "TARGET" },
          charaNum,
          state,
          rng,
          args,
          context,
        );
      }
      return mapId.unsupported.length > 0
        ? { value: 0, unsupported: mapId.unsupported }
        : { value: chkDateNow(mapId.value) ? 1 : 0, unsupported: [] };
    }
    case "room_target": {
      const index = evaluateValue(value.index, charaNum, state, rng, args, context);
      if (index.unsupported.length) return index;
      if (!Number.isSafeInteger(index.value) || index.value < 0) return { value: 0, unsupported: ["invalid TARGET index"] };
      const members = Object.values(state.charas).filter(slot => slot?.location === state.master.location);
      const chosen = members.some(slot => slot.charaNum === charaNum) ? charaNum : 0;
      return { value: index.value ? members[index.value - 1]?.charaNum ?? 0 : chosen, unsupported: [] };
    }
    case "suika_setting":
      return charaNum === 10
        ? { value: state.dlcSavedata?.[SAVEDATA_KEY[value.key]] ?? 0, unsupported: [] }
        : { value: 0, unsupported: ["MOMO: invalid subject"] };
  }
}
