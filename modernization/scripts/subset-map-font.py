#!/usr/bin/env python3
"""
P2-a: Subset eratw-sub-modding-main/font/msgothic.ttc (MS Gothic, the upstream
COLOREDMAP font — DRAW_COLOREDMAP.ERB:28 `ＭＳ ゴシック`) to a small woff2
covering only the codepoints the colored-map bundle actually uses.

Background (see plan): the map glyphs are NOT PUA. The bundle holds standard
Unicode CJK (森/林/田/全角空格 … ~249 unique codepoints). The previous
Saitamaar @font-face over-declared CJK ranges in `unicode-range`, so the
browser never fell back and rendered .notdef boxes. MS Gothic natively covers
every codepoint the bundle uses, with uniform 1em full-width metrics (no grid
misalignment). We subset it to keep the web asset tiny.

Re-run after regenerating colored-maps.bundle.json if new glyphs appear:
    python modernization/scripts/subset-map-font.py

Output: web/public/fonts/map-gothic.woff2  (commit the artifact).
"""
from __future__ import annotations
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SRC_FONT = ROOT / "eratw-sub-modding-main" / "font" / "msgothic.ttc"
BUNDLE = ROOT / "web" / "app" / "game" / "colored-maps.bundle.json"
OUT = ROOT / "web" / "public" / "fonts" / "map-gothic.woff2"


def collect_codepoints(bundle: Path) -> set[int]:
    """Every unique codepoint used in any page's `chars` grid (HAKUREI/SATO/
    FIELD). Room-number digits, terrain glyphs, full-width spaces — all of it."""
    data = json.loads(bundle.read_text(encoding="utf-8"))
    cps: set[int] = set()
    for _name, pages in data.items():
        for page in pages:
            for row in page.get("chars", []):
                for cell in row:
                    for ch in cell:
                        cps.add(ord(ch))
    return cps


def main() -> int:
    if not SRC_FONT.exists():
        print(f"source font missing: {SRC_FONT}", file=sys.stderr)
        return 1
    if not BUNDLE.exists():
        print(f"bundle missing: {BUNDLE}", file=sys.stderr)
        return 1

    cps = collect_codepoints(BUNDLE)
    # Always include ASCII + full-width space + common box-drawing so the font
    # is usable even if the bundle is later trimmed.
    cps |= set(range(0x20, 0x7F))
    cps.add(0x3000)  # full-width space (空地)

    # pyftsubset takes a comma list of hex codepoints (U+XXXX).
    unicodes = ",".join(f"U+{cp:04X}" for cp in sorted(cps))
    OUT.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        sys.executable, "-m", "fontTools.subset",
        str(SRC_FONT),
        "--font-number=0",        # msgothic.ttc index 0 = MS Gothic
        f"--unicodes={unicodes}",
        "--flavor=woff2",
        f"--output-file={OUT}",
        "--layout-features=''",    # drop GSUB/GPOS, glyphs only
        "--no-hinting",
        "--desubroutinize",
    ]
    print(f"subsetting {len(cps)} codepoints → {OUT.name}")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stdout, file=sys.stderr)
        print(res.stderr, file=sys.stderr)
        return res.returncode
    size = OUT.stat().st_size
    print(f"ok: {OUT} ({size} bytes, {size / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
