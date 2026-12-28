/**
 * EagloV sprite 索引 —— 只读解析 `resources/EagloV/*.xml`。
 *
 * 上游每个 sprite 是一条 `<i name src param/>`：
 *
 *   param="x,y,w,h"                     → 只有源矩形（标准入口点 / 展示图）
 *   param="x,y,w,h,dx,dy,,W,H"          → 源矩形 + 目标偏移 + 画布尺寸
 *
 * `EagloV_BUILD_BASE_IMAGE` 用 `画像合成(G_ID, sprite)` 把这些 sprite 按顺序
 * alpha 叠到一张 `W×H`（默认 300×300）的画布上，所以 `dx,dy` 是**画布内偏移**，
 * 不是源图偏移。烘焙器与运行时都必须按这个语义还原。
 *
 * 本模块不做任何规则判断 —— 只把 XML 变成 `name → sprite` 的表。
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";

export interface EagloVSprite {
  /** XML 里的 sprite 名，例如 `EagloV11_裸胸_普乳`。 */
  name: string;
  /** 相对仓库根的源图路径，例如 `resources/EagloV/EagloV_11.webp`。 */
  file: string;
  /** 源图裁切矩形。 */
  rect: [x: number, y: number, w: number, h: number];
  /** 画布内目标偏移（`param` 的第 5/6 位）。 */
  dest: [dx: number, dy: number];
  /** sprite 自带画布尺寸（`param` 的第 8/9 位）；没有时为 null。 */
  canvas: [w: number, h: number] | null;
}

/** EagloV 资源目录（相对仓库根）。 */
export const EAGLOV_RESOURCE_DIR = "resources/EagloV";

/**
 * 需要一起扫描的资源目录。
 *
 * 30 四季映姬的 `EagloV30_*` sprite **全部**在 `resources/HIDENORI/HIDENORI.xml`
 * （源图 `HIDENORI/HIDENORI_30.webp`），`resources/EagloV` 下只有一条共享的
 * `EagloV30_颜效_喘息`。只扫 EagloV 目录会让 30 号整包消失。
 */
export const EAGLOV_RESOURCE_DIRS: readonly string[] = [
  EAGLOV_RESOURCE_DIR,
  "resources/HIDENORI",
];

/**
 * 只读解析一个 sprite XML。
 *
 * `resourceDir` 只用于调用方表明「扫的是哪个目录」；`src` 本身已经带了目录段
 * （相对 `resources/`），所以不参与路径拼接。
 */
export async function readEagloVIndex(
  indexFile: string,
  _resourceDir?: string,
): Promise<EagloVSprite[]> {
  const xml = await fs.readFile(indexFile, "utf-8");
  const out: EagloVSprite[] = [];
  for (const match of xml.matchAll(/<i\b[^>]*\/?>/gu)) {
    const tag = match[0];
    const attribute = (key: string): string | undefined =>
      new RegExp(`\\b${key}\\s*=\\s*"([^"]*)"`, "u").exec(tag)?.[1];
    const name = attribute("name");
    const src = attribute("src");
    const rawParam = attribute("param");
    if (!name || !src || rawParam === undefined) continue;
    const param = rawParam.split(",").map((cell) => cell.trim());
    const rect: [number, number, number, number] = [
      Number(param[0] ?? 0),
      Number(param[1] ?? 0),
      Number(param[2] ?? 0),
      Number(param[3] ?? 0),
    ];
    if (!rect.every((value) => Number.isFinite(value)) || rect[2] <= 0 || rect[3] <= 0) continue;
    const dx = Number(param[4] ?? 0);
    const dy = Number(param[5] ?? 0);
    const canvasW = Number(param[7] ?? NaN);
    const canvasH = Number(param[8] ?? NaN);
    out.push({
      name,
      // XML 的 `src` 是**相对 `resources/`** 的（`EagloV/EagloV_11.webp`、
      // `HIDENORI/HIDENORI_30.webp`），不是相对 XML 所在目录。
      file: src.startsWith("resources/")
        ? src.replace(/^\/+/u, "")
        : `resources/${src.replace(/^\/+/u, "")}`,
      rect,
      dest: [Number.isFinite(dx) ? dx : 0, Number.isFinite(dy) ? dy : 0],
      canvas: Number.isFinite(canvasW) && Number.isFinite(canvasH) ? [canvasW, canvasH] : null,
    });
  }
  return out;
}

/** 读取全部相关资源目录下的 XML，返回 `name → sprite`。同名以先到为准。 */
export async function loadEagloVSprites(root: string): Promise<Map<string, EagloVSprite>> {
  const sprites = new Map<string, EagloVSprite>();
  for (const relative of EAGLOV_RESOURCE_DIRS) {
    const dir = path.join(root, relative);
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const files = entries
      .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === ".xml")
      .map((entry) => entry.name)
      .sort();
    for (const file of files) {
      for (const sprite of await readEagloVIndex(path.join(dir, file), relative)) {
        if (!sprites.has(sprite.name)) sprites.set(sprite.name, sprite);
      }
    }
  }
  return sprites;
}
