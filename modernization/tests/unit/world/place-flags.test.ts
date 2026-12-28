/**
 * Phase 7.1a — place-flag constants + auto-derivation, pinned to eraTW
 * `DIM.ERH:506-540` (bit values) and `MAP_MANAGE.ERB:281-298` (derivation).
 */

import { describe, it, expect } from "vitest";
import {
  PLACE_FUTON,
  PLACE_INDOOR,
  PLACE_BATH,
  PLACE_KITCHEN,
  PLACE_STUDY,
  PLACE_REST,
  PLACE_TOILET,
  PLACE_WIDE,
  PLACE_DEPOPULATED,
  PLACE_PRIVATE,
  PLACE_MEAL,
  PLACE_ROOF,
  PLACE_WESTERN,
  PLACE_SNACK,
  PLACE_PASSAGE,
  PLACE_ONEROOM,
  PLACE_KOTATSU,
  PLACE_CLEANLESS,
  expandPlaceFlags,
  hasPlace,
} from "../../../runtime/world/place-flags.js";

describe("場所_ bit values (DIM.ERH 1pN = 2**N, as BigInt)", () => {
  it("low bits match 1<<N", () => {
    expect(PLACE_FUTON).toBe(1n);
    expect(PLACE_INDOOR).toBe(2n);
    expect(PLACE_BATH).toBe(4n);
    expect(PLACE_KITCHEN).toBe(8n);
    expect(PLACE_STUDY).toBe(32n);
    expect(PLACE_REST).toBe(64n);
    expect(PLACE_TOILET).toBe(128n);
    expect(PLACE_WIDE).toBe(65536n);
  });

  it("high bits preserved (BigInt, not signed-32-bit)", () => {
    // 1p31 would be negative under JS `1 << 31`; BigInt keeps it positive.
    expect(PLACE_ONEROOM).toBe(1n << 31n);
    expect(PLACE_ONEROOM > 0n).toBe(true);
    expect(PLACE_KOTATSU).toBe(1n << 32n);
    expect(PLACE_CLEANLESS).toBe(1n << 33n);
  });
});

describe("expandPlaceFlags (MAP_MANAGE.ERB:281-298)", () => {
  it("ワンルーム grants 8 bits + clears 過疎", () => {
    const f = expandPlaceFlags(PLACE_ONEROOM | PLACE_DEPOPULATED);
    expect(hasPlace(f, PLACE_FUTON)).toBe(true);
    expect(hasPlace(f, PLACE_INDOOR)).toBe(true);
    expect(hasPlace(f, PLACE_KITCHEN)).toBe(true);
    expect(hasPlace(f, PLACE_STUDY)).toBe(true);
    expect(hasPlace(f, PLACE_REST)).toBe(true);
    expect(hasPlace(f, PLACE_MEAL)).toBe(true);
    expect(hasPlace(f, PLACE_PRIVATE)).toBe(true);
    expect(hasPlace(f, PLACE_KOTATSU)).toBe(true);
    expect(hasPlace(f, PLACE_DEPOPULATED)).toBe(false); // cleared
  });

  it("被窝 auto-grants 休憩", () => {
    const f = expandPlaceFlags(PLACE_FUTON);
    expect(hasPlace(f, PLACE_REST)).toBe(true);
  });

  it("洋室 auto-grants 屋内", () => {
    const f = expandPlaceFlags(PLACE_WESTERN);
    expect(hasPlace(f, PLACE_INDOOR)).toBe(true);
  });

  it("厨房 auto-grants つまみ食い", () => {
    const f = expandPlaceFlags(PLACE_KITCHEN);
    expect(hasPlace(f, PLACE_SNACK)).toBe(true);
  });

  it("plain flags pass through unchanged", () => {
    const f = expandPlaceFlags(PLACE_BATH | PLACE_ROOF);
    expect(hasPlace(f, PLACE_BATH)).toBe(true);
    expect(hasPlace(f, PLACE_ROOF)).toBe(true);
    expect(hasPlace(f, PLACE_FUTON)).toBe(false);
  });

  it("0 → 0", () => {
    expect(expandPlaceFlags(0n)).toBe(0n);
  });
});
