// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { resolveMapColor, resolvePageColors } from "./map-palettes.js";
import coloredMaps from "./colored-maps.bundle.json";

interface MapPage {
  colors: string[][];
  colorNames?: string[][];
}

const SEASONAL_TERRAINS = new Set([
  "bambood",
  "bambool",
  "bamboon",
  "bamboos",
  "florad",
  "floral",
  "floran",
  "floras",
  "sakurad",
  "sakural",
  "sakuran",
  "sakuras",
]);

/**
 * P2-b — seasonal map palette. Pins GETSEASONALCOLORS (DRAW_COLOREDMAP.ERB:401)
 * per-season picks for each terrain, plus the fixed (non-terrain) named colors,
 * left-inheritance, and the hex/0 literals.
 */
describe("map-palettes — resolveMapColor", () => {
  it("bambool follows upstream DAY:2 % 4 seasonal slots", () => {
    // SEASONALCOLORS[4..7] = 0x5A4B1E, 0x787800, 0x648C4B, 0x8C8C3C
    expect(resolveMapColor("bambool", 1)).toBe("#787800"); // spring
    expect(resolveMapColor("bambool", 2)).toBe("#648C4B"); // summer
    expect(resolveMapColor("bambool", 3)).toBe("#8C8C3C"); // autumn
    expect(resolveMapColor("bambool", 4)).toBe("#5A4B1E"); // winter
  });

  it("sakurad (cherry blossom) is pink in spring", () => {
    // SEASONALCOLORS[32..35] = 0x321E14, 0xF096C8, 0x643C5A, 0x5A4B32
    expect(resolveMapColor("sakurad", 1)).toBe("#F096C8");
    expect(resolveMapColor("sakurad", 2)).toBe("#643C5A");
    expect(resolveMapColor("sakurad", 3)).toBe("#5A4B32");
    expect(resolveMapColor("sakurad", 4)).toBe("#321E14");
  });

  it("hex literal passes through uppercased", () => {
    expect(resolveMapColor("0x336688", 1)).toBe("#336688");
    expect(resolveMapColor("0xffcc00", 3)).toBe("#FFCC00");
  });

  it("'0' → readable default (RESETCOLOR/GETDEFCOLOR white, not invisible black)", () => {
    // Upstream `0` = RESETCOLOR → default color. Rendering it #000000 made
    // default-colored place-name labels invisible on the dark map; matches the
    // baked page.colors path (build-colored-maps::resolveColor → #e6edf3).
    expect(resolveMapColor("0", 1)).toBe("#e6edf3");
  });

  it("empty token → null (inherit from left)", () => {
    expect(resolveMapColor("", 1)).toBeNull();
    expect(resolveMapColor("   ", 2)).toBeNull();
  });

  it("fixed (non-terrain) named colors are season-independent", () => {
    expect(resolveMapColor("water", 1)).toBe("#336688");
    expect(resolveMapColor("water", 4)).toBe("#336688");
    expect(resolveMapColor("def", 2)).toBe("#C8C8C8");
    expect(resolveMapColor("white", 3)).toBe("#FFFFFF");
  });

  it("unknown name → null (inherit)", () => {
    expect(resolveMapColor("nonexistent", 1)).toBeNull();
  });
});

describe("map-palettes — resolvePageColors", () => {
  it("applies left-inheritance for empty tokens", () => {
    const grid = [["florad", "", "", "water"]];
    const out = resolvePageColors(grid, 1);
    // florad spring = SEASONALCOLORS[17] = 0x64963C
    expect(out[0]).toEqual(["#64963C", "#64963C", "#64963C", "#336688"]);
  });

  it("recolors the same grid by season", () => {
    const grid = [["bamboon"]];
    expect(resolvePageColors(grid, 1)[0]![0]).toBe("#4B4B00");
    expect(resolvePageColors(grid, 2)[0]![0]).toBe("#50643C");
    expect(resolvePageColors(grid, 3)[0]![0]).toBe("#64642D");
    expect(resolvePageColors(grid, 4)[0]![0]).toBe("#4B3C14");
  });

  it("matches every generated spring seasonal-terrain cell", () => {
    const maps = coloredMaps as Record<string, MapPage[]>;
    for (const pages of Object.values(maps)) {
      for (const page of pages) {
        if (!page.colorNames) continue;
        const resolved = resolvePageColors(page.colorNames, 1);
        for (let row = 0; row < page.colorNames.length; row++) {
          for (let col = 0; col < page.colorNames[row]!.length; col++) {
            if (!SEASONAL_TERRAINS.has(page.colorNames[row]![col]!)) continue;
            expect(resolved[row]![col]).toBe(page.colors[row]![col]);
          }
        }
      }
    }
  });

  it("returns a row per input row, a cell per input cell", () => {
    const grid = [["a", "b"], ["c"]];
    const out = resolvePageColors(grid, 1);
    expect(out).toHaveLength(2);
    expect(out[0]).toHaveLength(2);
    expect(out[1]).toHaveLength(1);
  });
});
