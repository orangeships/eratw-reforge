/**
 * COMF145 アナル奉仕 — test pinning the def constants (local-model batch 01, task 08).
 */
import { describe, it, expect } from "vitest";
import { comf145Def } from "../../../../runtime/command/comf/defs/comf145.js";
import {
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF145 アナル奉仕 — ComfDef params", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf145Def.commandNo).toBe(145);
    expect(comf145Def.timeCost).toBe(0);
    expect(comf145Def.greatThreshold).toBe(0);
    expect(comf145Def.failThreshold).toBe(101);
  });

  it("buildSources：基础 SOURCE map", () => {
    expect(comf145Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.性行動]: 300,
      [SOURCE_ID.達成]: 300,
      [SOURCE_ID.屈従]: 2500,
      [SOURCE_ID.逸脱]: 1200,
      [SOURCE_ID.反感]: 1200,
      [SOURCE_ID.不潔]: 50,
    });
  });

  it("鬱屈：自己愛<0 时追加 鬱屈", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf145Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(1200);
  });

  it("buildMasterSources：默认 快Ａ=100", () => {
    expect(comf145Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 100,
    });
  });

  it("body：BASE drain", () => {
    const c = makeComfCtx({});
    comf145Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-10);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-100);
  });
});
