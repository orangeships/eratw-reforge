#!/usr/bin/env python3
"""EagloV 立绘图层离线烘焙器（像素引擎）。

输入是一份 **bake plan**（由 `modernization/scripts/build-eaglov-portraits.ts`
生成），输出是若干张 WebP 图集 + 一份 manifest。

plan 形状::

    {
      "sourceRoot": "<上游工程根>",     # 源图相对路径以此为基准
      "outRoot": "<仓库根>",           # outDir 相对路径以此为基准
      "outDir": "web/public/eaglov",
      "atlasWidth": 4096,
      "entries": [
        {
          "key": "11|EagloV体图__普乳__裸_11",
          "atlas": "11-eaglov-0",
          "canvas": [300, 300],
          "layers": [
            {"file": "resources/EagloV/EagloV_11.webp",
             "rect": [0, 0, 290, 299], "dest": [10, 1]}
          ]
        }
      ]
    }

manifest 形状::

    {"entries": {"<key>": {"file": "eaglov/11-eaglov-0.webp", "rect": [x, y, w, h]}}}

语义与上游 Emuera `画像合成` + `SPRITECREATE` 一致：按顺序把每个 sprite 的
源矩形裁下来，alpha 叠加到 `dest` 偏移处，画布尺寸取 `canvas`。

**不做任何缩放/插值** —— 像素画必须逐像素保真。

**按图集分批渲染**：一次只把一张图集的条目渲染进内存（plan 里每张图集的
像素预算是 ~12 Mpx），否则 8000+ 张 500×500 的 RGBA 会直接吃掉 7 GB。
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image

Image.MAX_IMAGE_PIXELS = None


def load_plan(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


class SourceCache:
    """源图只解码一次（每张 sprite sheet 会被几十个条目复用）。"""

    def __init__(self, root: Path) -> None:
        self._root = root
        self._cache: Dict[str, Image.Image] = {}

    def get(self, rel: str) -> Image.Image:
        hit = self._cache.get(rel)
        if hit is not None:
            return hit
        full = (self._root / rel).resolve()
        if not full.exists():
            raise FileNotFoundError(f"bake plan 引用了不存在的源图: {full}")
        img = Image.open(full).convert("RGBA")
        self._cache[rel] = img
        return img


def render_entry(entry: dict, sources: SourceCache) -> Image.Image:
    width, height = entry["canvas"]
    canvas = Image.new("RGBA", (int(width), int(height)), (0, 0, 0, 0))
    for layer in entry.get("layers", []):
        src = sources.get(layer["file"])
        x, y, w, h = (int(v) for v in layer["rect"])
        dx, dy = (int(v) for v in layer.get("dest", [0, 0]))
        if w <= 0 or h <= 0:
            continue
        # 源矩形越界时按上游行为裁到图内（Emuera 不会报错，只是画不出来）。
        box = (max(0, x), max(0, y), min(src.width, x + w), min(src.height, y + h))
        if box[2] <= box[0] or box[3] <= box[1]:
            continue
        piece = src.crop(box)
        # 裁剪后需要补偿偏移，保证 dest 位置与未裁剪时一致。
        canvas.alpha_composite(piece, (dx + (box[0] - x), dy + (box[1] - y)))
    return canvas


def pack_shelf(
    items: List[Tuple[str, Image.Image]], atlas_width: int
) -> Tuple[Image.Image, Dict[str, List[int]]]:
    """简单 shelf packing：按高度降序，逐行摆放。"""
    items = sorted(items, key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))
    placements: Dict[str, List[int]] = {}
    cursor_x = 0
    cursor_y = 0
    row_height = 0
    used_width = 0
    for key, img in items:
        if cursor_x + img.width > atlas_width and cursor_x > 0:
            cursor_x = 0
            cursor_y += row_height
            row_height = 0
        placements[key] = [cursor_x, cursor_y, img.width, img.height]
        cursor_x += img.width
        used_width = max(used_width, cursor_x)
        row_height = max(row_height, img.height)
    total_height = cursor_y + row_height
    atlas = Image.new("RGBA", (max(1, used_width), max(1, total_height)), (0, 0, 0, 0))
    for key, img in items:
        x, y, _w, _h = placements[key]
        atlas.alpha_composite(img, (x, y))
    return atlas, placements


def main(argv: List[str]) -> int:
    if len(argv) < 3:
        print("usage: bake-eaglov-layers.py <plan.json> <manifest.json>", file=sys.stderr)
        return 2
    plan_path = Path(argv[1]).resolve()
    manifest_path = Path(argv[2]).resolve()
    plan = load_plan(plan_path)

    root = Path(plan["sourceRoot"]).resolve()
    out_root = Path(plan["outRoot"]).resolve()
    out_dir = (out_root / plan["outDir"]).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    atlas_width = int(plan.get("atlasWidth", 4096))

    sources = SourceCache(root)

    # 先按图集分组（不渲染），再逐张图集渲染 → 打包 → 落盘 → 释放。
    groups: Dict[str, List[dict]] = {}
    seen: Dict[str, str] = {}
    for entry in plan["entries"]:
        key = entry["key"]
        atlas_name = entry["atlas"]
        if key in seen:
            if seen[key] != atlas_name:
                raise ValueError(f"key {key} 同时出现在图集 {seen[key]} 与 {atlas_name}")
            continue
        seen[key] = atlas_name
        groups.setdefault(atlas_name, []).append(entry)

    manifest_entries: Dict[str, dict] = {}
    started = time.time()
    total = sum(len(v) for v in groups.values())
    done = 0
    for index, atlas_name in enumerate(sorted(groups), start=1):
        items: List[Tuple[str, Image.Image]] = []
        for entry in groups[atlas_name]:
            items.append((entry["key"], render_entry(entry, sources)))
            done += 1
        atlas, placements = pack_shelf(items, atlas_width)
        rel = f"{plan['outDir']}/{atlas_name}.webp".replace("\\", "/")
        target = (out_root / rel).resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        # 像素画用无损 WebP：体积仍然很小，且不会出现色带/振铃。
        atlas.save(target, "WEBP", lossless=True, method=6, exact=True)
        size_kb = target.stat().st_size / 1024
        for key, rect in placements.items():
            manifest_entries[key] = {
                "file": rel.split("web/public/", 1)[-1],
                "rect": rect,
            }
        print(
            f"[{index}/{len(groups)}] atlas {atlas_name}: {len(placements)} entries "
            f"-> {atlas.width}x{atlas.height} ({size_kb:.0f} KB, {done}/{total} baked, "
            f"{time.time() - started:.0f}s)",
            flush=True,
        )
        del items, atlas, placements

    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    with manifest_path.open("w", encoding="utf-8") as fh:
        json.dump({"entries": manifest_entries}, fh, ensure_ascii=False, indent=1)
    print(f"manifest: {len(manifest_entries)} entries -> {manifest_path}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
