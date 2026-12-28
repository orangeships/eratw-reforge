/**
 * Phase 7 — COMF336 膝枕する. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, outcome multipliers,
 * params, body side-writes) read from `COMF336 膝枕する.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 */
import { describe, it, expect } from "vitest";
import { comf336Def, comf336HandlerEntry } from "../../../../runtime/command/comf/defs/comf336.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF336 膝枕する — ComfDef", () => {
  // -------------------------------------------------------------------
  // Params
  // -------------------------------------------------------------------
  it("params use the upstream base 20 minutes plus 20 on 大成功", () => {
    expect(comf336Def.commandNo).toBe(336);
    const timeCost = comf336Def.timeCost;
    expect(typeof timeCost).toBe("function");
    if (typeof timeCost === "function") {
      expect(timeCost(makeComfCtx({ outcome: 0 }))).toBe(20);
      expect(timeCost(makeComfCtx({ outcome: -1 }))).toBe(20);
      expect(timeCost(makeComfCtx({ outcome: 1 }))).toBe(40);
    }
    // Default roll: maxRoll 100 (not overridden), greatThreshold 5, failThreshold 90.
    // Complex RAND:LOCAL with TALENT/BASE inputs deferred (hasRand=false).
    expect(comf336Def.maxRoll).toBeUndefined(); // defaults to 100
    expect(comf336Def.greatThreshold).toBeUndefined(); // defaults to 5
    expect(comf336Def.failThreshold).toBeUndefined(); // defaults to 90
  });

  it("downbase: master 気力 100 (ERB DOWNBASE:MASTER:気力+=100)", () => {
    const d = comf336Def.downbase;
    expect(typeof d === "function" ? d(makeComfCtx({})) : d).toEqual({ [BASE_ID.気力]: 100 });
  });

  // -------------------------------------------------------------------
  // buildSources — clean target
  // -------------------------------------------------------------------
  it("buildSources for a clean target (all ABL/CFLAG 0, outcome 0)", () => {
    const c = makeComfCtx({ outcome: 0 });
    expect(comf336Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 250,  // fixed 250 + 親密0*25
      [SOURCE_ID.受動]: 150,  // 150 + 300*0
      [SOURCE_ID.反感]: 150,  // fixed 150 (no fail bonus)
    });
  });

  it("buildSources on failure adds 反感 +150 (ERB lines 65-66)", () => {
    const c = makeComfCtx({ outcome: -1 });
    expect(comf336Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 250,
      [SOURCE_ID.受動]: 150,
      [SOURCE_ID.反感]: 300, // 150 + 150 fail bonus
    });
  });

  // -------------------------------------------------------------------
  // buildSources — 親密 brackets
  // -------------------------------------------------------------------
  it("buildSources with 親密4 / 従順2 (親密 ≤5 bracket)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 4, [ABL_ID.従順]: 2 },
      outcome: 0,
    });
    expect(comf336Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 350,  // 250 + 4*25 = 100 → 350
      [SOURCE_ID.受動]: 750,  // 150 + 300*2 = 750
      [SOURCE_ID.反感]: 150,
    });
  });

  it("buildSources with 親密7 / 従順3 / 欲望2 (親密 ≤8 bracket)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 7, [ABL_ID.従順]: 3, [ABL_ID.欲望]: 2 },
      outcome: 0,
    });
    expect(comf336Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 1060,   // 250 + 600 + 7*30 = 810 → 1060
      [SOURCE_ID.受動]: 1050,   // 150 + 300*3 = 1050
      [SOURCE_ID.反感]: 150,
      [SOURCE_ID.露出]: 230,    // 200 + 2*15 = 230
    });
  });

  it("buildSources with 親密10 / 従順2 / 欲望3 (親密 ≤11 bracket)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 10, [ABL_ID.従順]: 2, [ABL_ID.欲望]: 3 },
      outcome: 0,
    });
    expect(comf336Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 1350,   // 250 + 800 + 10*30 = 1100 → 1350
      [SOURCE_ID.受動]: 750,    // 150 + 300*2 = 750
      [SOURCE_ID.反感]: 150,
      [SOURCE_ID.恭順]: 400,    // 10*40 = 400
      [SOURCE_ID.露出]: 360,    // 300 + 3*20 = 360
    });
  });

  it("buildSources with 親密12 / 従順1 / 欲望4 (親密 >11 bracket)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 12, [ABL_ID.従順]: 1, [ABL_ID.欲望]: 4 },
      outcome: 0,
    });
    expect(comf336Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 1730,   // 250 + 1000 + 12*40 = 1480 → 1730
      [SOURCE_ID.受動]: 450,    // 150 + 300*1 = 450
      [SOURCE_ID.反感]: 150,
      [SOURCE_ID.恭順]: 600,    // 12*50 = 600
      [SOURCE_ID.露出]: 800,    // 700 + 4*25 = 800
    });
  });

  // -------------------------------------------------------------------
  // outcomeMul
  // -------------------------------------------------------------------
  it("outcome multipliers: 情愛 {1.50/0.50}, 受動 {2.00/0.50}, 露出 {1.80/0.40}, 反感/恭順 MUL_NONE", () => {
    expect(comf336Def.outcomeMul?.[SOURCE_ID.情愛]).toEqual({ great: 1.50, fail: 0.50 });
    expect(comf336Def.outcomeMul?.[SOURCE_ID.受動]).toEqual({ great: 2.00, fail: 0.50 });
    expect(comf336Def.outcomeMul?.[SOURCE_ID.露出]).toEqual({ great: 1.80, normal: 0.90, fail: 0.40 });
    expect(comf336Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NONE);
    expect(comf336Def.outcomeMul?.[SOURCE_ID.恭順]).toBe(MUL_NONE);
  });

  // -------------------------------------------------------------------
  // body — side writes
  // -------------------------------------------------------------------
  it("body records the global TFLAG at the post-clock endpoint", () => {
    // tickValue IS the absolute minute (day 2, 00:10). Old inconsistent
    // tickValue=10 / dayIndex=2 hid the double-count (oracle 9912).
    const c = makeComfCtx({ tickValue: 1440 * 2 + 10, dayIndex: 2, outcome: 0 });
    c.next.time.tickValue = 1440 * 2 + 26; // factory-applied One-Minute-Man net +16
    comf336Def.body?.(c);
    expect(c.next.time.tickValue).toBe(1440 * 2 + 26);
    expect(getTflag(c.next, TFLAG_ID.膝枕した)).toBe(1440 * 2 + 26);
    expect(c.t.state.TCVAR[310]).toBeUndefined();
  });

  it.each([0, -1] as const)("charges the listener 50 will on tier %i", outcome => {
    const c = makeComfCtx({ outcome });
    const cost = comf336Def.targetDownbase;
    expect(typeof cost === "function" ? cost(c)[BASE_ID.気力] : cost?.[BASE_ID.気力]).toBe(50);
  });

  it.each([false, true])("settles great-result recovery or existing AI costs once (AI=%s)", ai => {
    const c = makeComfCtx({ abl: { [ABL_ID.親密]: 20 }, tickValue: 600 });
    c.ctx.state.aiPresentationActive = ai;
    for (const who of [c.master, c.t]) for (const id of [BASE_ID.体力, BASE_ID.気力]) {
      who.state.BASE[id] = 500;
      who.state.MAXBASE[id] = 1000;
    }
    const r = comf336HandlerEntry.handler({
      ...c.ctx, commandNo: 336, rng: { ...c.ctx.rng, int: () => ai ? 0 : 121 },
    });
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(ai ? 350 : 650);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(ai ? 150 : 750);
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(ai ? 350 : 450);
    expect(getTflag(r.state, TFLAG_ID.情緒BONUS)).toBe(ai ? 0 : 50);
    expect(r.state.time.tickValue).toBe(640);
  });

  it("legacy AI body applies 大成功 extra BASE effects without mutating the clock directly", () => {
    // day 1, 00:10 → tickValue = 1440+10 = 1450 (consistent absolute minute).
    const c = makeComfCtx({ tickValue: 1440 * 1 + 10, dayIndex: 1, outcome: 1 });
    c.next.aiPresentationActive = true;
    c.next.time.tickValue = 1440 * 1 + 50; // factory-applied +40 before body
    comf336Def.body?.(c);

    // The complete +40 minutes are owned by the factory's clock advance.
    expect(c.next.time.tickValue).toBe(1440 * 1 + 50);

    // Target: normal 気力-50 + great extra 気力-300 = -350
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-350);
    // Target: great extra 体力-150
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-150);

    // Master: great extra 気力-50
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(-50);

    // The global timestamp records the command's current post-clock endpoint.
    expect(getTflag(c.next, TFLAG_ID.膝枕した)).toBe(1440 * 1 + 50);
  });

  it("declares the upstream global 45-minute cooldown", () => {
    expect(comf336Def.gate?.tflagCooldown).toEqual({
      tflagId: TFLAG_ID.膝枕した,
      minutes: 45,
    });
  });
});
