/**
 * Phase 7 — COMF305 膝枕してもらう. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, favorBias, params,
 * body marker) read from `COMF305 膝枕してもらう.ERB`. The shared
 * SOURCE→PALAM→好感 settlement is covered by the talk/headpat
 * integration tests, not here.
 */

import { describe, it, expect } from "vitest";
import { comf305Def } from "../../../../runtime/command/comf/defs/comf305.js";
import { MUL_NONE, type OutcomeMul } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

const TCVAR_HIZAMAKURA = 310;

const MUL_JOUAI: OutcomeMul = { great: 1.5, fail: 0.5 };
const MUL_JUDOU: OutcomeMul = { great: 2.0, fail: 0.5 };
const MUL_ROSHUTSU: OutcomeMul = { great: 1.8, normal: 0.9, fail: 0.4 };

describe("COMF305 膝枕してもらう — ComfDef", () => {
  it("params match the ERB outcome roll (RAND:110, great<=9, fail>=90, TIME+=20)", () => {
    expect(comf305Def.commandNo).toBe(305);
    expect(comf305Def.timeCost).toBe(20);
    expect(comf305Def.maxRoll).toBe(110);
    expect(comf305Def.greatThreshold).toBe(10);
    expect(comf305Def.failThreshold).toBe(90);
  });

  it("downbase drains master 気力 50 (target 気力 100 written in body)", () => {
    expect(comf305Def.downbase).toEqual({ [BASE_ID.気力]: 50 });
  });

  it("buildSources for a clean target (all ABL/CFLAG 0, outcome 0)", () => {
    const c = makeComfCtx({});
    // 親密0 (<=1): 情愛 += 0; 露出 += 55 base only; 好感0 (<=500):
    //   情愛 += trunc(0/2)=0; 恭順 = trunc(0/5)=0
    expect(comf305Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 170,    // 170 + 0
      [SOURCE_ID.受動]: 120,    // 120 + 240*0
      [SOURCE_ID.反感]: 50,     // base; outcome 0 → no +150
      [SOURCE_ID.露出]: 55,
    });
  });

  it("buildSources with 親密6/欲望4/従順2/好感度600 (mid bracket)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 6, [ABL_ID.欲望]: 4, [ABL_ID.従順]: 2 },
      cflag: { 2: 600 },
    });
    // 親密6 (<=8): 情愛 += 600 + 6*30=780; 露出 += 200 + 4*10=240 → 295
    // 好感600 (<=5000): 恭順 = 150 + trunc(600/20)=150+30=180;
    //   情愛 += 400 + trunc(100/5)=400+20=420; 歓楽 = 400 + trunc(100/4)=425
    // 受動: 120 + 240*2 = 600
    // 情愛: 170 + 780 + 420 = 1370
    expect(comf305Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 1370,
      [SOURCE_ID.受動]: 600,
      [SOURCE_ID.反感]: 50,
      [SOURCE_ID.露出]: 295, // 55 + 240
      [SOURCE_ID.恭順]: 180,
      [SOURCE_ID.歓楽]: 425,
    });
  });

  it("buildSources on 失敗: 反感 += 150", () => {
    const c = makeComfCtx({ outcome: -1 });
    expect(comf305Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 170,
      [SOURCE_ID.受動]: 120,
      [SOURCE_ID.反感]: 200, // 50 + 150
      [SOURCE_ID.露出]: 55,
    });
  });

  it("buildSources with 好感度=300 (still <=500 arm)", () => {
    const c = makeComfCtx({ cflag: { 2: 300 } });
    // 情愛 += trunc(300/2)=150; 恭順 = trunc(300/5)=60
    expect(comf305Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 320, // 170 + 150
      [SOURCE_ID.受動]: 120,
      [SOURCE_ID.反感]: 50,
      [SOURCE_ID.露出]: 55,
      [SOURCE_ID.恭順]: 60,
    });
  });

  it("buildSources with 好感度=8000 (>5000 arm)", () => {
    const c = makeComfCtx({ cflag: { 2: 8000 } });
    // 恭順 = 400 + trunc(8000/100)=400+80=480
    // 情愛 += 1200 + trunc(3000/7)=1200+428=1628
    // 歓楽 = 1200 + trunc(3000/4)=1200+750=1950
    // 情愛: 170 + 1628 = 1798
    expect(comf305Def.buildSources(c)).toEqual({
      [SOURCE_ID.情愛]: 1798,
      [SOURCE_ID.受動]: 120,
      [SOURCE_ID.反感]: 50,
      [SOURCE_ID.露出]: 55,
      [SOURCE_ID.恭順]: 480,
      [SOURCE_ID.歓楽]: 1950,
    });
  });

  it("outcome multipliers: 情愛/受動/露出 scaled; 恭順/歓楽/反感 MUL_NONE", () => {
    expect(comf305Def.outcomeMul?.[SOURCE_ID.情愛]).toEqual(MUL_JOUAI);
    expect(comf305Def.outcomeMul?.[SOURCE_ID.受動]).toEqual(MUL_JUDOU);
    expect(comf305Def.outcomeMul?.[SOURCE_ID.露出]).toEqual(MUL_ROSHUTSU);
    expect(comf305Def.outcomeMul?.[SOURCE_ID.恭順]).toBe(MUL_NONE);
    expect(comf305Def.outcomeMul?.[SOURCE_ID.歓楽]).toBe(MUL_NONE);
    expect(comf305Def.outcomeMul?.[SOURCE_ID.反感]).toBe(MUL_NONE);
  });

  it("favorBias: 好感度 penalty brackets (clean=-3, mid=0)", () => {
    expect(comf305Def.favorBias?.(makeComfCtx({}))).toBe(-3); // 好感0
    expect(comf305Def.favorBias?.(makeComfCtx({ cflag: { 2: 600 } }))).toBe(0);
  });

  it("body: target 気力 -= 100 and 膝枕時刻 marker = 1440*DAY + TIME = tickValue", () => {
    // tickValue IS the absolute minute (day 2, 00:20). Marker equals it; the
    // old inconsistent tickValue=20 / dayIndex=2 hid the double-count.
    const c = makeComfCtx({ tickValue: 1440 * 2 + 20, dayIndex: 2 });
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf305Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
    expect(c.t.state.TCVAR[TCVAR_HIZAMAKURA]).toBe(1440 * 2 + 20);
  });
});
