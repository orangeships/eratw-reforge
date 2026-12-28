import type { CSSProperties } from "react";
import type { SpriteCropSource } from "./SpriteCrop.js";

/**
 * 多图层立绘渲染器 —— 上游 `画像合成` + `画像セット` 的浏览器等价物。
 *
 * Emuera 把一张立绘拆成「体图 + 表情 + 若干特效层」，每层都是一张**已经
 * 合成好的整画布图**（`SPRITECREATE` 出来的），渲染时按顺序叠在同一个位置。
 * 现代版用同一个模型：烘焙器离线把每层合成好并打进图集，这里只负责把若干
 * `SpriteCropSource`（`src` + `rect`）按顺序叠起来。
 *
 * `viewRect` 是合成时画布的放置偏移及输出尺寸：
 * - 立絵维度传 `[0, 0, W, H]`（整张画布）；
 * - 顔絵维度传上游 `EagloV{N}_颜像范围` 的 `[x, y, w, h]`（`SPRITEPOSX/Y` +
 *   `SPRITEWIDTH/HEIGHT`），与 `EagloV_颜像切分` 的裁切语义一致。
 *
 * 缩放只用一次 `transform: scale`，所有子元素保持原生像素坐标 —— 像素画
 * 不会被二次插值。
 */
export interface LayeredSpriteProps {
  /** 画布尺寸（上游 `立绘尺寸`，默认 300×300）。 */
  canvas: readonly [width: number, height: number];
  /** 画布在取景框内的有符号偏移，以及取景框大小。 */
  viewRect: readonly [x: number, y: number, width: number, height: number];
  /** 按绘制顺序排列的图层；后面的盖在前面上面。 */
  layers: readonly SpriteCropSource[];
  alt: string;
  className?: string;
  /** 目标显示尺寸（像素）。取景框按 `contain` 等比缩放后居中。 */
  frameWidth?: number;
  frameHeight?: number;
  cropTestId?: string;
  imageTestId?: string;
}

export default function LayeredSprite({
  canvas,
  viewRect,
  layers,
  alt,
  className,
  frameWidth = 130,
  frameHeight = 200,
  cropTestId,
  imageTestId,
}: LayeredSpriteProps) {
  const [viewX, viewY, viewW, viewH] = viewRect;
  const scale = Math.min(frameWidth / viewW, frameHeight / viewH);
  const frameStyle: CSSProperties = {
    width: `${viewW * scale}px`,
    height: `${viewH * scale}px`,
  };
  const canvasStyle: CSSProperties = {
    width: `${canvas[0]}px`,
    height: `${canvas[1]}px`,
    transform: `scale(${scale})`,
    transformOrigin: "0 0",
    // EagloV_颜像切分 passes SPRITEPOS directly to 画像合成. A negative
    // offset moves the full canvas left/up inside the smaller face frame.
    left: `${viewX * scale}px`,
    top: `${viewY * scale}px`,
  };

  return (
    <span
      className={className}
      role="img"
      aria-label={alt}
      data-testid={cropTestId}
      data-layer-count={layers.length}
    >
      <span className="sprite-crop__viewport" style={frameStyle}>
        <span className="layered-sprite__canvas" style={canvasStyle}>
          {layers.map((layer, index) => (
            <span
              key={`${layer.sprite}:${index}`}
              className="layered-sprite__layer"
              data-sprite={layer.sprite}
              style={{
                width: `${layer.rect[2]}px`,
                height: `${layer.rect[3]}px`,
              }}
            >
              <img
                className="layered-sprite__sheet"
                src={layer.src}
                alt=""
                aria-hidden="true"
                draggable={false}
                style={{ left: `${-layer.rect[0]}px`, top: `${-layer.rect[1]}px` }}
                data-testid={index === 0 ? imageTestId : undefined}
              />
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
