import { CSTR_ID } from "../state/kojo-strings.js";
import { clothingIdByName, clothingName } from "../state/clothing-catalog.js";
import { wornPieceName } from "../state/clothing.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { CFLAG_ID, EQUIP_SLOT, MARK_ID, TALENT_ID } from "../state/settlement.js";

/** JOB_仕事内容.ERB:1318–1327. The same shift label is used in conditions and printed in dialogue. */
export function eikiJobName(tick: number): string {
  const hour = Math.floor(((tick % 1440) + 1440) % 1440 / 60);
  return hour >= 9 && hour < 12 ? "裁判" : hour === 12 ? "午睡" : hour >= 13 && hour < 17 ? "事务工作" : "书类整理";
}

/** K30_DIARY_DATA (library 623–667) uses [page:a/b/c] dictionaries.
 * Missing fields have authored defaults. A broken dictionary or missing
 * page argument is a different case and cannot silently pick a branch. */
export function eikiDiaryField(
  state: Readonly<GameState>, page: number | undefined, field: number, masterName?: string,
): string | undefined {
  if (!state.charas[30] || page === undefined || !Number.isSafeInteger(page) || page < 0 ||
      !Number.isSafeInteger(field) || field < 0 || field > 5) return undefined;
  const slot = field < 3 ? CSTR_ID.K30_日记日期天气 : CSTR_ID.K30_日记称呼场所;
  const dictionary = state.kojoStrings?.cstr?.[30]?.[slot] ?? "";
  const key = "[" + page + ":";
  const start = dictionary.indexOf(key);
  if (start >= 0) {
    const close = dictionary.indexOf("]", start + key.length);
    if (close < 0) return undefined;
    const value = dictionary.slice(start + key.length, close);
    if (value.includes("[")) return undefined;
    const part = value.split("/")[field % 3];
    if (part) return part;
  }
  return ["1", ["晴天", "晴朗", "多云", "阴天", "雨"][page % 5], "",
    state.displayNames?.[30]?.[0] || masterName || state.master.callName || "主角", "那个地方", ""][field];
}

/** K31 library EVENT_CHECK (62–215). Chapter decisions are decimal
 * digits, not bit flags. Retain the original first-chapter guard at 1002x. */
export function sanaeEvent(flags: Readonly<Record<number, number>>, event: number): boolean {
  const first = flags[CFLAG_ID.K31_第一章] ?? 0;
  const second = flags[CFLAG_ID.K31_第二章] ?? 0;
  const tens = Math.trunc(event / 10) * 10;
  const chapterOne = tens === 0 || tens === 10000;
  if (![0, 10, 20, 10000, 10010, 10020].includes(tens)) return false;
  if ((chapterOne || tens === 10020 ? first : second) !== tens) return false;
  const offset = event - (chapterOne ? first : second) - 1;
  if (offset < 0 || offset >= 6) return false;
  const digit = (chapterOne ? 0 : 3) + Math.trunc(offset / 2);
  return Math.trunc((flags[CFLAG_ID.K31_选择履历] ?? 0) / 10 ** digit) % 10 === (offset % 2) + 1;
}

/** K78_独自関数.ERB:176–219 checks each worn layer, not the overall
 * exposure score. Names follow this project's translated wearable table. */
export function minorikoArmExposed(slot: CharaSlot, innerOnly: boolean): boolean {
  const equip = slot.state.EQUIP;
  const match = (key: keyof typeof EQUIP_SLOT, ...names: string[]) => {
    const part = EQUIP_SLOT[key];
    return !!equip[part] && names.some(name => clothingIdByName(part, name) === equip[part]);
  };
  if (!innerOnly) {
    if (equip[EQUIP_SLOT.和服] || equip[EQUIP_SLOT.外搭]) return false;
    if (equip[EQUIP_SLOT.連衣裙] && !match("連衣裙", "吊带睡裙", "浴巾")) return false;
    if (equip[EQUIP_SLOT.上身衣服１] && !match("上身衣服１", "无袖上衣", "博麗的巫女服")) return false;
    if (equip[EQUIP_SLOT.上身衣服２] && !match("上身衣服２", "无袖女式衬衫", "守矢的巫女服", "抹胸", "吊帯背心", "吊帯衫")) return false;
  }
  return !match("レオタード", "体操服", "保暖内衣", "锁子甲") &&
    (!equip[EQUIP_SLOT.ボディースーツ] || match("ボディースーツ", "连体紧身衣")) &&
    !match("上半身内衣２", "有色衬衫");
}

/** K78_独自関数.ERB:243–285 excludes covered arms that cannot be
 * reached through the current outfit. */
export function minorikoSweaty(slot: CharaSlot): boolean {
  const { EQUIP } = slot.state;
  if (minorikoArmExposed(slot, false) || EQUIP[EQUIP_SLOT.外搭]) return false;
  const blocked: Partial<Record<keyof typeof EQUIP_SLOT, string[]>> = {
    ボディースーツ: ["膠衣", "骑行服"], 和服: ["和服", "千早", "浴衣", "道着", "白装束"],
    上身衣服１: ["外套", "西装上衣", "水干", "狩衣"],
    上身衣服２: ["運動夾克衫", "道着", "小紋", "長着", "白小袖"],
    レオタード: ["锁子甲"], 連衣裙: ["法衣", "道士服", "罩衫", "布偶装"],
  };
  return (Object.keys(blocked) as Array<keyof typeof EQUIP_SLOT>).every(key => {
    const part = EQUIP_SLOT[key];
    return !EQUIP[part] || !blocked[key]!.includes(clothingName(part, EQUIP[part]!));
  });
}

/** CSV/Train.csv names in current IS_SELECTCOM / IS_PREVCOM calls.
 * Emuera GETNUM uses the first entry when names repeat (9 before 451). */
export const TRAIN_BY_KOJO_NAME: Readonly<Partial<Record<string, number>>> = {
  自慰: 9, 正常位: 60, 後背位: 61, 騎乗位: 65, 対面座位: 67, 背面座位: 68, 潤滑液: 180, 媚薬: 181,
};

/** M_KOJO_K60_2_functions.ERB:5–20. Shared between her condition and
 * address helper. No relation flags or FIRSTTIME markers are written. */
export function parseeAttitude(
  state: Readonly<GameState>, charaNum: number, argument = 0,
): number | null {
  const target = state.charas[charaNum];
  const parsee = state.charas[60];
  if (!target || !parsee) return null;
  const talent = target.state.TALENT;
  const mark = target.state.MARK;
  const cflag = parsee.state.CFLAG;
  const loves = !!talent[TALENT_ID.恋慕];
  const lover = !!talent[TALENT_ID.恋人];
  const yearning = !!talent[TALENT_ID.思慕];
  const lust = !!talent[TALENT_ID.愛欲];
  const sexFriend = !!talent[TALENT_ID.セフレ];
  const pleasureMark = mark[MARK_ID.快楽刻印] ?? 0;
  if ((lover && !lust && !sexFriend) || (argument !== 0 && loves && pleasureMark < 3)) return 0;
  if (lust || sexFriend) return 1;
  const knowsRelationship = !!cflag[CFLAG_ID.K60_知晓关系];
  const meltdown = cflag[CFLAG_ID.K60_情绪失控] === 1;
  const ntrEventSeen = state.kojoMemory?.[charaNum]?.firstTime?.['"NTRedParseesFriend"'] === true;
  if ((yearning && !loves && pleasureMark < 3 && !knowsRelationship)
    || ((meltdown || ntrEventSeen) && !loves)) return 2;
  return 3;
}

/** M_KOJO_K17_追加ライブラリ.ERB:1080–1173. Use the same worn slots as
 * status/equipment, including explicit removals from the default outfit.
 * Scope the helper to the text. It never equips a garment. */
export function aliceClothingWord(slot: CharaSlot, name: string, includeInner: boolean): string {
  const equip = slot.state.EQUIP;
  const skirt = () => {
    if (equip[EQUIP_SLOT.和服]) return "裾";
    if (equip[EQUIP_SLOT.裙子]) return equip[EQUIP_SLOT.裙子] !== 3 ? "裙子" : "";
    const dress = equip[EQUIP_SLOT.連衣裙] ?? 0;
    return [1, 2, 3, 7, 8, 9, 10].includes(dress) ? "裙子"
      : [4, 5, 6, 11, 13].includes(dress) ? "裾" : "";
  };
  if (name === "K17_GET_SKIRT") return skirt();
  const bottom = name.includes("BOTTOM");
  const under = name.endsWith("_UNDER");
  const order: readonly (keyof typeof EQUIP_SLOT)[] = under
    ? bottom ? ["ボディースーツ", "レオタード", "下半身内衣２", "下半身内衣１"]
             : ["ボディースーツ", "レオタード", "上半身内衣２", "上半身内衣１"]
    : bottom ? ["和服", "連衣裙", "下身衣服", "裤子"]
             : ["和服", "上身衣服２", "上身衣服１"];
  for (const key of order) {
    const piece = wornPieceName(slot, key);
    if (!piece) continue;
    if (key === "下半身内衣２") return "内衣";
    const suffix = bottom && !under ? skirt() : "";
    return suffix ? piece + "的" + suffix : piece;
  }
  return !under && includeInner ? aliceClothingWord(slot, "K17_GET_CLOTHNAME_TOP_UNDER", false) : "";
}
