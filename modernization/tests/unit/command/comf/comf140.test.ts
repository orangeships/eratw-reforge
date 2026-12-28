/**
 * COMF140 イラマチオ — test pinning the def constants (local-model batch 01, task 04).
 */
import { describe, it, expect } from "vitest";
import { comf140Def } from "../../../../runtime/command/comf/defs/comf140.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF140 イラマチオ — ComfDef params", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf140Def.commandNo).toBe(140);
    expect(comf140Def.timeCost).toBe(0);
    expect(comf140Def.greatThreshold).toBe(0);
    expect(comf140Def.failThreshold).toBe(101);
  });

  it("buildSources：基础 SOURCE map", () => {
    expect(comf140Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.達成]: 500,
      [SOURCE_ID.苦痛]: 200,
      [SOURCE_ID.屈従]: 1500,
      [SOURCE_ID.逸脱]: 700,
      [SOURCE_ID.反感]: 700,
      [SOURCE_ID.不潔]: 100,
    });
  });

  it("鬱屈：自己愛<0 时追加 鬱屈", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf140Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("buildMasterSources：默认 舌=0 → 快Ｃ=110", () => {
    expect(comf140Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 110,
    });
  });

  it("body：BASE drain + EXP 口淫経験", () => {
    const c = makeComfCtx({});
    comf140Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-150);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-200);
    expect(c.t.state.EXP[EXP_ID.口淫経験]).toBe(1);
  });
});
