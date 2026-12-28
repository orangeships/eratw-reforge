/**
 * Guards the terrain-vs-label classifier (map-terrain.ts) that keeps map
 * place-name text readable while leaving terrain texture its color. Driven by
 * the shipped colored-maps bundle, so it also catches a future bundle change
 * that would reclassify a known label/terrain glyph.
 */

import { describe, it, expect } from "vitest";
import { isPlaceLabelGlyph, LABEL_TEXT_COLOR } from "./map-terrain.js";

describe("map-terrain — isPlaceLabelGlyph", () => {
  it("rare CJK place-name characters are labels", () => {
    // 小兔姬 / 警察署 / 花屋 / 慧音 / 铃奈庵 — location text drawn into the art.
    for (const ch of "小兔姬警察署花屋慧音铃庵") {
      expect(isPlaceLabelGlyph(ch)).toBe(true);
    }
  });

  it("frequent / animated terrain glyphs are NOT labels", () => {
    // 森林木 (seasonally animated) + 合仝二三田川 (repeated texture / hatching).
    for (const ch of "森林木合仝二三田川") {
      expect(isPlaceLabelGlyph(ch)).toBe(false);
    }
  });

  it("non-CJK glyphs (digits, box, space) are never labels", () => {
    for (const ch of ["2", "＋", "═", "─", "　", "", "▲"]) {
      expect(isPlaceLabelGlyph(ch)).toBe(false);
    }
  });

  it("label text color is the readable default", () => {
    expect(LABEL_TEXT_COLOR).toBe("#e6edf3");
  });
});
