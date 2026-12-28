import SpriteCrop, { type SpriteCropSource } from "./SpriteCrop.js";
import LayeredSprite from "./LayeredSprite.js";
import { eaglovPortraitForState } from "./eaglov-portraits.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { activeLocalPortrait, useLocalPortraits } from "./local-portraits.js";

export interface PortraitSpriteProps {
  state: GameState;
  charaNum: number;
  /** 经典立绘（`portraits.bundle.json` 解析结果）。EagloV 接管时被忽略。 */
  source: SpriteCropSource | undefined;
  alt: string;
  className?: string;
  frameWidth?: number;
  frameHeight?: number;
  fit?: "cover" | "contain";
  imageTestId?: string;
  cropTestId?: string;
  /** Fixed thumbnails always use the face crop, regardless of the stage mode. */
  faceOnly?: boolean;
  fallback?: React.ReactNode;
}

/**
 * 立绘渲染统一入口。
 *
 * - 玩家在本机启用的对应类型静态图优先，未设置的类型保留内置解析。
 * - 该角色本帧由 EagloV 接管 → 画**分层**立绘（体图 + 表情 + 特效层），差分随
 *   乳量 / 妊肚 / 服装 / 表情 / H 特效实时变化；
 * - 否则 → 走原来的单张 `SpriteCrop`（`portraits.bundle.json`）。
 *
 * 调用方不需要知道用的是哪一套：把已经解析好的经典 `source` 传进来即可，
 * EagloV 命中时它会被忽略（fail-closed：EagloV 解析不出任何图层时回落到经典图）。
 */
export default function PortraitSprite({
  state,
  charaNum,
  source,
  alt,
  className,
  frameWidth,
  frameHeight,
  fit,
  imageTestId,
  cropTestId,
  faceOnly,
  fallback = null,
}: PortraitSpriteProps) {
  const { images } = useLocalPortraits();
  const kind = faceOnly ? "face" : undefined;
  const local = activeLocalPortrait(images, state, charaNum, kind);
  const eaglov = !local && eaglovPortraitForState(state, charaNum, undefined, kind);
  if (eaglov) {
    return (
      <LayeredSprite
        className={className}
        canvas={eaglov.canvas}
        viewRect={eaglov.viewRect}
        layers={eaglov.layers}
        alt={alt}
        frameWidth={frameWidth}
        frameHeight={frameHeight}
        cropTestId={cropTestId}
        imageTestId={imageTestId}
      />
    );
  }
  const still = local ?? source;
  if (!still) return fallback;
  return (
    <SpriteCrop
      className={className}
      source={still}
      alt={alt}
      frameWidth={frameWidth}
      frameHeight={frameHeight}
      fit={local ? "contain" : fit}
      imageTestId={imageTestId}
      cropTestId={cropTestId}
    />
  );
}
