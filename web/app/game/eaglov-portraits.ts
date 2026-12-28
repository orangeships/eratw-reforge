import eaglovBundleJson from "./eaglov-portraits.bundle.json";
import {
  eaglovPortrait,
  type EagloVBundle,
  type EagloVPortrait,
} from "../../../modernization/runtime/state/eaglov-portrait.js";
import { buildEagloVContext } from "../../../modernization/runtime/state/eaglov-context.js";
import { eaglovDispatchOf } from "../../../modernization/runtime/state/eaglov-dispatch.js";
import { portraitKindOf, type PortraitKind } from "../../../modernization/runtime/state/portrait-kind.js";
import {
  effectivePortraitCharaNum,
  portraitVariantOf,
} from "../../../modernization/runtime/state/portrait-variant.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";

const BUNDLE = eaglovBundleJson as unknown as EagloVBundle;

/**
 * EagloV（猫包 / 漢堡包像素画差分）立绘解析入口。
 *
 * ## 什么时候用 EagloV
 *
 * 对分派表里的角色，**默认包（`CFLAG:差し替え適用 == 0`）就是 EagloV**；
 * 玩家如果显式选了别的替换包（isaac / EN_IMG / …），仍然尊重那个选择 ——
 * 只有选中的包号等于上游 EagloV 的触发包号时，才继续走 EagloV。
 *
 * 这就是「把猫包立绘设为默认」的落点：不改存档、不改 CFLAG，只要不选别的包，
 * 画出来的就是 EagloV 的分层立绘。
 *
 * `variantOverride` 给立绘包选择器用：预览**候选**包时不能读玩家当前选中的包。
 */
export function eaglovPortraitForState(
  state: GameState,
  charaNum: number,
  variantOverride?: number,
  kind: PortraitKind = portraitKindOf(state),
): EagloVPortrait | undefined {
  const effective = effectivePortraitCharaNum(state, charaNum);
  const entry = BUNDLE[String(effective)] ?? BUNDLE[String(charaNum)];
  if (!entry) return undefined;
  const dispatch = eaglovDispatchOf(effective) ?? eaglovDispatchOf(charaNum);
  const variant = variantOverride ?? portraitVariantOf(state, charaNum);
  if (variant !== 0 && dispatch?.packId !== variant) return undefined;
  const portrait = eaglovPortrait(entry, buildEagloVContext(state, effective, kind), kind);
  return portrait.layers.length > 0 ? portrait : undefined;
}

/** 该角色本帧是否由 EagloV 接管（UI 用来决定是否显示包选择器等）。 */
export function isEagloVPortraitActive(state: GameState, charaNum: number): boolean {
  return eaglovPortraitForState(state, charaNum) !== undefined;
}
