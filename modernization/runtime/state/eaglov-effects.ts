/**
 * EagloV 立绘**特效层判定** —— 上游 `EagloV_ImgFunc.ERB:1461-2522` 的确定性移植。
 *
 * 回答一个问题：在「表情 / 体型 / 情绪 / 装备」确定之后，**还要按什么顺序叠哪些
 * 特效 sprite**。纯函数：不读文件、不碰 `GameState`，运行时渲染与烘焙器共用。
 *
 * 命名与上游一致（`Version` 恒为空串 —— 全工程没有 `@EagloV_Version{N}`）：
 * - 角色专属：`EagloV{CHARA}_{族}_{名}`
 * - 全局：`EagloV_颜效_喘息` / `EagloV_左断_*` / `EagloV_右断_*` / `EagloV_气泡_*`
 * - `ダミー` 是上游的占位主层（配对时主层为空），渲染器/烘焙器不画它。
 *
 * 追加顺序 = 上游 `@EagloV_GET_EFFECT_RESOURCE`（1461-1645）普通模式：
 * 特殊效果 hook → 面红 → 泪 → 颊红（成功则**跳过**目黑线）→ 目黑线 → 心眼 → 吐息
 * → 丁液 → 精胃 → 气泡 → 左断 → 右断。
 *
 * ## fail-closed
 *
 * 读不到的量一律按 `0` / `false` 处理：判定多是 OR 结构，把未知猜成 true 会画出
 * **错误的差分**，而 false 只会少画一层 —— **少画一层 = 安全**。
 *
 * ## 与上游的已知偏差（全部是「现代读不到」，不是规则改动）
 *
 * 1. 7 个指令判定（`EagloV_GET_*指令判定` / `指令失败判定`，2358-2522）已接到
 *    `ctx.prevCom` / `ctx.tflag[103/151/153]` / `ctx.masterNowex` / `ctx.equip` /
 *    `ctx.tcvar`（数字下标经名字表读：20=`カウンター行動`、300=`饮茶时刻`、
 *    301=`会話累計値`、302=`会話不能`）。上游这些函数不读 `SELECTCOM`（`ctx.selectCom` 未用）。
 *    若现代 runtime 没写某 TFLAG，`?? 0` 与 Emuera 变量默认 0 一致。
 * 2. 仍读不到、保持 fail-closed：
 *    - `BATHROOM()`（吐息浴室直通分支）→ false；
 *    - `CHK_DATENOW()`（需要 `MAIN_MAP`，颊红约会分支）→ false；
 *    - `CUP:CHARA:苦痛`（气泡「惊讶」权重少 `/100` 项）→ 0；
 *    - `TIME_PROGRESS(TCVAR:300)`（`指令失败判定` CASE 331 薬入茶失败）→ false；
 *    - `EagloV_气泡判定` 写回 `TCVAR:CHARA:心情气泡` 缓存：ctx 是只读快照，**不写回**。
 * 3. `RAND:n` 一律改用 `ctx.random()`（`Math.floor(random() * n)`，与 Emuera
 *    `RAND:n` 的 0..n-1 一致；同状态重放确定性一致）。
 */

import type { EagloVContext } from "./eaglov-context.js";
import { eaglovFaceParts } from "./eaglov-layers.js";
import { EAGLOV_DISPATCH } from "./eaglov-dispatch.js";

export interface EagloVEffectLayer {
  /** RESULTS:0 —— 主资源 sprite 名。 */
  primary: string;
  /** RESULTS:1 —— 悬停时替换主图的资源（空串沿用主图）。 */
  secondary: string;
}

/** `合意_诶嘿嘿 = 1p1` —— `CFLAG:既成事実` 的 bit 1（`DIM.ERH:312`）。 */
const CONSENT_BIT_EHEHE = 1 << 1;

/**
 * `PALAMLV:2`（`ERB/初期設定.ERB:66`）= 500（现代 `settlement.ts` 的 `PALAMLV[2]`
 * 同值：基础游戏表，DLC 表未启用）。
 */
const PALAMLV_2 = 500;

const num = (table: Readonly<Record<string, number>>, key: string): number => table[key] ?? 0;

/** `TFLAG:103` 前ターンのTARGET交代（`TFLAG.als:51`）。 */
const TFLAG_PREV_TARGET = 103;
/** `TFLAG:151` 前回の特殊COM（`TFLAG.als:81`）。 */
const TFLAG_PREV_SPECIAL_COM = 151;
/** `TFLAG:153` 前回の指令結果（`TFLAG.csv:83`）。 */
const TFLAG_PREV_COMMAND_RESULT = 153;

/** `ctx.tflag`（当回合覆盖持久）读数字下标；缺失按 Emuera 默认 0。 */
function tflagNum(ctx: EagloVContext, id: number): number {
  return ctx.tflag[id] ?? 0;
}

/** `EQUIP:ARG:下半身内衣１ + EQUIP:ARG:下半身内衣２`（2422 规则里的「没穿下着」判定）。 */
function underwearEquipSum(ctx: EagloVContext): number {
  return num(ctx.equip, "下半身内衣１") + num(ctx.equip, "下半身内衣２");
}

/**
 * 按上游名字读 CFLAG，兼容现代键名别名：
 * - `积攒度` = `CFLAG:340`（现代 `cflag` 已补该键；`溜まってる度` 同槽位兜底）
 * - `ブチギレ` = `CFLAG:318`，现代 `CFLAG_ID.勃然大怒`
 * - `既成事実` / `既成事實` 同槽位（`CFLAG_ID` 两个键都有）
 */
function cflagNum(ctx: EagloVContext, ...names: readonly string[]): number {
  for (const name of names) {
    const value = ctx.cflag[name];
    if (value !== undefined) return value;
  }
  return 0;
}

/** `CFLAG:CHARA:积攒度`（`CFLAG:340`；同槽位现代键 `溜まってる度` 兜底）。 */
function frustration(ctx: EagloVContext): number {
  return cflagNum(ctx, "积攒度", "溜まってる度");
}

/** `RAND:n` —— 返回 0..n-1；n<=0 时按 0（fail-closed，避免无意义消耗随机序列）。 */
function randInt(ctx: EagloVContext, n: number): number {
  return n > 0 ? Math.floor(ctx.random() * n) : 0;
}

/** `EagloV_発情判定`（`EagloV_ImgFunc.ERB:438-442`）。 */
function isAroused(ctx: EagloVContext): boolean {
  return (
    frustration(ctx) > 600 &&
    (num(ctx.tcvar, "発情") !== 0 || num(ctx.tcvar, "媚薬") !== 0)
  );
}

/** `EagloV_心眼判定`（`EagloV_ImgFunc.ERB:444-449`）。 */
function hasHeartEye(ctx: EagloVContext): boolean {
  if (isAroused(ctx)) return true;
  const heat = num(ctx.tcvar, "発情") + num(ctx.tcvar, "媚薬");
  return ctx.palamLv("欲情", 5) >= 4 && frustration(ctx) + heat * 100 > 700;
}

/**
 * `TFLAG:103 == CHARA || TARGET == CHARA`（1823 / 1979）。
 *
 * `TFLAG:103` = 前ターンのTARGET交代（`TFLAG.als:51`）；现代 `ctx.tflag` 已合并
 * 当回合 `turnContext.tflags`，`TARGET` 由 `ctx.isTarget`（`state.training.target`）给出。
 */
function isEffectTarget(ctx: EagloVContext): boolean {
  return tflagNum(ctx, TFLAG_PREV_TARGET) === ctx.charaNum || ctx.isTarget;
}

// ---------------------------------------------------------------------------
// 指令判定（2358-2522）
// ---------------------------------------------------------------------------

/**
 * `EagloV_GET_撫腹指令判定(ARG)`（2358-2362）：`PREVCOM==306 && TFLAG:103==ARG`。
 */
function rubBellyCommand(ctx: EagloVContext): boolean {
  return ctx.prevCom === 306 && tflagNum(ctx, TFLAG_PREV_TARGET) === ctx.charaNum;
}

/**
 * `EagloV_GET_子宫口指令判定(ARG)`（2365-2384）：`TFLAG:103==ARG` 且
 * (`TFLAG:前回の特殊COM==7` 或 `TCVAR:20(カウンター行動)==84`)。
 */
function uterusCommand(ctx: EagloVContext): boolean {
  if (tflagNum(ctx, TFLAG_PREV_TARGET) !== ctx.charaNum) return false; // 2369-2370
  if (tflagNum(ctx, TFLAG_PREV_SPECIAL_COM) === 7) return true; // 2373-2376
  if (num(ctx.tcvar, "カウンター行動") === 84) return true; // 2379-2382
  return false;
}

/**
 * `EagloV_GET_Ａ展示指令判定(ARG)`（2387-2419）：`TFLAG:103==ARG` + `PREVCOM`
 * 白名单 + `TFLAG:前回の特殊COM` + `TCVAR:20`，含 `RAND:2`。
 */
function analShowCommand(ctx: EagloVContext): boolean {
  if (tflagNum(ctx, TFLAG_PREV_TARGET) !== ctx.charaNum) return false; // 2391-2392

  // 2395-2401 主动指令
  switch (ctx.prevCom) {
    case 4:
    case 5:
    case 13:
    case 45:
    case 314:
      return true;
    case 330:
      if (underwearEquipSum(ctx) === 0 && randInt(ctx, 2) !== 0) return true;
      break;
    default:
      break;
  }

  // 2404-2408 特殊指令
  switch (tflagNum(ctx, TFLAG_PREV_SPECIAL_COM)) {
    case 1:
    case 8:
      if (randInt(ctx, 2) !== 0) return true;
      break;
    default:
      break;
  }

  // 2411-2417 COUNTER 指令
  switch (num(ctx.tcvar, "カウンター行動")) {
    case 44:
    case 72:
      return true;
    case 35:
      if (underwearEquipSum(ctx) === 0 && randInt(ctx, 2) !== 0) return true;
      break;
    default:
      break;
  }

  return false;
}

/**
 * `EagloV_GET_Ｖ展示指令判定(ARG)`（2422-2453）：`TFLAG:103==ARG` + `PREVCOM`
 * 白名单 + `TFLAG:前回の特殊COM` + `TCVAR:20`。
 */
function vShowCommand(ctx: EagloVContext): boolean {
  if (tflagNum(ctx, TFLAG_PREV_TARGET) !== ctx.charaNum) return false; // 2426-2427

  // 2430-2436 主动指令
  switch (ctx.prevCom) {
    case 1:
    case 3:
    case 8:
    case 9:
    case 15:
    case 44:
    case 315:
    case 316:
      return true;
    case 330:
      if (underwearEquipSum(ctx) === 0) return true;
      break;
    default:
      break;
  }

  // 2439-2442 特殊指令
  switch (tflagNum(ctx, TFLAG_PREV_SPECIAL_COM)) {
    case 1:
    case 2:
    case 8:
      return true;
    default:
      break;
  }

  // 2445-2451 COUNTER 指令
  switch (num(ctx.tcvar, "カウンター行動")) {
    case 41:
    case 43:
    case 70:
      return true;
    case 35:
      if (underwearEquipSum(ctx) === 0) return true;
      break;
    default:
      break;
  }

  return false;
}

/**
 * `EagloV_GET_放尿指令判定(ARG)`（2456-2466）：`TFLAG:103==ARG && PREVCOM==144`。
 */
function urinationCommand(ctx: EagloVContext): boolean {
  if (tflagNum(ctx, TFLAG_PREV_TARGET) !== ctx.charaNum) return false; // 2460-2461
  return ctx.prevCom === 144; // 2463-2464
}

/**
 * `EagloV_GET_飲精指令判定(ARG)`（2469-2488）：`TFLAG:103==ARG && NOWEX:MASTER:射精`
 * + `PREVCOM` 白名单 + `TFLAG:前回の特殊COM`。
 */
function drinkSemenCommand(ctx: EagloVContext): boolean {
  if (
    tflagNum(ctx, TFLAG_PREV_TARGET) !== ctx.charaNum ||
    num(ctx.masterNowex, "射精") === 0
  ) {
    return false; // 2473-2474
  }

  // 2477-2480 主动指令
  switch (ctx.prevCom) {
    case 120:
    case 125:
    case 140:
    case 81:
    case 88:
      return true;
    default:
      break;
  }

  // 2483-2486 特殊指令
  switch (tflagNum(ctx, TFLAG_PREV_SPECIAL_COM)) {
    case 11:
    case 1:
    case 12:
    case 8:
    case 9:
      return true;
    default:
      break;
  }

  return false;
}

/**
 * `EagloV_GET_指令失败判定(ARG)`（2491-2522）。
 *
 * - 2497-2498：`CFLAG:诶嘿嘿 && TFLAG:前回の指令結果 == 0` → 失败；
 * - 2501-2502：`PREVCOM == 400`（移动）不判定失败；
 * - 2504-2505：`TFLAG:前回の指令結果 < 0` → 失败；
 * - 2507-2520：`PREVCOM==300` 会話失败（`TCVAR:302/301`）、`PREVCOM==350` 推倒失败。
 * - `PREVCOM==331` 需要 `TIME_PROGRESS(TCVAR:300) > 30` —— ctx 无时间进度
 *   → 保持 false（少画一层，安全）。
 */
function commandFailed(ctx: EagloVContext): boolean {
  const prevResult = tflagNum(ctx, TFLAG_PREV_COMMAND_RESULT);
  if (cflagNum(ctx, "诶嘿嘿") !== 0 && prevResult === 0) return true; // 2497-2498
  if (ctx.prevCom === 400) return false; // 2501-2502
  if (prevResult < 0) return true; // 2504-2505

  switch (ctx.prevCom) {
    case 300: // 2508-2511 会話指令失败
      if (
        num(ctx.tcvar, "会話不能") !== 0 &&
        num(ctx.talent, "恋慕") === 0 &&
        num(ctx.tcvar, "会話累計値") < 100
      ) {
        return true;
      }
      break;
    case 331: // 2512-2515 薬入茶失败：TIME_PROGRESS 读不到 → false
      break;
    case 350: // 2516-2519 推倒失败
      if (cflagNum(ctx, "诶嘿嘿") < 1) return true;
      break;
    default:
      break;
  }

  return false;
}

// ---------------------------------------------------------------------------
// 颜效（1648-1907）
// ---------------------------------------------------------------------------

/**
 * `EagloV_GET_面红差分(Version, CHARA, ARG=0)`（1699-1715）。
 * 资源：`EagloV{CHARA}_颜效_面红`（无全局回退）；条件：
 * `BASE:酒気 > MAXBASE:酒気 / 10 || TCVAR:媚薬`。普通模式 `ARG` 恒 0。
 */
function faceRed(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  const sprite = `${prefix}_颜效_面红`;
  if (!has(sprite)) return null; // 1704-1709
  if (
    num(ctx.base, "酒気") > Math.trunc(num(ctx.maxbase, "酒気") / 10) ||
    num(ctx.tcvar, "媚薬") !== 0
  ) {
    return { primary: sprite, secondary: "" }; // 1713-1714
  }
  return null;
}

/**
 * `EagloV_GET_颊红差分(Version, CHARA, ARG=0)`（1718-1736）。
 * 资源：`EagloV{CHARA}_颜效_颊红`；条件：
 * `発情判定 || GETPALAMLV(好意,6)+GETPALAMLV(欲情,6) >= 6`，
 * 否则 `TALENT:心情 > 0 || CHK_DATENOW(CFLAG:约会中)`。
 * `CHK_DATENOW` 需要 `MAIN_MAP`（`COMMON2.ERB:7-19`）→ 读不到按 false。
 */
function cheekRed(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  const sprite = `${prefix}_颜效_颊红`;
  if (!has(sprite)) return null; // 1723-1724
  if (
    isAroused(ctx) ||
    ctx.palamLv("好意", 6) + ctx.palamLv("欲情", 6) >= 6
  ) {
    return { primary: sprite, secondary: "" }; // 1726-1730
  }
  if (num(ctx.talent, "心情") > 0) {
    return { primary: sprite, secondary: "" }; // 1731-1734（CHK_DATENOW 读不到 = false）
  }
  return null;
}

/** 泪差分的单眼回退链（1761-1779 / 1784-1802）。 */
function tearEyeSprite(
  prefix: string,
  eye: string,
  has: (name: string) => boolean,
): string {
  const pick = (...names: readonly string[]): string => {
    for (const name of names) {
      const sprite = `${prefix}_颜效_${name}`;
      if (has(sprite)) return sprite;
    }
    return "";
  };
  if (eye === "常目" || eye === "暗目" || eye === "白目") {
    return pick("睁目眼泪", "眼泪"); // 1760-1765
  }
  if (eye === "闭目") {
    return pick("闭目眼泪", "眼泪"); // 1766-1771
  }
  if (eye === "笑目" || eye === "单目") {
    return pick("笑目眼泪", "闭目眼泪", "眼泪"); // 1772-1779
  }
  return "";
}

/**
 * `EagloV_GET_泪差分(Version, CHARA, 目1, 目2)`（1739-1812）。
 * 条件（1747-1755）：非时停，且 `心情<0 || 心情不快>0 || EX五绝顶和>=30 ||
 * 积攒度>900 || (NOWEX:TotalEX && RAND:TotalEX)`。资源：角色专属，无全局回退。
 */
function tearsLayer(
  ctx: EagloVContext,
  prefix: string,
  eye1: string,
  eye2: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  if (ctx.timeStopped) return null; // 1747-1748
  const climax =
    num(ctx.ex, "Ｃ絶頂") +
    num(ctx.ex, "Ｖ絶頂") +
    num(ctx.ex, "Ａ絶頂") +
    num(ctx.ex, "Ｂ絶頂") +
    num(ctx.ex, "Ｍ絶頂");
  let local = num(ctx.talent, "心情") < 0 || cflagNum(ctx, "心情不快") > 0;
  local = local || climax >= 30 || frustration(ctx) > 900;
  const totalEx = num(ctx.nowex, "TotalEX");
  if (totalEx !== 0) local = local || randInt(ctx, totalEx) !== 0; // 1752-1753
  if (!local) return null; // 1754-1755

  let primary = tearEyeSprite(prefix, eye1, has); // 1759-1780
  let secondary = "";
  if (eye2 !== "") {
    secondary = tearEyeSprite(prefix, eye2, has); // 1782-1803
    if (secondary !== "" && primary === "") primary = "ダミー"; // 1805-1806
    else if (primary !== "" && secondary === "") secondary = "ダミー"; // 1807-1808
  }
  return primary !== "" ? { primary, secondary } : null; // 1812
}

/** 目黑线差分的单眼回退链（1830-1845 / 1847-1862）。 */
function blackLineEyeSprite(
  prefix: string,
  eye: string,
  has: (name: string) => boolean,
): string {
  const pick = (...names: readonly string[]): string => {
    for (const name of names) {
      const sprite = `${prefix}_颜效_${name}`;
      if (has(sprite)) return sprite;
    }
    return "";
  };
  if (eye === "常目" || eye === "暗目" || eye === "白目" || eye === "单目") {
    return pick("睁目黑线", "黑线"); // 1831-1836
  }
  if (eye === "闭目") {
    return pick("闭目黑线", "睁目黑线", "黑线"); // 1837-1844
  }
  return "";
}

/**
 * `EagloV_GET_目黑线差分(Version, CHARA, 目1, 目2)`（1815-1871）。
 * 前置：`TFLAG:103==CHARA || TARGET==CHARA`（1823）且 `指令失败判定` 为真（1825）。
 */
function blackLinesLayer(
  ctx: EagloVContext,
  prefix: string,
  eye1: string,
  eye2: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  if (!isEffectTarget(ctx)) return null; // 1823-1824
  if (!commandFailed(ctx)) return null; // 1825-1826

  let primary = blackLineEyeSprite(prefix, eye1, has);
  let secondary = "";
  if (eye2 !== "") {
    secondary = blackLineEyeSprite(prefix, eye2, has);
    if (secondary !== "" && primary === "") primary = "ダミー"; // 1864-1865
    else if (primary !== "" && secondary === "") secondary = "ダミー"; // 1866-1867
  }
  return primary !== "" ? { primary, secondary } : null; // 1871
}

/**
 * `EagloV_GET_心眼差分(Version, CHARA, 目1, 目2)`（1874-1907）。
 * 条件：`心眼判定` 且 `EagloV{CHARA}_颜效_心眼` 存在；只有 常目/暗目 命中。
 */
function heartEyesLayer(
  ctx: EagloVContext,
  prefix: string,
  eye1: string,
  eye2: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  if (!hasHeartEye(ctx)) return null; // 1882-1883
  const sprite = `${prefix}_颜效_心眼`;
  if (!has(sprite)) return null; // 1884-1885

  let primary = "";
  let secondary = "";
  if (eye1 === "常目" || eye1 === "暗目") primary = sprite; // 1889-1892
  if (eye2 !== "") {
    if (eye2 === "常目" || eye2 === "暗目") secondary = sprite; // 1895-1898
    if (secondary !== "" && primary === "") primary = "ダミー"; // 1900-1901
    else if (primary !== "" && secondary === "") secondary = "ダミー"; // 1902-1903
  }
  return primary !== "" ? { primary, secondary } : null; // 1907
}

/**
 * `EagloV_GET_吐息差分(Version, CHARA, ARG=0, 口1="", 口2="")`（1650-1696）。
 *
 * 资源回退：`EagloV{CHARA}_颜效_喘息` ← 全局 `EagloV_颜效_喘息`。
 * 口1/口2 为 小口/大口 时按上游写法把对应槽覆写为**全局** `EagloV_颜效_喘息`
 * （1674-1681，逐字照抄）。`RESULTS:1` 为空时 RETURN 0 → 必须口2 命中。
 * `BATHROOM()` 读不到 → false；`FLAG:時間停止` → 0。
 */
function breathLayer(
  ctx: EagloVContext,
  prefix: string,
  mouth1: string,
  mouth2: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  let primary: string;
  let secondary = "";
  if (has(`${prefix}_颜效_喘息`)) {
    primary = `${prefix}_颜效_喘息`; // 1658-1660
  } else if (has("EagloV_颜效_喘息")) {
    primary = "EagloV_颜效_喘息"; // 1661-1663
  } else {
    return null; // 1664-1666
  }

  // 1667-1668 ARG（特效编辑模式）普通模式恒 0。
  // 1669-1670 BATHROOM(CFLAG:CHARA:現在位置)：现代缺 BATHROOM/地图函数 → false。
  if (ctx.timeStopped) return null; // 1671-1672

  if (mouth1 === "小口" || mouth1 === "大口") primary = "EagloV_颜效_喘息"; // 1674-1677
  if (mouth2 === "小口" || mouth2 === "大口") secondary = "EagloV_颜效_喘息"; // 1678-1681

  if (secondary !== "" && primary === "") primary = "ダミー"; // 1683-1684
  if (secondary === "") return null; // 1685-1686

  // 1688-1695
  if (isAroused(ctx)) return { primary, secondary };
  const climax =
    num(ctx.ex, "Ｃ絶頂") +
    num(ctx.ex, "Ｖ絶頂") +
    num(ctx.ex, "Ａ絶頂") +
    num(ctx.ex, "Ｂ絶頂") +
    num(ctx.ex, "Ｍ絶頂");
  if (climax > 60) return { primary, secondary };
  const heatLevel = ctx.palamLv("欲情", 5) + Math.trunc(frustration(ctx) / 200);
  if (heatLevel >= 8) return { primary, secondary };
  if (cflagNum(ctx, "诶嘿嘿") !== 0 && heatLevel >= 5) return { primary, secondary };
  return null;
}

// ---------------------------------------------------------------------------
// 身体特效（1912-2355）
// ---------------------------------------------------------------------------

/**
 * `EagloV_GET_丁液差分(Version, CHARA)`（1916-1967）。
 * 前置：`丁日判定 != ""`（`ctx.penis`）且非时停。
 * 优先级：`NOWEX:射精`（射精）→ `EX:射精 > 5`（垂精）→ `BASE:勃起 >= 800`
 * （先汁）；每档先试 `丁液_膨腹_X`（`妊肚判定 != ""`）再回退 `丁液_X`。
 */
function semenFluidLayer(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  if (ctx.penis === "") return null; // 1921-1922
  if (ctx.timeStopped) return null; // 1924-1925

  const swollen = ctx.belly !== ""; // 1927-1929
  const pick = (kind: string): EagloVEffectLayer | null => {
    if (swollen && has(`${prefix}_丁液_膨腹_${kind}`)) {
      return { primary: `${prefix}_丁液_膨腹_${kind}`, secondary: "" };
    }
    if (has(`${prefix}_丁液_${kind}`)) {
      return { primary: `${prefix}_丁液_${kind}`, secondary: "" };
    }
    return null;
  };

  if (num(ctx.nowex, "射精") !== 0) {
    const hit = pick("射精"); // 1931-1942
    if (hit) return hit;
  }
  if (num(ctx.ex, "射精") > 5) {
    const hit = pick("垂精"); // 1943-1954
    if (hit) return hit;
  }
  if (num(ctx.base, "勃起") >= 800) {
    const hit = pick("先汁"); // 1955-1966
    if (hit) return hit;
  }
  return null;
}

/**
 * `EagloV_GET_精胃差分(Version, CHARA)`（2117-2143）。
 * 条件：`CFLAG:累計精飲 >= 5000` 且 `EagloV{CHARA}_特效_精胃` 存在。
 * 主层：`飲精指令判定` 为真 → 精胃 sprite 作主层；否则 `CFLAG:288(口内精液) == 2`
 * 时主层 `ダミー`、次层 精胃 sprite。
 */
function stomachSemenLayer(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  if (cflagNum(ctx, "累計精飲") < 5000) return null; // 2123-2124
  const sprite = `${prefix}_特效_精胃`;
  if (!has(sprite)) return null; // 2126-2127
  if (drinkSemenCommand(ctx)) {
    return { primary: sprite, secondary: "" }; // 2129-2133
  }
  if (cflagNum(ctx, "口内精液") === 2) {
    return { primary: "ダミー", secondary: sprite }; // 2134-2138
  }
  return null;
}

// ---------------------------------------------------------------------------
// 气泡（1969-2113）
// ---------------------------------------------------------------------------

/** `EagloV_气泡判定` 的 `气泡名` 下标 1..13（`EagloV_ImgFunc.ERB:2023`；0 = 无气泡）。 */
export const EAGLOV_BUBBLE_NAMES: readonly string[] = [
  "睡眠",
  "醉酒",
  "欲求",
  "不悦",
  "疑惑",
  "沉默",
  "愉悦",
  "羞涩",
  "绝顶",
  "悲伤",
  "惊讶",
  "流汗",
  "愤怒",
];

/**
 * `EagloV_气泡判定(CHARA)`（2019-2113）—— 权重表逐条照抄 + 加权抽取。
 *
 * - 2026-2029：`TCVAR:心情气泡` 非 0 时直接返回缓存名字（越界 / 0 → ""，不追加）。
 * - 2052-2077：各权重（缺项：`CUP:CHARA:苦痛` → 0）。
 * - 2085-2099：诶嘿嘿压制负面气泡；`ブチギレ`（现代 `勃然大怒`）重置为全负面。
 * - 2101-2112：`roll = RAND:SUMARRAY`，按权重扣减，`roll < 0` 命中。
 *   上游在此写回 `TCVAR:CHARA:心情气泡`，ctx 只读 → 不写回（见模块头）。
 */
function judgeBubble(ctx: EagloVContext): string {
  const cached = num(ctx.tcvar, "心情气泡");
  if (cached !== 0) {
    // 2027: 气泡名:[下标] —— 越界在 Emuera 取默认空串；这里同样 fail-closed 返回 ""。
    if (cached < 1 || cached > EAGLOV_BUBBLE_NAMES.length) return "";
    return EAGLOV_BUBBLE_NAMES[cached - 1] ?? "";
  }

  const weights = new Array<number>(14).fill(0);
  weights[0] = 10; // 2031 无气泡

  // 2034-2035 睡眠
  if (cflagNum(ctx, "睡眠") !== 0) {
    weights[1] = 5 + Math.trunc(num(ctx.tcvar, "睡眠深度") / 400);
  }

  // 2038-2039 醉酒
  const sake = num(ctx.base, "酒気");
  const maxSake = num(ctx.maxbase, "酒気");
  if (sake > Math.trunc(maxSake / 4)) {
    // 上游除零会报错；读不到容量时 fail-closed 保持 0。
    weights[2] = maxSake > 0 ? Math.trunc((20 * sake) / maxSake) : 0;
  }

  // 2042-2043 欲求（既成事実 & 合意_诶嘿嘿，且积攒度 > 600；注意是 +=）
  const heat = frustration(ctx);
  if (
    (cflagNum(ctx, "既成事実", "既成事實") & CONSENT_BIT_EHEHE) !== 0 &&
    heat > 600
  ) {
    weights[3] += Math.trunc(heat / 100) - 5 + num(ctx.tcvar, "発情") * 5;
  }

  // 2046-2047 不悦
  if (ctx.palamLv("抑鬱", 5) + ctx.palamLv("反感", 5) > 2) {
    weights[4] = ctx.palamLv("抑鬱", 5) * 3 + ctx.palamLv("反感", 5) * 2;
  }

  // 2050-2051 疑惑
  if (num(ctx.tcvar, "烂醉") !== 0 && cflagNum(ctx, "诶嘿嘿") !== 0) {
    weights[5] = 15;
  }

  // 2054-2055 愉悦
  const favorLv10 = ctx.palamLv("好意", 10);
  const moodBase = Math.trunc(num(ctx.base, "情緒") / 200);
  if (favorLv10 + moodBase > 10) {
    weights[7] = favorLv10 + moodBase - 5;
  }

  // 2058-2059 羞涩
  if (ctx.palamLv("恥情", 5) > 2) {
    weights[8] = ctx.palamLv("恥情", 10) * 3;
  }

  // 2062-2063 绝顶
  const totalEx = num(ctx.nowex, "TotalEX");
  if (totalEx > 2) {
    weights[9] = totalEx * 10;
  }

  // 2066-2067 悲伤
  const mood = num(ctx.talent, "心情");
  const badMood = cflagNum(ctx, "心情不快");
  if (mood < 0 || badMood > 0) {
    weights[10] = Math.max(0, badMood - mood) * 3;
  }

  // 2070 惊讶（`CUP:CHARA:苦痛/100` 读不到 → 0）
  weights[11] = totalEx * 2;

  // 2073-2074 流汗
  if (commandFailed(ctx)) weights[12] = 5;

  // 2077 愤怒
  weights[13] = Math.max(
    0,
    Math.trunc(num(ctx.base, "憤怒") / 100) -
      num(ctx.talent, "恋慕") * 2 -
      num(ctx.talent, "思慕"),
  );

  // 2080-2081 沉默：仅当当前总和 < 15 时给权重
  let total = sumWeights(weights);
  if (total < 15) {
    weights[6] = 5 - Math.max(0, favorLv10 - 5);
  }

  // 2085-2090 诶嘿嘿且反感 < 反感LV2（PALAMLV:2 = 500）时只保留非负面气泡
  if (
    cflagNum(ctx, "诶嘿嘿") !== 0 &&
    num(ctx.palam, "反感") < PALAMLV_2
  ) {
    weights[6] = 0; // 沉默
    weights[5] = 0; // 疑惑
    weights[4] = 0; // 不悦
    weights[13] = 0; // 愤怒
  }

  // 2093-2099 ブチギレ：重置为全负面
  if (cflagNum(ctx, "ブチギレ", "勃然大怒") !== 0) {
    weights.fill(0);
    weights[6] = 1; // 沉默
    weights[5] = 2; // 疑惑
    weights[4] = 5; // 不悦
    weights[13] = 15; // 愤怒
  }

  // 2101-2112 加权抽取
  total = sumWeights(weights);
  if (total <= 0) return "";
  let roll = Math.floor(ctx.random() * total);
  for (let index = 0; index < 14; index += 1) {
    roll -= weights[index] ?? 0;
    if (roll < 0) {
      // index 0 = 无气泡。
      return index === 0 ? "" : (EAGLOV_BUBBLE_NAMES[index - 1] ?? "");
    }
  }
  return "";
}

function sumWeights(weights: readonly number[]): number {
  let total = 0;
  for (const weight of weights) total += weight;
  return total;
}

/**
 * `EagloV_GET_单气泡差分(Version, CHARA)`（2001-2016）。
 * 名字回退：`EagloV{CHARA}_气泡_{名}` ← 全局 `EagloV_气泡_{名}`。
 * 空名（下标 0 = 无气泡）直接不追加（fail-closed，少画一层）。
 */
function singleBubbleSprite(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): string {
  const name = judgeBubble(ctx);
  if (name === "") return "";
  const own = `${prefix}_气泡_${name}`;
  if (has(own)) return own; // 2011-2012
  const global = `EagloV_气泡_${name}`;
  if (has(global)) return global; // 2013-2014
  return "";
}

/**
 * `EagloV_GET_气泡差分(Version, CHARA)`（1969-1998）。
 * 时停 / 非目标 → 0；主次层同为单气泡 sprite。
 */
function bubbleLayer(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  if (ctx.timeStopped) return null; // 1975-1976
  if (!isEffectTarget(ctx)) return null; // 1979-1980
  const sprite = singleBubbleSprite(ctx, prefix, has); // 1982-1985（第二路已注释）
  if (sprite === "") return null; // 1987-1988
  return { primary: sprite, secondary: sprite }; // 1996-1998
}

// ---------------------------------------------------------------------------
// 断面（2144-2355）
// ---------------------------------------------------------------------------

/**
 * `EagloV_GET_左断差分(Version, CHARA)`（2144-2299）。
 *
 * 结构照抄：撫腹指令（2152-2209）→ 子宫口指令（2211-2220）→ `RESULTS:0 = ダミー`
 * (2222) → Ａ展示指令（2224-2233）→ 振動棒 RAND:3（2235-2238）→ 肛用振動棒 /
 * Ａ性交 RAND:2（2240-2262）→ 诶嘿嘿 + 充填率1（2264-2296）。
 *
 * 全部量由 ctx 提供：`fillRateV` / `fillRateA`（充填率 1/2）、`masterNowex`
 * （NOWEX:MASTER:射精）、`prevCom` / `tflag` / `tcvar` / `equip`（指令判定）。
 * 缺失的 TFLAG 按 0（少画一层，安全）。
 */
function leftCrossSectionLayer(
  ctx: EagloVContext,
  prefix: string,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  let primary = "";
  let secondary = "";
  const fill1 = ctx.fillRateV; // 充填率(CHARA, 1) —— 膣
  const fill2 = ctx.fillRateA; // 充填率(CHARA, 2) —— 肛門
  const pregnantDays = cflagNum(ctx, "妊娠経過日数");
  const period = cflagNum(ctx, "生理周期"); // CFLAG:900（7 = 危険日）
  const masterEjaculation = num(ctx.masterNowex, "射精") !== 0; // NOWEX:MASTER:射精

  // 2152-2209 撫腹指令
  if (rubBellyCommand(ctx)) {
    if (pregnantDays >= 40) {
      if (fill1 >= 100 && has("EagloV_左断_精液羊水")) primary = "EagloV_左断_精液羊水";
      else if (has("EagloV_左断_足月胎儿")) primary = "EagloV_左断_足月胎儿";
    } else if (pregnantDays >= 20) {
      if (fill1 >= 100 && has("EagloV_左断_储精罐")) primary = "EagloV_左断_储精罐";
      else if (fill1 < 20 && has("EagloV_左断_妊娠初期")) primary = "EagloV_左断_妊娠初期";
    } else if (pregnantDays !== 0) {
      if (fill1 >= 100 && has("EagloV_左断_储精罐")) primary = "EagloV_左断_储精罐";
      else if (fill1 >= 20 && has("EagloV_左断_受精内射")) primary = "EagloV_左断_受精内射";
      else if (has("EagloV_左断_已受精")) primary = "EagloV_左断_已受精";
    } else if (period === 7) {
      if (fill1 >= 100 && has("EagloV_左断_危险期储精罐")) primary = "EagloV_左断_危险期储精罐";
      else if (fill1 >= 20 && has("EagloV_左断_危险期内射")) primary = "EagloV_左断_危险期内射";
    }

    if (primary === "") {
      if (fill1 >= 100 && has("EagloV_左断_储精罐")) primary = "EagloV_左断_储精罐";
      else if (fill1 >= 60 && has("EagloV_左断_内射后3")) primary = "EagloV_左断_内射后3";
      else if (fill1 >= 40 && has("EagloV_左断_内射后2")) primary = "EagloV_左断_内射后2";
      else if (fill1 >= 20 && has("EagloV_左断_内射后1")) primary = "EagloV_左断_内射后1";
    }

    if (fill2 >= 80 && has("EagloV_左断_肠储精罐")) {
      if (primary === "") primary = "EagloV_左断_肠储精罐";
      else secondary = "EagloV_左断_肠储精罐";
    }
    return primary !== "" ? { primary, secondary } : null;
  }

  // 2211-2220 子宫口指令
  if (uterusCommand(ctx) && pregnantDays < 40) {
    if (
      (fill1 >= 40 || (masterEjaculation && fill1 >= 20)) &&
      has("EagloV_左断_子宫内射2")
    ) {
      primary = "EagloV_左断_子宫内射2";
    } else if (
      (masterEjaculation || fill1 >= 20) &&
      has("EagloV_左断_子宫内射1")
    ) {
      primary = "EagloV_左断_子宫内射1";
    } else if (has("EagloV_左断_突入子宫")) {
      primary = "EagloV_左断_突入子宫";
    }
    return primary !== "" ? { primary, secondary } : null;
  }

  primary = "ダミー"; // 2222

  // 2224-2233 Ａ展示指令
  if (analShowCommand(ctx)) {
    if (
      fill2 >= 80 &&
      num(ctx.tequip, "肛用振動棒") > 0 &&
      has("EagloV_左断_肠储精罐振动棒")
    ) {
      secondary = "EagloV_左断_肠储精罐振动棒";
    } else if (num(ctx.tequip, "肛用振動棒") > 0 && has("EagloV_左断_肠振动棒")) {
      secondary = "EagloV_左断_肠振动棒";
    } else if (fill2 >= 80 && has("EagloV_左断_肠储精罐")) {
      secondary = "EagloV_左断_肠储精罐";
    }
    return secondary !== "" ? { primary, secondary } : null;
  }

  // 2235-2238 振動棒（RAND:3 == 0）
  if (
    num(ctx.tequip, "振動棒") > 0 &&
    randInt(ctx, 3) === 0 &&
    has("EagloV_左断_跳蛋塞入")
  ) {
    secondary = "EagloV_左断_跳蛋塞入";
    return { primary, secondary };
  }

  // 2240-2262 肛用振動棒 / Ａ性交
  if (num(ctx.tequip, "肛用振動棒") > 0 && randInt(ctx, 2) !== 0) {
    if (fill2 >= 80 && has("EagloV_左断_肠储精罐振动棒")) {
      secondary = "EagloV_左断_肠储精罐振动棒";
    } else if (has("EagloV_左断_肠振动棒")) {
      secondary = "EagloV_左断_肠振动棒";
    }
    return secondary !== "" ? { primary, secondary } : null;
  } else if ((ctx.tequip["Ａ性交"] ?? -1) > -1 && randInt(ctx, 2) !== 0) {
    if (masterEjaculation) {
      if (fill2 >= 80 && has("EagloV_左断_肠储精罐射精")) {
        secondary = "EagloV_左断_肠储精罐射精";
      } else if (has("EagloV_左断_肠射精")) {
        secondary = "EagloV_左断_肠射精";
      }
    } else {
      if (fill2 >= 80 && has("EagloV_左断_肠储精罐插入")) {
        secondary = "EagloV_左断_肠储精罐插入";
      } else if (has("EagloV_左断_肠插入")) {
        secondary = "EagloV_左断_肠插入";
      }
    }
    return secondary !== "" ? { primary, secondary } : null;
  }

  // 2264-2296 诶嘿嘿 + 充填率1
  if (cflagNum(ctx, "诶嘿嘿") !== 0) {
    if (fill1 >= 100) {
      if (pregnantDays >= 40 && has(`${prefix}_左断_精液羊水`)) {
        secondary = `${prefix}_左断_精液羊水`;
      } else if (
        pregnantDays === 0 &&
        period === 7 &&
        has("EagloV_左断_危险期储精罐")
      ) {
        secondary = "EagloV_左断_危险期储精罐";
      } else if (has("EagloV_左断_储精罐")) {
        secondary = "EagloV_左断_储精罐";
      }
      return secondary !== "" ? { primary, secondary } : null;
    } else if (fill1 >= 60) {
      if (has("EagloV_左断_内射后3")) {
        secondary = "EagloV_左断_内射后3";
        return { primary, secondary };
      }
    } else if (fill1 >= 40) {
      if (has("EagloV_左断_内射后2")) {
        secondary = "EagloV_左断_内射后2";
        return { primary, secondary };
      }
    } else if (fill1 >= 20) {
      if (
        pregnantDays !== 0 &&
        pregnantDays < 20 &&
        has("EagloV_左断_受精内射")
      ) {
        secondary = "EagloV_左断_受精内射";
        return { primary, secondary };
      } else if (period === 7 && has("EagloV_左断_危险期内射")) {
        primary = "EagloV_左断_危险期内射"; // 2289（注意是 RESULTS:0）
        return { primary, secondary };
      } else if (has("EagloV_左断_内射后1")) {
        secondary = "EagloV_左断_内射后1";
        return { primary, secondary };
      }
    }
  }

  return null; // 2298
}

/**
 * `EagloV_GET_右断差分(CHARA)`（2302-2355）。
 * 全部是全局名：`EagloV_右断_*`。指令分支（Ａ展示 / Ｖ展示 / 放尿）与
 * `ELSEIF NOWEX:CHARA:放尿 >= 2`（2342-2351，主层 `ダミー` + 次层 放尿 sprite）均已接通；
 * `fill1` = `ctx.fillRateV`（充填率 1）。
 */
function rightCrossSectionLayer(
  ctx: EagloVContext,
  has: (name: string) => boolean,
): EagloVEffectLayer | null {
  let primary = "";
  const secondary = "";
  const fill1 = ctx.fillRateV; // 充填率(CHARA, 1) —— 膣

  // 2309-2318 Ａ展示指令
  if (analShowCommand(ctx)) {
    if (num(ctx.tequip, "肛用振動棒") > 0 && has("EagloV_右断_振动棒肛門展示")) {
      primary = "EagloV_右断_振动棒肛門展示";
    } else if (fill1 >= 30 && has("EagloV_右断_溢精肛門展示")) {
      primary = "EagloV_右断_溢精肛門展示";
    } else if (has("EagloV_右断_肛門展示")) {
      primary = "EagloV_右断_肛門展示";
    }
    return primary !== "" ? { primary, secondary } : null;
  }

  // 2320-2331 Ｖ展示指令
  if (vShowCommand(ctx)) {
    if (num(ctx.tequip, "振動棒") > 0 && has("EagloV_右断_跳蛋塞入穴展示")) {
      primary = "EagloV_右断_跳蛋塞入穴展示";
    } else if (fill1 >= 30 && has("EagloV_右断_溢精穴展示")) {
      primary = "EagloV_右断_溢精穴展示";
    } else if (ctx.palamLv("潤滑", 5) >= 4 && has("EagloV_右断_湿穴展示")) {
      primary = "EagloV_右断_湿穴展示";
    } else if (has("EagloV_右断_穴展示")) {
      primary = "EagloV_右断_穴展示";
    }
    return primary !== "" ? { primary, secondary } : null;
  }

  // 2333-2352 放尿指令 / NOWEX:放尿 >= 2
  if (urinationCommand(ctx)) {
    if (fill1 >= 30 && has("EagloV_右断_溢精放尿")) {
      primary = "EagloV_右断_溢精放尿";
    } else if (ctx.palamLv("潤滑", 5) >= 4 && has("EagloV_右断_湿穴放尿")) {
      primary = "EagloV_右断_湿穴放尿";
    } else if (has("EagloV_右断_放尿")) {
      primary = "EagloV_右断_放尿";
    }
    return primary !== "" ? { primary, secondary } : null;
  } else if (num(ctx.nowex, "放尿") >= 2) {
    let second = "";
    if (fill1 >= 30 && has("EagloV_右断_溢精放尿")) {
      second = "EagloV_右断_溢精放尿";
    } else if (ctx.palamLv("潤滑", 5) >= 4 && has("EagloV_右断_湿穴放尿")) {
      second = "EagloV_右断_湿穴放尿";
    } else if (has("EagloV_右断_放尿")) {
      second = "EagloV_右断_放尿";
    }
    return second !== "" ? { primary: "ダミー", secondary: second } : null;
  }

  return null; // 2354
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

interface FaceExpressionParts {
  eye0: string;
  mouth0: string;
  eye1: string;
  mouth1: string;
}

/**
 * 上游 1507-1512：对 表情判定 的两个表情名分别调 `EagloV_GET_表情差分`，
 * 取 `RESULTS:1`（目）与 `RESULTS:2`（口）。未知 / 空表情 → 空串（fail-closed）。
 */
function expressionParts(
  expressions: readonly [string, string],
): FaceExpressionParts {
  const first = eaglovFaceParts(expressions[0]);
  const second = expressions[1] === "" ? null : eaglovFaceParts(expressions[1]);
  return {
    eye0: first?.eye ?? "",
    mouth0: first?.mouth ?? "",
    eye1: second?.eye ?? "",
    mouth1: second?.mouth ?? "",
  };
}

/**
 * `EagloV_GET_EFFECT_RESOURCE` 普通模式（`EagloV_ImgFunc.ERB:1461-1645`）。
 *
 * @param ctx 角色判定上下文（只读）
 * @param expressions 上游 `表情判定` 的两个表情名（RESULTS:0 / RESULTS:1，后者可为 ""）
 * @param specialEffects 角色专属特效 hook（`EagloV_特殊效果_{N}`）产出的层，
 *   排在所有默认特效之前（1515-1522）
 * @param has sprite 是否存在（上游 `RM_RESOURCECHECK`）
 * @returns 按上游追加顺序排列的特效层
 */
export function eaglovEffectLayers(
  ctx: EagloVContext,
  expressions: readonly [string, string],
  specialEffects: readonly EagloVEffectLayer[],
  has: (name: string) => boolean,
): EagloVEffectLayer[] {
  const prefix = `EagloV${ctx.charaNum}`;
  const parts = expressionParts(expressions);
  const layers: EagloVEffectLayer[] = [];

  // 1515-1522 角色专属特效 hook
  for (const layer of specialEffects) layers.push(layer);

  // 1524-1530 面红
  const red = faceRed(ctx, prefix, has);
  if (red) layers.push(red);

  // 1532-1538 泪
  const tears = tearsLayer(ctx, prefix, parts.eye0, parts.eye1, has);
  if (tears) layers.push(tears);

  // 1540-1554 颊红；失败时才试目黑线
  const cheek = cheekRed(ctx, prefix, has);
  if (cheek) {
    layers.push(cheek);
  } else {
    const black = blackLinesLayer(ctx, prefix, parts.eye0, parts.eye1, has);
    if (black) layers.push(black);
  }

  // 1556-1562 心眼
  const heart = heartEyesLayer(ctx, prefix, parts.eye0, parts.eye1, has);
  if (heart) layers.push(heart);

  // 1564-1570 吐息
  const breath = breathLayer(ctx, prefix, parts.mouth0, parts.mouth1, has);
  if (breath) layers.push(breath);

  // 1572-1578 丁液
  const fluid = semenFluidLayer(ctx, prefix, has);
  if (fluid) layers.push(fluid);

  // 1580-1586 精胃
  const stomach = stomachSemenLayer(ctx, prefix, has);
  if (stomach) layers.push(stomach);

  // 1588-1594 气泡
  const bubble = bubbleLayer(ctx, prefix, has);
  if (bubble) layers.push(bubble);

  // 1597-1603 左断
  const left = leftCrossSectionLayer(ctx, prefix, has);
  if (left) layers.push(left);

  // 1605-1611 右断
  const right = rightCrossSectionLayer(ctx, has);
  if (right) layers.push(right);

  return layers;
}

// ---------------------------------------------------------------------------
// 静态 sprite 全表（烘焙器枚举用）
// ---------------------------------------------------------------------------

/** 角色专属可返回的 `EagloV{CHARA}_{后缀}`（对应上游 1650-2355 的各个 RETURN）。 */
const CHARA_EFFECT_SUFFIXES: readonly string[] = [
  "颜效_喘息",
  "颜效_面红",
  "颜效_颊红",
  "颜效_眼泪",
  "颜效_睁目眼泪",
  "颜效_闭目眼泪",
  "颜效_笑目眼泪",
  "颜效_黑线",
  "颜效_睁目黑线",
  "颜效_闭目黑线",
  "颜效_心眼",
  "丁液_射精",
  "丁液_膨腹_射精",
  "丁液_垂精",
  "丁液_膨腹_垂精",
  "丁液_先汁",
  "丁液_膨腹_先汁",
  "特效_精胃",
  "左断_精液羊水", // 2266 唯一角色专属左断名
  ...EAGLOV_BUBBLE_NAMES.map((name) => `气泡_${name}`),
];

/** 全局 `EagloV_{后缀}`（断面 / 气泡）。 */
const GLOBAL_EFFECT_SUFFIXES: readonly string[] = [
  "颜效_喘息",
  // 2144-2299 左断
  "左断_足月胎儿",
  "左断_精液羊水",
  "左断_储精罐",
  "左断_危险期储精罐",
  "左断_肠储精罐振动棒",
  "左断_肠振动棒",
  "左断_肠储精罐",
  "左断_肠储精罐插入",
  "左断_肠储精罐射精",
  "左断_肠射精",
  "左断_肠插入",
  "左断_妊娠初期",
  "左断_受精内射",
  "左断_已受精",
  "左断_危险期内射",
  "左断_内射后3",
  "左断_内射后2",
  "左断_内射后1",
  "左断_子宫内射2",
  "左断_子宫内射1",
  "左断_突入子宫",
  "左断_跳蛋塞入",
  // 2302-2355 右断
  "右断_振动棒肛門展示",
  "右断_溢精肛門展示",
  "右断_肛門展示",
  "右断_跳蛋塞入穴展示",
  "右断_溢精穴展示",
  "右断_湿穴展示",
  "右断_穴展示",
  "右断_溢精放尿",
  "右断_湿穴放尿",
  "右断_放尿",
  ...EAGLOV_BUBBLE_NAMES.map((name) => `气泡_${name}`),
];

/**
 * 烘焙器枚举用：`eaglovEffectLayers` **所有可能返回**的特效 sprite 名
 * （角色专属 × `EAGLOV_DISPATCH` 角色 + 全局），不含 `ダミー`。
 */
export const EAGLOV_EFFECT_SPRITE_NAMES: readonly string[] = (() => {
  const names = new Set<string>();
  const charaNums = Object.keys(EAGLOV_DISPATCH)
    .map((key) => Number(key))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  for (const charaNum of charaNums) {
    for (const suffix of CHARA_EFFECT_SUFFIXES) {
      names.add(`EagloV${charaNum}_${suffix}`);
    }
  }
  for (const suffix of GLOBAL_EFFECT_SUFFIXES) {
    names.add(`EagloV_${suffix}`);
  }
  return [...names];
})();
