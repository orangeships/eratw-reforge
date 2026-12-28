/**
 * Phase 7 — COMF416 演奏する (perform music). Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, masterAbility scaling,
 * tequipMul talent modifiers, body side-writes) read from
 * `COMF416 演奏する.ERB`. The shared SOURCE→PALAM→好感 settlement is
 * covered by integration tests, not here.
 */

import { describe, it, expect } from "vitest";
import { comf416Def } from "../../../../runtime/command/comf/defs/comf416.js";
import {
  MUL_PLEASURE,
  MUL_POSITIVE,
} from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, SOURCE_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF416 演奏する — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:100, great<10, fail>=90, TIME+=30)", () => {
    expect(comf416Def.commandNo).toBe(416);
    expect(comf416Def.timeCost).toBe(30);
    expect(comf416Def.maxRoll).toBe(100);
    // ERB: LOCAL:2 = 9 + ABL:MASTER:音楽技能 → base = 10 when skill=0
    // Dynamic greatThreshold is DEFERRED; static base = 10.
    expect(comf416Def.greatThreshold).toBe(10);
    // ERB: LOCAL:1 = 90 + GET_SUCCESS_RATE()/5, deferred → 90
    expect(comf416Def.failThreshold).toBe(90);
  });

  it("master downbase: 体力=300, 気力=300 (ERB 155-156)", () => {
    expect(comf416Def.downbase).toEqual({
      [BASE_ID.体力]: 300,
      [BASE_ID.気力]: 300,
    });
  });

  it("buildSources for a clean target (all ABL 0, no talents)", () => {
    const c = makeComfCtx({});
    const sources = comf416Def.buildSources(c);
    // SOURCE:歓楽 = 700 + 0*300 + 0*50 = 700
    // SOURCE:征服 = 100 * (0+1) + 0*30 = 100
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 700,
      [SOURCE_ID.征服]: 100,
    });
  });

  it("buildSources with master音楽技能=3, target親密=5 (no music talent)", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.音楽技能]: 3 },
      abl: { [ABL_ID.親密]: 5 },
    });
    const sources = comf416Def.buildSources(c);
    // 歓楽 = 700 + 3*300 + 5*50 = 700 + 900 + 250 = 1850
    // 征服 = 100*(3+1) + 5*30 = 400 + 150 = 550
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 1850,
      [SOURCE_ID.征服]: 550,
    });
  });

  it("buildSources with master音楽技能=5, target親密=10 (no music talent)", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.音楽技能]: 5 },
      abl: { [ABL_ID.親密]: 10 },
    });
    const sources = comf416Def.buildSources(c);
    // 歓楽 = 700 + 5*300 + 10*50 = 700 + 1500 + 500 = 2700
    // 征服 = 100*(5+1) + 10*30 = 600 + 300 = 900
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 2700,
      [SOURCE_ID.征服]: 900,
    });
  });

  it("buildSources with target 音楽知識=1 (accompanying → 歓楽×2, 征服×1.5)", () => {
    // ACCOMPANY_ABLE requires: BASE:気力>=200, master音楽技能>=3, not working
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.音楽技能]: 4 },
      abl: { [ABL_ID.親密]: 0 },
      talent: { 161: 1 }, // 楽器知識
      cflag: { 325: 1 },  // 行动 != 5 (CFLAG_ID.行动 = 325)
    });
    // Need BASE:気力 >= 200 via CharaSlotState BASE
    c.t.state.BASE[BASE_ID.気力] = 250;
    const sources = comf416Def.buildSources(c);
    // 歓楽 = (700 + 4*300 + 0*50) * 2 = (700 + 1200) * 2 = 3800
    // 征服 = (100*(4+1) + 0*30) * 1.5 = 500 * 1.5 = 750
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 3800,
      [SOURCE_ID.征服]: 750,
    });
  });

  it("buildSources with target 音楽知識=2 (歌唱知識, accompanying → 歓楽×2)", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.音楽技能]: 3 },
      abl: { [ABL_ID.親密]: 2 },
      talent: { 161: 2 }, // 歌唱知識
      cflag: { 325: 0 },  // 行动 != 5 (CFLAG_ID.行动 = 325)
    });
    c.t.state.BASE[BASE_ID.気力] = 300;
    const sources = comf416Def.buildSources(c);
    // 歓楽 = (700 + 3*300 + 2*50) * 2 = (700 + 900 + 100) * 2 = 3400
    // 征服 = (100*(3+1) + 2*30) = 400 + 60 = 460
    //   master音楽技能(3) >= target音楽技能(0)? yes → ×1.5 → 690
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 3400,
      [SOURCE_ID.征服]: 690,
    });
  });

  it("buildSources with target 音楽知識=3 (舞踏知識, accompanying → 歓楽×2)", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.音楽技能]: 5 },
      abl: { [ABL_ID.親密]: 0 },
      talent: { 161: 3 }, // 舞踏知識
      cflag: { 325: 1 }, // 行动 != 5 (CFLAG_ID.行动 = 325)
    });
    c.t.state.BASE[BASE_ID.気力] = 250;
    const sources = comf416Def.buildSources(c);
    // 歓楽 = (700 + 5*300 + 0*50) * 2 = (700 + 1500) * 2 = 4400
    // 征服 = (100*(5+1) + 0*30) = 600
    //   master音楽技能(5) >= target音楽技能(0)? yes → ×1.5 → 900
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 4400,
      [SOURCE_ID.征服]: 900,
    });
  });

  it("buildSources: target has 音楽知識 but insufficient BASE for accompany → no bonus", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.音楽技能]: 4 },
      abl: { [ABL_ID.親密]: 0 },
      talent: { 161: 1 }, // 楽器知識
    });
    // BASE:気力 defaults to 0 → ACCOMPANY_ABLE fails
    const sources = comf416Def.buildSources(c);
    // 歓楽 = 700 + 4*300 + 0*50 = 1900 (NO ×2)
    // 征服 = 100*(4+1) + 0*30 = 500 (NO ×1.5)
    expect(sources).toEqual({
      [SOURCE_ID.歓楽]: 1900,
      [SOURCE_ID.征服]: 500,
    });
  });

  it("outcome multipliers: 歓楽 pleasure, 征服 positive", () => {
    expect(comf416Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf416Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_POSITIVE);
  });

  it("masterAbility: 音楽技能 table on SOURCE:歓楽", () => {
    const ma = comf416Def.masterAbility;
    expect(ma).toBeDefined();
    expect(ma!.ablId).toBe(ABL_ID.音楽技能); // 45
    expect(ma!.table).toEqual([0.10, 0.50, 1.00, 1.50, 2.00, 2.00]);
    expect(ma!.sourceIds).toEqual([SOURCE_ID.歓楽]);
  });

  it("tequipMul: TALENT:MASTER:音楽知識(all) → 歓楽 ×1.5", () => {
    const c = makeComfCtx({ masterAbl: {} });
    // Set master TALENT:音楽知識 = 1
    c.master.state.TALENT[161] = 1;
    const sources = { [SOURCE_ID.歓楽]: 1000 };
    comf416Def.tequipMul?.(c, sources);
    expect(sources[SOURCE_ID.歓楽]).toBe(1500); // 1000 * 1.5
  });

  it("tequipMul: TALENT:MASTER:音感==2 (絶対音感) → 歓楽 ×2.0", () => {
    const c = makeComfCtx({ masterAbl: {} });
    c.master.state.TALENT[162] = 2;
    const sources = { [SOURCE_ID.歓楽]: 1000 };
    comf416Def.tequipMul?.(c, sources);
    expect(sources[SOURCE_ID.歓楽]).toBe(2000);
  });

  it("tequipMul: TALENT:MASTER:音感==1 (音感) → 歓楽 ×1.5", () => {
    const c = makeComfCtx({ masterAbl: {} });
    c.master.state.TALENT[162] = 1;
    const sources = { [SOURCE_ID.歓楽]: 1000 };
    comf416Def.tequipMul?.(c, sources);
    expect(sources[SOURCE_ID.歓楽]).toBe(1500);
  });

  it("tequipMul: TALENT:MASTER:音感==-1 (音痴) → 歓楽 ×0.5", () => {
    const c = makeComfCtx({ masterAbl: {} });
    c.master.state.TALENT[162] = -1;
    const sources = { [SOURCE_ID.歓楽]: 1000 };
    comf416Def.tequipMul?.(c, sources);
    expect(sources[SOURCE_ID.歓楽]).toBe(500);
  });

  it("tequipMul: TALENT:MASTER:音楽知識 + 音感==2 compound (sequential)", () => {
    const c = makeComfCtx({ masterAbl: {} });
    c.master.state.TALENT[161] = 1; // 音楽知識
    c.master.state.TALENT[162] = 2;  // 絶対音感
    const sources = { [SOURCE_ID.歓楽]: 1000 };
    comf416Def.tequipMul?.(c, sources);
    // 1000 * 1.5 * 2.0 = 3000
    expect(sources[SOURCE_ID.歓楽]).toBe(3000);
  });

  it("tequipMul: no-op when SOURCE:歓楽 is absent", () => {
    const c = makeComfCtx({ masterAbl: {} });
    c.master.state.TALENT[161] = 1;
    const sources = { [SOURCE_ID.征服]: 500 };
    comf416Def.tequipMul?.(c, sources);
    expect(sources).toEqual({ [SOURCE_ID.征服]: 500 });
  });

  describe("body — per-target side writes", () => {
    it("always drains target 気力 by 100 (ERB 231)", () => {
      const c = makeComfCtx({ tickValue: 480, dayIndex: 1 });
      c.t.state.BASE[BASE_ID.気力] = 500;
      comf416Def.body?.(c);
      // 500 - 100 = 400
      expect(c.t.state.BASE[BASE_ID.気力]).toBe(400);
    });

    it("CASEELSE: grants EXP:演奏経験 when master音楽技能 <= target音楽技能", () => {
      const c = makeComfCtx({
        masterAbl: { [ABL_ID.音楽技能]: 2 },
        abl: { [ABL_ID.音楽技能]: 5 },
      });
      c.t.state.BASE[BASE_ID.気力] = 500;
      comf416Def.body?.(c);
      // master音楽技能(2) <= target(5) → EXP++
      expect(c.master.state.EXP[79]).toBe(1);
      // Per-target 気力 drain: 500-100 = 400
      expect(c.t.state.BASE[BASE_ID.気力]).toBe(400);
    });

    it("CASEELSE: grants EXP:演奏経験 when target has 音楽知識 (even if not accompanying)", () => {
      const c = makeComfCtx({
        talent: { 161: 1 }, // 楽器知識
      });
      c.t.state.BASE[BASE_ID.気力] = 500;
      // 気力 < 200 so doesn't accompany, but CASEELSE still fires
      comf416Def.body?.(c);
      expect(c.master.state.EXP[79]).toBe(1);
    });

    it("CASEELSE: no EXP when master音楽技能 > target音楽技能 and no 音楽知識 talent", () => {
      const c = makeComfCtx({
        masterAbl: { [ABL_ID.音楽技能]: 5 },
        abl: { [ABL_ID.音楽技能]: 2 },
      });
      c.t.state.BASE[BASE_ID.気力] = 500;
      comf416Def.body?.(c);
      // master(5) > target(2), no 音楽知識 → no EXP
      expect(c.master.state.EXP[79] ?? 0).toBe(0);
    });

    it("accompanying target (音楽知識=1): full BASE drain + TCVAR + EXP", () => {
      const c = makeComfCtx({
        masterAbl: { [ABL_ID.音楽技能]: 4 },
        abl: { [ABL_ID.音楽技能]: 2 },
        talent: { 161: 1 }, // 楽器知識
        tickValue: 2 * 1440 + 720, // day 2, 12:00 — tickValue IS the absolute minute
        dayIndex: 2,
      });
      c.t.state.BASE[BASE_ID.気力] = 500;
      c.t.state.BASE[BASE_ID.体力] = 500;
      comf416Def.body?.(c);

      // Per-target: -100, then -200 = total -300 from 気力
      expect(c.t.state.BASE[BASE_ID.気力]).toBe(200); // 500-100-200
      // Per-target: -100 from 体力
      expect(c.t.state.BASE[BASE_ID.体力]).toBe(400); // 500-100

      // TCVAR:演奏日時 = 1440*DAY + TIME = tickValue (absolute minute) = 3600
      expect(c.t.state.TCVAR[TCVAR_ID.演奏日時]).toBe(3600);
      // TCVAR:演奏参加 = 1
      expect(c.t.state.TCVAR[TCVAR_ID.演奏参加]).toBe(1);
      expect(c.master.state.EXP[79]).toBe(1);
      expect(c.t.state.EXP[79]).toBe(2);
    });

    it("accompanying target (音楽知識=2 歌唱知識): TCVAR:演奏参加=2, EXP:歌唱経験", () => {
      const c = makeComfCtx({
        masterAbl: { [ABL_ID.音楽技能]: 3 },
        talent: { 161: 2 }, // 歌唱知識
        tickValue: 60,
        dayIndex: 0,
      });
      c.t.state.BASE[BASE_ID.気力] = 500;
      c.t.state.BASE[BASE_ID.体力] = 500;
      comf416Def.body?.(c);

      expect(c.t.state.TCVAR[TCVAR_ID.演奏参加]).toBe(2); // 演奏参加=2
      expect(c.master.state.EXP[79]).toBe(1);
      expect(c.master.state.EXP[80] ?? 0).toBe(0);
      expect(c.t.state.EXP[80]).toBe(2);
    });

    it("accompanying target (音楽知識=3 舞踏知識): TCVAR:演奏参加=3, EXP:舞踏経験", () => {
      const c = makeComfCtx({
        masterAbl: { [ABL_ID.音楽技能]: 5 },
        talent: { 161: 3 }, // 舞踏知識
        tickValue: 100,
        dayIndex: 1,
      });
      c.t.state.BASE[BASE_ID.気力] = 500;
      c.t.state.BASE[BASE_ID.体力] = 500;
      comf416Def.body?.(c);

      expect(c.t.state.TCVAR[TCVAR_ID.演奏参加]).toBe(3); // 演奏参加=3
      expect(c.master.state.EXP[79]).toBe(1);
      expect(c.master.state.EXP[83] ?? 0).toBe(0);
      expect(c.t.state.EXP[83]).toBe(2);
    });
  });
});
