/**
 * COMF22 誘い受ける — test pinning the def constants (local-model batch 01, task 02).
 */
import { describe, it, expect } from "vitest";
import { comf22Def } from "../../../../runtime/command/comf/defs/comf22.js";
import {
  BASE_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF22 誘い受ける — ComfDef params", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf22Def.commandNo).toBe(22);
    expect(comf22Def.timeCost).toBe(0);
    expect(comf22Def.greatThreshold).toBe(0);
    expect(comf22Def.failThreshold).toBe(101);
  });

  it("buildSources：基础 SOURCE map", () => {
    expect(comf22Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.露出]: 100,
    });
  });

  it("buildMasterSources：默认 受虐属性=0 → 露出×0.8", () => {
    expect(comf22Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.露出]: 160,
      [SOURCE_ID.液体]: 0,
      [SOURCE_ID.欲情]: 0,
    });
  });

  it("body：BASE drain 気力 -30", () => {
    makeComfCtx({});
    expect(comf22Def.targetDownbase).toEqual({ [BASE_ID.気力]: 30 });
  });
});
