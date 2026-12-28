/**
 * Phase 7A — COMF302 スキンシップ. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, favorBias, params,
 * body marker) read from `COMF302 スキンシップ.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by talk/headpat, not here.
 */

import { describe, it, expect } from "vitest";
import { comf302Def } from "../../../../runtime/command/comf/defs/comf302.js";
import { MUL_NONE, MUL_PLEASURE, MUL_POSITIVE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, SOURCE_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF302 スキンシップ — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:100, great<=9, fail>=90, TIME+=10)", () => {
    expect(comf302Def.commandNo).toBe(302);
    expect(comf302Def.timeCost).toBe(10);
    expect(comf302Def.maxRoll).toBe(100);
    expect(comf302Def.greatThreshold).toBe(10); // roll <= 9
    expect(comf302Def.failThreshold).toBe(90);
  });

  it("buildSources for a clean target (all ABL/CFLAG 0)", () => {
    const c = makeComfCtx({});
    expect(comf302Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.露出]: 20,
      [SOURCE_ID.反感]: 50,
      [SOURCE_ID.受動]: 100,
      [SOURCE_ID.征服]: 100,
    });
  });

  it("buildSources with 親密4 / 従順2 / 施虐属性1 / 好感度600", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 4, [ABL_ID.従順]: 2, [ABL_ID.施虐属性]: 1 },
      cflag: { 2: 600 }, // CFLAG:好感度
    });
    expect(comf302Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 1233, // 100 + (400+4*50=600) + (500 + trunc(100/3)=533)
      [SOURCE_ID.情愛]: 620, //  100 + (400+4*30=520)
      [SOURCE_ID.露出]: 20,
      [SOURCE_ID.反感]: 50,
      [SOURCE_ID.受動]: 500, //  100 + 200*2
      [SOURCE_ID.征服]: 300, //  100 + 200*1
    });
  });

  it("outcome multipliers: 歓楽 pleasure, 情愛/受動/征服 positive, 露出/反感 flat", () => {
    expect(comf302Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_PLEASURE);
    expect(comf302Def.outcomeMul?.[SOURCE_ID.情愛]).toBe(MUL_POSITIVE);
    expect(comf302Def.outcomeMul?.[SOURCE_ID.受動]).toBe(MUL_POSITIVE);
    expect(comf302Def.outcomeMul?.[SOURCE_ID.征服]).toBe(MUL_POSITIVE);
    expect(comf302Def.outcomeMul?.[SOURCE_ID.露出]).toBe(MUL_NONE);
    expect(comf302Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NONE);
  });

  it("favorBias: 親密/好感 penalty brackets (clean → -6, mid → 0)", () => {
    expect(comf302Def.favorBias?.(makeComfCtx({}))).toBe(-6); // 親密0(-3) + 好感0(-3)
    expect(
      comf302Def.favorBias?.(makeComfCtx({ abl: { [ABL_ID.親密]: 4 }, cflag: { 2: 600 } })),
    ).toBe(0);
  });

  it("body writes the 身体接触時刻 marker = 1440*DAY + TIME = tickValue", () => {
    // tickValue IS the absolute minute (day 2, 00:10 → 2*1440+10). The marker
    // equals it directly — the old test used an inconsistent tickValue=10 with
    // dayIndex=2, which hid the double-count bug (oracle 9912 caught it).
    const c = makeComfCtx({ tickValue: 1440 * 2 + 10, dayIndex: 2 });
    comf302Def.body?.(c);
    expect(c.t.state.TCVAR[TCVAR_ID.身体接触時刻]).toBe(1440 * 2 + 10);
  });
});
