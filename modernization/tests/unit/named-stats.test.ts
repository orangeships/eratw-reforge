import { describe, it, expect } from "vitest";
import {
  getNamedStat,
  getRebellionBrand,
  seedRebellionBrand,
  seedNamedStats,
  buildSeededMasterState,
  NAMED_STAT_KEYS,
} from "../../runtime/state/index.js";
import { emptyCharaSlotState } from "../../runtime/state/index.js";

describe("named-stats accessor (4.5I — real-variable bridge)", () => {
  it("exposes the status-bar stat keys (体/気/酒/TSP/精)", () => {
    // F-1d-1 — 酒 (酒気, BASE:15) added between 気力 and TSP, faithful to
    // eraTW's status line `体(N)气(N)酒(N)精(N)`.
    expect([...NAMED_STAT_KEYS]).toEqual(["体力", "気力", "酒", "TSP", "精力"]);
  });

  it("reads 0 from an empty CharaSlotState (MAXBASE unset → fallback max)", () => {
    // 体力 fallback max is now 2000 (CSV 基礎 scale), not 100.
    expect(getNamedStat(emptyCharaSlotState(), "体力")).toEqual({ value: 0, max: 2000 });
  });

  it("returns {0,0} for an unknown stat name", () => {
    expect(getNamedStat(emptyCharaSlotState(), "未知")).toEqual({ value: 0, max: 0 });
  });

  it("seedNamedStats writes values readable back by name", () => {
    const s = seedNamedStats(emptyCharaSlotState(), { 体力: 50, 精力: 7 });
    expect(getNamedStat(s, "体力").value).toBe(50);
    expect(getNamedStat(s, "精力").value).toBe(7);
    expect(getNamedStat(s, "気力").value).toBe(0);
  });

  it("getNamedStat reads the real MAXBASE cap, not a flat 100 (P-3 fix)", () => {
    // An NPC with real CSV stats: 体力 2000 / MAXBASE 2000 must report max
    // 2000, not the old hardcoded 100 (which overflowed the bar).
    const s = emptyCharaSlotState();
    s.BASE[0] = 2000;
    s.MAXBASE[0] = 2000;
    expect(getNamedStat(s, "体力")).toEqual({ value: 2000, max: 2000 });
  });

  it("getNamedStat clamps a negative current value to 0 for display (P-3)", () => {
    const s = emptyCharaSlotState();
    s.BASE[0] = -150; // driven negative by a DOWNBASE
    s.MAXBASE[0] = 2000;
    expect(getNamedStat(s, "体力").value).toBe(0);
  });

  it("buildSeededMasterState seeds the real upstream new-game values", () => {
    // NEWGAME_MAKE.ERB:22-28 — 体力/気力 2000/2000, TSP 100/100, 精力 0/0.
    const s = buildSeededMasterState();
    expect(getNamedStat(s, "体力")).toEqual({ value: 2000, max: 2000 });
    expect(getNamedStat(s, "気力")).toEqual({ value: 2000, max: 2000 });
    expect(getNamedStat(s, "TSP")).toEqual({ value: 100, max: 100 });
    // 精力 starts 0/0 (grows via 精力強化); MAXBASE unset → fallback max 100.
    expect(getNamedStat(s, "精力")).toEqual({ value: 0, max: 100 });
  });
});
describe("named-stats -- rebellion-brand accessor (kuchiku-mark, 2026-07-09)", () => {
  it("returns {0, 3} on an empty slot (tier 0 hides the chip)", () => {
    expect(getRebellionBrand(emptyCharaSlotState())).toEqual({ tier: 0, max: 3 });
  });

  it("reads MARK[3] verbatim when seeded", () => {
    const s = emptyCharaSlotState();
    s.MARK ??= {};
    s.MARK[3] = 1;
    expect(getRebellionBrand(s)).toEqual({ tier: 1, max: 3 });
    s.MARK[3] = 3;
    expect(getRebellionBrand(s)).toEqual({ tier: 3, max: 3 });
  });

  it("clamps anomalous values (negative and > 3) to the legal 0..3 range", () => {
    const s = emptyCharaSlotState();
    s.MARK ??= {};
    s.MARK[3] = -5;
    expect(getRebellionBrand(s).tier).toBe(0);
    s.MARK[3] = 9;
    expect(getRebellionBrand(s).tier).toBe(3);
  });

  it("seedRebellionBrand mutates + returns; clamps tier to 0..3", () => {
    const s = emptyCharaSlotState();
    const r = seedRebellionBrand(s, 2);
    expect(r).toBe(s);
    expect(s.MARK[3]).toBe(2);
    seedRebellionBrand(s, 99);
    expect(s.MARK[3]).toBe(3);
    seedRebellionBrand(s, -1);
    expect(s.MARK[3]).toBe(0);
  });
});

