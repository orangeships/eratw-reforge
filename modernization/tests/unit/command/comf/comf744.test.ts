/**
 * Phase 7 — `comf744 バイブ(慰)` tests.
 *
 * Pins the faithful core (ERB COMF744.ERB):
 *   - master SOURCE: 快Ｖ 250, 苦痛 50, 露出 20, 逸脱 40, 反感 40
 *   - Virgin penalty (処女==1): 苦痛 +2000, 反感 +3000
 *   - 再生処女 (処女==2): 苦痛 +500, 反感 +1000
 *   - 鬱屈 +40 if 自己愛<0 || 抵抗
 *   - body: EXP[道具使用経験]++, EXP[Ｖ経験]++, CFLAG[347]++
 *   - body (処女==1, bit3 not set): EXP[異常経験]++, CFLAG[3] |= 8
 *   - downbase: 体力 30, 気力 100
 *   - timeCost: 5
 *   - requiresTarget: false
 *   - DEFERRED: TEQUIP toggle (振動棒), PAIN_CHECK_V, EQUIP_COM744 continuation
 */

import { describe, it, expect } from "vitest";
import { BASE_ID, EXP_ID, SOURCE_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf744Def } from "../../../../runtime/command/comf/defs/comf744.js";

describe("comf744 (バイブ(慰))", () => {
  it("requiresTarget: false", () => {
    expect(comf744Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf744Def.timeCost).toBe(5);
  });

  it("downbase: 体力 30, 気力 100", () => {
    expect(comf744Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 100,
    });
  });

  it("buildSources: base values (no virgin)", () => {
    const c = makeComfCtx();
    const s = comf744Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(250);
    expect(s[SOURCE_ID.苦痛]).toBe(50);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(40);
    expect(s[SOURCE_ID.反感]).toBe(40);
  });

  it("virgin penalty: 処女==1 → 苦痛 +2000, 反感 +3000", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    const s = comf744Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(2050); // 50 + 2000
    expect(s[SOURCE_ID.反感]).toBe(3040); // 40 + 3000
  });

  it("再生処女: 処女==2 → 苦痛 +500, 反感 +1000", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 2;
    const s = comf744Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(550); // 50 + 500
    expect(s[SOURCE_ID.反感]).toBe(1040); // 40 + 1000
  });

  it("鬱屈 +40 when 自己愛<0", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf744Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(40);
  });

  it("鬱屈 +40 when 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf744Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(40);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = 0;
    const s = comf744Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: CFLAG[347]++, EXP[道具使用経験]++, EXP[Ｖ経験]++", () => {
    const c = makeComfCtx();
    comf744Def.body!(c);
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
  });

  it("body: virgin anomaly — EXP[異常経験]++ and SETBIT CFLAG[3] bit 3", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    c.master.state.CFLAG[3] = 0; // bit 3 clear
    comf744Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.異常経験]).toBe(1);
    expect(c.master.state.CFLAG[3] & 8).toBe(8); // bit 3 set
    // also check the other writes
    expect(c.master.state.CFLAG[347]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
  });

  it("body: virgin anomaly NOT triggered when CFLAG[3] bit 3 already set", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 1;
    c.master.state.CFLAG[3] = 8; // bit 3 already set
    comf744Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.異常経験]).toBeUndefined();
    // CFLAG[3] should still be 8 (no change to bit 3)
    expect(c.master.state.CFLAG[3]).toBe(8);
  });

  it("body: virgin anomaly NOT triggered when not virgin", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.処女] = 0;
    c.master.state.CFLAG[3] = 0;
    comf744Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.異常経験]).toBeUndefined();
    expect((c.master.state.CFLAG[3] ?? 0) & 8).toBe(0);
  });
});
