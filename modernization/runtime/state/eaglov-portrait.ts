/**
 * EagloV 立绘**运行时解析** —— 从 `EagloVContext` 得到「画哪几张图、按什么顺序」。
 *
 * 这一层做三件事：
 * 1. 移植上游 `@EagloV_表情判定`（`EagloV_ImgFunc.ERB:330-437`）；
 * 2. 调角色 hook（特殊服装 / 特殊内衣 / 裸躯特效 / 特殊效果 / 特殊表情）；
 * 3. 把结果换成**烘焙好的图集裁切**（体图索引 / 表情索引 / 特效 sprite 名）。
 *
 * 纯函数：同一个 `ctx` + 同一个 bundle 条目 → 同一组图层，可测试、可复现。
 */

import {
  eaglovBodyIndex,
  eaglovExpressionOverridesBody,
  eaglovFaceIndex,
  type EagloVBelly,
  type EagloVBust,
  type EagloVClothing,
} from "./eaglov-layers.js";
import type { EagloVContext } from "./eaglov-context.js";
import {
  eaglovBareTorsoEffect,
  eaglovSpecialClothing,
  eaglovSpecialEffects,
  eaglovSpecialExpressions,
  eaglovSpecialUnderwear,
} from "./eaglov-character-hooks.js";
import { eaglovEffectLayers } from "./eaglov-effects.js";

/** 烘焙好的一张图（整画布）在图集里的位置。 */
export interface EagloVImageRef {
  src: string;
  rect: [x: number, y: number, w: number, h: number];
}

/** 一个角色的 EagloV 资源包（由 `build-eaglov-portraits.ts` 生成）。 */
export interface EagloVCharacterBundle {
  /** 上游 `立绘尺寸`（默认 300×300）。 */
  canvas: [w: number, h: number];
  /** 颜像取景框（上游 `EagloV{N}_颜像范围`，缺省 `[-60, 0, 180, 180]`）。 */
  faceRect: [x: number, y: number, w: number, h: number];
  /** 该角色可用的 sprite 名全集 —— 上游 `RM_RESOURCECHECK` 的等价物。 */
  sprites: readonly string[];
  /** 索引名 / sprite 名 → 图集裁切。 */
  images: Readonly<Record<string, EagloVImageRef>>;
}

export type EagloVBundle = Readonly<Record<string, EagloVCharacterBundle>>;

export interface EagloVRenderLayer {
  sprite: string;
  src: string;
  rect: [x: number, y: number, w: number, h: number];
}

export interface EagloVPortrait {
  canvas: [w: number, h: number];
  /** 取景框：立絵 = 整画布；顔絵 = `faceRect`。 */
  viewRect: [x: number, y: number, w: number, h: number];
  /** 按绘制顺序排列；后面的盖在前面上面。 */
  layers: EagloVRenderLayer[];
}

const spriteSets = new WeakMap<EagloVCharacterBundle, Set<string>>();

/**
 * 上游 `ダミー` 是**空白占位层**（`EagloV_ImgFunc.ERB:34-38`、`1684`、`2135`）：
 * 用来占住主层/次层的位置，本身不画任何东西。它不是「缺图」，所以既不渲染也
 * 不记进 `unresolved`。
 */
const DUMMY_SPRITE = "ダミー";

function spriteSetOf(entry: EagloVCharacterBundle): Set<string> {
  const cached = spriteSets.get(entry);
  if (cached) return cached;
  const set = new Set(entry.sprites);
  spriteSets.set(entry, set);
  return set;
}

const CONSENT_BIT_EHEHE = 1 << 1; // `DIM.ERH:312 #DIM CONST 合意_诶嘿嘿 = 1p1`

const num = (table: Readonly<Record<string, number>>, key: string): number => table[key] ?? 0;

/** 上游 `EagloV_発情判定`（`EagloV_ImgFunc.ERB:438-442`）。 */
export function eaglovIsAroused(ctx: EagloVContext): boolean {
  return (
    num(ctx.cflag, "积攒度") > 600 &&
    (num(ctx.tcvar, "発情") !== 0 || num(ctx.tcvar, "媚薬") !== 0)
  );
}

/** 上游 `EagloV_心眼判定`（`EagloV_ImgFunc.ERB:444-449`）。 */
export function eaglovHasHeartEye(ctx: EagloVContext): boolean {
  if (eaglovIsAroused(ctx)) return true;
  const heat = num(ctx.tcvar, "発情") + num(ctx.tcvar, "媚薬");
  return (
    ctx.palamLv("欲情", 5) >= 4 &&
    num(ctx.cflag, "积攒度") + heat * 100 > 700
  );
}

/**
 * 上游 `@EagloV_表情判定`（`EagloV_ImgFunc.ERB:330-437`）。
 *
 * 返回 `[表情:0, 表情:1]`；`表情:1` 是鼠标悬停脸，现代只画 `:0`，但特效判定
 * （泪 / 目黑线 / 吐息）要用到两套的目/口，所以照常返回。
 *
 * ## 与上游的偏差
 *
 * 上游开头有一段 `LOCAL = 曾無自覚絶頂数:ARG` 的「上一次调用值」比较，用来触发
 * `时停解除绝顶`。`曾無自覚絶頂数` 是**非 DYNAMIC 的函数局部数组**，Emuera 每次
 * 调用都会清零，所以 `LOCAL > 30` 恒假 —— 现代照此实现：该分支永不触发
 * （少一张图，安全方向）。若将来要真正实现，需要把它变成持久化状态。
 */
export function eaglovExpressionJudge(ctx: EagloVContext): [string, string] {
  const nowEx = num(ctx.nowex, "TotalEX");
  const unaware =
    num(ctx.ex, "無自覚Ｃ絶頂") +
    num(ctx.ex, "無自覚Ｖ絶頂") +
    num(ctx.ex, "無自覚Ａ絶頂") +
    num(ctx.ex, "無自覚Ｂ絶頂") +
    num(ctx.ex, "無自覚Ｍ絶頂");
  const climaxBoard =
    num(ctx.ex, "Ｃ絶頂") +
    num(ctx.ex, "Ｖ絶頂") +
    num(ctx.ex, "Ａ絶頂") +
    num(ctx.ex, "Ｂ絶頂") +
    num(ctx.ex, "Ｍ絶頂");

  if (ctx.timeStopped) {
    if (unaware > 30) return ["时停绝顶", ""];
    if (ctx.asleep) return ["睡眠", ""];
    return ["时停", ""];
  }
  if (ctx.asleep) {
    if (nowEx >= 5) return ["睡眠绝顶", ""];
    if (nowEx) return ["睡眠快感", "睡眠快感1"];
    const depth = num(ctx.tcvar, "睡眠深度");
    const drug = num(ctx.tcvar, "睡眠薬強度");
    if (depth <= 1500 - drug * 500) return ["睡眠察觉", "睡眠察觉1"];
    return ["睡眠", ""];
  }
  if (ctx.rage) {
    return nowEx ? ["不悦绝顶", ""] : ["愤怒", "愤怒1"];
  }
  if (num(ctx.tcvar, "烂醉") !== 0) {
    if (nowEx >= 5) return ["醉酒绝顶", ""];
    if (nowEx) return ["醉酒快感", "醉酒快感1"];
    return ["醉酒", "醉酒1"];
  }
  if (num(ctx.mark, "反発刻印") !== 0) {
    return nowEx ? ["不悦绝顶", ""] : ["不悦", "不悦1"];
  }
  if (!ctx.inSex && nowEx) {
    return nowEx < 2 ? ["通常绝顶", "通常绝顶1"] : ["通常绝顶", ""];
  }
  if (
    num(ctx.base, "憤怒") >= 900 ||
    num(ctx.talent, "心情") < 0 ||
    num(ctx.cflag, "心情不快") > 0
  ) {
    return ["坏心情", "坏心情1"];
  }
  if (!ctx.inSex && eaglovIsAroused(ctx)) {
    const consented = (num(ctx.cflag, "既成事実") & CONSENT_BIT_EHEHE) !== 0;
    const second =
      ctx.isTarget &&
      (consented || num(ctx.talent, "思慕") !== 0 || num(ctx.talent, "炮友") !== 0);
    return ["発情", second ? "発情1" : ""];
  }
  if (ctx.inSex) {
    if (nowEx >= 5) return ["性爱绝顶", "通常绝顶1"];
    if (nowEx) return ["性爱快感", "性爱快感1"];
    return ["性爱", ctx.palamLv("欲情", 5) > 4 ? "性爱1" : ""];
  }
  if (!nowEx && climaxBoard > 30) return ["疲惫", "疲惫1"];
  if (!nowEx && num(ctx.talent, "心情") > 0) return ["好心情", "好心情1"];
  if (nowEx) return nowEx < 2 ? ["通常绝顶", "通常绝顶1"] : ["通常绝顶", ""];
  if (num(ctx.talent, "恋慕") !== 0 || num(ctx.talent, "愛欲") !== 0) {
    const second = num(ctx.talent, "恋人") !== 0 || num(ctx.base, "情緒") >= 300;
    return ["通常喜爱", second ? "通常喜爱1" : ""];
  }
  if (num(ctx.talent, "思慕") !== 0 || num(ctx.talent, "炮友") !== 0) {
    return ["通常熟识", num(ctx.base, "情緒") >= 600 ? "通常熟识1" : ""];
  }
  return ["通常", num(ctx.base, "情緒") >= 600 ? "通常1" : ""];
}

/** 服装 / 内衣 hook 的统一入口。 */
function specialOf(ctx: EagloVContext): { name: string; kind: 0 | 1 | 2 } {
  if (ctx.clothing === "服") return { name: eaglovSpecialClothing(ctx), kind: 0 };
  if (ctx.clothing === "内衣" || ctx.clothing === "胸罩" || ctx.clothing === "胖次") {
    return eaglovSpecialUnderwear(ctx);
  }
  return { name: "", kind: 0 };
}

/**
 * 解析一个角色当前帧的 EagloV 立绘图层。
 *
 * `kind === "face"` 时取景框换成 `faceRect`（上游 `EagloV_颜像切分` 的语义：
 * 把整张合成图按 `EagloV{N}_颜像范围` 裁出来），图层本身不变。
 *
 * `unresolved` 是可选的**诊断出口**：规则想要、但 bundle 里没有烘焙图的名字会
 * 记进去（正常情况下为空）。运行时缺图只是少画一层（fail-closed），但测试要靠
 * 它发现「规则与烘焙枚举对不上」——那才是会画错图的 bug。
 */
export function eaglovPortrait(
  entry: EagloVCharacterBundle,
  ctx: EagloVContext,
  kind: "standing" | "face",
  unresolved?: string[],
): EagloVPortrait {
  const has = (name: string): boolean => spriteSetOf(entry).has(name);
  const special = specialOf(ctx);
  const judged = eaglovExpressionJudge(ctx);
  const specialExpressions = eaglovSpecialExpressions(ctx);
  const expression = specialExpressions[0] ?? judged[0];
  const hoverExpression = specialExpressions[1] ?? judged[1];

  const layers: EagloVRenderLayer[] = [];
  const push = (name: string): void => {
    if (name === DUMMY_SPRITE) return;
    const image = entry.images[name];
    if (image) layers.push({ sprite: name, src: image.src, rect: image.rect });
    else unresolved?.push(name);
  };

  if (!eaglovExpressionOverridesBody(expression)) {
    push(
      eaglovBodyIndex({
        charaNum: ctx.charaNum,
        belly: ctx.belly as EagloVBelly,
        bust: ctx.bust as EagloVBust,
        penis: ctx.penis,
        clothing: ctx.clothing as EagloVClothing,
        special: special.name,
        specialKind: special.kind,
        bareTorsoEffect: eaglovBareTorsoEffect(ctx),
      }),
    );
  }
  push(eaglovFaceIndex({ charaNum: ctx.charaNum, expression }));

  for (const effect of eaglovEffectLayers(
    ctx,
    [expression, hoverExpression],
    eaglovSpecialEffects(ctx),
    has,
  )) {
    // EagloV_ImgFunc:1631-1636 returns parallel arrays. QOL_IMAGE:534-544
    // routes the second one to HOVER_LAYERS. Like the face above, this
    // non-hover frame paints only the primary. Audit both resources.
    if (effect.primary) push(effect.primary);
    const hover = effect.secondary;
    if (unresolved && hover && hover !== DUMMY_SPRITE && !entry.images[hover]) {
      unresolved.push(hover);
    }
  }

  const [canvasW, canvasH] = entry.canvas;
  return {
    canvas: entry.canvas,
    viewRect:
      kind === "face"
        ? entry.faceRect
        : [0, 0, canvasW, canvasH],
    layers,
  };
}
