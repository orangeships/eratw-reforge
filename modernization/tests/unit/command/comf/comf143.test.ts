/**
 * COMF143 両穴フィスト — test pinning the def constants (local-model batch 01, task 07).
 *
 * ⚠️ 苦痛/反感 由四级表连乘，不断言；只断言固定值字段。
 */
import { describe, it, expect } from "vitest";
import { comf143Def } from "../../../../runtime/command/comf/defs/comf143.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF143 両穴フィスト — ComfDef fixed fields", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf143Def.commandNo).toBe(143);
    expect(comf143Def.timeCost).toBe(0);
    expect(comf143Def.greatThreshold).toBe(0);
    expect(comf143Def.failThreshold).toBe(101);
  });

  it("buildSources：固定值字段（逐条 toBe，不断言 苦痛/反感）", () => {
    const s = comf143Def.buildSources(makeComfCtx({}));
    expect(s[SOURCE_ID.快Ｖ]).toBe(200);
    expect(s[SOURCE_ID.快Ａ]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(100);
    expect(s[SOURCE_ID.屈従]).toBe(2000);
    expect(s[SOURCE_ID.逸脱]).toBe(2000);
  });

  it("body：BASE drain + EXP", () => {
    const c = makeComfCtx({});
    comf143Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-500);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-300);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(24);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(24);
    expect(c.t.state.EXP[EXP_ID.Ｖ拡張経験]).toBe(5);
    expect(c.t.state.EXP[EXP_ID.Ａ拡張経験]).toBe(5);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
  });
});
