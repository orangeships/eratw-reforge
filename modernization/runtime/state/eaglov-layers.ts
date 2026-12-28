/**
 * EagloV 立绘**图层选择核心** —— 上游 `EagloV_ImgFunc.ERB` 的确定性移植。
 *
 * 这个模块只回答一个问题：给定「体型/服装/表情」这一组状态，**应该按什么顺序
 * 叠哪些 sprite**。它不碰 `GameState`、不读文件、不做任何 IO —— 运行时与
 * 构建期烘焙器共用同一份逻辑（烘焙器靠它枚举所有可达组合）。
 *
 * 命名与上游一一对应：
 * - sprite 前缀 = `EagloV{CHARA}`（上游 `Version` 恒为 `""`：`@EagloV_Version{N}`
 *   在整个工程里不存在，`TRYCCALLFORM` 永远落空，所以没有 `EagloV2` 前缀）。
 * - 体图索引 `EagloV体图_{妊肚}_{乳量}_{丁日}_{服装}{特服}_{CHARA}`
 * - 表情索引 `EagloV表情_{表情}_{CHARA}`
 *
 * ## 与上游的两处刻意偏差（都在注释里写明理由）
 *
 * 1. **RAND 分支取第一支。** `睡眠` / `睡眠察觉` / `睡眠察觉1` 的口型是
 *    `IF RAND:2` 二选一，而两种结果共用同一个表情索引名 —— 上游靠
 *    `SPRITECREATE` 的「先到先得」缓存，实际显示哪张取决于第一次合成时的随机数。
 *    现代 runtime 要求可复现，所以固定取第一支（`闭口`）。
 * 2. **缺失 sprite 一律跳过。** 上游 `EagloV_GET_裸躯差分` 无条件 `RETURN 1`
 *    并把可能不存在的名字交给 `画像合成`；这里改成「不存在就不画」，方向与
 *    fail-closed 一致（少画一层，而不是画错一层）。
 */

export type EagloVClothing = "裸" | "胖次" | "胸罩" | "内衣" | "服";
export type EagloVBust = "绝壁" | "贫乳" | "普乳" | "巨乳" | "爆乳";
export type EagloVBelly = "" | "妊肚" | "膨腹";

/** `EagloV_乳量判定` 的取值表（下标 = `TALENT:胸围 + 2`）。 */
export const EAGLOV_BUSTS: readonly EagloVBust[] = ["绝壁", "贫乳", "普乳", "巨乳", "爆乳"];

/** `EagloV_服装初步判定` 的取值表。 */
export const EAGLOV_CLOTHINGS: readonly EagloVClothing[] = ["裸", "胖次", "胸罩", "内衣", "服"];

/** `EagloV_妊肚判定` 的取值表。 */
export const EAGLOV_BELLIES: readonly EagloVBelly[] = ["", "妊肚", "膨腹"];

export interface EagloVBodyInput {
  charaNum: number;
  clothing: EagloVClothing;
  /** `EagloV_妊肚判定` 的结果。 */
  belly: EagloVBelly;
  /** `EagloV_乳量判定` 的结果。 */
  bust: EagloVBust;
  /** `EagloV_丁日判定` 的结果（`""` = 不画）。 */
  penis: "" | "丁日";
  /** `EagloV_特殊服装_{N}` / `EagloV_特殊内衣_{N}` 的 `RESULTS`（`""` = 无）。 */
  special: string;
  /** `RETURN`：0 无 / 1 胸罩胖次 / 2 连体内衣。 */
  specialKind: 0 | 1 | 2;
  /** `EagloV_裸躯特效_{N}` 的 `RESULTS`（`""` = 无）。 */
  bareTorsoEffect: string;
  /** 走 `EagloV2_*` 分支（只有 72 八意永琳）。 */
  v2: boolean;
  /** sprite 是否存在 —— 上游 `RM_RESOURCECHECK`。 */
  has: (name: string) => boolean;
}

export interface EagloVFaceInput {
  charaNum: number;
  expression: string;
  has: (name: string) => boolean;
}

/** `EagloV_GET_表情差分` 的四元组。 */
export interface EagloVFaceParts {
  brow: string;
  eye: string;
  mouth: string;
  nose: string;
}

const spritePrefix = (charaNum: number): string => `EagloV${charaNum}`;

/**
 * 体图索引名（上游 `EagloV_体图索引`）。
 *
 * 上游的索引名**不包含** `裸躯特效`，所以 `EagloV_裸躯特效_{N}` 随状态变化时
 * 会撞上同一个缓存名（先合成的那张赢）。现代把特效名以 `~` 追加在末尾，
 * 让「同一状态 → 同一张图」保持确定；可见结果不变，只是修掉了缓存碰撞。
 *
 * 同理，特殊内衣的 `kind`（1 = 胸罩+胖次 / 2 = 连体内衣）会换一整套 sprite，
 * 但上游索引名里也只有特服名 —— 两种 kind 会撞同一个缓存名。现代追加 `~k1` /
 * `~k2`，离线烘焙才能两张都烤出来，运行时也才能各自命中。
 */
export function eaglovBodyIndex(input: {
  charaNum: number;
  belly: EagloVBelly;
  bust: EagloVBust;
  penis: string;
  clothing: EagloVClothing;
  special: string;
  specialKind?: 0 | 1 | 2;
  bareTorsoEffect?: string;
}): string {
  const kind = input.specialKind ?? 0;
  const suffix = [
    kind === 0 ? "" : `~k${kind}`,
    input.bareTorsoEffect ? `~${input.bareTorsoEffect}` : "",
  ].join("");
  return `EagloV体图_${input.belly}_${input.bust}_${input.penis}_${input.clothing}${input.special}_${input.charaNum}${suffix}`;
}

/** 表情索引名（上游 `EagloV_表情索引`）。 */
export function eaglovFaceIndex(input: { charaNum: number; expression: string }): string {
  return `EagloV表情_${input.expression}_${input.charaNum}`;
}

/** 全图索引名（上游 `EagloV_全图索引`）。 */
export function eaglovFullIndex(input: {
  charaNum: number;
  belly: EagloVBelly;
  bust: EagloVBust;
  penis: string;
  clothing: EagloVClothing;
  special: string;
  expression: string;
}): string {
  return `EagloV_${input.belly}_${input.bust}_${input.penis}_${input.clothing}${input.special}_${input.expression}_${input.charaNum}`;
}

/** 表情名含「覆盖」时，全图只画表情层（上游 `STRCOUNT(表情,"覆盖")`）。 */
export function eaglovExpressionOverridesBody(expression: string): boolean {
  return expression.includes("覆盖");
}

// ---------------------------------------------------------------------------
// 底层裸体差分
// ---------------------------------------------------------------------------

/** `EagloV_GET_裸躯差分`：裸躯_躯干 <- 裸躯_膨腹_躯干。 */
function bareTorso(prefix: string, belly: EagloVBelly, has: (n: string) => boolean): string | null {
  if (belly !== "" && has(`${prefix}_裸躯_膨腹_躯干`)) return `${prefix}_裸躯_膨腹_躯干`;
  return has(`${prefix}_裸躯_躯干`) ? `${prefix}_裸躯_躯干` : null;
}

/** `EagloV_GET_裸胸差分`：无 <- 裸胸 <- 裸胸{_乳量}。 */
function bareChest(prefix: string, bust: EagloVBust, has: (n: string) => boolean): string | null {
  if (has(`${prefix}_裸胸_${bust}`)) return `${prefix}_裸胸_${bust}`;
  if (has(`${prefix}_裸胸`)) return `${prefix}_裸胸`;
  return null;
}

/** `EagloV_GET_裸腹差分`：无 <- 裸腹_妊肚 <- 裸腹{_乳量}_妊肚。 */
function bareBelly(
  prefix: string,
  belly: EagloVBelly,
  bust: EagloVBust,
  has: (n: string) => boolean,
): string | null {
  if (belly === "") return null;
  if (has(`${prefix}_裸腹_${bust}_${belly}`)) return `${prefix}_裸腹_${bust}_${belly}`;
  if (has(`${prefix}_裸腹_${bust}_妊肚`)) return `${prefix}_裸腹_${bust}_妊肚`;
  if (has(`${prefix}_裸腹_${belly}`)) return `${prefix}_裸腹_${belly}`;
  if (has(`${prefix}_裸腹_妊肚`)) return `${prefix}_裸腹_妊肚`;
  return null;
}

/**
 * `EagloV_GET_丁日差分`：无 <- 丁日_丁日 <- 丁日_膨腹_丁日。
 *
 * ⚠️ 上游这里读的是**实时** `EagloV_妊肚判定(CHARA)`，不是被特殊内衣/服装
 * 清空过的 `妊肚` 参数 —— 所以调用方必须把实时值传进来（`liveBelly`）。
 */
function penisLayer(
  prefix: string,
  penis: string,
  liveBelly: EagloVBelly,
  has: (n: string) => boolean,
): string | null {
  if (penis === "") return null;
  if (liveBelly !== "" && has(`${prefix}_丁日_膨腹_丁日`)) return `${prefix}_丁日_膨腹_丁日`;
  if (has(`${prefix}_丁日_丁日`)) return `${prefix}_丁日_丁日`;
  return null;
}

// ---------------------------------------------------------------------------
// 内衣差分
// ---------------------------------------------------------------------------

interface UnderwearResult {
  /** RESULTS:0 —— 胖次 / 连体内衣。 */
  pants: string;
  /** RESULTS:1 —— 胸罩。 */
  bra: string;
  /** 被特殊内衣清空后的妊肚（上游 `REF` 回写）。 */
  belly: EagloVBelly;
}

/** `EagloV_GET_妊娠特殊内衣差分`（只在 `妊肚 == "妊肚"` 时走）。 */
function pregnancySpecialUnderwear(
  prefix: string,
  bust: EagloVBust,
  special: string,
  kind: 0 | 1 | 2,
  has: (n: string) => boolean,
): UnderwearResult | null {
  if (kind === 2) {
    const withBust = `${prefix}_连体内衣_${special}_膨腹_${bust}`;
    if (has(withBust)) return { pants: withBust, bra: "", belly: "妊肚" };
    const plain = `${prefix}_连体内衣_${special}_膨腹`;
    if (has(plain)) return { pants: plain, bra: "", belly: "妊肚" };
    return null;
  }
  if (kind === 1) {
    const braBust = `${prefix}_胸罩_${special}_膨腹_${bust}`;
    const pantsBust = `${prefix}_胖次_${special}_膨腹_${bust}`;
    if (has(braBust) && has(pantsBust)) return { pants: pantsBust, bra: braBust, belly: "妊肚" };
    const bra = `${prefix}_胸罩_${special}_膨腹`;
    const pants = `${prefix}_胖次_${special}_膨腹`;
    if (has(bra) && has(pants)) return { pants, bra, belly: "妊肚" };
  }
  return null;
}

/** `EagloV_GET_特殊内衣差分`（非妊娠 / 膨腹）。会清空 `妊肚`。 */
function specialUnderwear(
  prefix: string,
  belly: EagloVBelly,
  bust: EagloVBust,
  special: string,
  kind: 0 | 1 | 2,
  has: (n: string) => boolean,
): UnderwearResult | null {
  if (kind === 2) {
    if (belly !== "") {
      const swollen = `${prefix}_连体内衣_${special}_膨腹_${bust}`;
      if (has(swollen)) return { pants: swollen, bra: "", belly };
    }
    const withBust = `${prefix}_连体内衣_${special}_${bust}`;
    if (has(withBust)) return { pants: withBust, bra: "", belly: "" };
    if (belly !== "") {
      const swollen = `${prefix}_连体内衣_${special}_膨腹`;
      if (has(swollen)) return { pants: swollen, bra: "", belly };
    }
    const plain = `${prefix}_连体内衣_${special}`;
    if (has(plain)) return { pants: plain, bra: "", belly: "" };
    return null;
  }
  if (kind === 1) {
    if (belly !== "") {
      const braBust = `${prefix}_胸罩_${special}_膨腹_${bust}`;
      const pantsBust = `${prefix}_胖次_${special}_膨腹_${bust}`;
      if (has(braBust) && has(pantsBust)) return { pants: pantsBust, bra: braBust, belly };
    }
    const braBust = `${prefix}_胸罩_${special}_${bust}`;
    const pantsBust = `${prefix}_胖次_${special}_${bust}`;
    if (has(braBust) && has(pantsBust)) return { pants: pantsBust, bra: braBust, belly: "" };
    if (belly !== "") {
      const bra = `${prefix}_胸罩_${special}_膨腹`;
      const pants = `${prefix}_胖次_${special}_膨腹`;
      if (has(bra) && has(pants)) return { pants, bra, belly };
    }
    const bra = `${prefix}_胸罩_${special}`;
    const pants = `${prefix}_胖次_${special}`;
    if (has(bra) && has(pants)) return { pants, bra, belly: "" };
  }
  return null;
}

/**
 * `EagloV_GET_普通内衣差分`。
 *
 * ⚠️ 逐字照抄上游的控制流：中间两个分支**没有 `RETURN`**，会继续往下走并被
 * 后面的赋值覆盖（例如「只有胸罩没有胖次」时后面仍可能被 `连体内衣_膨腹`
 * 顶掉）。这不是笔误 —— 改掉它会换一批与上游不同的图。
 */
function normalUnderwear(
  prefix: string,
  belly: EagloVBelly,
  bust: EagloVBust,
  has: (n: string) => boolean,
): UnderwearResult {
  let pants = "";
  let bra = "";
  if (belly !== "") {
    const one = `${prefix}_连体内衣_膨腹_${bust}`;
    if (has(one)) return { pants: one, bra: "", belly };
    const braBust = `${prefix}_胸罩_膨腹_${bust}`;
    const pantsBust = `${prefix}_胖次_膨腹_${bust}`;
    if (has(braBust) && has(pantsBust)) return { pants: pantsBust, bra: braBust, belly };
  }
  const oneBust = `${prefix}_连体内衣_${bust}`;
  if (has(oneBust)) return { pants: oneBust, bra: "", belly };
  const braBust = `${prefix}_胸罩_${bust}`;
  if (has(braBust)) {
    bra = braBust;
    const pantsBust = `${prefix}_胖次_${bust}`;
    if (has(pantsBust)) return { pants: pantsBust, bra, belly };
    const pantsPlain = `${prefix}_胖次`;
    if (has(pantsPlain)) return { pants: pantsPlain, bra, belly };
  } else if (has(`${prefix}_胸罩`) && has(`${prefix}_胖次_${bust}`)) {
    pants = `${prefix}_胖次_${bust}`;
    bra = `${prefix}_胸罩`;
  }
  if (belly !== "") {
    const one = `${prefix}_连体内衣_膨腹`;
    if (has(one)) return { pants: one, bra: "", belly };
    const braSwollen = `${prefix}_胸罩_膨腹`;
    const pantsSwollen = `${prefix}_胖次_膨腹`;
    if (has(braSwollen) && has(pantsSwollen)) return { pants: pantsSwollen, bra: braSwollen, belly };
  }
  const one = `${prefix}_连体内衣`;
  if (has(one)) return { pants: one, bra: "", belly };
  if (has(`${prefix}_胸罩`) && has(`${prefix}_胖次`)) {
    return { pants: `${prefix}_胖次`, bra: `${prefix}_胸罩`, belly };
  }
  return { pants, bra, belly };
}

/** `EagloV_GET_下着差分`。 */
function underwear(input: EagloVBodyInput, prefix: string): UnderwearResult {
  const { belly, bust, clothing, special, specialKind, has } = input;
  let result: UnderwearResult | null = null;
  if (special !== "" && belly === "妊肚") {
    result = pregnancySpecialUnderwear(prefix, bust, special, specialKind, has);
  } else if (special !== "") {
    result = specialUnderwear(prefix, belly, bust, special, specialKind, has);
  }
  if (!result) result = normalUnderwear(prefix, belly, bust, has);
  // 上游：`IF 服装 == "胸罩" → RESULTS:0 = ""` / `ELSEIF 服装 == "胖次" → RESULTS:1 = ""`
  let { pants, bra } = result;
  if (clothing === "胸罩") pants = "";
  else if (clothing === "胖次") bra = "";
  return { pants, bra, belly: result.belly };
}

// ---------------------------------------------------------------------------
// 服差分
// ---------------------------------------------------------------------------

interface ClothesResult {
  torso: string;
  chest: string;
  belly: string;
  /** 被特服清空后的妊肚（上游 `REF` 回写）。 */
  pregnancy: EagloVBelly;
}

/** `EagloV_GET_妊娠特服差分`（只在 `妊肚 == "妊肚"` 时走）。 */
function pregnancySpecialClothes(
  prefix: string,
  bust: EagloVBust,
  special: string,
  has: (n: string) => boolean,
): ClothesResult | null {
  let found = false;
  let belly = "";
  const bellyBust = `${prefix}_服腹_${special}_${bust}_妊肚`;
  const bellyPlain = `${prefix}_服腹_${special}_妊肚`;
  if (has(bellyBust)) {
    belly = bellyBust;
    found = true;
  } else if (has(bellyPlain)) {
    belly = bellyPlain;
    found = true;
  }
  let torso = "";
  const torsoPreg = `${prefix}_服躯_${special}_妊肚`;
  if (has(torsoPreg)) {
    torso = torsoPreg;
    found = true;
  } else if (has(`${prefix}_服躯_${special}`)) {
    torso = `${prefix}_服躯_${special}`;
  } else {
    return null;
  }
  if (!found) return null;
  let chest = "";
  const chestSwollen = `${prefix}_服胸_${special}_膨腹_${bust}`;
  const chestBust = `${prefix}_服胸_${special}_${bust}`;
  if (has(chestSwollen)) chest = chestSwollen;
  else if (has(chestBust)) chest = chestBust;
  return { torso, chest, belly, pregnancy: "妊肚" };
}

/** `EagloV_GET_特服差分`（非妊娠 / 膨腹）。 */
function specialClothes(
  prefix: string,
  belly: EagloVBelly,
  bust: EagloVBust,
  special: string,
  has: (n: string) => boolean,
): ClothesResult | null {
  let pregnancy: EagloVBelly = belly;
  let torso: string;
  const torsoSwollen = `${prefix}_服躯_${special}_膨腹`;
  const torsoPreg = `${prefix}_服躯_${special}_妊肚`;
  if (belly === "膨腹" && has(torsoSwollen)) {
    torso = torsoSwollen;
  } else if (belly !== "" && has(torsoPreg)) {
    torso = torsoPreg;
  } else if (has(`${prefix}_服躯_${special}`)) {
    torso = `${prefix}_服躯_${special}`;
    pregnancy = "";
  } else {
    return null;
  }

  let chest = "";
  const chestSwollen = `${prefix}_服胸_${special}_膨腹_${bust}`;
  const chestBust = `${prefix}_服胸_${special}_${bust}`;
  if (belly !== "" && has(chestSwollen)) chest = chestSwollen;
  else if (has(chestBust)) chest = chestBust;

  let abdomen = "";
  const bellySwollenBust = `${prefix}_服腹_${special}_${bust}_膨腹`;
  const bellySwollen = `${prefix}_服腹_${special}_膨腹`;
  const bellyPregBust = `${prefix}_服腹_${special}_${bust}_妊肚`;
  const bellyPreg = `${prefix}_服腹_${special}_妊肚`;
  if (belly === "膨腹" && has(bellySwollenBust)) {
    abdomen = bellySwollenBust;
    pregnancy = belly;
  } else if (belly === "膨腹" && has(bellySwollen)) {
    abdomen = bellySwollen;
    pregnancy = belly;
  } else if (belly !== "" && has(bellyPregBust)) {
    abdomen = bellyPregBust;
    pregnancy = belly;
  } else if (belly !== "" && has(bellyPreg)) {
    abdomen = bellyPreg;
    pregnancy = belly;
  }
  return { torso, chest, belly: abdomen, pregnancy };
}

/** `EagloV_GET_常服差分`。 */
function normalClothes(
  prefix: string,
  belly: EagloVBelly,
  bust: EagloVBust,
  has: (n: string) => boolean,
): ClothesResult | null {
  let torso: string;
  const torsoSwollen = `${prefix}_服躯_常服_膨腹`;
  const torsoPreg = `${prefix}_服躯_常服_妊肚`;
  if (belly === "膨腹" && has(torsoSwollen)) torso = torsoSwollen;
  else if (belly !== "" && has(torsoPreg)) torso = torsoPreg;
  else if (has(`${prefix}_服躯_常服`)) torso = `${prefix}_服躯_常服`;
  else return null;

  let chest = "";
  const chestSwollen = `${prefix}_服胸_常服_膨腹_${bust}`;
  const chestBust = `${prefix}_服胸_常服_${bust}`;
  if (belly !== "" && has(chestSwollen)) chest = chestSwollen;
  else if (has(chestBust)) chest = chestBust;

  let abdomen = "";
  const bellySwollenBust = `${prefix}_服腹_常服_${bust}_膨腹`;
  const bellySwollen = `${prefix}_服腹_常服_膨腹`;
  const bellyPregBust = `${prefix}_服腹_常服_${bust}_妊肚`;
  const bellyPreg = `${prefix}_服腹_常服_妊肚`;
  if (belly === "膨腹" && has(bellySwollenBust)) abdomen = bellySwollenBust;
  else if (belly === "膨腹" && has(bellySwollen)) abdomen = bellySwollen;
  else if (belly !== "" && has(bellyPregBust)) abdomen = bellyPregBust;
  else if (belly !== "" && has(bellyPreg)) abdomen = bellyPreg;

  return { torso, chest, belly: abdomen, pregnancy: belly };
}

/** `EagloV_GET_服差分`。 */
function clothes(input: EagloVBodyInput, prefix: string): ClothesResult {
  const { belly, bust, special, has } = input;
  let result: ClothesResult | null = null;
  if (special !== "" && belly === "妊肚") {
    result = pregnancySpecialClothes(prefix, bust, special, has);
  } else if (special !== "") {
    result = specialClothes(prefix, belly, bust, special, has);
  }
  if (!result) result = normalClothes(prefix, belly, bust, has);
  return result ?? { torso: "", chest: "", belly: "", pregnancy: belly };
}

// ---------------------------------------------------------------------------
// 体图合成
// ---------------------------------------------------------------------------

/**
 * 体图（body group）的 sprite 序列，顺序即绘制顺序。
 *
 * 三条分支与上游 `EagloV_BUILD_裸体差分` / `BUILD_下着体差分` /
 * `BUILD_服体差分` / `EagloV2_BUILD_下着体差分` 逐条对应。
 */
export function eaglovBodySprites(input: EagloVBodyInput): string[] {
  const prefix = spritePrefix(input.charaNum);
  const { clothing, bust, penis, bareTorsoEffect, has } = input;
  const liveBelly = input.belly;
  const layers: string[] = [];
  const push = (name: string | null): void => {
    if (name) layers.push(name);
  };

  if (clothing === "裸") {
    push(bareTorso(prefix, liveBelly, has));
    push(bareChest(prefix, bust, has));
    push(bareBelly(prefix, liveBelly, bust, has));
    push(penisLayer(prefix, penis, liveBelly, has));
    push(bareTorsoEffect || null);
    return layers;
  }

  if (clothing === "服") {
    // 服差分先算：特服可能把 `妊肚` 清空，后面的裸躯要用清空后的值。
    const worn = clothes(input, prefix);
    push(bareTorso(prefix, worn.pregnancy, has));
    push(bareTorsoEffect || null);
    push(worn.torso || null);
    push(worn.chest || null);
    push(worn.belly || null);
    return layers;
  }

  // 内衣 / 胸罩 / 胖次
  const under = underwear(input, prefix);
  if (input.v2) {
    // EagloV2：裸躯 → 裸腹 → 胖次 → (胸罩 | 裸胸) → 丁日 → 裸躯特效
    push(bareTorso(prefix, under.belly, has));
    push(bareBelly(prefix, under.belly, bust, has));
    push(under.pants || null);
    if (under.bra) {
      push(under.bra);
    } else {
      // 上游 `ELSEIF NUDITYCHECK(CHARA) == 3 && EQUIP:CHARA:0` 是死代码
      //（装备槽位从 1 开始，`EQUIP:0` 恒为 0），所以这里恒等于画裸胸。
      push(bareChest(prefix, bust, has));
    }
    push(penisLayer(prefix, penis, liveBelly, has));
    push(bareTorsoEffect || null);
    return layers;
  }

  push(bareTorso(prefix, under.belly, has));
  push(bareChest(prefix, bust, has));
  push(bareBelly(prefix, under.belly, bust, has));
  push(bareTorsoEffect || null);
  push(under.pants || null);
  push(under.bra || null);
  push(penisLayer(prefix, penis, liveBelly, has));
  return layers;
}

// ---------------------------------------------------------------------------
// 表情差分
// ---------------------------------------------------------------------------

/**
 * `EagloV_GET_表情差分` 的映射表（`EagloV_ImgFunc.ERB:790-977`）。
 *
 * 值为 `[眉, 目, 口]`；鼻恒为 `鼻`（`CASEELSE` 之外都保留默认 `RESULTS:3 = 鼻`）。
 * `null` = 上游 `CASEELSE`（四元组全空 → 不画任何脸部部件）。
 *
 * `睡眠` / `睡眠察觉` / `睡眠察觉1` 的口在上游是 `RAND:2`；这里固定取第一支
 * `闭口`（见文件头偏差说明）。
 */
const EXPRESSION_PARTS: Readonly<Record<string, readonly [string, string, string] | null>> = {
  时停解除绝顶: ["挑眉", "白目", "大口"],
  时停: ["常眉", "暗目", "闭口"],
  时停绝顶: ["挑眉", "白目", "闭口"],
  睡眠: ["常眉", "闭目", "闭口"],
  睡眠察觉: ["挑眉", "闭目", "闭口"],
  睡眠察觉1: ["常眉", "闭目", "闭口"],
  睡眠快感: ["皱眉", "闭目", "小口"],
  睡眠快感1: ["皱眉", "笑目", "闭口"],
  睡眠绝顶: ["皱眉", "白目", "小口"],
  愤怒: ["挑眉", "暗目", "撇口"],
  憤怒: ["挑眉", "暗目", "撇口"],
  愤怒1: ["挑眉", "闭目", "大口"],
  醉酒: ["常眉", "笑目", "笑口"],
  醉酒1: ["常眉", "笑目", "大口"],
  醉酒快感: ["常眉", "闭目", "大口"],
  醉酒快感1: ["皱眉", "笑目", "小口"],
  醉酒绝顶: ["常眉", "白目", "大口"],
  不悦: ["挑眉", "常目", "撇口"],
  不悦1: ["挑眉", "单目", "大口"],
  不悦绝顶: ["怒眉", "白目", "撇口"],
  坏心情: ["怒眉", "暗目", "撇口"],
  坏心情1: ["怒眉", "闭目", "闭口"],
  発情: ["皱眉", "暗目", "闭口"],
  発情1: ["常眉", "常目", "笑口"],
  性爱: ["常眉", "常目", "笑口"],
  性爱1: ["常眉", "闭目", "笑口"],
  性爱快感: ["挑眉", "单目", "小口"],
  性爱快感1: ["挑眉", "单目", "大口"],
  性爱绝顶: ["挑眉", "白目", "小口"],
  疲惫: ["皱眉", "闭目", "大口"],
  疲惫1: ["皱眉", "单目", "小口"],
  好心情: ["常眉", "常目", "笑口"],
  好心情1: ["常眉", "笑目", "大口"],
  通常: ["常眉", "常目", "闭口"],
  通常1: ["常眉", "常目", "小口"],
  通常熟识: ["常眉", "常目", "笑口"],
  通常熟识1: ["常眉", "单目", "笑口"],
  通常喜爱: ["常眉", "常目", "笑口"],
  通常喜爱1: ["常眉", "笑目", "笑口"],
  通常绝顶: ["挑眉", "白目", "笑口"],
  通常绝顶1: ["挑眉", "常目", "小口"],
  自慰: ["皱眉", "闭目", "小口"],
  笑顔: ["常眉", "笑目", "笑口"],
  笑顔1: ["常眉", "常目", "笑口"],
};

/** 上游 `SELECTCASE` 里出现过的全部表情名（烘焙器枚举用）。 */
export const EAGLOV_EXPRESSIONS: readonly string[] = Object.keys(EXPRESSION_PARTS);

/** `EagloV_GET_表情差分`。 */
export function eaglovFaceParts(expression: string): EagloVFaceParts | null {
  const parts = EXPRESSION_PARTS[expression];
  if (parts === undefined || parts === null) return null;
  return { brow: parts[0], eye: parts[1], mouth: parts[2], nose: "鼻" };
}

/** `EagloV_BUILD_表情差分`：眉 → 目 → 口 → 鼻，含三级回退。 */
export function eaglovFaceSprites(input: EagloVFaceInput): string[] {
  const parts = eaglovFaceParts(input.expression);
  if (!parts) return [];
  const prefix = spritePrefix(input.charaNum);
  const { has } = input;
  const layers: string[] = [];

  let brow = parts.brow;
  if (brow === "怒眉" && !has(`${prefix}_眉_怒眉`)) brow = "皱眉";
  if (has(`${prefix}_眉_${brow}`)) layers.push(`${prefix}_眉_${brow}`);

  let eye = parts.eye;
  if (eye === "笑目" && !has(`${prefix}_目_笑目`)) eye = "闭目";
  if (has(`${prefix}_目_${eye}`)) layers.push(`${prefix}_目_${eye}`);

  let mouth = parts.mouth;
  if (mouth === "小口" && !has(`${prefix}_口_小口`)) mouth = "大口";
  if (has(`${prefix}_口_${mouth}`)) layers.push(`${prefix}_口_${mouth}`);

  if (has(`${prefix}_鼻_${parts.nose}`)) layers.push(`${prefix}_鼻_${parts.nose}`);
  return layers;
}
