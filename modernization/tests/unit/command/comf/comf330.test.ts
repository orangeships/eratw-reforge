/**
 * Phase 7 — COMF330 スカートをめくる. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (params, buildSources, favor-driven
 * downbase) read from `COMF330 スカートをめくる.ERB`. The favor-driven
 * outcome bifurcation is documented as C-tier DEFERRED — see the def's
 * docstring.
 */

import { describe, it, expect } from "vitest";
import { comf330Def } from "../../../../runtime/command/comf/defs/comf330.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { ABL_ID, BASE_ID, SOURCE_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF330 スカートをめくる — ComfDef", () => {
  it("params: no factory roll (great=0, fail=100), TIME+=5", () => {
    expect(comf330Def.commandNo).toBe(330);
    expect(comf330Def.timeCost).toBe(5);
    expect(comf330Def.greatThreshold).toBe(0);
    expect(comf330Def.failThreshold).toBe(100);
  });

  it("downbase (favor-driven): favor<=100 → MASTER:体力 += 戦闘能力*100", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.战斗能力]: 2 },
      cflag: { 2: 50 },
    });
    expect(comf330Def.downbase!(c)).toEqual({ [BASE_ID.体力]: 200 });
  });

  it("downbase (favor-driven): favor<=1000 → MASTER:体力 += 戦闘能力*30", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.战斗能力]: 3 },
      cflag: { 2: 500 },
    });
    expect(comf330Def.downbase!(c)).toEqual({ [BASE_ID.体力]: 90 });
  });

  it("downbase (favor-driven): favor>1000 → no extra drain", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.战斗能力]: 5 },
      cflag: { 2: 3000 },
    });
    expect(comf330Def.downbase!(c)).toEqual({});
  });

  it("buildSources with low favor (no SELECTCASE arm hit, just fixed bases)", () => {
    const c = makeComfCtx({ cflag: { 2: 50 } });
    expect(comf330Def.buildSources(c)).toEqual({
      [SOURCE_ID.露出]: 300,
      [SOURCE_ID.反感]: 700,
      [SOURCE_ID.受動]: 100,
      [SOURCE_ID.征服]: 100,
    });
  });

  it("buildSources with 好感度=2000 (1000-3000 arm: 情愛 += 20, 反感 -= 親密*10)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 5 },
      cflag: { 2: 2000 },
    });
    // 情愛 += trunc(2000/100)=20
    // 反感 -= 5*10=50 → 650
    expect(comf330Def.buildSources(c)).toEqual({
      [SOURCE_ID.露出]: 300,
      [SOURCE_ID.反感]: 650,
      [SOURCE_ID.受動]: 100,
      [SOURCE_ID.征服]: 100,
      [SOURCE_ID.情愛]: 20,
    });
  });

  it("buildSources with 好感度=4000 (3001-5000 arm)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 4, [ABL_ID.従順]: 2, [ABL_ID.施虐属性]: 1 },
      cflag: { 2: 4000 },
    });
    // 情愛 += 100 + trunc((4000-500)/5) = 100+700=800
    // 歓楽 += 100 + trunc((4000-500)/4) = 100+875=975
    // 欲情 += 4*10=40
    // 露出 += 4*15=60 → 360
    // 反感 -= 4*15=60 → 640
    // 受動: 100 + 150*2 = 400
    // 征服: 100 + 150*1 = 250
    expect(comf330Def.buildSources(c)).toEqual({
      [SOURCE_ID.露出]: 360,
      [SOURCE_ID.反感]: 640,
      [SOURCE_ID.受動]: 400,
      [SOURCE_ID.征服]: 250,
      [SOURCE_ID.情愛]: 800,
      [SOURCE_ID.歓楽]: 975,
      [SOURCE_ID.欲情]: 40,
    });
  });

  it("buildSources with 好感度=8000, !恋慕 (>5000 else branch)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 5 },
      cflag: { 2: 8000 },
    });
    // 情愛 += 500 + trunc((8000-5000)/7) = 500+428=928
    // 歓楽 += 500 + trunc((8000-5000)/4) = 500+750=1250
    // !恋慕: 欲情 += 5*15=75; 露出 += 5*20=100 → 400; 反感 -= 5*25=125 → 575
    expect(comf330Def.buildSources(c)).toEqual({
      [SOURCE_ID.露出]: 400,
      [SOURCE_ID.反感]: 575,
      [SOURCE_ID.受動]: 100,
      [SOURCE_ID.征服]: 100,
      [SOURCE_ID.情愛]: 928,
      [SOURCE_ID.歓楽]: 1250,
      [SOURCE_ID.欲情]: 75,
    });
  });

  it("buildSources with 好感度=8000, 恋慕 (>5000 lover branch)", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 5 },
      cflag: { 2: 8000 },
      talent: { [TALENT_ID.恋慕]: 1 },
    });
    // 恋慕: 欲情 += 5*20=100; 露出 += 5*30=150 → 450; 反感 -= 5*40=200 → 500
    expect(comf330Def.buildSources(c)).toEqual({
      [SOURCE_ID.露出]: 450,
      [SOURCE_ID.反感]: 500,
      [SOURCE_ID.受動]: 100,
      [SOURCE_ID.征服]: 100,
      [SOURCE_ID.情愛]: 928,
      [SOURCE_ID.歓楽]: 1250,
      [SOURCE_ID.欲情]: 100,
    });
  });

  it("outcome multipliers: all MUL_NONE (no factory-driven outcome scaling)", () => {
    for (const id of [
      SOURCE_ID.露出,
      SOURCE_ID.反感,
      SOURCE_ID.受動,
      SOURCE_ID.征服,
      SOURCE_ID.情愛,
      SOURCE_ID.歓楽,
      SOURCE_ID.欲情,
    ]) {
      expect(comf330Def.outcomeMul?.[id]).toBe(MUL_NONE);
    }
  });
});
