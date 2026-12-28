/**
 * `GameState` → `EagloVContext` 装配层。
 *
 * EagloV 的角色 hook 与特效判定全部读上游的 `CFLAG / TALENT / EQUIP / TEQUIP /
 * TCVAR / BASE / EX / PALAM / ABL / MARK / STAIN / FLAG / TFLAG`；现代 runtime
 * 里这些是**数字下标的稀疏表**，而上游代码用的是**名字**。这个模块负责把两边
 * 接上，并给「现代没有的量」一个 fail-closed 值。
 *
 * ## fail-closed 原则（与 `portrait-outfit-context.ts` 同源）
 *
 * 未知状态按未生效处理。关系槽的 0 表示玩家，必须区分未填写和显式 0。
 *
 * ## 与上游的已知偏差
 *
 * - `CHARISMA_TENDENCY(period)` 现代未移植 → 恒 `0`（少图，安全）。
 * - `NOWEX:CHARA:TotalEX` / `NOWEX:CHARA:射精` 现代把当回合值写进 `EX`
 *   （`EX_ID.TotalEX` / `EX_ID.射精`），这里按现代口径读。
 * - `random()` 必须是**可复现**的：上游大量使用 `RAND:n`，现代用
 *   「回合号 + 角色号 + 调用序号」的确定性散列代替，见 {@link deterministicRandom}。
 */

import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  FLAG_ID,
  MARK_ID,
  PALAM_ID,
  TALENT_ID,
  palamLevel,
} from "./settlement.js";
import { checkNude } from "./portrait-outfit-context.js";
import { isPlayerHInsertionActive } from "./h-interaction-state.js";
import { bodyFillRate } from "./body-fill-rate.js";
import { portraitKindOf } from "./portrait-kind.js";
import {
  EQUIP_ID_BY_NAME,
  TALENT_ID_BY_NAME,
  TCVAR_ID_BY_NAME,
  TEQUIP_ID_BY_NAME,
} from "./portrait-outfit-keys.generated.js";
import type { CharaSlot, GameState } from "./game-state.js";
import type { EagloVBelly, EagloVBust, EagloVClothing } from "./eaglov-layers.js";

export interface EagloVContext {
  charaNum: number;
  /** `charaNum === TARGET`（上游 `ARG == TARGET`）。 */
  isTarget: boolean;

  // ---- 体型（EagloV_*判定 的结果） ----
  /** `EagloV_服装初步判定`。 */
  clothing: EagloVClothing;
  /** `NUDITYCHECK` 原始分 0..32。 */
  nudity: number;
  /** `EagloV_乳量判定`。 */
  bust: EagloVBust;
  /** `EagloV_妊肚判定`。 */
  belly: EagloVBelly;
  /** `EagloV_丁日判定`。 */
  penis: "" | "丁日";
  /** `充填率(CHARA, 3)`。 */
  fillRate: number;
  /** `充填率(CHARA, 1)` —— 膣。 */
  fillRateV: number;
  /** `充填率(CHARA, 2)` —— 肛門。 */
  fillRateA: number;
  /** `SELECTCOM`（当回合指令）。 */
  selectCom: number;
  /** `PREVCOM`。 */
  prevCom: number;

  // ---- 派生布尔 ----
  timeStopped: boolean;
  asleep: boolean;
  sleepingTime: boolean;
  inSex: boolean;
  rage: boolean;
  isBunny: boolean;
  clothesSet: number;
  checkNude: boolean;
  isLover: boolean;
  isAngry: boolean;
  isFallen: boolean;
  nowPeriod: number;
  day: readonly number[];

  // ---- 原始表（名字 → 值；普通计数省略 0，关系槽保留玩家编号 0） ----
  cflag: Readonly<Record<string, number>>;
  /** `TFLAG` —— 当回合 `turnContext.tflags` 优先于持久 `tflagStore`。 */
  tflag: Readonly<Record<number, number>>;
  /** `NOWEX:MASTER:*`（主人当回合）。 */
  masterNowex: Readonly<Record<string, number>>;
  tcvar: Readonly<Record<string, number>>;
  talent: Readonly<Record<string, number>>;
  base: Readonly<Record<string, number>>;
  maxbase: Readonly<Record<string, number>>;
  ex: Readonly<Record<string, number>>;
  /**
   * `NOWEX:CHARA:*`（当回合值）。
   *
   * 现代把当回合 NOWEX 存在 `state.turnContext.frame.nowExByChara[chara]`
   * （`orgasm-settlement.ts:344` / `h-v-a-settlement.ts:275` 写入），
   * `EX` 里同名的只是累计板 —— **不能拿 `ex` 当 NOWEX 用**。
   */
  nowex: Readonly<Record<string, number>>;
  palam: Readonly<Record<string, number>>;
  abl: Readonly<Record<string, number>>;
  mark: Readonly<Record<string, number>>;
  equip: Readonly<Record<string, number>>;
  tequip: Readonly<Record<string, number>>;
  /** `STAIN` 原始数字表（名字表现代未移植，hook 需自行按上游常量映射）。 */
  stain: Readonly<Record<number, number>>;
  flag: Readonly<Record<number, number>>;

  /** `GETPALAMLV(PALAM:名字, div)`。 */
  palamLv(name: string, div: number): number;
  /** `CHARISMA_TENDENCY(period)` —— 现代未移植，恒 0。 */
  charismaTendency(period: number): number;
  /** 0..1 的**确定性**伪随机源，代替上游 `RAND:n`。 */
  random(): number;
}

const ZERO: Readonly<Record<string, number>> = {};

/**
 * 上游 `CSV/CFLAG.csv` 里存在、但现代 `CFLAG_ID` 没有登记的 CFLAG。
 *
 * 不补这张表的话 `ctx.cflag["积攒度"]` 恒为 0，`EagloV_発情判定` / `心眼判定`
 * 永远不会命中（少图，安全但丢差分）。补上之后能否命中取决于现代是否维护这些
 * 字段 —— 没维护仍然是 0，方向不变。
 */
const EXTRA_CFLAG_IDS: Readonly<Record<string, number>> = {
  行動: 325, // CSV/CFLAG.csv:88
  職種: 350, // CSV/CFLAG.csv:114
  积攒度: 340, // CSV/CFLAG.csv:103
  每回合随机数: 6001, // CSV/CFLAG.csv:358
  每回合随机数2: 6002, // CSV/CFLAG.csv:359
};

/** 只保留非 0 项，键少一大半；消费方一律 `?? 0`，省略与 0 等价。 */
function named(
  source: Readonly<Record<number, number>> | undefined,
  ids: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  if (!source) return ZERO;
  const out: Record<string, number> = {};
  for (const [name, id] of Object.entries(ids)) {
    const value = source[id];
    if (value !== undefined && value !== 0) out[name] = value;
  }
  return out;
}

/**
 * 确定性伪随机 —— 代替上游 `RAND:n`。
 *
 * 现代 runtime 要求可复现（同一状态 + 同一回合 → 同一张图），所以不能用
 * `Math.random`。这里用「回合号 × 角色号 × 调用序号」的整数散列；同一帧内
 * 多次调用会拿到不同值（保留上游「按概率挑一个」的行为），但重放时完全一致。
 */
function deterministicRandom(seed: number): () => number {
  let counter = 0;
  return () => {
    counter += 1;
    let x = (seed ^ (counter * 0x9e3779b1)) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
    x = (x ^ (x >>> 16)) >>> 0;
    return x / 0x100000000;
  };
}

const BUSTS: readonly EagloVBust[] = ["绝壁", "贫乳", "普乳", "巨乳", "爆乳"];

/** `EagloV_服装初步判定` —— `NUDITYCHECK` 的 0/1/2/3/其他 分档。 */
function clothingOf(nudity: number): EagloVClothing {
  if (nudity === 0) return "裸";
  if (nudity === 1) return "胖次";
  if (nudity === 2) return "胸罩";
  if (nudity === 3) return "内衣";
  return "服";
}

/**
 * `NUDITYCHECK(chara)` —— 与 `portrait-outfit-context.ts` 的实现同源
 * （上游 `差分画像用関数.ERB:1-59`，含刻意保留的上游死代码）。
 */
function nudityCheckOf(chara: CharaSlot | undefined): number {
  if (!chara) return 0;
  const at = (slot: number): boolean => (chara.state.EQUIP[slot] ?? 0) > 0;
  const worn = (name: string): boolean => {
    const id = EQUIP_ID_BY_NAME[name];
    return id !== undefined && (chara.state.EQUIP[id] ?? 0) > 0;
  };
  let score = 0;
  if (worn("レオタード")) score += 3;
  else {
    if (worn("下半身内衣１")) score += 1;
    else if (worn("下半身内衣２")) score += 1;
    if (worn("上半身内衣１")) score += 2;
    else if (worn("上半身内衣２")) score += 2;
  }
  if (worn("外搭")) score += 20;
  if (worn("連衣裙")) score += 9;
  else if (worn("和服")) score += 9;
  else if (worn("ボディースーツ")) score += 4;
  else {
    if (worn("上身衣服２")) score += 5;
    else if (worn("上身衣服１")) score += 5;
    if (worn("裤子")) score += 4;
    else if (worn("下身衣服")) score += 4;
  }
  void at;
  return score;
}

/** `CURRENT_CLOTHES_SET(chara)`（与 `portrait-outfit-context.ts` 同源）。 */
function currentClothesSetOf(chara: CharaSlot | undefined): number {
  if (!chara) return 0;
  const eventSet = chara.state.TCVAR[TCVAR_ID_BY_NAME["EVENT_CLOTHING_SET"] ?? -1] ?? 0;
  if (eventSet !== 0) return eventSet;
  const temp = chara.state.CFLAG[CFLAG_ID.衣装一時変更] ?? 0;
  if (temp >= 1 && temp <= 99) return temp;
  return chara.state.CFLAG[CFLAG_ID.基本服装SET] ?? 0;
}

const FALLEN_TALENTS: readonly number[] = [
  TALENT_ID.思慕,
  TALENT_ID.恋慕,
  TALENT_ID.愛欲,
  TALENT_ID.恋人,
  TALENT_ID.炮友,
];

/** 装配一个角色当前帧的 EagloV 判定上下文。 */
export function buildEagloVContext(state: GameState, charaNum: number, kind = portraitKindOf(state)): EagloVContext {
  const chara = charaNum === 0 ? state.master : state.charas[charaNum];
  const nudity = nudityCheckOf(chara);
  const clothing = clothingOf(nudity);
  const clothesSet = currentClothesSetOf(chara);
  const bustTalent = chara?.state.TALENT[TALENT_ID.胸围] ?? 0;
  const bust = BUSTS[Math.max(0, Math.min(4, bustTalent + 2))]!;
  const pregnancyDays = chara?.state.CFLAG[CFLAG_ID.妊娠経過日数] ?? 0;
  const fillRate = chara ? bodyFillRate(chara.state, 3) ?? 0 : 0;
  const belly: EagloVBelly =
    pregnancyDays >= 40 ? "妊肚" : fillRate >= 50 ? "膨腹" : "";
  const sex = chara?.state.TALENT[TALENT_ID.性別] ?? 0;
  const penis = sex === 3 && (clothing === "裸" || clothing === "胸罩") ? "丁日" : "";

  const cflag = {
    ...named(chara?.state.CFLAG, CFLAG_ID),
    ...named(chara?.state.CFLAG, EXTRA_CFLAG_IDS),
  };
  const talent = named(chara?.state.TALENT, TALENT_ID_BY_NAME);
  const tcvar = named(chara?.state.TCVAR, TCVAR_ID_BY_NAME);
  // SOURCE_POSE.ERB:208 uses -1 for an inactive link. The generic name
  // projection drops zeroes, so project the receiver's validated link last.
  const tequip = {
    ...named(chara?.state.TEQUIP, TEQUIP_ID_BY_NAME),
    Ａ性交: isPlayerHInsertionActive(state, charaNum, "a") ? 0 : -1,
  };
  const equip = named(chara?.state.EQUIP, EQUIP_ID_BY_NAME);
  const base = named(chara?.state.BASE, BASE_ID);
  const maxbase = named(chara?.state.MAXBASE, BASE_ID);
  const ex = named(chara?.state.EX, EX_ID);
  const nowex = named(state.turnContext?.frame?.nowExByChara?.[charaNum], EX_ID);
  const palam = named(chara?.state.PALAM, PALAM_ID);
  const abl = named(chara?.state.ABL, ABL_ID);
  const mark = named(chara?.state.MARK, MARK_ID);

  const timeStopped = (state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0;
  const asleep = (chara?.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0;
  const turn = state.time.tickValue ?? 0;

  return {
    charaNum,
    // 现代没有独立的 TARGET 字段：H 会话的目标在 `state.training.target`。
    isTarget: (state.training?.target ?? -1) === charaNum,
    clothing,
    nudity,
    bust,
    belly,
    penis,
    fillRate,
    fillRateV: chara ? bodyFillRate(chara.state, 1) ?? 0 : 0,
    fillRateA: chara ? bodyFillRate(chara.state, 2) ?? 0 : 0,
    selectCom: state.turnContext?.selectCom ?? 0,
    prevCom: state.turnContext?.prevCom ?? 0,
    timeStopped,
    asleep,
    // `睡眠時間(chara)` 的跨零点比较现代未接入 → false（少图，安全）。
    sleepingTime: false,
    inSex: (chara?.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) !== 0,
    rage: (chara?.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) !== 0,
    isBunny: clothesSet === 55 || clothesSet === 66,
    clothesSet,
    checkNude: checkNude(state, charaNum, kind),
    isLover: (chara?.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0,
    isAngry: (chara?.state.BASE[BASE_ID.憤怒] ?? 0) >= 900,
    isFallen: FALLEN_TALENTS.some((id) => (chara?.state.TALENT[id] ?? 0) !== 0),
    nowPeriod: 0,
    day: [state.time.dayIndex, 0, state.time.season ?? 0, state.time.date ?? 0],
    cflag,
    tflag: { ...(state.tflagStore ?? {}), ...(state.turnContext?.tflags ?? {}) },
    masterNowex: named(state.turnContext?.frame?.nowExByChara?.[0], EX_ID),
    tcvar,
    talent,
    base,
    maxbase,
    ex,
    nowex,
    palam,
    abl,
    mark,
    equip,
    tequip,
    stain: chara?.state.STAIN ?? {},
    flag: state.flagStore,
    palamLv: (name, div) => palamLevel(palam[name] ?? 0, div),
    charismaTendency: () => 0,
    random: deterministicRandom((turn * 7919 + charaNum * 104729) >>> 0),
  };
}
