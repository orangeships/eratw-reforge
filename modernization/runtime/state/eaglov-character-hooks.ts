/**
 * EagloV 角色专属 hook —— 上游 `EagloV_ImgChara.ERB` 的确定性移植。
 *
 * 每个角色可能有 5 类 hook：
 * - `@EagloV_特殊服装_{N}`   → {@link eaglovSpecialClothing}
 * - `@EagloV_特殊内衣_{N}`   → {@link eaglovSpecialUnderwear}
 * - `@EagloV_特殊效果_{N}`   → {@link eaglovSpecialEffects}
 * - `@EagloV_裸躯特效_{N}`   → {@link eaglovBareTorsoEffect}
 * - `@EagloV_特殊表情_{N}`   → {@link eaglovSpecialExpressions}
 *
 * ## 生效范围（23 个角色）
 *
 * `SPECIAL_BASE_IMAGE_{N}` / `SPECIAL_EFFECT_IMAGE_{N}` 未被注释的角色：
 * 1, 11, 17, 22, 23, 25, 26, 28, 30, 31, 32, 33, 49, 51, 55, 61, 62, 72, 98,
 * 99, 124, 130, 139。
 *
 * 其中 23 / 25 / 51 / 139 的 `SPECIAL_BASE_IMAGE` 在
 * `EagloV_ImgChara.ERB` 里被注释掉，生效定义在
 * `ERB/魔改内容/GRAPH系_ImgChara.ERB`：
 * - 23: `GRAPH系_ImgChara.ERB:932-938`（差し替え適用 4→SPIRIT / 5→EagloV）
 * - 25: `GRAPH系_ImgChara.ERB:177-183`（1→SPIRIT / 3→EagloV）
 * - 51: `GRAPH系_ImgChara.ERB:323-329`（3→SPIRIT / 4→EagloV）
 * - 139: `GRAPH系_ImgChara.ERB:1015-1023`（0→SPIRIT / 1→EagloV）
 * 98 / 99 的 `SPECIAL_BASE_IMAGE` 同样定义在 `GRAPH系_ImgChara.ERB:20-34`。
 *
 * ## fail-closed
 *
 * 与 `eaglov-context.ts` 同源：读不到的状态一律 `false / 0 / ""`。
 * 大多数条件是 OR 结构，猜成 true 会命中不该命中的分支 → 画错立绘；
 * false / 0 / "" 最坏只是少画一层（安全）。
 *
 * ## 与上游的已知偏差
 *
 * 1. **`RAND:n` → `Math.floor(ctx.random() * n)`**（确定性）。上游的
 *    `IF RAND:n` 视为 `!== 0`（`RAND:n` 返回 0..n-1）。
 * 2. **`RM_RESOURCECHECK(name)` 用本地静态集合 {@link KNOWN_EAGLOV_SPRITES}
 *    模拟**。`EagloVContext` 不带资源存在性查询，而资源表是构建期常量。
 *    集合内容抄自：
 *    `resources/EagloV/CATBURGER.csv.txt`（1/17/22/23/25/26/28/31/32/33/51/
 *    55/98/99/124/130/139）、`resources/EagloV/EagloV_11.csv.txt`、
 *    `EagloV_49.csv.txt`、`EagloV_61.csv.txt`、`EagloV_62.csv.txt`、
 *    `EagloV_72.csv.txt`、`EagloV_断面.csv.txt`、
 *    `resources/HIDENORI/HIDENORI.CSV.txt`（30）。
 *    集合里没有的名字一律当「资源不存在」（fail-closed，少画一层）。
 * 3. **上游 `CURRENT_CLOTHES_SET == [[名字]]` 的套装号**取自
 *    `modernization/runtime/state/outfit-sets.generated.ts`（122 个衣装セット）。
 * 4. **上游 CFLAG 中文/日文名与现代 `CFLAG_ID` 键名不一致的四处**通过
 *    {@link CFLAG_KEY_BY_UPSTREAM} 映射（id 相同）：
 *    `ブチギレ→勃然大怒(318)`、`職種→职种(350)`、`积攒度→溜まってる度(340)`、
 *    `行動→行动(325)`。
 *
 * ## `EagloVContext` 目前缺少的量（fail-closed 处理，未改 context）
 *
 * - `曾無自覚絶頂数`（`EagloV_表情判定` 的跨回合记忆）→ 恒 0，故
 *   「时停解除绝顶」分支永远不命中。
 * - `CFLAG:每回合随机数`（id 6001，不在 `CFLAG_ID` 里）→ 读 `ctx.cflag["每回合随机数"] ?? 0`
 *   = 0；因此 28 号 `0 % 3 == 0` 恒真（只要基础表情满足 笑口+笑目 就取 `+2` 变体）。
 * - `CFLAG:1999`（130 号纹身开关，不在 `CFLAG_ID` 里）→ 0 → 不画纹身。
 * - `CUP:CHARA:苦痛`（气泡概率 11 的一部分）→ 0。
 * - `PREVCOM` / `TFLAG:前回の指令結果`（153）以外的指令失败分支 →
 *   只按可读到的 `诶嘿嘿 && TFLAG:前回の指令結果 == 0` 判定；`PREVCOM` 缺省 0。
 * - `BETWEENTIME` 所需的「当前分钟数」→ `仕事中チェック` 恒 false（30 号少画帽子）。
 * - `FESTIVAL()` → 恒 `""`（130 号旗袍颜色只看 `FLAG:每日变更事件 % 2`）。
 * - `MAIN_MAP` → 假定 0；`CHK_DATENOW(CFLAG:约会中)` 即 `cflag["约会中"] !== 0`。
 * - 上游 `CFLAG:睡眠` 这种省略角色号的写法，按被画角色读取（`ctx.asleep`）。
 */

import type { EagloVContext } from "./eaglov-context.js";
import { EAGLOV_EXPRESSIONS, eaglovFaceParts } from "./eaglov-layers.js";

// ---------------------------------------------------------------------------
// 上游常量（本地表，出处见注释）
// ---------------------------------------------------------------------------

/**
 * 上游 CFLAG 名 → 现代 `GameState.CFLAG` 经 `CFLAG_ID` 导出的名字。
 * 只有键名拼写不同的才需要映射；id 完全相同。
 */
const CFLAG_KEY_BY_UPSTREAM: Readonly<Record<string, string>> = {
  ブチギレ: "勃然大怒", // CFLAG 318（settlement.ts:144）
  職種: "职种", // CFLAG 350（settlement.ts:275）
  积攒度: "溜まってる度", // CFLAG 340（settlement.ts:199）
  行動: "行动", // CFLAG 325（settlement.ts:186）
};

/** `合意_诶嘿嘿 = 1p1`（`ERB/Headers/DIM.ERH:312`；bit1 的位掩码）。 */
const AGREE_EHE = 0b10;

/** `JOB_料理 = 44`（`ERB/Headers/DIM.ERH:51`）。 */
const JOB_RYOURI = 44;

/** `FLAG:每日変更事件 = 9`（`ERB/Headers/AutoConst_FLAG.ERH:21`；上游常写作 `FLAG:9`）。 */
const FLAG_DAILY_EVENT = 9;

/** `TFLAG:前回の指令結果 = 153`（`ERB/Headers/AutoConst_TFLAG.ERH:96`）。 */
const TFLAG_PREV_RESULT = "153";

/** `TFLAG:103` —— 「前回のターゲット」（`EagloV_气泡判定` 之外无引用；仅作注释用）。 */
// (not read here)

/**
 * 现代缺 `STAINNAME` 时用的本地映射。
 * 出处：`eratw-sub-modding-main/CSV/Stain.csv:1-9`（0 口 / 1 手 / 2 Ｐ / 3 Ｖ /
 * 4 Ａ / 5 Ｂ / 6 膣内 / 7 腸内）与 `ERB/Headers/AutoConst_Stain.ERH:6-13`。
 * Emuera 的 `STAINNAME:i` 就是返回这里的名字（loc 类型变量名）。
 */
const STAIN_NAME: Readonly<Record<number, string>> = {
  0: "口",
  1: "手",
  2: "Ｐ",
  3: "Ｖ",
  4: "Ａ",
  5: "Ｂ",
  6: "膣内",
  7: "腸内",
};

/** `STAIN_口 / STAIN_手 / STAIN_Ｖ / STAIN_Ｂ`（`AutoConst_Stain.ERH:6-11`）。 */
const STAIN_KO = 0;
const STAIN_TE = 1;
const STAIN_V = 3;
const STAIN_B = 5;

/** `脏污 bit 2 = 精液`（`CSV/Stain.csv` 末尾注释：1=愛液 2=阴茎 4=精液 …）。 */
const STAIN_BIT_SEMEN = 2;

/** `EagloV_气泡判定` 的 `气泡名`（`EagloV_ImgFunc.ERB:2023`）。 */
const BUBBLE_NAMES: readonly string[] = [
  "",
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

/** `GET_DAY` 的 `YOUBI`（`日時天候管理.ERB:288`）。 */
const WEEKDAYS: readonly string[] = ["日", "月", "火", "水", "木", "金", "土"];

/** `CURRENT_CLOTHES_SET` 的 `[[名字]]` 套装号（outfit-sets.generated.ts）。 */
const CLOTHES_SET = {
  白无垢: 69,
  女仆装: 51,
  作业服套装: 88,
  死库水泳衣: 30,
  水手服式校服: 74,
  白衣天使套: 56,
  辣妹系休闲套装: 79,
  童贞杀手毛衣: 97,
  超棒的Ｔ恤衬衫套: 62,
} as const;

/** 上游 `EagloV_ImgChara.ERB` / `GRAPH系_ImgChara.ERB` 里生效的分派角色。 */
const DISPATCH_CHARACTERS: readonly number[] = [
  1, 11, 17, 22, 23, 25, 26, 28, 30, 31, 32, 33, 49, 51, 55, 61, 62, 72, 98, 99,
  124, 130, 139,
];

/**
 * 上游资源表里确实存在的 EagloV sprite 名（只收录本模块会查询的部分）。
 * 出处见文件头「已知偏差 2」。未收录 = `RM_RESOURCECHECK` 为 false。
 */
const KNOWN_EAGLOV_SPRITES: ReadonlySet<string> = new Set<string>([
  // 1（EagloV_ImgChara.ERB:67-75 的表情合成部件 + :52 的特效）
  "EagloV1_眉_挑眉",
  "EagloV1_目_半目",
  "EagloV1_鼻_鼻",
  "EagloV1_口_大笑",
  "EagloV1_特效_创可贴",
  // 17（EagloV_ImgChara.ERB:170-176 / 197-235；CATBURGER.csv.txt）
  "EagloV17_胖次",
  "EagloV17_胸罩_黑纱睡衣",
  "EagloV17_颜效_颊红",
  "EagloV17_特效_人偶人偶师",
  "EagloV17_特效_人偶女仆装",
  "EagloV17_特效_人偶颊红",
  "EagloV17_特效_人偶常目",
  "EagloV17_特效_人偶白目",
  "EagloV17_特效_人偶暗目",
  "EagloV17_特效_人偶闭目",
  "EagloV17_特效_人偶睡眠",
  "EagloV17_特效_人偶欲求",
  "EagloV17_特效_人偶不悦",
  "EagloV17_特效_人偶疑惑",
  "EagloV17_特效_人偶沉默",
  "EagloV17_特效_人偶愉悦",
  "EagloV17_特效_人偶羞涩",
  "EagloV17_特效_人偶绝顶",
  "EagloV17_特效_人偶悲伤",
  "EagloV17_特效_人偶惊讶",
  "EagloV17_特效_人偶流汗",
  "EagloV17_特效_人偶愤怒",
  // 49（EagloV_ImgChara.ERB:740-804；EagloV_49.csv.txt）
  "EagloV49_服躯_半脱",
  "EagloV49_胖次",
  "EagloV49_特效_3rd闭目",
  "EagloV49_特效_3rd啊嘿",
  "EagloV49_特效_3rd睁目",
  "EagloV49_特效_3rd暗眼",
  "EagloV49_特效_3rd心目",
  "EagloV49_特效_3rd暗心目",
  "EagloV49_特效_3rd气泡_睡眠",
  "EagloV49_特效_3rd气泡_醉酒",
  "EagloV49_特效_3rd气泡_欲求",
  "EagloV49_特效_3rd气泡_不悦",
  "EagloV49_特效_3rd气泡_疑惑",
  "EagloV49_特效_3rd气泡_沉默",
  "EagloV49_特效_3rd气泡_愉悦",
  "EagloV49_特效_3rd气泡_羞涩",
  "EagloV49_特效_3rd气泡_绝顶",
  "EagloV49_特效_3rd气泡_悲伤",
  "EagloV49_特效_3rd气泡_惊讶",
  "EagloV49_特效_3rd气泡_流汗",
  "EagloV49_特效_3rd气泡_愤怒",
  // 28 表情差分部件（EagloV_ImgChara.ERB:513-537；CATBURGER.csv.txt）
  "EagloV28_眉_常眉",
  "EagloV28_目_笑目",
  "EagloV28_口_大笑口",
  "EagloV28_鼻_鼻",
  // 30 表情差分部件（EagloV_ImgChara.ERB:1448-1537；HIDENORI.CSV.txt）
  "EagloV30_眉_常眉",
  "EagloV30_眉_怒眉",
  "EagloV30_眉_挑眉",
  "EagloV30_眉_皱眉",
  "EagloV30_目_单目爱心",
  "EagloV30_目_暗目",
  "EagloV30_目_闭目",
  "EagloV30_口_大口",
  "EagloV30_口_小口",
  "EagloV30_口_撇口",
  "EagloV30_口_笑口",
  "EagloV30_口_闭口",
  // 98 表情差分部件（EagloV_ImgChara.ERB:1209-1229；CATBURGER.csv.txt）
  "EagloV98_眉_常眉",
  "EagloV98_眉_挑眉",
  "EagloV98_眉_皱眉",
  "EagloV98_目_单目",
  "EagloV98_目_单目红",
  "EagloV98_目_常目",
  "EagloV98_目_常目红",
  "EagloV98_目_暗目",
  "EagloV98_目_暗目红",
  "EagloV98_目_白目",
  "EagloV98_目_白目红",
  "EagloV98_目_闭目",
  "EagloV98_口_大口",
  "EagloV98_口_撇口",
  "EagloV98_口_笑口",
  "EagloV98_口_闭口",
  "EagloV98_鼻_鼻",
  // 61（EagloV_ImgChara.ERB:930；EagloV_61.csv.txt）
  "EagloV61_特效_香烟",
]);

function hasSprite(name: string): boolean {
  return KNOWN_EAGLOV_SPRITES.has(name);
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const num = (table: Readonly<Record<string, number>> | undefined, key: string): number =>
  table?.[key] ?? 0;

function cflagOf(ctx: EagloVContext, upstreamName: string): number {
  return num(ctx.cflag, CFLAG_KEY_BY_UPSTREAM[upstreamName] ?? upstreamName);
}
function talentOf(ctx: EagloVContext, name: string): number {
  return num(ctx.talent, name);
}
function equipOf(ctx: EagloVContext, name: string): number {
  return num(ctx.equip, name);
}
function tequipOf(ctx: EagloVContext, name: string): number {
  return num(ctx.tequip, name);
}
function tcvarOf(ctx: EagloVContext, name: string): number {
  return num(ctx.tcvar, name);
}
function baseOf(ctx: EagloVContext, name: string): number {
  return num(ctx.base, name);
}
function maxbaseOf(ctx: EagloVContext, name: string): number {
  return num(ctx.maxbase, name);
}
function ablOf(ctx: EagloVContext, name: string): number {
  return num(ctx.abl, name);
}
function markOf(ctx: EagloVContext, name: string): number {
  return num(ctx.mark, name);
}
function exOf(ctx: EagloVContext, name: string): number {
  return num(ctx.ex, name);
}
function flagOf(ctx: EagloVContext, id: number): number {
  return ctx.flag?.[id] ?? 0;
}
function dayOf(ctx: EagloVContext): number {
  return ctx.day?.[0] ?? 0;
}
function stainOf(ctx: EagloVContext, id: number): number {
  return ctx.stain?.[id] ?? 0;
}
function tflagOf(ctx: EagloVContext, id: number | string): number {
  return ctx.tflag?.[Number(id)] ?? 0;
}

/** Emuera 整数除法（向零截断）。 */
function idiv(a: number, b: number): number {
  return b === 0 ? 0 : Math.trunc(a / b);
}

/** 上游 `RAND:n` → 确定性 `[0, n-1]`；n <= 0 时按 0 处理。 */
function randInt(ctx: EagloVContext, n: number): number {
  if (!(n > 0)) return 0;
  const r = Math.floor(ctx.random() * n);
  return r < 0 ? 0 : r >= n ? n - 1 : r;
}

function getBit(value: number, bit: number): number {
  return Math.floor(value / 2 ** bit) % 2;
}

/** `IS_LOVER(chara)` —— `COMMON.ERB:3495-3503`：`TALENT:恋慕 || TALENT:愛欲`。 */
function isLover(ctx: EagloVContext): boolean {
  return talentOf(ctx, "恋慕") !== 0 || talentOf(ctx, "愛欲") !== 0;
}

/** `IS_ANGRY(chara)` —— `COMMON.ERB:3549-3555`：`MARK:反発刻印 || CFLAG:ブチギレ`。 */
function isAngry(ctx: EagloVContext): boolean {
  return markOf(ctx, "反発刻印") !== 0 || cflagOf(ctx, "ブチギレ") !== 0;
}

/**
 * `IS_FALLEN(chara)` —— `COMMON.ERB:3538-3544`：
 * `思慕 || 恋慕 || セフレ || 愛欲`。`セフレ` 与现代 talent 185（`炮友`）同 id。
 * 刻意不用 `ctx.isFallen`（它多算了 `恋人`，与上游不等价）。
 */
function isFallen(ctx: EagloVContext): boolean {
  return (
    talentOf(ctx, "思慕") !== 0 ||
    talentOf(ctx, "恋慕") !== 0 ||
    talentOf(ctx, "炮友") !== 0 ||
    talentOf(ctx, "愛欲") !== 0
  );
}

/** `EagloV_発情判定(ARG)` —— `EagloV_ImgFunc.ERB:438-442`。 */
function hatsujo(ctx: EagloVContext): boolean {
  return (
    cflagOf(ctx, "积攒度") > 600 &&
    (tcvarOf(ctx, "発情") !== 0 || tcvarOf(ctx, "媚薬") !== 0)
  );
}

/** `EagloV_心眼判定(ARG)` —— `EagloV_ImgFunc.ERB:444-448`。 */
function shingan(ctx: EagloVContext): boolean {
  return (
    hatsujo(ctx) ||
    (ctx.palamLv("欲情", 5) >= 4 &&
      cflagOf(ctx, "积攒度") + (tcvarOf(ctx, "発情") + tcvarOf(ctx, "媚薬")) * 100 > 700)
  );
}

/** `無自覚Ｃ+Ｖ+Ａ+Ｂ+Ｍ絶頂` 的和（`EagloV_ImgFunc.ERB:339 / 344`）。 */
function unawareClimaxSum(ctx: EagloVContext): number {
  return (
    exOf(ctx, "無自覚Ｃ絶頂") +
    exOf(ctx, "無自覚Ｖ絶頂") +
    exOf(ctx, "無自覚Ａ絶頂") +
    exOf(ctx, "無自覚Ｂ絶頂") +
    exOf(ctx, "無自覚Ｍ絶頂")
  );
}

/** `EagloV_拔刀判定_23(CHARA)` —— `EagloV_ImgChara.ERB:375-382`：`IS_ANGRY(CHARA)`。 */
function bladeDraw23(ctx: EagloVContext): boolean {
  return isAngry(ctx);
}

/**
 * `EagloV49_下着創口貼()` —— `EagloV_ImgChara.ERB:724-728`：
 * `TALENT:49:胸围 <= -1 && CHARISMA_TENDENCY:(NOW_PERIOD()) >= 6 && DAY%2 && ABL:49:露出癖 >= 3`。
 */
function bandageUnderwear49(ctx: EagloVContext): boolean {
  return (
    talentOf(ctx, "胸围") <= -1 &&
    ctx.charismaTendency(ctx.nowPeriod) >= 6 &&
    dayOf(ctx) % 2 !== 0 &&
    ablOf(ctx, "露出癖") >= 3
  );
}

/** `仕事中チェック(ARG)` —— `MOVEMENT_SUB.ERB:287-293`。缺当前时刻 → fail-closed false。 */
function workingCheck(_ctx: EagloVContext): boolean {
  // 上游：TCVAR:工作開始 >= 0 && BETWEENTIME(工作開始, 工作結束) && BASE:工作量 > 0
  // 现代 EagloVContext 没有当前分钟数（BETWEENTIME 需要），按 fail-closed 返回 false。
  return false;
}

/** `CHK_DATENOW(CFLAG:约会中)` —— `物件関連/COMMON2.ERB:7-19`：`ARG != MAIN_MAP`。MAIN_MAP 假定 0。 */
function datedNow(ctx: EagloVContext): boolean {
  return cflagOf(ctx, "约会中") !== 0;
}

/** `FESTIVAL()` —— EagloVContext 无此字段 → 恒 `""`（fail-closed）。 */
function festivalOf(_ctx: EagloVContext): string {
  return "";
}

/** `YOUBI_MATCH(DAY, "月火金")` —— `日時天候管理.ERB:266-275, 284-291`。 */
function youbiMatchWorkdays(ctx: EagloVContext): boolean {
  const day = dayOf(ctx);
  const index = ((day % 7) + 7) % 7;
  return "月火金".includes(WEEKDAYS[index]!);
}

// ---------------------------------------------------------------------------
// 表情判定（`EagloV_ImgFunc.ERB:330-432`）的内部移植
// ---------------------------------------------------------------------------

/**
 * `EagloV_表情判定(ARG, Version, ARG:1 = 1)` 的 `RESULTS:0 / RESULTS:1`
 * （不含 `EagloV_特殊表情` 的递归覆盖，`ARG:1 = 1`）。
 *
 * 只被 28 / 30 / 98 的 `EagloV_特殊表情` 内部调用（上游也是
 * `CALL EagloV_表情判定(CHARA,,1)`）。
 *
 * - `曾無自覚絶頂数`（跨回合记忆）context 缺失 → 0 → 「时停解除绝顶」不可达。
 * - `NOWEX:CHARA:TotalEX` 按 `eaglov-context.ts` 口径读 `EX["TotalEX"]`。
 */
function baseFaceExpressions(ctx: EagloVContext): [string, string] {
  const totalEX = exOf(ctx, "TotalEX");
  const ehe = cflagOf(ctx, "诶嘿嘿") !== 0;

  // 上游第一支：`!FLAG:時間停止 && 曾無自覚絶頂数 == 0 && 曾無自覚絶頂数(前回) > 30`
  // →「时停解除绝顶」。context 没有跨回合记忆「曾無自覚絶頂数(前回)」，按 0
  // 处理 → 该分支恒假（fail-closed，少一种表情而不是画错）。
  if (ctx.timeStopped) {
    if (unawareClimaxSum(ctx) > 30) return ["时停绝顶", ""];
    if (ctx.asleep) return ["睡眠", ""];
    return ["时停", ""];
  }
  if (ctx.asleep) {
    if (totalEX >= 5) return ["睡眠绝顶", ""];
    if (totalEX !== 0) return ["睡眠快感", "睡眠快感1"];
    if (
      tcvarOf(ctx, "睡眠深度") <=
      1500 - tcvarOf(ctx, "睡眠薬強度") * 500
    ) {
      return ["睡眠察觉", "睡眠察觉1"];
    }
    return ["睡眠", ""];
  }
  if (cflagOf(ctx, "ブチギレ") !== 0) {
    return totalEX !== 0 ? ["不悦绝顶", ""] : ["愤怒", "愤怒1"];
  }
  if (tcvarOf(ctx, "烂醉") !== 0) {
    if (totalEX >= 5) return ["醉酒绝顶", ""];
    if (totalEX !== 0) return ["醉酒快感", "醉酒快感1"];
    return ["醉酒", "醉酒1"];
  }
  if (markOf(ctx, "反発刻印") !== 0) {
    return totalEX !== 0 ? ["不悦绝顶", ""] : ["不悦", "不悦1"];
  }
  if (!ehe && totalEX !== 0) {
    return totalEX < 2 ? ["通常绝顶", "通常绝顶1"] : ["通常绝顶", ""];
  }
  if (
    baseOf(ctx, "憤怒") >= 900 ||
    talentOf(ctx, "心情") < 0 ||
    cflagOf(ctx, "心情不快") > 0
  ) {
    return ["坏心情", "坏心情1"];
  }
  if (!ehe && hatsujo(ctx)) {
    if (
      ctx.isTarget &&
      ((cflagOf(ctx, "既成事実") & AGREE_EHE) !== 0 ||
        talentOf(ctx, "思慕") !== 0 ||
        talentOf(ctx, "炮友") !== 0)
    ) {
      return ["発情", "発情1"];
    }
    return ["発情", ""];
  }
  if (ehe) {
    if (totalEX >= 5) return ["性爱绝顶", "通常绝顶1"];
    if (totalEX !== 0) return ["性爱快感", "性爱快感1"];
    return ctx.palamLv("欲情", 5) > 4 ? ["性爱", "性爱1"] : ["性爱", ""];
  }
  const climaxSum =
    exOf(ctx, "Ｃ絶頂") +
    exOf(ctx, "Ｖ絶頂") +
    exOf(ctx, "Ａ絶頂") +
    exOf(ctx, "Ｂ絶頂") +
    exOf(ctx, "Ｍ絶頂");
  if (totalEX === 0 && climaxSum > 30) return ["疲惫", "疲惫1"];
  if (totalEX === 0 && talentOf(ctx, "心情") > 0) return ["好心情", "好心情1"];
  if (totalEX !== 0) {
    return totalEX < 2 ? ["通常绝顶", "通常绝顶1"] : ["通常绝顶", ""];
  }
  if (talentOf(ctx, "恋慕") !== 0 || talentOf(ctx, "愛欲") !== 0) {
    return talentOf(ctx, "恋人") !== 0 || baseOf(ctx, "情緒") >= 300
      ? ["通常喜爱", "通常喜爱1"]
      : ["通常喜爱", ""];
  }
  if (talentOf(ctx, "思慕") !== 0 || talentOf(ctx, "炮友") !== 0) {
    return baseOf(ctx, "情緒") >= 600
      ? ["通常熟识", "通常熟识1"]
      : ["通常熟识", ""];
  }
  return baseOf(ctx, "情緒") >= 600 ? ["通常", "通常1"] : ["通常", ""];
}

// ---------------------------------------------------------------------------
// 气泡判定（`EagloV_气泡判定`，`EagloV_ImgFunc.ERB:2019-2112`）
// ---------------------------------------------------------------------------

/**
 * `EagloV_GET_指令失败判定(ARG)` —— `EagloV_ImgFunc.ERB:2491-2522`。
 *
 * `EagloVContext` 缺 `PREVCOM`、`TIME_PROGRESS` 与多数 TCVAR 数字下标，
 * 只保留能读到的 `诶嘿嘿 && TFLAG:前回の指令結果 == 0` 分支；
 * 其余指令分支以缺省值（0）自然落空。
 */
function commandFailed(ctx: EagloVContext): boolean {
  if (cflagOf(ctx, "诶嘿嘿") !== 0 && tflagOf(ctx, TFLAG_PREV_RESULT) === 0) {
    return true;
  }
  // PREVCOM 缺失按 0：不等于 400 / 300 / 331 / 350，SELECTCASE 直接落空。
  return tflagOf(ctx, TFLAG_PREV_RESULT) < 0;
}

/**
 * `EagloV_气泡判定(CHARA)` —— `EagloV_ImgFunc.ERB:2019-2112`。
 *
 * 上游会把结果回写 `TCVAR:CHARA:心情气泡`（缓存）；ctx 只读，这里不回写，
 * 其余权重/阈值/随机顺序逐行照抄。
 * `CUP:CHARA:苦痛` 缺失 → 0。`CFLAG:睡眠`（省略角色号）按被画角色 `ctx.asleep`。
 * `PALAM:反感 < PALAMLV:2` 用 `ctx.palamLv("反感", 2) < 2` 表达（等价）。
 */
function bubbleJudgement(ctx: EagloVContext): string {
  const cached = tcvarOf(ctx, "心情气泡");
  if (cached !== 0) return BUBBLE_NAMES[cached] ?? "";

  const prob: number[] = new Array<number>(14).fill(0);
  prob[0] = 10; // 无气泡

  if (ctx.asleep) {
    prob[1] = 5 + idiv(tcvarOf(ctx, "睡眠深度"), 400);
  }

  const sake = baseOf(ctx, "酒気");
  const maxSake = maxbaseOf(ctx, "酒気");
  if (sake > idiv(maxSake, 4)) {
    prob[2] = maxSake > 0 ? idiv(20 * sake, maxSake) : 0;
  }

  if (
    (cflagOf(ctx, "既成事実") & AGREE_EHE) !== 0 &&
    cflagOf(ctx, "积攒度") > 600
  ) {
    prob[3]! += idiv(cflagOf(ctx, "积攒度"), 100) - 5 + tcvarOf(ctx, "発情") * 5;
  }

  if (ctx.palamLv("抑鬱", 5) + ctx.palamLv("反感", 5) > 2) {
    prob[4] =
      ctx.palamLv("抑鬱", 5) * 3 + ctx.palamLv("反感", 5) * 2;
  }

  if (tcvarOf(ctx, "烂醉") !== 0 && cflagOf(ctx, "诶嘿嘿") !== 0) {
    prob[5] = 15;
  }

  if (ctx.palamLv("好意", 10) + idiv(baseOf(ctx, "情緒"), 200) > 10) {
    prob[7] =
      ctx.palamLv("好意", 10) + idiv(baseOf(ctx, "情緒"), 200) - 5;
  }

  if (ctx.palamLv("恥情", 5) > 2) {
    prob[8] = ctx.palamLv("恥情", 10) * 3;
  }

  if (exOf(ctx, "TotalEX") > 2) {
    prob[9] = exOf(ctx, "TotalEX") * 10;
  }

  if (talentOf(ctx, "心情") < 0 || cflagOf(ctx, "心情不快") > 0) {
    prob[10] =
      Math.max(0, cflagOf(ctx, "心情不快") - talentOf(ctx, "心情")) * 3;
  }

  // CUP:CHARA:苦痛 未进 EagloVContext → 0（fail-closed）
  prob[11] = exOf(ctx, "TotalEX") * 2 + 0;

  if (commandFailed(ctx)) prob[12] = 5;

  prob[13] = Math.max(
    idiv(baseOf(ctx, "憤怒"), 100) -
      talentOf(ctx, "恋慕") * 2 -
      talentOf(ctx, "思慕"),
    0,
  );

  if (sumOf(prob) < 15) {
    prob[6] = 5 - Math.max(0, ctx.palamLv("好意", 10) - 5);
  }

  // 诶嘿嘿时，只有反感lv1以上才会有负面气泡
  if (cflagOf(ctx, "诶嘿嘿") !== 0 && ctx.palamLv("反感", 2) < 2) {
    prob[6] = 0; // 沉默
    prob[5] = 0; // 疑惑
    prob[4] = 0; // 不悦
    prob[13] = 0; // 愤怒
  }

  // 发怒后，只会有负面气泡
  if (cflagOf(ctx, "ブチギレ") !== 0) {
    prob.fill(0);
    prob[6] = 1; // 沉默
    prob[5] = 2; // 疑惑
    prob[4] = 5; // 不悦
    prob[13] = 15; // 愤怒
  }

  let r = randInt(ctx, sumOf(prob));
  for (let i = 0; i < 14; i += 1) {
    r -= prob[i]!;
    if (r < 0) return BUBBLE_NAMES[i]!;
  }
  return "";
}

function sumOf(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

// ---------------------------------------------------------------------------
// ① EagloV_特殊服装_{N}
// ---------------------------------------------------------------------------

function specialClothing17(ctx: EagloVContext): string {
  // EagloV_ImgChara.ERB:161-186
  if (
    ctx.clothesSet === 33 ||
    ctx.asleep ||
    cflagOf(ctx, "陪睡中") !== 0 ||
    ctx.sleepingTime
  ) {
    // 上游在此处按需 SPRITECREATE EagloV17_服躯_黑纱睡衣（170-176）→ 已入 EAGLOV_DERIVED_SPRITES
    return "黑纱睡衣";
  }
  if (ctx.clothesSet === CLOTHES_SET.女仆装) return "女仆装";
  if (cflagOf(ctx, "诶嘿嘿") === 0) return "人偶师";
  return "";
}

function specialClothing62(ctx: EagloVContext): string {
  // EagloV_ImgChara.ERB:950-968
  if (ctx.clothesSet === CLOTHES_SET.水手服式校服) return "水手服";
  if (cflagOf(ctx, "妊娠経過日数") >= 60) {
    // FLAG:9 = FLAG_每日变更事件
    return flagOf(ctx, FLAG_DAILY_EVENT) % 2 !== 0 ? "孕装1" : "孕装2";
  }
  return "";
}

function specialClothing72(ctx: EagloVContext): string {
  // EagloV_ImgChara.ERB:1031-1064
  if (ctx.isBunny) return "兔女郎";
  if (equipOf(ctx, "上身衣服２") === 13) {
    if (
      equipOf(ctx, "上半身内衣１") + equipOf(ctx, "上半身内衣２") === 0 ||
      (flagOf(ctx, FLAG_DAILY_EVENT) % 5 === 0 && ablOf(ctx, "露出癖") >= 5)
    ) {
      return "裸衬衫";
    }
    return "半透衫";
  }
  if (cflagOf(ctx, "妊娠経過日数") >= 60) return "孕装";
  if (youbiMatchWorkdays(ctx)) return ""; // 工作日，常服
  if (ablOf(ctx, "露出癖") >= 3) {
    if (
      equipOf(ctx, "上半身内衣１") + equipOf(ctx, "上半身内衣２") === 0 ||
      (dayOf(ctx) % 5 === 0 && ablOf(ctx, "露出癖") >= 5)
    ) {
      return "裸衬衫";
    }
    return "半透衫";
  }
  return "";
}

function specialClothing98(ctx: EagloVContext): string {
  // EagloV_ImgChara.ERB:1103-1117
  if (ctx.isBunny) return "逆兔女郎";
  if (ctx.clothesSet === CLOTHES_SET.白衣天使套) return "护士服";
  return "";
}

function specialClothing130(ctx: EagloVContext): string {
  // EagloV_ImgChara.ERB:1346-1364
  if (ctx.clothesSet === 33 || ctx.asleep) return "情趣内衣";
  if (equipOf(ctx, "連衣裙") === 4) {
    if (flagOf(ctx, FLAG_DAILY_EVENT) % 2 !== 0 || festivalOf(ctx) !== "") {
      return "旗袍红";
    }
    return "旗袍黑";
  }
  return "";
}

/**
 * `EagloV_特殊服装_{N}`（`EagloV_ImgChara.ERB:26-40, 102-113, 161-186,
 * 730-756, 819-830, 882-896, 950-968, 1031-1064, 1103-1117, 1280-1294,
 * 1346-1364, 1408-1419`；23/25/51/139 的 base 判定见 `GRAPH系_ImgChara.ERB`）。
 *
 * 返回特服名；无特服返回 `""`。上游的可选 `CHARA` 参数一律按 `ctx.charaNum` 处理。
 */
export function eaglovSpecialClothing(ctx: EagloVContext): string {
  switch (ctx.charaNum) {
    case 1: {
      // :33-39
      if (ctx.clothesSet === CLOTHES_SET.白无垢) return "白无垢";
      if (ctx.isBunny) return "兔女郎";
      return "";
    }
    case 11: {
      // :109-112
      if (talentOf(ctx, "胸围") <= 1 && ctx.clothesSet === 74) return "水手服";
      return "";
    }
    case 17:
      return specialClothing17(ctx);
    case 23:
      // :311-318 `@EagloV_特殊服装_23` 被注释掉 → 无 hook
      return "";
    case 30: {
      // :1415-1418
      if (ctx.clothesSet === CLOTHES_SET.超棒的Ｔ恤衬衫套) return "怪T";
      return "";
    }
    case 49: {
      // :730-756
      if (
        tequipOf(ctx, "上半身裸露状態") <= 0 ||
        tequipOf(ctx, "上衣脱衣完毕") !== 0
      ) {
        return "";
      }
      if (talentOf(ctx, "胸围") > 0) return "";
      if (ctx.belly !== "") return "";
      if (!hasSprite("EagloV49_服躯_半脱") || !hasSprite("EagloV49_胖次")) return "";
      if (
        (equipOf(ctx, "下半身内衣２") > 0 || equipOf(ctx, "下半身内衣１") > 0) &&
        !bandageUnderwear49(ctx)
      ) {
        // 上游在此处按需 SPRITECREATE EagloV49_服躯_有pan半脱（744-750）→ 已入 EAGLOV_DERIVED_SPRITES
        return "有pan半脱";
      }
      return "半脱";
    }
    case 51: {
      // :819-830
      if (ctx.clothesSet === CLOTHES_SET.作业服套装) return "工装";
      return "";
    }
    case 55: {
      // :882-896
      if (ctx.clothesSet === 33 || ctx.asleep) return "薄纱睡衣";
      if (ctx.isBunny) return "兔女郎";
      return "";
    }
    case 62:
      return specialClothing62(ctx);
    case 72:
      return specialClothing72(ctx);
    case 98:
      return specialClothing98(ctx);
    case 124: {
      // :1280-1294
      if (ctx.clothesSet === CLOTHES_SET.辣妹系休闲套装) return "休闲服";
      if (ctx.clothesSet === CLOTHES_SET.童贞杀手毛衣) return "毛衣";
      return "";
    }
    case 130:
      return specialClothing130(ctx);
    default:
      return "";
  }
}

// ---------------------------------------------------------------------------
// ② EagloV_特殊内衣_{N}
// ---------------------------------------------------------------------------

/** `EagloV_特殊内衣_{N}` —— 返回 `{ name, kind }`；`kind`: 0 无 / 1 胸罩胖次 / 2 连体内衣。 */
export function eaglovSpecialUnderwear(ctx: EagloVContext): {
  name: string;
  kind: 0 | 1 | 2;
} {
  const none = { name: "", kind: 0 as const };
  switch (ctx.charaNum) {
    case 1: {
      // :15-24
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      if (equipOf(ctx, "下半身内衣２") === 2) return { name: "灯笼裤", kind: 1 };
      return none;
    }
    case 11: {
      // :116-130
      if (
        (talentOf(ctx, "胸围") <= 0 &&
          ctx.charismaTendency(ctx.nowPeriod) >= 6) ||
        equipOf(ctx, "下半身内衣２") === 25
      ) {
        return { name: "創口貼", kind: 1 };
      }
      if (talentOf(ctx, "胸围") <= 0 && ctx.isBunny) {
        return { name: "兔女郎", kind: 2 };
      }
      if (tequipOf(ctx, "SWIMMING") !== 0 || equipOf(ctx, "レオタード") === 9) {
        // 上游只 RETURN 2，不改 RESULTS（RESULTS 已在函数头设为 ""）
        return { name: "", kind: 2 };
      }
      return none;
    }
    case 17: {
      // :147-159
      if (
        equipOf(ctx, "上半身内衣１") === 13 ||
        equipOf(ctx, "上半身内衣１") === 21
      ) {
        return { name: "黑纱睡衣", kind: 1 };
      }
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 22: {
      // :274-287
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      if (tequipOf(ctx, "SWIMMING") !== 0 || equipOf(ctx, "レオタード") === 9) {
        return { name: "Y字泳衣", kind: 2 };
      }
      return none;
    }
    case 23: {
      // :320-330
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 25: {
      // :399-409
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 26: {
      // :449-459
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 28: {
      // :476-486
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 30: {
      // :1590-1600：IS_BUNNY 分支被注释 → 恒 0
      return none;
    }
    case 31: {
      // :596-606
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 32: {
      // :622-632
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 33: {
      // :648-658
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 49: {
      // :711-722
      if (bandageUnderwear49(ctx)) return { name: "創口貼", kind: 1 };
      if (talentOf(ctx, "胸围") <= -1 && dayOf(ctx) % 7 === 2) {
        return { name: "运动", kind: 1 };
      }
      return none;
    }
    case 51: {
      // :832-845
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      if (
        ctx.clothesSet === CLOTHES_SET.死库水泳衣 ||
        tequipOf(ctx, "SWIMMING") !== 0
      ) {
        return { name: "死库水", kind: 2 };
      }
      return none;
    }
    case 55: {
      // :898-911
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      if (ctx.clothesSet === 27 || tequipOf(ctx, "SWIMMING") !== 0) {
        return { name: "弹弓", kind: 2 };
      }
      return none;
    }
    case 62: {
      // :970-980
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 72: {
      // :1066-1076
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 98: {
      // :1119-1129
      if (ctx.isBunny) return { name: "逆兔女郎", kind: 2 };
      return none;
    }
    case 99: {
      // :1253-1263
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 124: {
      // :1296-1306
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    case 130: {
      // :1322-1335
      if (
        talentOf(ctx, "胸围") < 2 &&
        (equipOf(ctx, "上半身内衣１") === 13 ||
          equipOf(ctx, "上半身内衣１") === 21)
      ) {
        return { name: "情趣内衣", kind: 2 };
      }
      if (talentOf(ctx, "胸围") < 2 && ctx.isBunny) {
        return { name: "兔女郎", kind: 2 };
      }
      return none;
    }
    case 139: {
      // :1380-1390
      if (ctx.isBunny) return { name: "兔女郎", kind: 2 };
      return none;
    }
    default:
      return none;
  }
}

// ---------------------------------------------------------------------------
// ③ EagloV_特殊效果_{N}
// ---------------------------------------------------------------------------

interface EffectPair {
  primary: string;
  secondary: string;
}

const pair = (primary: string): EffectPair => ({ primary, secondary: "" });

/** `EagloV_人偶差分_17` + `EagloV_特殊效果_17` 的复现（`EagloV_ImgChara.ERB:188-258`）。 */
function specialEffects17(ctx: EagloVContext): EffectPair[] {
  // `EagloV_人偶差分_17`（246-258）
  if (
    ctx.asleep ||
    cflagOf(ctx, "诶嘿嘿") !== 0 ||
    ctx.clothing !== "服"
  ) {
    return [];
  }
  const special = specialClothing17(ctx);
  if (special === "") return [];
  const doll = `EagloV17_特效_人偶${special}`;
  if (!hasSprite(doll)) return []; // 例如 黑纱睡衣 上游没有对应特效资源

  const out: EffectPair[] = [pair(doll)];

  // 颊红（`EagloV_GET_颊红差分`，`EagloV_ImgFunc.ERB:1718-1736`，ARG 省略 = 0）
  if (
    (hasSprite("EagloV17_颜效_颊红") && cheekRedCondition(ctx)) &&
    hasSprite("EagloV17_特效_人偶颊红")
  ) {
    out.push(pair("EagloV17_特效_人偶颊红"));
  }

  // 眼睛状态（208-225）
  if (ctx.asleep) {
    out.push(pair("EagloV17_特效_人偶闭目"));
  } else if (
    (ctx.timeStopped && unawareClimaxSum(ctx) > 30) ||
    (tcvarOf(ctx, "烂醉") !== 0 &&
      baseOf(ctx, "酒気") > idiv(maxbaseOf(ctx, "酒気") * 2, 3))
  ) {
    out.push(pair("EagloV17_特效_人偶白目"));
  } else if (ctx.timeStopped) {
    out.push(pair("EagloV17_特效_人偶常目"));
  } else if (exOf(ctx, "TotalEX") > 2) {
    out.push(pair("EagloV17_特效_人偶白目"));
  } else if (tcvarOf(ctx, "烂醉") !== 0) {
    out.push(pair("EagloV17_特效_人偶闭目"));
  } else if (baseOf(ctx, "憤怒") >= 900) {
    out.push(pair("EagloV17_特效_人偶暗目"));
  } else if (cflagOf(ctx, "心情不快") > 0) {
    out.push(pair("EagloV17_特效_人偶闭目"));
  } else {
    out.push(pair("EagloV17_特效_人偶常目"));
  }

  // 3rd眼气泡（227-235）
  if (randInt(ctx, 4) !== 0 && !ctx.timeStopped) {
    const bubble = bubbleJudgement(ctx);
    const sprite = `EagloV17_特效_人偶${bubble}`;
    if (hasSprite(sprite)) out.push(pair(sprite));
  }
  return out;
}

/**
 * `EagloV_GET_颊红差分(Version, CHARA, ARG)` 的条件部分（ARG 缺省 0）。
 * `EagloV_ImgFunc.ERB:1718-1736`。
 */
function cheekRedCondition(ctx: EagloVContext): boolean {
  if (
    hatsujo(ctx) ||
    ctx.palamLv("好意", 6) + ctx.palamLv("欲情", 6) >= 6
  ) {
    return true;
  }
  if (talentOf(ctx, "心情") > 0 || datedNow(ctx)) return true;
  return false;
}

/** `EagloV_特殊效果_49` 的 3rd 眼状态（`EagloV_ImgChara.ERB:761-784`）。 */
function thirdEyeState49(ctx: EagloVContext): string {
  if (ctx.asleep) return "EagloV49_特效_3rd闭目";
  if (
    (ctx.timeStopped && unawareClimaxSum(ctx) > 30) ||
    (tcvarOf(ctx, "烂醉") !== 0 &&
      baseOf(ctx, "酒気") > idiv(maxbaseOf(ctx, "酒気") * 2, 3))
  ) {
    return "EagloV49_特效_3rd啊嘿";
  }
  if (ctx.timeStopped) return "EagloV49_特效_3rd睁目";
  if (exOf(ctx, "TotalEX") > 2) return "EagloV49_特效_3rd啊嘿";
  if (tcvarOf(ctx, "烂醉") !== 0) return "EagloV49_特效_3rd闭目";
  if (baseOf(ctx, "憤怒") >= 900) return "EagloV49_特效_3rd暗眼";
  if (cflagOf(ctx, "心情不快") > 0) return "EagloV49_特效_3rd闭目";
  if (
    (talentOf(ctx, "恋慕") !== 0 || talentOf(ctx, "愛欲") !== 0) &&
    (cflagOf(ctx, "积攒度") > 800 ||
      (cflagOf(ctx, "诶嘿嘿") !== 0 && ctx.palamLv("欲情", 6) >= 6))
  ) {
    // IF ABL:49:親密 + RAND:(ABL:49:親密/2+1) > ABL:49:欲望
    const intimacy = ablOf(ctx, "親密");
    const roll = randInt(ctx, idiv(intimacy, 2) + 1);
    return intimacy + roll > ablOf(ctx, "欲望")
      ? "EagloV49_特效_3rd心目"
      : "EagloV49_特效_3rd暗心目";
  }
  return "EagloV49_特效_3rd睁目";
}

/** `EagloV_特殊效果_49`（`EagloV_ImgChara.ERB:758-804`）。 */
function specialEffects49(ctx: EagloVContext): EffectPair[] {
  const eye = thirdEyeState49(ctx);
  if (randInt(ctx, 4) !== 0 && !ctx.timeStopped) {
    const bubble = bubbleJudgement(ctx);
    const bubbleSprite = `EagloV49_特效_3rd气泡_${bubble}`;
    if (!hasSprite(bubbleSprite)) {
      return [pair(eye)];
    }
    return [pair(bubbleSprite), pair(eye)];
  }
  return [pair(eye)];
}

/** 精渍特效（23 / 62 / 30 共用；`EagloV_ImgChara.ERB:351-356, 1006-1011, 1572-1577`）。 */
function stainEffects(
  ctx: EagloVContext,
  prefix: string,
  parts: readonly number[],
): EffectPair[] {
  const out: EffectPair[] = [];
  for (const part of parts) {
    if (getBit(stainOf(ctx, part), STAIN_BIT_SEMEN) !== 0) {
      out.push(pair(`${prefix}${STAIN_NAME[part] ?? ""}精渍`));
    }
  }
  return out;
}

/**
 * `EagloV_特殊效果_{N}` —— 返回 RESULTS 的成对数组，主槽在前。
 *
 * 上游每个角色把 `LOCALS:(エフェクト数*2) = 主`、`+1` 留空，所以 secondary
 * 恒为 `""`。顺序即上游 `LOCALS` 追加顺序。
 */
export function eaglovSpecialEffects(ctx: EagloVContext): EffectPair[] {
  switch (ctx.charaNum) {
    case 1: {
      // :42-59
      if (ctx.clothing === "胖次" || ctx.clothing === "内衣") {
        if (!isLover(ctx)) return [pair("EagloV1_特效_创可贴")];
      }
      return [];
    }
    case 17:
      return specialEffects17(ctx);
    case 22: {
      // :289-295 常驻前景图层
      return [pair("EagloV22_特效_前发")];
    }
    case 23: {
      // :332-360
      const out: EffectPair[] = [pair("EagloV23_特效_前发")];
      if (bladeDraw23(ctx)) {
        // EagloV_妊肚判定(CHARA) != "" → 孕肚刀
        out.push(
          pair(
            ctx.belly !== ""
              ? "EagloV23_特效_孕肚刀"
              : "EagloV23_特效_通常刀",
          ),
        );
      }
      out.push(
        ...stainEffects(ctx, "EagloV23_特效_", [
          STAIN_KO,
          STAIN_TE,
          STAIN_V,
          STAIN_B,
        ]),
      );
      return out;
    }
    case 26: {
      // :425-447
      const out: EffectPair[] = [];
      if (ctx.isBunny) {
        // 兔女郎不显示 zun帽
      } else if (!ctx.checkNude) {
        out.push(pair("EagloV26_特效_zun帽"));
      }
      if (ctx.clothing === "服" && !isFallen(ctx)) {
        out.push(pair("EagloV26_特效_掩面扇子"));
      } else if (ctx.clothing === "服") {
        out.push(pair("EagloV26_特效_手持扇子"));
      }
      return out;
    }
    case 28: {
      // :543-564
      const out: EffectPair[] = [];
      if (ctx.clothing !== "服") out.push(pair("EagloV28_特效_呆毛"));
      if (
        cflagOf(ctx, "行動") === 5 &&
        cflagOf(ctx, "職種") === JOB_RYOURI
      ) {
        out.push(pair("EagloV28_特效_托盘"));
        out.push(pair("EagloV28_特效_果汁"));
      }
      return out;
    }
    case 30: {
      // :1545-1588
      const out: EffectPair[] = [];
      const working = workingCheck(ctx);
      if (working || isAngry(ctx) || !isFallen(ctx)) {
        if (ctx.clothing === "服") {
          out.push(
            pair(
              ctx.clothesSet === CLOTHES_SET.超棒的Ｔ恤衬衫套
                ? "EagloV30_特效_怪T悔悟"
                : "EagloV30_特效_常服悔悟",
            ),
          );
        } else if (ctx.clothing === "胸罩" || ctx.clothing === "内衣") {
          out.push(pair("EagloV30_特效_内衣悔悟"));
        } else {
          out.push(pair("EagloV30_特效_裸悔悟"));
        }
      }
      out.push(
        ...stainEffects(ctx, "EagloV30_特效_", [STAIN_KO, STAIN_TE, STAIN_B]),
      );
      if (working) {
        out.push(pair("EagloV30_特效_帽子"));
      } else if (
        ctx.clothing === "服" &&
        !(
          ctx.asleep ||
          cflagOf(ctx, "陪睡中") !== 0 ||
          ctx.sleepingTime ||
          cflagOf(ctx, "诶嘿嘿") !== 0
        )
      ) {
        out.push(pair("EagloV30_特效_帽子"));
      }
      return out;
    }
    case 31: {
      // :580-594
      if (ctx.clothing === "服") return [pair("EagloV31_特效_御币")];
      return [];
    }
    case 33: {
      // :660-678
      const out: EffectPair[] = [pair("EagloV33_特效_前发")];
      if (ctx.isBunny) {
        // 兔女郎不显示帽子
      } else if (!ctx.checkNude) {
        out.push(pair("EagloV33_特效_帽子"));
      }
      return out;
    }
    case 49:
      return specialEffects49(ctx);
    case 51: {
      // :847-865：常驻前景图层；`IF 0` 的 EagloV51_特效_杂鱼 是死代码
      return [pair("EagloV51_特效_前发")];
    }
    case 61: {
      // :927-934
      if (
        cflagOf(ctx, "诶嘿嘿") === 0 &&
        !ctx.asleep &&
        cflagOf(ctx, "妊娠経過日数") < 20 &&
        talentOf(ctx, "心情") < 0 &&
        hasSprite("EagloV61_特效_香烟")
      ) {
        return [pair("EagloV61_特效_香烟")];
      }
      return [];
    }
    case 62: {
      // :982-1015
      const out: EffectPair[] = [];
      if (ctx.clothing === "服") {
        if (ctx.clothesSet === CLOTHES_SET.水手服式校服) {
          out.push(pair("EagloV62_特效_蓬莱玉枝全"));
        } else if (cflagOf(ctx, "妊娠経過日数") >= 60) {
          out.push(pair("EagloV62_特效_蓬莱玉枝全"));
        } else if (cflagOf(ctx, "妊娠経過日数") >= 40) {
          out.push(pair("EagloV62_特效_蓬莱玉枝孕肚常服"));
        } else {
          out.push(pair("EagloV62_特效_蓬莱玉枝常服"));
        }
      }
      out.push(
        ...stainEffects(ctx, "EagloV62_特效_", [
          STAIN_KO,
          STAIN_TE,
          STAIN_V,
          STAIN_B,
        ]),
      );
      return out;
    }
    case 72: {
      // :1078-1093
      if (ctx.clothing !== "服") return [pair("EagloV72_特效_呆毛")];
      const special = specialClothing72(ctx);
      if (
        special === "孕装" ||
        special === "裸衬衫" ||
        special === "半透衫"
      ) {
        return [pair("EagloV72_特效_呆毛")];
      }
      return [];
    }
    case 98: {
      // :1131-1181
      const out: EffectPair[] = [];
      if (ctx.clothing === "服") {
        out.push(pair("EagloV98_特效_剑"));
      } else if (ctx.clothing === "裸" || (ctx.clothing as string) === "内裤") {
        // 上游写的是 "内裤"（EagloV_服装初步判定 实际返回 "胖次"），照抄
        out.push(pair("EagloV98_特效_乳头"));
      }
      const special = specialClothing98(ctx);
      if (special === "逆兔女郎") {
        out.push(pair("EagloV98_特效_兔耳"));
      } else if (special === "护士服") {
        out.push(pair("EagloV98_特效_护士帽"));
      } else {
        out.push(pair("EagloV98_特效_头巾"));
      }
      if (ctx.penis === "丁日" && talentOf(ctx, "形状") === 4) {
        out.push(pair("EagloV98_特效_神光棒"));
      }
      return out;
    }
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// ④ EagloV_裸躯特效_{N}
// ---------------------------------------------------------------------------

/**
 * `EagloV_裸躯特效_{N}` —— 返回 sprite 名或 `""`。
 * 只有 23（`EagloV_ImgChara.ERB:362-372`）和 130（`:1337-1344`）定义。
 */
export function eaglovBareTorsoEffect(ctx: EagloVContext): string {
  switch (ctx.charaNum) {
    case 23:
      return ctx.belly === "" ? "EagloV23_特效_通常手" : "";
    case 130:
      // CFLAG:130:1999（数字下标，不在现代 CFLAG_ID 里 → 恒 0，fail-closed）
      return cflagOf(ctx, "1999") === 1 ? "EagloV130_特效_纹身" : "";
    default:
      return "";
  }
}

// ---------------------------------------------------------------------------
// ⑤ EagloV_特殊表情_{N}
// ---------------------------------------------------------------------------

/** `EagloV_战斗判定_98()` —— `EagloV_ImgChara.ERB:1241-1245`：恒 `RETURNF 0`。 */
function battle98(): boolean {
  return false;
}

/**
 * `EagloV_特殊表情_{N}` —— 返回该角色可能追加的表情名（可能为空数组）。
 *
 * 上游 hook 会覆盖 `RESULTS:0 / RESULTS:1`：
 * - 1（`:61-86`）、49（`:695-708`）：条件命中时把主表情换成 得意颜 / zun颜，
 *   返回 hook 写入的非空 RESULTS。
 * - 28（`:488-541`）、30（`:1421-1543`）、98（`:1183-1238`）：调用
 *   `EagloV_表情判定(CHARA,,1)` 拿到基础表情后改写成派生变体
 *   （`+2` / `+怪T` / `+红`）；本函数只返回**被改写出的派生表情名**。
 *
 * `RAND:n` 全部走 `ctx.random()`（确定性）。
 */
export function eaglovSpecialExpressions(ctx: EagloVContext): string[] {
  switch (ctx.charaNum) {
    case 1: {
      // :61-86
      if (
        cflagOf(ctx, "诶嘿嘿") !== 0 ||
        ctx.timeStopped ||
        ctx.asleep ||
        cflagOf(ctx, "ブチギレ") !== 0
      ) {
        return [];
      }
      // 上游此处按需 SPRITECREATE EagloV表情_得意颜_1（67-75）→ 已入 EAGLOV_DERIVED_SPRITES
      if (talentOf(ctx, "心情") > 0 && randInt(ctx, 6) === 0) {
        return ["得意颜", "好心情"];
      }
      if (
        ctx.palamLv("欲情", 8) >= 8 &&
        cflagOf(ctx, "积攒度") < 200 &&
        randInt(ctx, 2) !== 0
      ) {
        return ["得意颜", "好心情"];
      }
      return [];
    }
    case 49: {
      // :695-708
      if (
        cflagOf(ctx, "诶嘿嘿") !== 0 ||
        ctx.timeStopped ||
        ctx.asleep ||
        cflagOf(ctx, "ブチギレ") !== 0
      ) {
        return [];
      }
      if (talentOf(ctx, "心情") > 0 && randInt(ctx, 6) === 0) {
        return ["zun颜"];
      }
      if (
        ctx.palamLv("欲情", 8) >= 8 &&
        cflagOf(ctx, "积攒度") < 200 &&
        randInt(ctx, 2) !== 0
      ) {
        return ["zun颜"];
      }
      return [];
    }
    case 28: {
      // :488-541
      const [p, s] = baseFaceExpressions(ctx);
      const out: string[] = [];
      for (const expr of [p, s]) {
        if (expr === "") continue;
        const parts = eaglovFaceParts(expr);
        const met =
          parts?.mouth === "笑口" &&
          parts?.eye === "笑目" &&
          cflagOf(ctx, "每回合随机数") % 3 === 0;
        if (met) out.push(`${expr}2`);
      }
      return out;
    }
    case 30: {
      // :1421-1543
      if (shingan(ctx)) {
        const [p, s] = baseFaceExpressions(ctx);
        const out: string[] = [];
        for (const expr of [p, s]) {
          if (expr === "") continue;
          const parts = eaglovFaceParts(expr);
          if (parts?.eye === "单目") out.push(`${expr}2`);
        }
        return out;
      }
      if (ctx.clothesSet === CLOTHES_SET.超棒的Ｔ恤衬衫套) {
        const [p, s] = baseFaceExpressions(ctx);
        const out: string[] = [];
        for (const expr of [p, s]) {
          if (expr === "") continue;
          const parts = eaglovFaceParts(expr);
          if (parts?.eye === "常目" || parts?.eye === "笑目") {
            out.push(`${expr}怪T`);
          }
        }
        return out;
      }
      return [];
    }
    case 98: {
      // :1183-1238
      if (!battle98()) return [];
      const [p, s] = baseFaceExpressions(ctx);
      return [p, s].filter((name) => name !== "").map((name) => `${name}红`);
    }
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// 派生 sprite（运行时 SPRITECREATE 的动态合成）
// ---------------------------------------------------------------------------

/** 上游在运行时用 SPRITECREATE 动态合成的 sprite（烘焙器必须预烘焙）。 */
export interface EagloVDerivedSprite {
  name: string;
  layers: string[];
}

function buildDerivedSprites(): Record<number, EagloVDerivedSprite[]> {
  const derived: Record<number, EagloVDerivedSprite[]> = {};

  // 1 号：EagloV表情_得意颜_1（EagloV_ImgChara.ERB:67-75，画布 500×500）
  derived[1] = [
    {
      name: "EagloV表情_得意颜_1",
      layers: [
        "EagloV1_眉_挑眉",
        "EagloV1_目_半目",
        "EagloV1_鼻_鼻",
        "EagloV1_口_大笑",
      ].filter(hasSprite),
    },
  ];

  // 17 号：EagloV17_服躯_黑纱睡衣（EagloV_ImgChara.ERB:170-176，画布 500×500）
  derived[17] = [
    {
      name: "EagloV17_服躯_黑纱睡衣",
      layers: ["EagloV17_胖次", "EagloV17_胸罩_黑纱睡衣"].filter(hasSprite),
    },
  ];

  // 28 号：笑口 + 笑目 的 `+2` 变体（EagloV_ImgChara.ERB:513-537，画布 500×500）
  const d28: EagloVDerivedSprite[] = [];
  for (const expr of EAGLOV_EXPRESSIONS) {
    const parts = eaglovFaceParts(expr);
    if (!parts || parts.mouth !== "笑口" || parts.eye !== "笑目") continue;
    const layers = [
      `EagloV28_眉_${parts.brow}`,
      "EagloV28_目_笑目",
      "EagloV28_口_大笑口",
      `EagloV28_鼻_${parts.nose}`,
    ].filter(hasSprite);
    d28.push({ name: `EagloV表情_${expr}2_28`, layers });
  }
  derived[28] = d28;

  // 30 号：心眼 `+2` 与 怪T 变体（EagloV_ImgChara.ERB:1448-1537，画布 576×576）
  const d30: EagloVDerivedSprite[] = [];
  for (const expr of EAGLOV_EXPRESSIONS) {
    const parts = eaglovFaceParts(expr);
    if (!parts) continue;
    if (parts.eye === "单目") {
      const layers = [
        `EagloV30_眉_${parts.brow}`,
        "EagloV30_目_单目爱心",
        `EagloV30_口_${parts.mouth}`,
        `EagloV30_鼻_${parts.nose}`,
      ].filter(hasSprite);
      d30.push({ name: `EagloV表情_${expr}2_30`, layers });
    }
    if (parts.eye === "常目" || parts.eye === "笑目") {
      const layers = [
        `EagloV30_眉_${parts.brow}`,
        parts.eye === "常目" ? "EagloV30_目_暗目" : "EagloV30_目_闭目",
        `EagloV30_口_${parts.mouth}`,
        `EagloV30_鼻_${parts.nose}`,
      ].filter(hasSprite);
      d30.push({ name: `EagloV表情_${expr}怪T_30`, layers });
    }
  }
  derived[30] = d30;

  // 49 号：EagloV49_服躯_有pan半脱（EagloV_ImgChara.ERB:744-750，画布 300×300）
  derived[49] = [
    {
      name: "EagloV49_服躯_有pan半脱",
      layers: ["EagloV49_胖次", "EagloV49_服躯_半脱"].filter(hasSprite),
    },
  ];

  // 98 号：`+红` 变体（EagloV_ImgChara.ERB:1201-1233，画布 500×500）。
  // ⚠️ 上游 EagloV_战斗判定_98 恒 0，当前不可达；按「动态 SPRITECREATE 必须登记」保留。
  const d98: EagloVDerivedSprite[] = [];
  for (const expr of EAGLOV_EXPRESSIONS) {
    const parts = eaglovFaceParts(expr);
    if (!parts) continue;
    const eyeRed = `EagloV98_目_${parts.eye}红`;
    const eyePlain = `EagloV98_目_${parts.eye}`;
    const layers = [
      `EagloV98_眉_${parts.brow}`,
      hasSprite(eyeRed) ? eyeRed : eyePlain,
      `EagloV98_口_${parts.mouth}`,
      `EagloV98_鼻_${parts.nose}`,
    ].filter(hasSprite);
    d98.push({ name: `EagloV表情_${expr}红_98`, layers });
  }
  derived[98] = d98;

  return derived;
}

/** 上游在运行时用 SPRITECREATE 动态合成的 sprite（烘焙器必须预烘焙）。 */
export const EAGLOV_DERIVED_SPRITES: Readonly<
  Record<number, readonly EagloVDerivedSprite[]>
> = buildDerivedSprites();

// ---------------------------------------------------------------------------
// 烘焙器枚举用静态表
// ---------------------------------------------------------------------------

const BUBBLE_NON_EMPTY = BUBBLE_NAMES.slice(1);

const EFFECTS_49: readonly string[] = [
  "EagloV49_特效_3rd闭目",
  "EagloV49_特效_3rd啊嘿",
  "EagloV49_特效_3rd睁目",
  "EagloV49_特效_3rd暗眼",
  "EagloV49_特效_3rd心目",
  "EagloV49_特效_3rd暗心目",
  ...BUBBLE_NON_EMPTY.map((name) => `EagloV49_特效_3rd气泡_${name}`).filter(
    hasSprite,
  ),
];

const EFFECTS_17: readonly string[] = [
  "EagloV17_特效_人偶人偶师",
  "EagloV17_特效_人偶女仆装",
  "EagloV17_特效_人偶颊红",
  "EagloV17_特效_人偶常目",
  "EagloV17_特效_人偶白目",
  "EagloV17_特效_人偶暗目",
  "EagloV17_特效_人偶闭目",
  ...BUBBLE_NON_EMPTY.map((name) => `EagloV17_特效_人偶${name}`).filter(
    hasSprite,
  ),
];

const DERIVED_EXPRESSIONS_28: readonly string[] = EAGLOV_EXPRESSIONS.filter(
  (expr) => {
    const parts = eaglovFaceParts(expr);
    return parts?.mouth === "笑口" && parts?.eye === "笑目";
  },
).map((expr) => `${expr}2`);

const DERIVED_EXPRESSIONS_30: readonly string[] = EAGLOV_EXPRESSIONS.flatMap(
  (expr) => {
    const parts = eaglovFaceParts(expr);
    if (!parts) return [];
    if (parts.eye === "单目") return [`${expr}2`];
    if (parts.eye === "常目" || parts.eye === "笑目") return [`${expr}怪T`];
    return [];
  },
);

const DERIVED_EXPRESSIONS_98: readonly string[] = EAGLOV_EXPRESSIONS.map(
  (expr) => `${expr}红`,
);

/**
 * 烘焙器枚举用：每个分派角色**可能产出**的全部名字（静态表，与运行时判定无关）。
 * 空串（无特服 / 无效果）不在表里。资源不存在的名字（如
 * `EagloV17_特效_人偶黑纱睡衣`、`EagloV51_特效_杂鱼`）不入表。
 */
export const EAGLOV_CHARACTER_NAMES: Readonly<
  Record<
    number,
    {
      clothes: readonly string[];
      underwear: readonly string[];
      effects: readonly string[];
      bareTorsoEffects: readonly string[];
      expressions: readonly string[];
    }
  >
> = {
  1: {
    clothes: ["白无垢", "兔女郎"],
    underwear: ["兔女郎", "灯笼裤"],
    effects: ["EagloV1_特效_创可贴"],
    bareTorsoEffects: [],
    expressions: ["得意颜", "好心情"],
  },
  11: {
    clothes: ["水手服"],
    underwear: ["創口貼", "兔女郎"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
  17: {
    clothes: ["黑纱睡衣", "女仆装", "人偶师"],
    underwear: ["黑纱睡衣", "兔女郎"],
    effects: EFFECTS_17,
    bareTorsoEffects: [],
    expressions: [],
  },
  22: {
    clothes: [],
    underwear: ["兔女郎", "Y字泳衣"],
    effects: ["EagloV22_特效_前发"],
    bareTorsoEffects: [],
    expressions: [],
  },
  23: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [
      "EagloV23_特效_前发",
      "EagloV23_特效_孕肚刀",
      "EagloV23_特效_通常刀",
      "EagloV23_特效_口精渍",
      "EagloV23_特效_手精渍",
      "EagloV23_特效_Ｖ精渍",
      "EagloV23_特效_Ｂ精渍",
    ],
    bareTorsoEffects: ["EagloV23_特效_通常手"],
    expressions: [],
  },
  25: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
  26: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [
      "EagloV26_特效_zun帽",
      "EagloV26_特效_掩面扇子",
      "EagloV26_特效_手持扇子",
    ],
    bareTorsoEffects: [],
    expressions: [],
  },
  28: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [
      "EagloV28_特效_呆毛",
      "EagloV28_特效_托盘",
      "EagloV28_特效_果汁",
    ],
    bareTorsoEffects: [],
    expressions: DERIVED_EXPRESSIONS_28,
  },
  30: {
    clothes: ["怪T"],
    underwear: [],
    effects: [
      "EagloV30_特效_怪T悔悟",
      "EagloV30_特效_常服悔悟",
      "EagloV30_特效_内衣悔悟",
      "EagloV30_特效_裸悔悟",
      "EagloV30_特效_口精渍",
      "EagloV30_特效_手精渍",
      "EagloV30_特效_Ｂ精渍",
      "EagloV30_特效_帽子",
    ],
    bareTorsoEffects: [],
    expressions: DERIVED_EXPRESSIONS_30,
  },
  31: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: ["EagloV31_特效_御币"],
    bareTorsoEffects: [],
    expressions: [],
  },
  32: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
  33: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: ["EagloV33_特效_前发", "EagloV33_特效_帽子"],
    bareTorsoEffects: [],
    expressions: [],
  },
  49: {
    clothes: ["有pan半脱", "半脱"],
    underwear: ["創口貼", "运动"],
    effects: EFFECTS_49,
    bareTorsoEffects: [],
    expressions: ["zun颜"],
  },
  51: {
    clothes: ["工装"],
    underwear: ["兔女郎", "死库水"],
    effects: ["EagloV51_特效_前发"],
    bareTorsoEffects: [],
    expressions: [],
  },
  55: {
    clothes: ["薄纱睡衣", "兔女郎"],
    underwear: ["兔女郎", "弹弓"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
  61: {
    clothes: [],
    underwear: [],
    effects: ["EagloV61_特效_香烟"],
    bareTorsoEffects: [],
    expressions: [],
  },
  62: {
    clothes: ["水手服", "孕装1", "孕装2"],
    underwear: ["兔女郎"],
    effects: [
      "EagloV62_特效_蓬莱玉枝全",
      "EagloV62_特效_蓬莱玉枝孕肚常服",
      "EagloV62_特效_蓬莱玉枝常服",
      "EagloV62_特效_口精渍",
      "EagloV62_特效_手精渍",
      "EagloV62_特效_Ｖ精渍",
      "EagloV62_特效_Ｂ精渍",
    ],
    bareTorsoEffects: [],
    expressions: [],
  },
  72: {
    clothes: ["兔女郎", "裸衬衫", "半透衫", "孕装"],
    underwear: ["兔女郎"],
    effects: ["EagloV72_特效_呆毛"],
    bareTorsoEffects: [],
    expressions: [],
  },
  98: {
    clothes: ["逆兔女郎", "护士服"],
    underwear: ["逆兔女郎"],
    effects: [
      "EagloV98_特效_剑",
      "EagloV98_特效_乳头",
      "EagloV98_特效_兔耳",
      "EagloV98_特效_护士帽",
      "EagloV98_特效_头巾",
      "EagloV98_特效_神光棒",
    ],
    bareTorsoEffects: [],
    expressions: DERIVED_EXPRESSIONS_98,
  },
  99: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
  124: {
    clothes: ["休闲服", "毛衣"],
    underwear: ["兔女郎"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
  130: {
    clothes: ["情趣内衣", "旗袍红", "旗袍黑"],
    underwear: ["情趣内衣", "兔女郎"],
    effects: [],
    bareTorsoEffects: ["EagloV130_特效_纹身"],
    expressions: [],
  },
  139: {
    clothes: [],
    underwear: ["兔女郎"],
    effects: [],
    bareTorsoEffects: [],
    expressions: [],
  },
};

// 防止遗漏登记：分派角色集合必须与静态表一致。
for (const chara of DISPATCH_CHARACTERS) {
  if (!(chara in EAGLOV_CHARACTER_NAMES)) {
    throw new Error(`EAGLOV_CHARACTER_NAMES 漏了分派角色 ${chara}`);
  }
}
