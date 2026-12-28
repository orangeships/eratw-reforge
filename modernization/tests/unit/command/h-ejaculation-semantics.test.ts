import { describe, expect, it } from "vitest";
import {
  addHEjaculationBit,
  ejaculationSiteInfo,
  H_EJACULATION_MARKERS,
  hEjaculationKojoRoutes,
  hEjaculationMarkerLabels,
  hEjaculationMarkerBitsForAction,
  hasHEjaculationBit,
} from "../../../runtime/command/h-ejaculation-semantics.js";

describe("H ejaculation semantic table", () => {
  it("keeps destination sites 1–11 separate from stimulated-side codes 12/13", () => {
    for (let code = 1; code <= 11; code += 1) {
      expect(ejaculationSiteInfo(code)?.kind).toBe("ejaculation-site");
    }
    expect(ejaculationSiteInfo(12)).toEqual({ code: 12, kind: "stimulated-side", label: "Ａ被刺激" });
    expect(ejaculationSiteInfo(13)).toEqual({ code: 13, kind: "stimulated-side", label: "Ｖ被刺激" });
    expect(ejaculationSiteInfo(0)).toBeUndefined();
    expect(ejaculationSiteInfo(-1)).toBeUndefined();
  });

  it("treats TCVAR:50 markers as bit indices and retains all scoped meanings", () => {
    const mask = [0, 8, 20, 21, 22, 23, 24, 26].reduce(addHEjaculationBit, 0);
    for (const bit of [0, 8, 20, 21, 22, 23, 24, 26]) {
      expect(hasHEjaculationBit(mask, bit)).toBe(true);
    }
    expect(mask).toBe(2 ** 0 + 2 ** 8 + 2 ** 20 + 2 ** 21 + 2 ** 22 + 2 ** 23 + 2 ** 24 + 2 ** 26);
    expect(addHEjaculationBit(Number.NaN, 8)).toBe(2 ** 8);
    expect(addHEjaculationBit(-1, 8)).toBe(2 ** 8);
    expect(addHEjaculationBit(mask, Number.NaN)).toBe(mask);
  });

  it("selects source-ordered marker routes before the actual site fallback", () => {
    const mask = [1, 0, 23, 8].reduce(addHEjaculationBit, 0);
    expect(hEjaculationKojoRoutes(mask, 1, true)).toEqual([
      { kind: "A2", detail: "0" },
      { kind: "A2", detail: "23" },
      { kind: "A", detail: "8" },
      { kind: "A2", detail: "1" },
    ]);
  });

  it("maps every scoped marker label and preserves source route precedence", () => {
    const markers = [0, 8, 20, 21, 22, 23, 24, 26] as const;
    const mask = markers.reduce(addHEjaculationBit, 0);
    const labels = hEjaculationMarkerLabels(mask);
    expect(labels).toEqual(markers.map((bit) => H_EJACULATION_MARKERS[bit].label));
    expect(labels.every((label) => label.trim().length > 0)).toBe(true);
    expect(hEjaculationKojoRoutes(mask, 0, true)).toEqual([
      { kind: "A2", detail: "0" },
      { kind: "A", detail: "26" },
      { kind: "A2", detail: "24" },
      { kind: "A2", detail: "23" },
      { kind: "A", detail: "22" },
      { kind: "A", detail: "21" },
      { kind: "A", detail: "20" },
      { kind: "A", detail: "8" },
    ]);

    for (let site = 1; site <= 13; site += 1) {
      const expectedKind = [1, 2, 3, 4, 5, 7].includes(site) ? "A2" : "A";
      expect(hEjaculationKojoRoutes(0, site, true)).toEqual([
        { kind: expectedKind, detail: String(site) },
      ]);
    }
  });

  it("maps upstream special-command selectors and deep-throat command to marker bits", () => {
    expect(hEjaculationMarkerBitsForAction(1, 60)).toEqual([22]);
    expect(hEjaculationMarkerBitsForAction(5, 80)).toEqual([20]);
    expect(hEjaculationMarkerBitsForAction(12, 80)).toEqual([21]);
    expect(hEjaculationMarkerBitsForAction(19, 80)).toEqual([26]);
    expect(hEjaculationMarkerBitsForAction(0, 140)).toEqual([23]);
    expect(hEjaculationMarkerBitsForAction(0, 60)).toEqual([]);
  });
});
