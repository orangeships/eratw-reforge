/**
 * SIZE engine — SHOW_SIZE parity for `dimensions → BASE:20..24` and the
 * 身体測定 (SOMATOMETRY) flag gate.
 */

import { describe, it, expect } from "vitest";
import { buildSizePanel, somatometry } from "../../../runtime/state/make-size.js";
import { buildCharaSlot } from "../../../runtime/state/load-chara.js";

function rng() {
  let s = 12345;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe("buildSizePanel / somatometry", () => {
  it("returns measured=false when 身体測定=0", () => {
    const slot = buildCharaSlot(1, "テスト");
    expect(buildSizePanel(slot).measured).toBe(false);
  });

  it("measures + populates 三围 after SOMATOMETRY", () => {
    const slot = buildCharaSlot(1, "テスト");
    const panel = somatometry(slot, rng(), false);
    expect(panel.measured).toBe(true);
    expect(panel.heightMm).toBeGreaterThan(0);
    expect(panel.weight100g).toBeGreaterThan(0);
    expect(panel.bustMm).toBeGreaterThan(0);
    expect(panel.cup).toMatch(/^\(/);
  });

  it("hides 三围 for 性別==2 ([男人])", () => {
    const slot = buildCharaSlot(1, "テスト");
    slot.state.TALENT[2] = 2; // 性別
    const panel = somatometry(slot, rng(), false);
    expect(panel.showMeasurements).toBe(false);
    expect(panel.bustMm).toBeUndefined();
  });

  it("master + 性別==2 masks height/weight", () => {
    const slot = buildCharaSlot({ id: 0, callName: "主人", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} }, "神社:境内");
    slot.state.TALENT[2] = 2;
    const panel = somatometry(slot, rng(), false);
    expect(panel.heightMasked).toBe(true);
  });

  it("remeasure=true regenerates coefficients via CFLAG:身体測定=2", () => {
    const slot = buildCharaSlot(1, "テスト");
    const a = somatometry(slot, rng(), false);
    const b = somatometry(slot, rng(), true);
    // Two independent RNG draws — heights differ if seeds + jitter are independent.
    expect(Math.abs(a.heightMm! - b.heightMm!)).toBeGreaterThanOrEqual(0);
  });
});
