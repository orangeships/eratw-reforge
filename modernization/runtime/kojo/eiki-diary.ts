/** Content-only record produced by @K30_WRITE_DIARY (映姫 library:673–875).
 * Commit one key in each dictionary, preserving other pages added during a
 * paused choice. Author metadata never changes bond, skill or inventory. */
import type { Rng } from "../command/types.js";
import { pickPageSetting } from "../state/diary.js";
import type { GameState } from "../state/game-state.js";
import { giftMainName } from "../state/gifts.js";
import { CSTR_ID } from "../state/kojo-strings.js";
import { pantyPieceName } from "../state/panty-collection.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, MARK_ID, TALENT_ID } from "../state/settlement.js";
import { TFLAG_ID, getTflag } from "../state/tflag.js";
import { weatherName } from "../state/weather.js";
import { currentRegionWeather } from "../weather/region-override.js";
import { mapIdOfLocation } from "../world/location-predicates.js";
import type { KojoStagedEffect } from "./types.js";

export interface EikiDiaryEntry {
  page: number;
  manual: boolean;
  dateWeather: string;
  namePlace: string;
}

const BASE_NAMES = ["博麗神社", "命蓮寺", "人里", "紅魔館", "迷途竹林", "魔法之森",
  "三途之川", "妖怪之山の山麓", "妖怪之山の山頂", "地底", "月の世界"];

function diaryPlace(location: string | undefined, home: string | undefined): string {
  if (!location) return "見知らぬ場所";
  if (home && location === home) return "自己的房间";
  const region = mapIdOfLocation(location);
  const landmark = ["三妖精の家", "夢幻遺跡", "神霊廟", "霧の湖", "騒霊の廃洋館", "永遠亭",
    "無名之丘", "太陽花田", "夢幻館", "香霖堂", "霧雨魔法店", "人偶的洋館", "再思之道", "無縁塚",
    "八雲家", "是非曲直庁", "白玉楼", "畜生界", "霊長園", "三途之川", "天邪鬼の住処",
    "仙人的宅邸", "守矢神社", "虹龍洞", "天界", "旧都", "地霊殿", "旧地獄", "槐安通路", "月之都"]
    .find(name => location.includes(name));
  return landmark ?? (region === null ? undefined : BASE_NAMES[region]) ?? "見知らぬ場所";
}

// DIC_SET uses brackets, colons and slashes as structural delimiters.
const prose = (text: string) => text.replaceAll("[", "［").replaceAll("]", "］").replaceAll("/", "／");

function diaryWeather(state: Readonly<GameState>, rng: Rng, update: boolean): string {
  const fake = ["晴天", "晴朗", "多云", "阴天", "雨"];
  const abnormal = state.flagStore[FLAG_ID.異常気象] ?? 0;
  let value = weatherName(currentRegionWeather(state).weatherIndex);
  if (abnormal >= 1 && abnormal <= 8) {
    const note = abnormal <= 6 ? (state.time.season === 2 ? "黏糊糊地闷热" : "异常温暖")
      : abnormal === 7 ? "内衣飞起来了？" : "风异常地大";
    value = fake[rng.int(4)] + "　" + note;
  }
  return update ? fake[rng.int(5)]! : value;
}

export function stageEikiDiary(
  state: Readonly<GameState>, page: number, manual: boolean, line: number, rng: Rng, commandText?: string, lectureMinutes?: number,
): KojoStagedEffect | null {
  const actor = state.charas[30];
  if (!actor || !Number.isSafeInteger(page) || page < 1 || page > 100) return null;
  const { ABL, CFLAG, MARK, TALENT, EQUIP } = actor.state;
  const cstr = state.kojoStrings?.cstr?.[30] ?? {};
  const update = !getTflag(state, TFLAG_ID.调教中COMABLE管理);
  const branch = getTflag(state, TFLAG_ID.SELECTCOM的分岐);
  const gift = state.gifts?.[30];
  const today = gift?.todayIdx === undefined ? undefined : gift.records[gift.todayIdx];
  const beloved = !!TALENT[TALENT_ID.恋慕];
  const fond = !!TALENT[TALENT_ID.思慕];
  const master = state.displayNames?.[30]?.[0] || state.master.callName || "主角";
  const nickname = cstr[CSTR_ID.K30_私下称呼];
  const name = MARK[MARK_ID.反発刻印] === 3 ? "那个人" : (nickname || master) + (fond || beloved ? "" : "桑");
  const weather = diaryWeather(state, rng, update);
  const first = state.kojoMemory?.[30]?.firstTime;
  const skip = (bit: number): KojoStagedEffect => ({
    kind: "set-bit", target: { ns: "CFLAG", scope: 30, id: CFLAG_ID.K30_日记标记 }, value: bit, line,
  });
  let place = diaryPlace(actor.location, actor.homeLocation);
  let day = state.time.dayIndex;
  let note = "";
  let extra = "";
  switch (page) {
    case 1: {
      const history = (cstr[CSTR_ID.初吻喪失履歴] ?? "").split("￥ＢＲ")[0]!;
      if (history.includes("强行")) return skip(2);
      if (update) place = "重要的地方";
      if (beloved) note = "恋";
      if (history.includes("献上了") || ((CFLAG[CFLAG_ID.K30_日记标记] ?? 0) & 64)) extra = "捧";
      break;
    }
    case 2: {
      const history = cstr[CSTR_ID.処女喪失履歴] ?? "";
      if (/时间停止中|醉|沉睡|不满/.test(history)) return skip(3);
      day = CFLAG[CFLAG_ID.処女喪失記念日] ?? 0;
      note = beloved && !/霸王硬上弓|振动棒/.test(history) ? "恋" : fond || beloved ? "思" : "无";
      break;
    }
    case 5: note = String(lectureMinutes ?? branch); break;
    case 8:
      place = diaryPlace(state.master.location, actor.homeLocation);
      if (place === "三途之川") place = "稍微不同的地方";
      break;
    case 10: if ((state.master.state.BASE[BASE_ID.体力] ?? 0) <= 500) note = "倒"; break;
    case 12: note = today?.name ?? ""; extra = beloved ? "恋" : ""; break;
    case 13:
    case 14: note = today ? giftMainName(today.main) ?? today.name : ""; break;
    case 15: {
      const id = EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0;
      note = id ? pantyPieceName(state, 30, id) : "没穿内裤";
      extra = branch < 0 ? "怒" : branch > 10 ? "喜" : "照";
      break;
    }
    case 16: place = diaryPlace(state.master.homeLocation ?? state.homeLocation, actor.homeLocation); break;
    case 18: if (first?.["変Ｔ指令"]) note = "变Ｔ"; break;
    case 22:
      if (branch === 21) note = "那种怪东西";
      else if (branch > 0 && branch <= 31) note = [9, 23, 24, 28, 30, 31].includes(branch) ? "好大的鱼" : "鱼";
      else if ([606, 609, 643].includes(branch)) note = "素材";
      else if ([131, 610].includes(branch)) note = "有人丢的垃圾";
      else if (branch === 706) note = "青蛙而已";
      break;
    case 24:
      switch (state.flagStore[FLAG_ID.宴会開催FLAG]) {
        case 2: place = "博麗神社"; note = "忘年会"; break;
        case 3: place = "永遠亭"; note = "赏月会"; break;
        case 4: place = "人里"; note = "收获祭"; break;
      }
      break;
    case 25:
      if (branch) note = "惨";
      if ((ABL[ABL_ID.欲望] ?? 0) > 6 || state.diaryFlags?.[30]?.[31]) extra = "有";
      break;
    case 30:
      if (!first?.["称呼"]) note = "1";
      else if (!nickname || nickname === master) { note = "2"; extra = master; }
      break;
    case 34: note = state.children?.[30]?.find(child => child.id === TALENT[TALENT_ID.育児中])?.name ?? ""; break;
    case 36:
      if (TALENT[TALENT_ID.恋人]) note = "映姬";
      else if (state.charas[76]?.state.TALENT[TALENT_ID.恋人]) note = "小町";
      break;
    case 37: note = CFLAG[CFLAG_ID.K30_外出记录] ? "有" : ""; extra = beloved ? "恋" : ""; break;
    case 39:
      if (commandText === "K30_契約" && branch) {
        note = "契约";
        extra = branch === 3 ? "前世" : branch === 2 ? "Ａ调教" : branch === 1 ? "无意识" : "";
      } else note = "素质";
      break;
  }
  return { kind: "eiki-diary", line, entry: { page, manual,
    dateWeather: [String(day), weather, note].map(prose).join("/"),
    namePlace: [name, place, extra].map(prose).join("/") } };
}

function put(dictionary: string, page: number, value: string): string {
  const record = "[" + page + ":" + value + "]";
  const pattern = new RegExp("\\[" + page + ":[^\\[\\]]*\\]");
  return pattern.test(dictionary) ? dictionary.replace(pattern, () => record) : dictionary + record;
}

export function writeEikiDiary(state: GameState, entry: EikiDiaryEntry): void {
  if (!state.charas[30]) return;
  state.diaryMaxPage ??= {};
  state.diaryMaxPage[30] = 100;
  state.diaryFlags ??= {};
  (state.diaryFlags[30] ??= {})[entry.page] = entry.manual ? 3 : 2;
  if (entry.manual) state.diaryPageSet = pickPageSetting(state, 30, entry.page).state.diaryPageSet;
  state.kojoStrings ??= {};
  state.kojoStrings.cstr ??= {};
  const slots = state.kojoStrings.cstr[30] ??= {};
  const date = CSTR_ID.K30_日记日期天气;
  const place = CSTR_ID.K30_日记称呼场所;
  slots[date] = put(slots[date] ?? "", entry.page, entry.dateWeather);
  slots[place] = put(slots[place] ?? "", entry.page, entry.namePlace);
}
