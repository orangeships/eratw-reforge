/**
 * COMF9 自慰 — test pinning the def constants (local-model batch 01, task 01).
 */
import { describe, it, expect } from "vitest";
import { comf9Def } from "../../../../runtime/command/comf/defs/comf9.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF9 自慰 — ComfDef params", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf9Def.commandNo).toBe(9);
    expect(comf9Def.timeCost).toBe(0);
    expect(comf9Def.greatThreshold).toBe(0);
    expect(comf9Def.failThreshold).toBe(101);
  });

  it("buildSources：基础 SOURCE map", () => {
    expect(comf9Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 80,
      [SOURCE_ID.快Ｂ]: 80,
      [SOURCE_ID.性行動]: 100,
      [SOURCE_ID.恐怖]: 200,
      [SOURCE_ID.露出]: 400,
      [SOURCE_ID.屈従]: 500,
      [SOURCE_ID.逸脱]: 300,
      [SOURCE_ID.反感]: 250,
    });
  });

  it("自己愛<0 时追加 鬱屈", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf9Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body：BASE drain + EXP 累加", () => {
    const c = makeComfCtx({});
    expect(comf9Def.targetDownbase).toEqual({ [BASE_ID.体力]: 5, [BASE_ID.気力]: 50 });
    comf9Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
    expect(c.t.state.EXP[EXP_ID.自慰経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.調教自慰経験]).toBe(1);
  });
});
