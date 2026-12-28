import type { Rng } from "../command/types.js";
import type { GameState } from "../state/index.js";
import type { CharaSlot } from "../state/game-state.js";
import { showBottom, showLowerUnderwear, showTop, showUpperUnderwear } from "../state/clothing.js";
import { locationToRoomId, roomIdToLocation } from "../world/room-id-location.js";
import { monthName } from "../world/calendar.js";
import { odekakeDestinationForMap, zoneOf } from "../world/odekake.js";
import { atPlayerBase, chkDateNow, playerBaseOwner, mapIdOfLocation, MAIN_MAP_ID } from "../world/location-predicates.js";
import { CSTR_ID, initialKojoString } from "../state/kojo-strings.js";
import { clothingPieceByCategory } from "../state/clothing-catalog.js";
import { charaOutfit } from "../state/clothing-outfits.js";
import { familyKojoRecord } from "../state/child-activity.js";
import { MAXPANTS, pantyPieceName } from "../state/panty-collection.js";
import { formatMoney } from "../state/money.js";
import { EIKI_DIARY_PLACES, MENTIONED_CHARACTERS, OUTING_ZONE_NAMES, SEKIBANKI_MENU } from "./formatter-data.generated.js";
import { ITEM_NAMES } from "../state/item-names.generated.js";
import { DEFAULT_KOJO_SYMBOLS, resolveKojoSymbol } from "./symbol-table.js";
import { relationOf } from "../world/relation.js";
import { aliceClothingWord, eikiDiaryField, eikiJobName, parseeAttitude } from "./personal-dialogue.js";
import { timeZoneOf } from "../world/time-of-day.js";
import { aliceArgument, aliceName, aliceShuffle, aliceVoice } from "./alice-voice.js";
import { personalVoice } from "./personal-voice.js";
import { getTflag, TFLAG_ID } from "../state/tflag.js";
import { talentDisplayName } from "../state/talent-categories.js";
import {
  ABL_ID,
  CFLAG_ID,
  FLAG_ID,
  MARK_ID,
  EQUIP_SLOT,
  EXP_ID,
  PALAM_ID,
  PALAMLV,
  TALENT_ID,
} from "../state/settlement.js";

export type KojoNameReference = number | string;
export type KojoNameResolver = (
  reference: KojoNameReference,
) => string | undefined;

export interface KojoNameRenderOptions {
  state: Readonly<GameState>;
  charaNum: number;
  nameResolver?: KojoNameResolver;
  aliases?: Readonly<Record<string, string>>;
  masterName?: string;
  targetName?: string;
  targetFallback?: string;
  /** Only numeric scratch registers of this invocation. */
  numericLocals?: readonly number[];
  numericArgs?: readonly number[];
  namedLocals?: Readonly<Record<string, number>>;
  stringLocals?: readonly string[];
  numericFallback?: (charaNum: number) => string;
  /** Optional deterministic source RNG for common authored text helpers. */
  rng?: Rng;
  /** Runtime predicate bridge for text helpers such as COND_STR. `null`
   * keeps unresolved conditions fail-closed at final validation. */
  evaluateCondition?: (raw: string) => boolean | null;
}

export interface KojoTextRenderOptions extends KojoNameRenderOptions {
  rng: Rng;
}

interface TextrMacro {
  end: number;
  alternatives: string[];
}

const TEXTR_PREFIX = "%TEXTR(";
const CALLNAME_RE = /%CALLNAME:([^%\r\n]+)%/g;
const CLOTHING_FORMATTER_RE = /%(SHOW_BOTTOM|SHOW_TOP|SHOW_下半身内衣|SHOW_上半身内衣)\(\s*(TARGET|MASTER|PLAYER|\d+)\s*(?:,\s*[^)]*)?\)%/gi;
const PANTSNAME_FORMATTER_RE = /%PANTSNAME\(\s*[^,]+,\s*(TARGET|MASTER|PLAYER|\d+)\s*(?:,\s*([01]))?\s*\)%/gi;
const TINKO_FORMATTER_RE = /%TINKO\(\s*(TARGET|MASTER|PLAYER|\d+)\s*(?:,\s*[^)]*)?\)%/gi;
const SLIT_FORMATTER_RE = /%SLIT\(\s*(?:TARGET|MASTER|PLAYER|\d+)?\s*(?:,\s*[^)]*)?\)%/gi;
const OPPAI_FORMATTER_RE = /%OPPAI_DESCRIPTION\(\s*(TARGET|MASTER|PLAYER|\d+)\s*(?:,\s*[^)]*)?\)%/gi;
const NIPPLE_FORMATTER_RE = /%NIPPLE_DESCRIPTION\(\s*(TARGET|MASTER|PLAYER|\d+)\s*(?:,\s*[^)]*)?\)%/gi;
const CSTR_TOKEN_RE = /%CSTR:(\d+):(\d+)%/g;
const NICKNAME_TOKEN_RE = /%NICKNAME:(\d+)%/g;
const INNERMOST_FUNCTION_FORMATTER_RE = /%([A-Z0-9_]+|K15_XIAOYENEWVISION_時間別挨拶|K17_(?:娇喘声|侍奉声|啾啪音|快乐_娇喘声|娇喘_绝顶)|金額表示|三桁区切)\(([^%\r\n]*)\)%/gi;
const HIP_FORMATTER_RE = /%HIP\(\s*(TARGET|MASTER|PLAYER|\d+)\s*(?:,\s*([01])\s*)?(?:,\s*\d+\s*)?\)%/gi;

/**
 * `@HIP` adjective pool — EVENT_MESSAGE.ERB:553-601 (the fork's UTF-8
 * Simplified Chinese wording). Index = the SELECTCASE arm 0-49; arms 38-49
 * map the four fantasy tiers onto a shared adjective each.
 */
const HIP_ADJECTIVES: readonly string[] = [
  "犹如去壳鸡蛋般白嫩的", // 0 — 幼儿体型
  "没什么肉但手感极佳的", // 1
  "孩童般稚嫩的", // 2
  "娇小的", // 3
  "可爱的", // 4
  "娇小可爱的", // 5 — -1 纤细体型
  "纤细匀称的", // 6
  "形状优美的", // 7
  "小巧纤细的", // 8
  "玲珑小巧的", // 9
  "白嫩嫩的", // 10
  "雪白弹嫩的", // 11
  "吹弹可破的娇嫩", // 12
  "洋溢着少女气息的紧致", // 13 — 普通/有肉体型
  "弹性极好洋溢着青春活力的", // 14
  "弹性极好洋溢着青春活力的", // 15
  "弹嫩紧致的", // 16
  "不带一丝赘肉的娇嫩", // 17
  "手感好到舍不得松手的", // 18
  "美型且紧致的", // 19
  "圆润紧致的", // 20
  "线条匀称优美的", // 21
  "雪白水润的", // 22
  "肉肉的", // 23 — 大屁股
  "丰满桃形的", // 24
  "从身材上难以想象的丰满", // 25
  "曲线诱人且弹性十足的", // 26
  "一看就是安产型的", // 27
  "丰满浑圆的", // 28
  "丰腴却没有赘肉的", // 29
  "带着成熟魅力的", // 30
  "肉感十足的", // 31 — 巨臀
  "成熟魅惑的丰满", // 32
  "丰腴浑圆、肉感极佳的", // 33
  "带着女性媚香的硕大", // 34
  "臀浪满溢而出的", // 35
  "熟透了的水蜜桃般的丰盈", // 36
  "令人欲罢不能的丰硕", // 37
  "令人无法移开视线的硕大", // 38-40 — 幻想
  "令人无法移开视线的硕大", // 39
  "令人无法移开视线的硕大", // 40
  "荡漾着白花花臀浪的", // 41-43
  "荡漾着白花花臀浪的", // 42
  "荡漾着白花花臀浪的", // 43
  "夺走人理性的巨大", // 44-46
  "夺走人理性的巨大", // 45
  "夺走人理性的巨大", // 46
  "仿佛将人吸住的超大", // 47-49
  "仿佛将人吸住的超大", // 48
  "仿佛将人吸住的超大", // 49
];

/** `@HIP` SELECTCASE ranges per ヒップサイズ (TALENT:108) — ERB:525-537. */
function hipAdjectiveRange(hipSize: number): readonly [number, number] {
  if (hipSize < -1) return [0, 13];
  if (hipSize === -1) return [5, 20];
  if (hipSize === 0) return [13, 23];
  if (hipSize === 1) return [13, 31];
  if (hipSize < 4) return [23, 38];
  return [23, 50];
}

/** `@HIP` TEXTR noun pools per body shape — ERB:639-648. */
function hipNounPool(hipSize: number, bodyType: number): readonly string[] {
  if (bodyType === -2 && hipSize <= -2) return ["屁屁", "屁股", "粉臀", "玉臀", "俏臀"];
  if (hipSize < 0) return ["屁屁", "屁股", "臀部", "粉臀", "玉臀", "俏臀"];
  if (hipSize < 2) return ["屁股", "臀部", "粉臀", "玉臀", "俏臀", "雪臀", "翘臀"];
  return ["屁股", "臀部", "雪臀", "玉臀", "肉尻", "肥臀", "翘臀"];
}

/** `@TOKANJIT` (INFO.ERB:954) — number → 汉字 numeral; liang mode = ARG:1. */
function toKanjiNumeral(value: number, liangMode: boolean): string {
  const digits = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  if (value >= 10000) return "ＢＵＧ";
  let out = "";
  let hasPrev = false;
  const thousands = Math.floor(value / 1000);
  if (thousands > 0) {
    out += (thousands === 2 && liangMode ? "两" : digits[thousands]!) + "千";
    hasPrev = true;
  }
  const hundreds = Math.floor(value / 100) % 10;
  if (hundreds > 0) {
    out += (hundreds === 2 && liangMode ? "两" : digits[hundreds]!) + "百";
    hasPrev = true;
  } else if (hasPrev && value % 100 > 0) {
    out += "零";
  }
  const tens = Math.floor(value / 10) % 10;
  if (tens > 0) {
    // @HIP never passes ARG:2, so a leading 1 keeps the non-abbreviated
    // "一十" form (INFO.ERB:983-988).
    out += digits[tens]! + "十";
    hasPrev = true;
  } else if (hasPrev && value % 10 > 0 && !out.endsWith("零")) {
    out += "零";
  }
  const units = value % 10;
  if (units > 0) {
    out += units === 2 && liangMode && !hasPrev ? "两" : digits[units]!;
  }
  return out;
}

/**
 * `@HIP` status-prefix arm — ERB:522-540. RNG consumption follows the
 * upstream IF/ELSEIF order under Emuera's short-circuit `&&`
 * (OperatorMethod.AndIntInt): a false left operand never rolls the RAND on
 * its right. The 欲情 gate uses the base-game PALAMLV table
 * (`PALAMLV[4] = 10000`; the MAGIC_DLC_好感亲密重做 branch lowers it to
 * 1000 and stays deferred with the DLC itself). The GETMETH_INT
 * transparency lookup is hard-wired to "汗湿": the fork passes simplified
 * 半透明(后) while CLOTHES_METH tables key on 半透明(後), so GETMETH_INT
 * always returns 0 and the upstream ternary always picks the cold arm.
 * Nested %SHOW_下半身内衣%/%PANTSNAME% tokens are emitted for the later
 * passes of `substituteKojoStateFormatters` to expand.
 */
function hipPrefix(slot: CharaSlot, charaNum: number, rng: Rng): string {
  const equip = (id: number) => slot.state.EQUIP?.[id] ?? 0;
  if ((slot.state.PALAM?.[PALAM_ID.欲情] ?? 0) >= PALAMLV[4]!) {
    if (rng.int(4) === 0) {
      if (equip(EQUIP_SLOT.レオタード) || equip(EQUIP_SLOT.ボディースーツ)) {
        return `紧贴着湿透%SHOW_下半身内衣(${charaNum},3)%、`;
      }
      if (equip(EQUIP_SLOT.下半身内衣１)) {
        return `紧贴着汗湿%PANTSNAME(${equip(EQUIP_SLOT.下半身内衣１)}, ${charaNum})%、`;
      }
      if (equip(EQUIP_SLOT.下半身内衣２)) {
        return `紧贴着汗湿%PANTSNAME(${equip(EQUIP_SLOT.下半身内衣２)}, ${charaNum})%、`;
      }
      return "浮现出晶莹汗珠、";
    }
  }
  if (rng.int(5) === 0) {
    const births = slot.state.EXP?.[EXP_ID.出産経験] ?? 0;
    if (births !== 0 && (slot.state.TALENT?.[TALENT_ID.ヒップサイズ] ?? 0) <= 0) {
      return `很难想象属于${toKanjiNumeral(births, true)}个孩子母亲、`;
    }
  }
  if (rng.int(5) === 0) {
    if (
      (slot.state.CFLAG?.[CFLAG_ID.乳ランクアップ] ?? 0) !== 0 &&
      (slot.state.TALENT?.[TALENT_ID.ヒップサイズ] ?? 0) > 0
    ) {
      // The ternary's condition is already guaranteed by this ELSEIF arm.
      return "怀孕后更显媚惑、";
    }
  }
  return "";
}

/**
 * `@HIP(ARG, ARG:1 = 1)` — EVENT_MESSAGE.ERB:516-664, ported verbatim:
 * status prefix (gated by ARG:1) + ヒップサイズ-tiered adjective +
 * TEXTR noun. Rolls exactly like the ERB: a failed IF chain arm, one
 * RAND(lo,hi) for the adjective, one RAND:len for the @TEXTR noun.
 */
function hipDescription(
  slot: CharaSlot,
  charaNum: number,
  withPrefix: boolean,
  rng: Rng,
): string {
  const hipSize = slot.state.TALENT?.[TALENT_ID.ヒップサイズ] ?? 0;
  const bodyType = slot.state.TALENT?.[TALENT_ID.体型] ?? 0;
  // Evaluation order == upstream RNG consumption order: the status prefix
  // arm rolls first, then the tiered adjective, then the TEXTR noun.
  const prefix = withPrefix ? hipPrefix(slot, charaNum, rng) : "";
  const [lo, hi] = hipAdjectiveRange(hipSize);
  const adjective = HIP_ADJECTIVES[lo + rng.int(hi - lo)] ?? HIP_ADJECTIVES[lo]!;
  const nouns = hipNounPool(hipSize, bodyType);
  const noun = nouns[rng.int(nouns.length)] ?? nouns[0]!;
  return prefix + adjective + noun;
}

const FSYN_CN_ALTERNATIVES: Readonly<Record<string, readonly string[]>> = {
  揉弄: ["揉弄", "爱抚", "抚弄", "把玩"],
  抚弄: ["抚弄", "撩拨", "揉弄"],
  淫荡: ["淫荡", "情色", "猥亵", "下流", "低俗", "好色"],
  激烈的: ["激烈的", "强烈的", "凶猛的", "暴力的", "狂暴的", "无情的"],
  射: ["抽送", "倾注", "泄出", "喷出", "射精", "喷射", "迸射", "释放"],
  射精: ["泄出", "喷出", "射精", "喷射", "射", "释放"],
  灌注: ["灌注", "泵送", "喷射", "喷溅", "射出"],
  喷射: ["喷射", "溅射", "射", "喷出"],
  填充: ["填充", "塞满", "填塞", "塞入", "灌满"],
  扭动: ["蠕动", "扭动", "蜿蜒", "扭摆", "扭曲"],
  夹紧: ["夹紧", "按压", "绞紧", "咬紧"],
  蛇缠: ["蛇缠", "螺吸", "淫扭", "浪摆", "波颤"],
  榨取: ["榨取", "挤榨", "绞拧"],
  呻吟: ["呻吟", "呜咽", "尖叫", "哀鸣"],
  潮喷: ["潮喷", "涌浆", "溅汁"],
  淫颤: ["淫颤", "浪扭", "高潮颤", "哆嗦", "蜜颤"],
  搏动: ["搏动", "悸动", "颤抖", "抽搐", "膨胀"],
  深处: ["直达花芯", "直捣最深处的软肉"],
  高潮: ["高潮", "绝顶"],
  磨臀: ["磨臀", "抽插", "旋扭", "猛肏", "浪动", "摇臀", "摇摆", "扭摆", "顶弄"],
  抽插: ["抽插", "猛撞", "插入", "捅入", "猛冲"],
  抽插2: ["研磨", "泵送", "捣入", "锤打"],
  插入: ["猛塞", "顶入", "捅入", "推入", "插入", "捅进", "埋入", "深入", "放入"],
  按倒: ["按", "推", "扔", "投", "抓", "推挤"],
  阴茎: ["阴茎", "老二", "肉棒", "那活儿", "鸡鸡", "鸡巴"],
  蛋蛋: ["蛋蛋", "阴囊", "睾丸", "蛋袋"],
  阴道: ["小穴", "嫩穴", "肉穴"],
  胯部: ["胯下", "小腹", "私密处", "私处"],
  裆部: ["胯下", "小腹", "私密处", "私处"],
  翘臀: ["翘臀", "丰臀"],
  肛门: ["屁穴", "尻穴", "肛门", "臀部", "屁股"],
  胸部: ["乳房", "乳头", "欧派", "硕果", "巨乳", "胸部"],
  阴唇: ["阴唇", "嫩穴蜜唇", "阴道肉褶", "嫩穴花唇"],
  slit: ["唇缝", "蜜缝", "秘处", "私处", "穴口", "蜜肉", "肉蚌"],
  私处: ["唇缝", "蜜缝", "秘处", "私处", "穴口", "蜜肉", "肉蚌"],
  蜜汁: ["爱液", "嫩穴蜜汁", "阴道花蜜", "淫荡蜜液", "滚烫甘蜜"],
  唇部吞咽音: ["嗯呜", "咕啾", "啵啾", "呲溜", "啾噜", "滋啵", "呸咯", "咕啾啾"],
  嘴唇闷音: ["嗯", "嗯嗯", "姆噗", "呣呋", "呣噗", "呼呜", "啊呜", "嗯噗", "呣呵", "呣嗯", "呣咯"],
  唇间溢出: ["噗哈", "呼哇", "哈啊啊", "噗啊"],
  嘿: ["嘿", "咦", "啊", "呀", "呀"],
};

const LIGHT_MOANS = ["嗯", "嗯", "嗯", "啊嗯", "唔", "呃唔", "哈", "哈啊", "啊", "啊呜", "唏", "呼哇", "嗯哼", "哈呀", "啊啊", "哦哦", "诶", "呀", "哦"] as const;
const MILD_MOANS = ["哼", "哦嗯", "哈嗯", "嗯嗯", "啊嗯", "哈啊", "啊啊", "呀", "嗯啊", "哈哈嘿", "哈咦", "啊嘿", "呢呀", "呃哇", "唏呀", "嗯呀", "呀啊", "嗯呼呼"] as const;
const HEAVY_MOANS = ["啊啊呜嗯啊", "齁哦啊嗯", "呜呜哦嗯嘎啊", "哈嗯哈啊", "嗯嗯嘎啊", "哈呀啊", "嗯嗯啊", "啊啊嗯", "嗯嗯噗啊", "哈嗯嘎啊呜", "呢呀啊嗯", "啊咿啊"] as const;
const SEMEN_WORDS = ["子种汁", "白浊", "精液", "妊娠汁", "肉棒牛奶", "孕汁", "受孕牛奶", "白浊乳液", "生命之源"] as const;

function parseFormatterArguments(raw: string): string[] {
  const args: string[] = [];
  let current = "";
  let depth = 0;
  let quoted = false;
  for (let index = 0; index < raw.length; index++) {
    const char = raw[index]!;
    if (char === '"' && raw[index - 1] !== "\\") quoted = !quoted;
    if (!quoted) {
      if (char === "(") depth++;
      else if (char === ")") depth--;
      else if (char === "," && depth === 0) {
        args.push(current.trim());
        current = "";
        continue;
      }
    }
    current += char;
  }
  args.push(current.trim());
  return args;
}

function formatterString(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  const quoted = value.startsWith('@"') ? value.slice(1) : value;
  if (quoted.length >= 2 && quoted.startsWith('"') && quoted.endsWith('"')) {
    return quoted.slice(1, -1).replaceAll('""', '"').replaceAll('\\"', '"');
  }
  return quoted;
}

function formatterPick(values: readonly string[], options: KojoNameRenderOptions): string {
  if (values.length === 0) return "";
  const index = options.rng?.int(values.length) ?? 0;
  return values[((index % values.length) + values.length) % values.length] ?? values[0]!;
}

function formatFsyn(raw: string, options: KojoNameRenderOptions): string | null {
  const [base, ...flags] = formatterString(raw).split(":");
  let choices = FSYN_CN_ALTERNATIVES[base === "lips_muffle" ? "嘴唇闷音" : base!];
  if (base === "淫荡" && flags.includes("ly")) {
    choices = ["淫荡地", "情色地", "猥亵地", "下流地", "低俗地", "好色地"];
  } else if (base === "插入" && flags.includes("f")) {
    choices = ["推入", "引导", "滑入", "纳入", "插入", "滑进"];
  } else if (base === "射精" && flags.includes("v")) {
    choices = ["射精", "射出"];
  }
  return choices ? formatterPick(choices, options) : null;
}

function formatMoan(args: readonly string[], options: KojoNameRenderOptions): string {
  const mode = formatterString(args[0]) || "l";
  const count = Math.max(1, Number(args[2] || 1) || 1);
  const pool = mode === "h" || mode === "heavy"
    ? HEAVY_MOANS
    : mode === "m" || mode === "mild"
      ? MILD_MOANS
      : LIGHT_MOANS;
  return Array.from({ length: count }, () => formatterPick(pool, options)).join(",");
}

/** M_KOJO_K30_関数・お説教ライブラリ.ERB @K30_C_NAME. */
function eikiName(args: readonly string[], options: KojoNameRenderOptions): string | null {
  const { state } = options;
  const raw = formatterString(args[0]).toUpperCase();
  const reg = /^(LOCAL|ARG)(?::(\d+))?$/.exec(raw);
  const eiki = state.charas[30];
  const count = options.namedLocals?.累计;
  const subject = raw === "持主" ? options.namedLocals?.持主
    : raw === "LOCAL:RAND(累计)" && options.rng && count && count > 0 && count <= 255
      ? options.numericLocals?.[options.rng.int(count)]
    : /^(MASTER|PLAYER)$/.test(raw) ? 0 : raw === "TARGET" ? options.charaNum
    : raw === "CFLAG:1901" ? firstLandlord(state)
    : reg ? (reg[1] === "ARG" ? options.numericArgs : options.numericLocals)?.[Number(reg[2] ?? 0)]
    : /^\d+$/.test(raw) ? Number(raw) : undefined;
  if (subject === undefined || !Number.isSafeInteger(subject) || args.length > 2) return null;
  const mode = Number(args[1] ?? 0);
  if (![0, 1, 2, 3].includes(mode)) return null;
  if (mode === 3) {
    if (subject === 14) return "氷精";
    const race = (subject === 0 ? state.master : state.charas[subject])?.state.TALENT;
    if (!race) return null;
    if (race[TALENT_ID.追加種族] && (race[TALENT_ID.人类] === 1 || race[TALENT_ID.妖怪] === 1)) {
      return talentDisplayName(TALENT_ID.追加種族, race[TALENT_ID.追加種族]!) || null;
    }
    for (let id = TALENT_ID.人类 as number; id < TALENT_ID.追加種族; id++) {
      if (race[id]) return talentDisplayName(id, race[id]!) || null;
    }
    return null;
  }
  if (mode && subject === 0) return mode === 1 ? "某人" : "其他人";
  if (subject === 0) {
    const name = options.masterName || state.master.callName || "主角";
    if (eiki?.state.CFLAG[CFLAG_ID.勃然大怒] || (eiki?.state.MARK[MARK_ID.反発刻印] ?? 0) > 0) {
      return name + "桑";
    }
    const nickname = state.kojoStrings?.cstr?.[30]?.[CSTR_ID.K30_私下称呼];
    if (nickname && eiki?.state.TALENT[TALENT_ID.恋慕] &&
        (Object.values(state.charas).filter(s => s?.location === state.master.location).length <= 1 ||
         chkDateNow(eiki.state.CFLAG[CFLAG_ID.约会中] ?? 0))) return nickname;
    return (state.displayNames?.[30]?.[0] || name) + "桑";
  }
  if (subject === 18 || subject === 19) return subject === 18 ? "莉莉白桑" : "莉莉黑桑";
  if (subject === 80 && eiki && state.charas[80] && eiki.location !== state.charas[80]?.location) return "御阿礼之子";
  const name = (subject === options.charaNum ? options.targetName : undefined)
    ?? resolvedReference(subject, options) ?? options.numericFallback?.(subject);
  if (!name) return null;
  return subject === 76 || subject === 129 ? name : name + (subject === 113 ? "大人" : "桑");
}

function firstLandlord(state: Readonly<GameState>): number | undefined {
  // The saved number identifies the first encounter. Old saves and AI-only
  // sessions may have no numeric write, in which case use the selected home.
  return state.charas[30]?.state.CFLAG[CFLAG_ID.K30_初遇家主] || playerBaseOwner(state);
}

function evaluateCommonFormatter(
  name: string,
  rawArguments: string,
  options: KojoNameRenderOptions,
): string | null {
  const args = parseFormatterArguments(rawArguments);
  switch (name.toUpperCase()) {
    case "DATE_HITOGOMI_SYUBETU": {
      // MOVEMENTS/物件関連/MOB.ERB:77. The label is descriptive, never
      // instantiate another NPC or change the actual witness list.
      if (!options.rng || !/^(?:0|CFLAG:(?:PLAYER|MASTER):現在位置)?$/.test(rawArguments.trim())) return null;
      const map = mapIdOfLocation(options.state.master.location);
      const id = locationToRoomId(options.state.master.location);
      if (map === null || id === null) return null;
      const r = (n: number) => options.rng!.int(n);
      const word = map === 10 ? id === 1050 ? "月人" : "玉兔"
        : map === 9 ? id !== 960 && !r(3) ? "鬼" : "妖怪"
        : map === 8 ? id === 840 && !r(5) ? "人类" : "妖怪"
        : map === 6 ? !r(5) ? "人类" : !r(3) ? "妖怪" : "死神"
        : map === 4 ? r(5) ? "妖怪兔" : "人类"
        : map === 3 ? "妖精女仆"
        : map === 2 ? r(5) ? "人类" : "妖怪"
        : map === 1 ? !r(2) ? "人类" : "妖怪" : "";
      return word + "少女";
    }
    case "PANTSNAME": {
      if (options.charaNum !== 30) return null;
      const raw = rawArguments.replace(/\s/g, "");
      const picked = raw === "FINDELEMENT(PANTS_TEMP:持主:0,1,0),持主";
      if (!picked && raw !== "LOCAL,30") return null;
      const id = picked ? options.namedLocals?.持主 : 30;
      if (!id || !options.state.charas[id]) return null;
      const bag = options.state.pantsTemp?.[id];
      const piece = picked ? Array.from({ length: MAXPANTS }, (_, i) => i).find(i => bag?.[i] === 1)
        : options.numericLocals?.[0];
      if (piece === undefined || piece < 0 || piece >= MAXPANTS) return null;
      const label = pantyPieceName(options.state, id, piece);
      return label.startsWith("胖次 #") ? null : label;
    }
    case "K73_FOODSNAME": {
      if (args.length !== 1 || !options.rng || options.charaNum !== 73) return null;
      const food = /^(甜品|料理|酒饮)$/.exec(formatterString(args[0]))?.[1];
      if (!food) return null;
      const summer = food === "甜品" && options.state.time.season === 2 && options.rng.int(3) !== 0;
      const table = SEKIBANKI_MENU[summer ? "夏季甜品" : food];
      return table?.length ? formatterPick(table, options) : null;
    }
    case "GET_JOBNAME":
      if (args.length !== 1 || !options.state.charas[30] ||
          !(args[0] === "30" || (args[0] === "TARGET" && options.charaNum === 30))) return null;
      return eikiJobName(options.state.time.tickValue);
    case "K30_DIARY_PLACE": {
      if (options.charaNum !== 30 || !args[0] || args.length > 2 || !/^[01]$/.test(args[1] ?? "0")) return null;
      const base = options.state.homeLocation ?? options.state.master.homeLocation;
      const eiki = options.state.charas[30];
      let room: number | null;
      if (/^MAIN_MAP\s*\*\s*100$/.test(args[0])) {
        const map = base ? mapIdOfLocation(base) : MAIN_MAP_ID;
        if (map === null) return null;
        room = map * 100;
      } else if (/^CFLAG:(?:(?:30|TARGET):)?現在位置$/.test(args[0]) && eiki) {
        room = locationToRoomId(eiki.location);
      } else if (args[0] === "CFLAG:MASTER:現在位置") {
        room = locationToRoomId(options.state.master.location);
      } else if (args[0] === "CFLAG:MASTER:初期位置") {
        room = options.state.master.state.CFLAG[CFLAG_ID.初期位置] ?? (base ? locationToRoomId(base) : null);
      } else return null;
      if (room === null || room < 0 || room >= 1200) return null;
      if (eiki?.state.CFLAG[CFLAG_ID.初期位置] === room) return "自己的房间";
      const places = EIKI_DIARY_PLACES;
      const label = places.overrides[room] ?? places.defaults[Math.trunc(room / 100)] ?? "見知らぬ場所";
      return args[1] === "1" ? places.translations[label] ?? label : label;
    }
    case "STR_TR": {
      // Str.csv uses the outing-zone id, not a region prefix or a portrait room.
      if (!/^6000\s*\+\s*\(\s*CFLAG:MASTER:現在位置\s*\/\s*10\s*\)$/.test(rawArguments.trim())) return null;
      const room = locationToRoomId(options.state.master.location);
      if (room === null || room < 0 || room >= 1200) return null;
      return OUTING_ZONE_NAMES[6000 + Math.trunc(room / 10)] ?? "";
    }
    case "UNICODE": {
      // Printable code points only. Avoid Emuera control characters and unpaired surrogates.
      if (args.length !== 1 || !/^(?:0x[0-9a-f]{1,6}|\d{1,7})$/i.test(args[0]!)) return null;
      const code = Number(args[0]);
      if (code < 32 || code > 0x10ffff || (code >= 0x7f && code <= 0x9f) || (code >= 0xd800 && code <= 0xdfff)) return null;
      return String.fromCodePoint(code);
    }
    case "金額表示":
    case "三桁区切": {
      const amount = Number(rawArguments);
      if (!/^-?\d+$/.test(rawArguments.trim()) || !Number.isSafeInteger(amount)) return null;
      return name === "金額表示" ? formatMoney(amount) : amount.toLocaleString("en-US");
    }
    case "ONEDARI_MASTER_TINKO":
    case "M_KOJO_K70_MASTER_TINKO":
    case "K78_ARMPIT_HAIR_MODIFIER":
    case "K78_NIPPLE_MODIFIER":
    case "K65_AEGI":
    case "M_KOJO_K111_AUTO":
    case "SEXWORDS_K113":
    case "M_KOJO_K70_AUTO":
    case "M_KOJO_K83_AUTO":
      return personalVoice(name.toUpperCase(), rawArguments.trim() ? args : [], options.charaNum, options.state, options.rng);
    case "K9_CALL_OF_SEX": {
      if (options.charaNum !== 135 || rawArguments.trim()) return null;
      return [1, 3].includes(options.state.master.state.TALENT[TALENT_ID.性別] ?? 0) ? "她" : "他";
    }
    case "KOSUZU_BI": {
      const slot = options.state.charas[70]?.state;
      if (!slot || options.charaNum !== 70 || args.length !== 1) return null;
      switch (args[0]) {
        case '"❤"': return slot.TALENT[TALENT_ID.恋慕] ? "❤" : "";
        case '"！❤"': return slot.TALENT[TALENT_ID.恋人] ? "❤" : "！";
        case '"！♪"': return slot.TALENT[TALENT_ID.恋慕] ? "♪" : "！";
        case '"？♪"': return (slot.ABL[ABL_ID.親密] ?? 0) >= 5 ? "♪" : "？";
        default: return null;
      }
    }
    case "TINKO_SIMPLE": {
      if (args.length !== 1 || !/^(?:TARGET|PLAYER|MASTER|\d+)$/.test(args[0]!)) return null;
      const id = args[0] === "TARGET" ? options.charaNum : Number(args[0]) || 0;
      const slot = id ? options.state.charas[id] : options.state.master;
      if (!slot) return null;
      const words: Record<number, string> = { 1: "幼小的", 2: "寒酸的", 3: "健壮的", 4: "发光的", 5: "凶猛的", 6: "粗壮的", 10: "驴一样的" };
      return (words[slot.state.TALENT[TALENT_ID.形状] ?? 0] ?? "") + "肉棒";
    }
    case "K11_ZE": {
      const slot = options.state.charas[11];
      if (!slot || args.length > 3 || !/^(?:"[^"]*")?$/.test(args[0]!) ||
          !/^[0-5]$/.test(args[1] ?? "0") || !/^[01]$/.test(args[2] ?? "0")) return null;
      if (!slot.state.CFLAG[CFLAG_ID.K11_语尾]) return "";
      let word = args[0] === '"daze"' ? "da★ze" : "ze";
      if (args[2] === "1") word = word[0]!.toUpperCase() + word.slice(1);
      return ["，" + word, word, word + "…", word, "…" + word, "…da…ze"][Number(args[1] ?? 0)]!;
    }
    case "MUSIC_INSTRUMENT":
      // K11_2_自制.ERB:37. Empty when playing without an instrument.
      if (rawArguments.trim()) return null;
      return ["", "电子琴", "钢琴", "吉他", "小号", "小提琴"][getTflag(options.state, TFLAG_ID.使用楽器)] ?? null;
    case "K59_HAIR": {
      const slot = options.state.charas[59];
      if (!slot || rawArguments.trim()) return null;
      return ["齐腰长发", "短发", "披肩发"][slot.state.CFLAG[CFLAG_ID.K59_发型] ?? 0] ?? null;
    }
    case "K15_XIAOYENEWVISION_時間別挨拶": {
      if (rawArguments.trim()) return null;
      const zone = timeZoneOf(options.state.time.tickValue);
      return zone <= 2 ? "早上好" : zone <= 4 ? "你好" : "晚上好";
    }
    case "K88_KYOKO_HEART": return rawArguments.trim() ? null : "♥";
    case "M_KOJO_K70_KOSUZUBOOM": {
      const reader = options.state.charas[70];
      if (!reader || rawArguments.trim()) return null;
      return ["", "推理小说", "恋爱小说", "SF小说", "幻想小说", "漫画", "轻小说"][
        (reader.state.CFLAG[CFLAG_ID.K70_书籍偏好] ?? 0) % 10] ?? "";
    }
    case "M_KOJO_K70_AISATSU": {
      if (rawArguments.trim()) return null;
      const minute = options.state.time.tickValue % 1440;
      return minute >= 240 && minute < 600 ? "早上好" : minute >= 600 && minute < 1080 ? "你好" : "晚上好";
    }
    case "M_KOJO_K70_OKAERI": {
      const home = options.state.charas[70]?.state.CFLAG[CFLAG_ID.初期位置];
      const base = options.state.master.state.CFLAG[CFLAG_ID.初期位置];
      if (rawArguments.trim() || home === undefined || base === undefined) return null;
      return home === base ? "欢迎回来！" : (options.masterName || options.state.master.callName || "主角") + "桑、欢迎！";
    }
    case "K88_KYOKO_CALLNAME": {
      // K88:6030–6098. Address the *named* person, even when off stage.
      const arg = rawArguments.trim();
      if (!/^(?:MASTER|TARGET|-1|\d+)?$/.test(arg)) return null;
      const id = arg === "TARGET" ? options.charaNum : /^\d+$/.test(arg) ? Number(arg) : 0;
      const who = id === 0 ? options.state.master.callName || options.masterName
        : options.state.charas[id]?.callName ?? resolvedReference(id, options);
      if (!who) return null;
      const called = id === 0 ? options.state.kojoStrings?.cstr?.[88]?.[CSTR_ID.自称] || who : who;
      const honorific = ["星", "白莲"].includes(who) ? "大人"
        : ["纳兹琳", "一轮", "村纱", "鵺", "猯藏"].includes(who) ? "桑"
        : who !== "小伞" && (options.state.flagStore[FLAG_ID.扮演] ?? 0) === id ? "" : "酱";
      return called + honorific;
    }
    case "DISHNAME_TR":
      // Meal handlers pass the pre-consumption snapshot for this turn.
      return /^(?:DISH_NAME|DISHNAME)?$/.test(rawArguments.trim()) ? options.state.dish?.name || null : null;
    case "ITEMNAME_TR": {
      const arg = /^\(([^()]+)\)$/.exec(rawArguments.trim())?.[1] ?? rawArguments.trim();
      const local = /^LOCAL:(\d+)$/.exec(arg);
      const id = arg === "TFLAG:193" ? getTflag(options.state, TFLAG_ID.SELECTCOM的分岐)
        : arg === "TFLAG:194" ? getTflag(options.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)
        : local ? options.numericLocals?.[Number(local[1])]
        : /^\d+$/.test(arg) ? Number(arg) : undefined;
      return id === undefined ? null : ITEM_NAMES[id] ?? null;
    }
    case "GET_MAPNAME": {
      if (args.length > 2 || !/^[01]$/.test(args[1] ?? "0")) return null;
      const home = options.state.homeLocation ?? options.state.master.homeLocation;
      const ref = /^CFLAG:(\d+|TARGET|MASTER):現在位置$/.exec(args[0] ?? "");
      const slot = ref && (ref[1] === "MASTER" || ref[1] === "0" ? options.state.master :
        options.state.charas[ref[1] === "TARGET" ? options.charaNum : Number(ref[1])]);
      const id = slot ? locationToRoomId(slot.location)
        : args[0] === "MAIN_MAP" ? (home ? mapIdOfLocation(home) : MAIN_MAP_ID)
        : /^\d+$/.test(args[0] ?? "") ? Number(args[0]) : null;
      if (id === null) return null;
      // PLACE_拠点別分岐.ERB:20–84, short and long forms.
      const names = args[1] === "1"
        ? ["神社", "寺庙", "人里", "洋馆", "竹林", "森林", "冥界", "山麓", "山顶", "地底", "月界", "魔界"]
        : ["博麗神社", "命蓮寺", "人間之里", "霧之湖～紅魔館", "迷途竹林", "魔法之森", "三途之川～冥界",
           "妖怪之山 (山麓)", "妖怪之山 (山頂)", "地底", "夢之世界～月", "魔界"];
      return names[id] ?? "谜";
    }
    case "K2_BREASTS_DESCRIPTION": {
      if (!/^(?:0|TARGET|\d+)?$/.test(rawArguments.trim()) || !options.rng) return null;
      const talent = options.state.charas[Number(args[0]) || options.charaNum]?.state.TALENT;
      if (!talent) return null;
      const size = (talent[TALENT_ID.胸围] ?? 0) - (talent[TALENT_ID.体型] === -2 ? 1 : 0);
      // K2_独自関数.ERB:179–210 uses one TEXTR for each half.
      const adj = size >= 2 ? "快要装不下的/令人瞠目结舌的大小的/沉甸甸很有重量感的/丰满的/非常巨大的/DuangDuang的/大得下流的"
        : size === 1 ? "丰满的/比较大的/丰腴的/圆润的" : size === 0 ? "柔软的/有女性魅力的隆起的/水灵灵的"
        : size === -1 ? "适中的/小不点/比较小的" : "单薄的/平缓的/没肉的";
      const noun = size >= 2 ? "乳房/胸部/爆乳" : size >= 0 ? "乳房/胸部" : "胸部";
      return formatterPick(adj.split("/"), options) + formatterPick(noun.split("/"), options);
    }
    case "PANTS_DESCRIPTION": {
      if (!/^EQUIP:TARGET:下半身(?:内衣|下着)２\s*,\s*TARGET$/.test(rawArguments.trim())) return null;
      const slot = options.state.charas[options.charaNum];
      if (!slot || slot.state.CFLAG[CFLAG_ID.没穿内裤]) return null;
      const piece = slot.state.EQUIP[EQUIP_SLOT.下半身内衣２];
      if (piece === 18 || !piece) return charaOutfit(slot.charaNum)?.underwearAdj ?? "";
      const item = clothingPieceByCategory("下半身内衣_ずらし可能", piece);
      return item ? item.描写 ?? "" : null;
    }
    case "THIGHS": {
      // EVENT_MESSAGE.ERB:665–702. One draw with an exclusive upper bound.
      const slot = options.state.charas[options.charaNum];
      if (!slot || !options.rng || rawArguments.trim() !== "TARGET") return null;
      const size = slot.state.TALENT[TALENT_ID.ヒップサイズ] ?? 0;
      const index = size < -1 ? options.rng.int(5) : size < 1 ? 2 + options.rng.int(6) : 4 + options.rng.int(7);
      return ["滑溜溜的", "纤细的", "修长的", "匀称的", "摸起来感觉很好的", "优美紧致的",
        "白玉无瑕般的", "柔软的", "丰盈的", "丰腴的", "丰满的"][index] + "大腿";
    }
    case "K17_GET_SKIRT":
    case "K17_GET_CLOTHNAME_TOP":
    case "K17_GET_CLOTHNAME_BOTTOM":
    case "K17_GET_CLOTHNAME_TOP_UNDER":
    case "K17_GET_CLOTHNAME_BOTTOM_UNDER": {
      if (args.length > 2 || !/^(?:TARGET|17|K17C_ID)?$/.test(args[0] ?? "") || !/^[01]$/.test(args[1] ?? "0")) return null;
      const who = options.state.charas[args[0] === "TARGET" ? options.charaNum : 17];
      return who ? aliceClothingWord(who, name.toUpperCase(), args[1] === "1") : null;
    }
    case "K17_AUTO_PVOICE": case "K17_AP_DEC": case "K17_AP_NUM": case "K17_AP_FINISH":
    case "K17_CALL_G": case "K17_CALL_P": case "K17_HEART": case "K17_HEART2": case "K17_BLUSH":
    case "K17_快乐_娇喘声": case "K17_娇喘_绝顶":
    case "K17_GT": case "K17_娇喘声": case "K17_侍奉声": case "K17_啾啪音":
      return aliceVoice(name.toUpperCase(), rawArguments.trim() ? args : [], options);
    case "CIRNO_TEABAG": {
      const { state, rng } = options;
      const cirno = state.charas[14]?.state;
      if (!cirno || options.charaNum !== 14 || rawArguments.trim() || !rng) return null;
      const trusted = (...ids: number[]) => ids.some(id => (state.charas[id]?.state.CFLAG[CFLAG_ID.信頼度] ?? 0) >= 1000);
      const map = mapIdOfLocation(state.homeLocation ?? state.master.homeLocation ?? state.master.location);
      const red = map === 3 || map === 5 || (trusted(15, 16, 17) && !rng.int(3));
      const base = red ? "红茶" : "绿茶";
      if (Object.values(state.charas).filter(slot => slot.location === state.master.location).length > 1) {
        return formatterPick([base, base], options);
      }
      const choice = getTflag(state, TFLAG_ID.SELECTCOM的分岐) + (cirno.TALENT[TALENT_ID.恋人] ?? 0);
      const season = state.time.season;
      const tea = [base, base];
      if (cirno.TALENT[TALENT_ID.恋慕] && cirno.CFLAG[CFLAG_ID.K14_花茶]) {
        // The author appends the third word without a separator (lines 637–646).
        tea[0] = "菊花茶";
        tea[1] = "茉莉花茶" + (trusted(13) && !rng.int(5) ? "洋甘菊茶"
          : season === 3 || season === 4 ? "菊花茶" : "茉莉花茶");
      }
      const cultured = (cirno.ABL[ABL_ID.教養] ?? 0) >= 2;
      if (choice === 2) {
        tea.push("大麦茶", "绿豆沙", "雪梨汁", "抹茶牛奶", "西瓜汁");
        if (cultured) tea.push("淡盐冰茶", "冰巧克力");
        if (cultured && trusted(58, 90, 112, 143)) tea.push("豆浆");
      } else if (choice === 1) tea.push("玄米茶", "红糖水", "酸梅汤");
      else if (!choice) tea.push("薄荷茶", "糖水");
      else if (choice === -1) tea.push("青汁", "柠檬水");
      if (choice >= 0 && choice <= 2 && (cultured || trusted(5, 6, 7))) tea.push("咖啡");
      if (choice === 2 && season === 2) tea.push("西瓜汁");
      return formatterPick(tea, options);
    }
    case "CIRNO_RS":
    case "K17_SPLIT_SHUFFLE":
    case "K17_RS": {
      // K17 EVENT11/22 constructs its argument before selecting a word.
      // Only these three source expressions can enter the concatenation.
      if (name.toUpperCase() === "K17_RS" && options.charaNum === 17 && options.rng &&
          rawArguments.replace(/\s/g, "") === 'HIP(TARGET)+"/"+OPPAI_DESCRIPTION(TARGET,1)+"/"+THIGHS(TARGET)') {
        const words = ["%HIP(TARGET)%", "%OPPAI_DESCRIPTION(TARGET,1)%", "%THIGHS(TARGET)%"]
          .map(token => substituteKojoStateFormatters(token, options)).join("/");
        return words.includes("%") ? null : formatterPick(words.split("/"), options);
      }
      // K17_追加ライブラリ.ERB:691–710. The one-result form takes
      // exactly one random pick. Other arities mutate extra RESULTS slots.
      if (!options.rng || args.length > 2 || args.some(arg => !/^@?"(?:[^"\\]|\\.|"")*"$/.test(arg))) return null;
      const delimiter = args.length === 2 ? formatterString(args[1]) : "/";
      if (!delimiter) return null;
      const parts = formatterString(args[0]).split(delimiter);
      if (name.toUpperCase() === "CIRNO_RS" && options.charaNum !== 14) return null;
      if (name.toUpperCase() === "K17_SPLIT_SHUFFLE") {
        return options.charaNum === 17 && parts.length <= 128 ? aliceShuffle(parts, options.rng) : null;
      }
      return formatterPick(parts, options);
    }
    case "K23_CALLNAME": {
      const youmu = options.state.charas[23];
      if (!youmu || !/^(?:@?"(?:[^"]|"")*")?$/.test(rawArguments.trim())) return null;
      const married = ((youmu.state.CFLAG[CFLAG_ID.K23_记忆] ?? 0) & (1 << 6)) !== 0;
      const master = options.masterName || options.state.master.callName || "主角";
      return (married ? "夫君" : master) + formatterString(args[0]);
    }
    case "K36_BOYO":
      return rawArguments.trim() ? null : evaluateCommonFormatter("PRINT_MALE_CN", '"小哥哥:小姐姐", MASTER', options);
    case "K73_BESTIE_AROUND": {
      if (rawArguments.trim() || !options.rng) return null;
      const banki = options.state.charas[73];
      if (!banki) return null;
      const others = Object.values(options.state.charas).filter(c => c.charaNum !== 73 && c.location === banki.location);
      const friends = others.filter(c => relationOf(73, c.charaNum, options.state) > 0);
      if (!friends.length) return others.length ? "别人" : "没有";
      const selected = friends[options.rng.int(friends.length)]!;
      return selected.callName || resolvedReference(selected.charaNum, options) || null;
    }
    case "K60_MASTER": {
      if (!/^(?:[01])?$/.test(rawArguments.trim())) return null;
      const master = options.masterName || options.state.master.callName || "主角";
      if (args[0] === "1" || options.state.charas[60]?.state.TALENT[TALENT_ID.恋人]) return master;
      const attitude = parseeAttitude(options.state, options.charaNum);
      return attitude === null ? null : attitude === 1 || attitude === 2 ? master : master + "桑";
    }
    case "K60_NAME_WITH_HONORIFICS": {
      const raw = rawArguments.trim();
      const alias = /^\[\[([^\]]+)\]\]$/.exec(raw);
      const id = alias ? resolveKojoSymbol(DEFAULT_KOJO_SYMBOLS, "CHARA", alias[1]!)
        : /^\d+$/.test(raw) ? Number(raw) : null;
      if (id === null) return null;
      const called = resolvedReference(id, options) ?? MENTIONED_CHARACTERS[id]?.name;
      if (!called) return null;
      if ([38, 49, 55, 97, 17].includes(id)) return called;
      if (id === 83 || id === 84) {
        const gender = options.state.charas[id]?.state.TALENT[TALENT_ID.性別] ?? MENTIONED_CHARACTERS[id]?.gender;
        return gender === undefined ? null : called + (gender === 2 ? "君" : "酱");
      }
      return called + "桑";
    }
    // COMMON:2578,2640 converts the one-based total DAY, independent of
    // the editable current season/date shown by the calendar UI.
    case "DIARY_KANJI":
    case "DIARY_SYMBOL_DATE": {
      const slot = options.namedLocals?.PAGECOUNT;
      if (rawArguments.trim() !== "PAGECOUNT" || !slot || slot < 1 || slot > 100) return null;
      if (name === "DIARY_KANJI") return toKanjiNumeral(slot, false);
      const n = slot % 12;
      const month = n >= 1 && n <= 3 ? "○" : n >= 4 && n <= 6 ? "□" : n >= 7 && n <= 9 ? "△" : "☆";
      return month + "月" + "○×■●▲★◆☆□△"[slot % 10] + "日";
    }
    case "K30_DIARY_DATA":
    case "NAME_TR": {
      if (name === "NAME_TR" && rawArguments === "LOCALS") return options.stringLocals?.[0] ?? null;
      const field = name === "NAME_TR"
        ? /^K30_DIARY_DATA\(\s*PAGENUM\s*,\s*(4)\s*\)$/.exec(rawArguments)?.[1]
        : /^PAGENUM\s*,\s*([0-5])$/.exec(rawArguments.trim())?.[1];
      if (options.charaNum !== 30 || field === undefined) return null;
      return eikiDiaryField(options.state, options.namedLocals?.PAGENUM, Number(field), options.masterName) ?? null;
    }
    case "PRINT_DATE_PART": {
      const day = options.namedLocals?.日期;
      if (!day || !/^[01]$/.test(rawArguments)) return null;
      return evaluateCommonFormatter("PRINT_DATE_F", String(day), options)?.split(" ")[Number(rawArguments)] ?? null;
    }
    case "REPLACE": {
      if (!/^LOCALS:1,\s*"月の",\s*"月 "$/.test(rawArguments)) return null;
      return options.stringLocals?.[1]?.replaceAll("月の", "月 ") ?? null;
    }
    case "GET_DAY_CN": {
      const day = rawArguments === "日期" ? options.namedLocals?.日期
        : /^DAY(?::0)?$/.test(rawArguments) ? options.state.time.dayIndex + 1
        : /^\d+$/.test(rawArguments) ? Number(rawArguments) : undefined;
      if (day === undefined || !Number.isSafeInteger(day) || day < 0) return null;
      return "日一二三四五六"[(day || (options.state.time.dayIndex + 1)) % 7] ?? null;
    }
    case "PRINT_DATE_F": {
      if (args.length > 2 || !/^(?:DAY(?::0)?|\d+)$/.test(args[0] ?? "") ||
          !/^[01]$/.test(args[1] ?? "0")) return null;
      const day = args[0]!.startsWith("DAY") ? options.state.time.dayIndex + 1 : Number(args[0]);
      if (!Number.isSafeInteger(day) || day < 1) return null;
      const year = 1 + Math.floor((day - 1) / 124);
      const season = 1 + Math.floor(((day - 1) % 124) / 31);
      const prefix = args[1] === "1" ? "在第" + year + "年" : "第" + year + "年 ";
      return prefix + monthName(season) + (1 + ((day - 1) % 31)) + "日";
    }
    case "NAME_FROM_PLACE":
    case "GET_PLACENAME": {
      if (args.length !== 1 && !(name === "NAME_FROM_PLACE" && args.length === 2 && /^[01]$/.test(args[1]!))) return null;
      const owner = /^CFLAG:(MASTER|PLAYER|TARGET|\d+):(現在位置|当前位置|初期位置|\d+)$/.exec(args[0]!);
      if (owner && /^\d+$/.test(owner[2]!) && Number(owner[2]) !== CFLAG_ID.現在位置) return null;
      if (!owner) return null;
      const id = owner[1] === "TARGET" ? options.charaNum :
        owner[1] === "MASTER" || owner[1] === "PLAYER" ? 0 : Number(owner[1]);
      const slot = id === 0 ? options.state.master : options.state.charas[id];
      const initial = owner[2] === "初期位置";
      const location = initial
        ? roomIdToLocation(slot?.state.CFLAG[CFLAG_ID.初期位置] ?? 0) ?? slot?.homeLocation ??
          (id === 0 ? options.state.homeLocation : undefined)
        : slot?.location;
      if (!location) return null;
      const base = options.state.homeLocation ?? options.state.master.homeLocation;
      const atBase = initial ? base && mapIdOfLocation(location) === mapIdOfLocation(base) : atPlayerBase(options.state, id);
      if (name === "NAME_FROM_PLACE" && getTflag(options.state, TFLAG_ID.妄想中) === 1) return "很棒的地方";
      if (name === "NAME_FROM_PLACE" && args[1] === "1" && !atBase) {
        const room = locationToRoomId(location);
        if (room === null) return null;
        return OUTING_ZONE_NAMES[6000 + Math.trunc(room / 10)] ?? null;
      }
      const roomName = location.split(":").at(-1)!;
      if (name !== "GET_PLACENAME") return roomName;
      // COMMON.ERB routes a home tile to its room, and a tile on
      // another map to MAP_SEARCH_REPLACEMENT before CSV translation.
      const label = atBase ? roomName : zoneOf(location)?.zone ?? location.split(":")[0]!;
      return EIKI_DIARY_PLACES.translations[label] ?? label;
    }
    case "DATENAME_PLACE":
    case "DATENAME_SPOT": {
      if (rawArguments.trim() && !(name === "DATENAME_PLACE" && rawArguments.trim() === "0")) return null;
      if (name === "DATENAME_PLACE" && getTflag(options.state, TFLAG_ID.妄想中) === 1) return "妄想";
      const date = options.state.dateSession;
      if (!date) return "";
      if (name === "DATENAME_SPOT") return getTflag(options.state, TFLAG_ID.约会道中)
        ? "途中" : options.state.master.location.split(":").at(-1)!;
      return odekakeDestinationForMap(date.mapId)?.label ?? date.destination ?? null;
    }
    case "BREAKENG":
      // The browser renderer owns line layout; preserve the authored text
      // while still evaluating nested common formatters on the next pass.
      return formatterString(args[0]);
    case "TOUPPER":
      return formatterString(args[0]).toUpperCase();
    case "K30_C_NAME":
      return eikiName(args, options);
    case "K17_CNAME": {
      const rawSubject = formatterString(args[0]).trim().toUpperCase();
      const reference = rawSubject === "" || rawSubject === "MASTER" || rawSubject === "PLAYER" || rawSubject === "0"
        ? 0
        : rawSubject === "TARGET"
          ? options.charaNum
          : aliceArgument(formatterString(args[0]), options) ?? Number(rawSubject);
      if (!Number.isSafeInteger(reference)) return null;
      if (args.length > 2 || !/^[01]$/.test(args[1] ?? "0")) return null;
      const id = reference || options.state.flagStore[FLAG_ID.扮演] || 0;
      const base = id === 0 ? options.masterName || options.state.master.callName || "主角"
        : resolvedReference(id, options) ?? options.numericFallback?.(id)
          ?? (id === options.charaNum ? options.targetName ?? options.targetFallback ?? "对方" : MENTIONED_CHARACTERS[id]?.name);
      return base ? aliceName(id, base, args[1] === "1", options) : null;
    }
    case "SPLIT_G": {
      const source = formatterString(args[0]);
      const delimiter = formatterString(args[1]) || ":";
      return formatterPick(source.split(delimiter), options);
    }
    case "FSYN":
    case "FSYN_CN": return formatFsyn(args[0] ?? "", options);
    case "MOAN_CN": return formatMoan(args, options);
    case "K2_EXPRESSION_VARIATION": {
      const key = formatterString(args[0]).toUpperCase();
      const words: Readonly<Record<string, readonly string[]>> = {
        SPERM: ["白浊液", "精液", "精液", "子种汁"],
        VULVA: ["秘处", "秘裂", "阴门", "女阴"],
        ANUS: ["尻穴", "肛门", "菊门"],
        CROTCH: ["股间", "臀沟", "股沟"],
        PENIS: ["肉棒", "肉棒", "肉棒", "肉棒"],
      };
      return words[key] ? formatterPick(words[key]!, options) : null;
    }
    case "SAMEN_DESCRIPTION": return formatterPick(SEMEN_WORDS, options);
    case "HE_SHE":
    case "HE_SHE_CN": {
      const token = formatterString(args[0]);
      const named = /^\[\[([^\]]+)\]\]$/.exec(token);
      const rawSubject = named ? String(resolveKojoSymbol(DEFAULT_KOJO_SYMBOLS, "CHARA", named[1]!)) : token.toUpperCase();
      const subject = rawSubject === "MASTER" || rawSubject === "PLAYER" || rawSubject === "0"
        ? options.state.master
        : rawSubject === "TARGET"
          ? options.state.charas[options.charaNum]
          : options.state.charas[Number(rawSubject)];
      const gender = subject ? subject.state.TALENT[TALENT_ID.性別] ?? 0 : MENTIONED_CHARACTERS[Number(rawSubject)]?.gender;
      return gender === undefined ? null : gender === 2 ? "他" : "她";
    }
    case "PRINT_MALE_CN": {
      const rawSubject = formatterString(args[1]);
      const alias = /^\[\[([^\]]+)\]\]$/.exec(rawSubject);
      const subjectToken = alias ? String(resolveKojoSymbol(DEFAULT_KOJO_SYMBOLS, "CHARA", alias[1]!))
        : !rawSubject || rawSubject === "-1" ? "TARGET" : rawSubject.toUpperCase();
      const subject = subjectToken === "MASTER" || subjectToken === "PLAYER" || subjectToken === "0"
        ? options.state.master
        : subjectToken === "TARGET"
          ? options.state.charas[options.charaNum]
          : options.state.charas[Number(subjectToken)];
      if (!subject) return null;
      const choices = formatterString(args[0]) || "家伙";
      const [male, female = male] = choices.split(":");
      if (male !== female) {
        return (subject.state.TALENT[TALENT_ID.性別] ?? 0) === 2 ? male! : female!;
      }
      const femaleWord: Readonly<Record<string, string>> = {
        "家伙": "女孩",
        "男": "女",
        "男人": "女人",
        "男孩": "女孩",
        "男孩子": "女孩子",
        "先生": "小姐",
        "老哥": "老妹",
      };
      return (subject.state.TALENT[TALENT_ID.性別] ?? 0) === 2
        ? male!
        : (femaleWord[male!] ?? male!);
    }
    case "SPLIT_M": {
      const remaining = formatterString(args[0]).split(":");
      const pad = formatterString(args[1]).split(":")[0] ?? "";
      const count = Math.min(remaining.length, Math.max(0, Number(args[2]) || 0));
      const selected: string[] = [];
      for (let index = 0; index < count; index++) {
        const picked = formatterPick(remaining, options);
        selected.push(picked);
        remaining.splice(remaining.indexOf(picked), 1);
      }
      return selected.join(pad);
    }
    case "GROAN_CN":
    case "GROAN": {
      const mode = formatterString(args[0]);
      const pool = mode === "咕" ? ["咕", "咔", "呵", "喀", "哈啊", "呃"]
        : mode === "嗯" ? ["嗯", "啊", "嘎", "呃"]
          : ["呃", "啊", "哦", "唔", "嗯"];
      const count = Math.max(1, Number(args[2] || 1) || 1);
      return Array.from({ length: count }, () => formatterPick(pool, options)).join(", ");
    }
    case "KISS_CN": {
      const mode = formatterString(args[0]);
      const choices = mode === "吸" || mode.toLowerCase() === "suck"
        ? ["滋啵", "呸咯", "咕啾啾", "呲溜", "嘶噜噜", "咧啰", "啵啊"]
        : ["亲", "姆哇", "啵", "亲亲", "啾"];
      return formatterPick(choices, options);
    }
    case "RANDKISS_CN":
      return evaluateCommonFormatter("KISS_CN", rawArguments, options);
    case "RANDLIPS_CN": {
      const mode = formatterString(args[1]);
      const swallow = formatterPick(FSYN_CN_ALTERNATIVES.唇部吞咽音!, options);
      const muffled = formatterPick(FSYN_CN_ALTERNATIVES.嘴唇闷音!, options);
      const kiss = evaluateCommonFormatter("KISS_CN", JSON.stringify(mode), options) ?? "啾";
      return `${swallow} ${muffled} ${kiss}`;
    }
    case "SLUR": {
      const inner = args[0] ?? "";
      const nested = /^([A-Z_]+)\((.*)\)$/iu.exec(inner);
      const source = nested
        ? evaluateCommonFormatter(nested[1]!, nested[2]!, options)
        : formatterString(inner);
      if (source === null) return null;
      const mode = Number(args[1]);
      if (mode === -1 || mode === -2 || mode === -3 || mode === -4) return source;
      const repeats = mode > 0 ? mode : 2 + (options.rng?.int(4) ?? 0);
      return source ? source + source.at(-1)!.repeat(repeats) : source;
    }
    case "COND_STR": {
      const condition = options.evaluateCondition?.(args[1] ?? "") ?? null;
      return condition === null ? null : condition ? formatterString(args[0]) : "";
    }
    case "PLNOUN": return formatterString(args[0]);
    case "GET_TALENTNAME": {
      const id = Number(args[0]);
      const slot = /^TALENT:(?:(TARGET|\d+):)?(\d+)$/.exec(args[1] ?? "");
      if (slot) {
        const subject = !slot[1] || slot[1] === "TARGET" ? options.charaNum : Number(slot[1]);
        const actor = subject === 0 ? options.state.master : options.state.charas[subject];
        if (args.length !== 2 || !actor || Number(slot[2]) !== id) return null;
        return talentDisplayName(id, actor.state.TALENT[id] ?? 0) || null;
      }
      const value = Number(args[1]);
      return Number.isSafeInteger(id) && Number.isSafeInteger(value)
        ? talentDisplayName(id, value)
        : "";
    }
    default: return null;
  }
}

function substituteKojoCommonFormatters(
  text: string,
  options: KojoNameRenderOptions,
): string {
  let out = text.replace(/%"( +)"%/g, "$1").replace(/%"([♥❤])"\s*\*\s*(\d{1,2})%/g,
    (token, symbol: string, count: string) => Number(count) <= 32 ? symbol.repeat(Number(count)) : token);
  if (options.charaNum === 17 && options.namedLocals?.iDoll !== undefined) {
    const doll = ["人形", "上海", "蓬莱"][options.namedLocals.iDoll];
    if (doll) out = out.replaceAll("%K17C_人形名:iDoll%", doll);
  }
  for (let pass = 0; pass < 100; pass++) {
    let changed = false;
    out = out.replace(INNERMOST_FUNCTION_FORMATTER_RE, (token, name: string, rawArguments: string) => {
      const replacement = evaluateCommonFormatter(name, rawArguments, options);
      if (replacement === null) return token;
      changed = true;
      return replacement;
    });
    if (!changed) break;
  }
  return out;
}

function parseTextrMacro(text: string, start: number): TextrMacro | null {
  let cursor = start + TEXTR_PREFIX.length;
  const verbatim = text[cursor] === "@";
  if (verbatim) cursor += 1;
  if (text[cursor] !== "\"") return null;
  cursor += 1;

  let body = "";
  while (cursor < text.length) {
    const char = text[cursor]!;

    if (verbatim && char === "\"" && text[cursor + 1] === "\"") {
      body += "\"";
      cursor += 2;
      continue;
    }
    if (!verbatim && char === "\\" && cursor + 1 < text.length) {
      const escaped = text[cursor + 1]!;
      if (escaped === "\"" || escaped === "\\") {
        body += escaped;
        cursor += 2;
        continue;
      }
    }
    if (char === "\"") {
      let close = cursor + 1;
      while (/\s/.test(text[close] ?? "")) close += 1;
      if (text[close] === ")" && text[close + 1] === "%") {
        return {
          end: close + 2,
          alternatives: body.split("/"),
        };
      }
      return null;
    }

    body += char;
    cursor += 1;
  }

  return null;
}

/**
 * Select every authored `%TEXTR("a/b")%` alternative in source order.
 *
 * Empty alternatives are significant in era text, so `a/` remains a
 * two-way choice. Malformed calls are left untouched for final validation.
 */
export function selectTextrAlternatives(text: string, rng: Rng): string {
  if (!text.includes(TEXTR_PREFIX)) return text;

  let out = "";
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf(TEXTR_PREFIX, cursor);
    if (start < 0) {
      out += text.slice(cursor);
      break;
    }

    out += text.slice(cursor, start);
    const macro = parseTextrMacro(text, start);
    if (!macro) {
      out += TEXTR_PREFIX;
      cursor = start + TEXTR_PREFIX.length;
      continue;
    }

    const index = rng.int(Math.max(1, macro.alternatives.length));
    out += macro.alternatives[index] ?? macro.alternatives[0] ?? "";
    cursor = macro.end;
  }
  return out;
}

function stateName(
  state: Readonly<GameState>,
  charaNum: number,
): string | undefined {
  if (charaNum === 0) return state.master.callName;
  return state.charas[charaNum]?.callName;
}

function namedStateReference(
  state: Readonly<GameState>,
  name: string,
): string | undefined {
  if (state.master.callName === name) return state.master.callName;
  for (const slot of Object.values(state.charas)) {
    if (slot?.callName === name) return slot.callName;
  }
  return undefined;
}

function resolvedReference(
  reference: KojoNameReference,
  options: KojoNameRenderOptions,
): string | undefined {
  const injected = options.nameResolver?.(reference);
  if (injected) return injected;
  if (typeof reference === "number") {
    return stateName(options.state, reference);
  }
  return namedStateReference(options.state, reference);
}

/** Resolve supported `%CALLNAME:*%` and `%MASTERNAME:N%` text tokens. */
export function substituteKojoCallNames(
  text: string,
  options: KojoNameRenderOptions,
): string {
  if (options.charaNum === 36 && text.includes("%CHILDNAME:36:")) {
    const id = options.state.charas[36]?.state.TALENT[TALENT_ID.育児中];
    const child = id && familyKojoRecord(options.state, 36, id);
    if (child && !/[%{}\r\n]/.test(child.name))
      text = text.replaceAll("%CHILDNAME:36:(TALENT:36:育児中)%", () => child.name);
  }
  if (
    !text.includes("%CALLNAME:") &&
    !text.includes("MASTERNAME") &&
    !/%[A-Z0-9_]+\([^%\r\n]*\)%/i.test(text)
  ) {
    return text;
  }

  const masterName =
    options.masterName ||
    options.state.master.callName ||
    "主角";
  const targetName =
    options.targetName ??
    resolvedReference(options.charaNum, options) ??
    options.targetFallback ??
    "对方";

  let out = text.replace(CALLNAME_RE, (token, rawReference: string) => {
    const reference = rawReference.trim();
    const local = /^LOCAL(?::(\d+))?(?:,\s*(\d{1,2}),\s*(LEFT|RIGHT))?$/.exec(reference);
    if (local) {
      const id = options.numericLocals?.[Number(local[1] ?? 0)];
      const label = id === undefined ? undefined : resolvedReference(id, options);
      if (!label) return token;
      const width = Number(local[2] ?? 0);
      const columns = [...label].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);
      const pad = " ".repeat(Math.max(0, width - columns));
      return local[3] === "LEFT" ? label + pad : pad + label;
    }
    if (options.charaNum === 30 && reference === "持主") {
      const owner = options.namedLocals?.持主;
      return owner ? resolvedReference(owner, options) ?? MENTIONED_CHARACTERS[owner]?.name ?? token : token;
    }
    if (reference === "拠点_家主" || (options.charaNum === 30 && reference === "(CFLAG:1901)")) {
      const id = reference === "拠点_家主" ? playerBaseOwner(options.state) : firstLandlord(options.state);
      return id === undefined ? token : resolvedReference(id, options) ?? MENTIONED_CHARACTERS[id]?.name ?? token;
    }
    if (reference === "MASTER" || reference === "PLAYER" || reference === "0") {
      return masterName;
    }
    if (reference === "TARGET" || reference === "CHARA") {
      return targetName;
    }

    const alias = options.aliases?.[reference];
    if (alias !== undefined) return alias;

    if (/^\d+$/.test(reference)) {
      const charaNum = Number(reference);
      return resolvedReference(charaNum, options) ??
        options.numericFallback?.(charaNum) ?? MENTIONED_CHARACTERS[charaNum]?.name ?? token;
    }

    const named = /^\[\[([^\]\r\n]+)\]\]$/.exec(reference);
    if (named) {
      // Named ERB references carry a readable canonical character name.
      // Prefer a live/catalog resolver when available, then use that authored
      // name rather than leaking the `[[...]]` syntax.
      return resolvedReference(named[1]!, options) ?? named[1]!;
    }

    return token;
  });

  out = out
    .replace(/%MASTERNAME:(\d+)%/g, (_, id: string) => options.state.displayNames?.[Number(id)]?.[0] || masterName)
    .replace(/\[MASTERNAME:(\d+)\]/g, (_, id: string) => options.state.displayNames?.[Number(id)]?.[0] || masterName);
  return substituteKojoCommonFormatters(out, options);
}

/** Resolve the browser-safe clothing formatter subset used by authored kojo. */
export function substituteKojoStateFormatters(
  text: string,
  options: KojoNameRenderOptions,
): string {
  const subjectFor = (rawSubject: string): number => rawSubject === "TARGET"
      ? options.charaNum
      : rawSubject === "MASTER" || rawSubject === "PLAYER"
        ? 0
        : Number(rawSubject);
  const common = substituteKojoCommonFormatters(text, options);
  // HIP runs before the clothing/pants passes so its prefix arm can emit
  // nested %SHOW_下半身内衣%/%PANTSNAME% tokens for them to expand.
  const hip = common.replace(HIP_FORMATTER_RE, (token, rawSubject: string, prefixFlag: string | undefined) => {
    const subject = subjectFor(rawSubject);
    const slot = subject === 0 ? options.state.master : options.state.charas[subject];
    if (!slot || !options.rng) return token;
    return hipDescription(slot, subject, prefixFlag !== "0", options.rng);
  });
  const clothing = hip.replace(CLOTHING_FORMATTER_RE, (token, formatter: string, rawSubject: string) => {
    const subject = subjectFor(rawSubject);
    const slot = subject === 0 ? options.state.master : options.state.charas[subject];
    if (!slot) return token;
    switch (formatter) {
      case "SHOW_BOTTOM": return showBottom(slot);
      case "SHOW_TOP": return showTop(slot);
      case "SHOW_下半身内衣": return showLowerUnderwear(slot, true);
      case "SHOW_上半身内衣": return showUpperUnderwear(slot);
      default: return token;
    }
  });
  const pants = clothing.replace(PANTSNAME_FORMATTER_RE, (token, rawSubject: string, descriptor: string | undefined) => {
    const subject = subjectFor(rawSubject);
    const slot = subject === 0 ? options.state.master : options.state.charas[subject];
    if (!slot) return token;
    const current = showLowerUnderwear(slot, descriptor === "1");
    if (current) return current;
    // PANTSNAME can address a piece explicitly even if the rendered outfit
    // has no visible layer (e.g. a MASTER without a portrait).
    const raw = /^%PANTSNAME\(\s*([^,]+),/i.exec(token)?.[1]?.trim();
    const piece = /^\d+$/.test(raw ?? "") ? Number(raw)
      : raw === "EQUIP:" + rawSubject + ":下半身下着２" || raw === "EQUIP:" + rawSubject + ":下半身内衣２"
        ? slot.state.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0 : -1;
    if (piece < 0 || piece >= MAXPANTS || descriptor === "1") return token;
    const name = pantyPieceName(options.state, subject, piece);
    return name.startsWith("胖次 #") ? token : name;
  });
  const anatomy = pants.replace(TINKO_FORMATTER_RE, (token, rawSubject: string) => {
    const subject = subjectFor(rawSubject);
    const slot = subject === 0 ? options.state.master : options.state.charas[subject];
    if (!slot) return token;
    // TINKO_TYPE.ERB always appends this terminal noun. Its following SIF
    // uses Emuera's operator precedence, so it does not replace the result.
    return "肉棒";
  });
  const slit = anatomy.replace(SLIT_FORMATTER_RE, "小穴");
  const breasts = slit.replace(OPPAI_FORMATTER_RE, (token, rawSubject: string) => {
    const subject = subjectFor(rawSubject);
    const slot = subject === 0 ? options.state.master : options.state.charas[subject];
    if (!slot) return token;
    // EVENT_MESSAGE.ERB's non-look terminal arms normalize ordinary breasts
    // to 乳房; randomized descriptive arms remain owned by source RNG routes.
    return (slot.state.TALENT[TALENT_ID.性別] ?? 0) & 1 ? "乳房" : "胸膛";
  });
  const nipples = breasts.replace(NIPPLE_FORMATTER_RE, (token, rawSubject: string) => {
    const subject = subjectFor(rawSubject);
    const slot = subject === 0 ? options.state.master : options.state.charas[subject];
    if (!slot) return token;
    // NIPPLE_DESCRIPTION's source arms include 蓓蕾 as its plain female
    // descriptor. Male subjects retain a literal anatomical fallback.
    return (slot.state.TALENT[2] ?? 0) & 1 ? "蓓蕾" : "乳头";
  });
  const strings = nipples
    .replace(CSTR_TOKEN_RE, (token, rawSubject: string, rawKey: string) =>
      options.state.kojoStrings?.cstr?.[Number(rawSubject)]?.[Number(rawKey)] ??
        (options.state.charas[Number(rawSubject)] ? initialKojoString(Number(rawSubject), Number(rawKey)) : undefined) ?? token)
    .replace(NICKNAME_TOKEN_RE, (token, rawChara: string) =>
      options.state.kojoStrings?.nickname?.[Number(rawChara)] ??
        (rawChara === "59" && options.state.charas[59] ? "小恶魔" : token));
  return substituteKojoCommonFormatters(strings, options);
}

/** Render the source-verified random-text and caller-name formatter subset. */
export function renderKojoText(
  text: string,
  options: KojoTextRenderOptions,
): string {
  return substituteKojoCallNames(
    selectTextrAlternatives(text, options.rng),
    options,
  ).replace(/\[K17_CNAME\(\)\]/gi, options.masterName || options.state.master.callName || "主角");
}

/**
 * Minimal view of the kojo VM's real-string slot, used by
 * `substituteKojoStringLocals`. The full `KojoVmState` lives in
 * `static-router.ts`; defining a structural subset here keeps the
 * text-renderer importable without pulling the rest of the runtime
 * graph. A missing value leaves the token unresolved. An explicitly
 * assigned empty string, common in list initializers, renders as empty.
 */
export interface KojoStringLocalsView {
  resolvedStringLocals?: readonly string[];
  resolvedStringResults?: Readonly<Record<number, string>>;
  resolvedNamedStringLocals?: Readonly<Record<string, string>>;
  namedLocals?: Readonly<Record<string, number>>;
}

/**
 * Resolve the four string-local placeholders against the kojo walk's
 * real-string mirror. Each `%LOCALS:N%` / `%LOCAL:N%` / `%RESULTS:N%` /
 * `%RESULT:N%` token becomes the value previously written by
 * `setVmStringLocal`. The function is a pure string transform; it
 * never inspects GameState or makes routing decisions. Unknown tokens
 * survive untouched so downstream substitution passes still see them.
 */
export function substituteKojoStringLocals(
  text: string,
  vm: KojoStringLocalsView | undefined,
  state?: Readonly<GameState>,
): string {
  if (
    !(vm?.resolvedNamedStringLocals && text.includes("%")) &&
    !text.includes("%LOCALS") &&
    !text.includes("%LOCAL") &&
    !text.includes("%RESULTS") &&
    !text.includes("%RESULT") &&
    !text.includes("PAGENUM") &&
    !text.includes("PAGECOUNT")
  ) {
    return text;
  }
  const read = (index: number) => vm?.resolvedStringLocals?.[index];
  const named = vm?.resolvedNamedStringLocals;
  // Local-pattern regex matches both bare `%LOCAL%` and `%LOCAL:N%`.
  // We intentionally allow case-insensitive matching because the
  // upstream ERB is inconsistent (`%locals:1%` appears too).
  const localToken = /%LOCALS?(?::(\d+))?%/gi;
  const resultsToken = /%RESULTS?(?::(\d+))?%/gi;
  const expanded = !named ? text : text.replace(/%([\p{L}_][\p{L}\p{N}_]*(?::\d+)?)%/gu, (token, key: string) => {
    const name = key.replace(/:0$/, "");
    return Object.prototype.hasOwnProperty.call(named, name) ? named[name]! : token;
  });
  let out = expanded.replace(localToken, (token, rawIndex: string | undefined) => {
    const index = rawIndex ? Number(rawIndex) : 0;
    return read(index) ?? token;
  });
  if (state) out = out.replace(/%LOCALS:\(TFLAG:193\)%/gi, token =>
    read(getTflag(state, TFLAG_ID.SELECTCOM的分岐)) ?? token);
  out = out.replace(resultsToken, (token, rawIndex: string | undefined) =>
    vm?.resolvedStringResults?.[Number(rawIndex ?? 0)] ?? token);
  out = out.replace(/%(PAGENUM|PAGECOUNT)%|[\[{](PAGENUM|PAGECOUNT)[\]}]/gi,
    (token, percentName: string | undefined, wrappedName: string | undefined) => {
      const value = vm?.namedLocals?.[(percentName ?? wrappedName ?? "").toUpperCase()];
      return value === undefined ? token : String(value);
    });
  return out;
}
