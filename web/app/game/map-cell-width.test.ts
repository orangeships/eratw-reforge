/**
 * Guards the colored-map cell-width contract (map-cell-width.ts). The widths
 * are byte-exact to the upstream ＭＳ ゴシック (msgothic.ttc) metrics — the grid
 * is enforced by these widths (an inline-block box per cell) so a row stays the
 * right width even when a glyph is missing from the map-gothic woff2 subset and
 * the browser falls back to a system font (the "地图右边凸出来" bug).
 */

import { describe, it, expect } from "vitest";
import { cellEmWidth, isHalfWidthCp } from "./map-cell-width.js";

describe("map-cell-width", () => {
  it("half-width: ASCII digits / brackets, half-width kana, double-line box", () => {
    for (const ch of "0123456789[]|+") {
      expect(isHalfWidthCp(ch.codePointAt(0)!)).toBe(true);
    }
    expect(isHalfWidthCp("═".codePointAt(0)!)).toBe(true); // U+2550
    expect(isHalfWidthCp("║".codePointAt(0)!)).toBe(true); // U+2551
    expect(isHalfWidthCp("ﾟ".codePointAt(0)!)).toBe(true); // U+FF9F half-width kana
  });

  it("full-width: CJK, U+3000, single-line box, arrows, geometric", () => {
    for (const ch of "森林田里") {
      expect(isHalfWidthCp(ch.codePointAt(0)!)).toBe(false);
    }
    expect(isHalfWidthCp("　".codePointAt(0)!)).toBe(false); // U+3000
    expect(isHalfWidthCp("─".codePointAt(0)!)).toBe(false); // U+2500 (msgothic full)
    expect(isHalfWidthCp("│".codePointAt(0)!)).toBe(false); // U+2502
    expect(isHalfWidthCp("┌".codePointAt(0)!)).toBe(false); // U+250C
    expect(isHalfWidthCp("←".codePointAt(0)!)).toBe(false); // U+2190
    expect(isHalfWidthCp("▲".codePointAt(0)!)).toBe(false); // U+25B2
  });

  it("cellEmWidth: digit=0.5em, CJK=1em, two-digit room=1em", () => {
    expect(cellEmWidth("2")).toBe(0.5);
    expect(cellEmWidth("森")).toBe(1);
    // A two-digit room number renders as two adjacent 0.5em digit cells = 1em.
    expect(cellEmWidth("2") + cellEmWidth("1")).toBe(1);
  });

  it("cellEmWidth: empty / ASCII-space render as full-width blank (1em)", () => {
    expect(cellEmWidth("")).toBe(1);
    expect(cellEmWidth(" ")).toBe(1);
    expect(cellEmWidth("　")).toBe(1);
  });

  it("cellEmWidth: simplified-Chinese labels (absent from MS Gothic) default full-width", () => {
    // 东/长/场 — 简体 room labels the map-gothic subset lacks; they are CJK and
    // must occupy a full column so the fallback font can't ragged the row.
    for (const ch of "东长场庙") expect(cellEmWidth(ch)).toBe(1);
  });
});
