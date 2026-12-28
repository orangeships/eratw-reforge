/**
 * COMF79 小人オナホ — test pinning the def constants (local-model batch 01, task 03).
 */
import { describe, it, expect } from "vitest";
import { comf79Def } from "../../../../runtime/command/comf/defs/comf79.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF79 小人オナホ — ComfDef params", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf79Def.commandNo).toBe(79);
    expect(comf79Def.timeCost).toBe(0);
    expect(comf79Def.greatThreshold).toBe(0);
    expect(comf79Def.failThreshold).toBe(101);
  });

  it("buildSources：基础 SOURCE map", () => {
    expect(comf79Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 50,
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.苦痛]: 1200,
      [SOURCE_ID.露出]: 50,
      [SOURCE_ID.性行動]: 250,
      [SOURCE_ID.反感]: 900,
      [SOURCE_ID.逸脱]: 900,
      [SOURCE_ID.屈従]: 1800,
      [SOURCE_ID.恐怖]: 1600,
      [SOURCE_ID.不潔]: 60,
    });
  });

  it("buildMasterSources：默认 快Ｃ=50", () => {
    expect(comf79Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 50,
    });
  });

  it("body：BASE drain + EXP 累加", () => {
    const c = makeComfCtx({});
    expect(comf79Def.downbase).toEqual({ [BASE_ID.体力]: 20, [BASE_ID.気力]: 40 });
    expect(comf79Def.targetDownbase).toEqual({ [BASE_ID.体力]: 250, [BASE_ID.気力]: 200 });
    comf79Def.body?.(c);
    expect(c.master.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.master.state.BASE[BASE_ID.気力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ拡張経験]).toBe(1);
  });
});
