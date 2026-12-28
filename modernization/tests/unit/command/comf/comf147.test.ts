/**
 * COMF147 拡張バルーン — test pinning the def constants (local-model batch 01, task 09).
 *
 * ⚠️ 苦痛/反感 由等级表乘出，不断言。
 */
import { describe, it, expect } from "vitest";
import { comf147Def } from "../../../../runtime/command/comf/defs/comf147.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF147 拡張バルーン — ComfDef fixed fields", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf147Def.commandNo).toBe(147);
    expect(comf147Def.timeCost).toBe(0);
    expect(comf147Def.greatThreshold).toBe(0);
    expect(comf147Def.failThreshold).toBe(101);
  });

  it("buildSources：固定值字段（逐条 toBe，不断言 苦痛/反感）", () => {
    const s = comf147Def.buildSources(makeComfCtx({}));
    expect(s[SOURCE_ID.快Ａ]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(400);
    expect(s[SOURCE_ID.逸脱]).toBe(700);
  });

  it("鬱屈：自己愛<0 时追加 鬱屈", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf147Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("body：BASE drain + EXP", () => {
    const c = makeComfCtx({});
    comf147Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-150);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-200);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(4);
    expect(c.t.state.EXP[EXP_ID.Ａ拡張経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
  });
});
