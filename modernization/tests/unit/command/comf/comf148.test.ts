/**
 * COMF148 アナル電極 — test pinning the def constants (local-model batch 01, task 10).
 *
 * ⚠️ 苦痛/反感 由等级表乘出，不断言。
 * body 不加 Ａ拡張経験（只加 Ａ経験 + 異常経験）。
 */
import { describe, it, expect } from "vitest";
import { comf148Def } from "../../../../runtime/command/comf/defs/comf148.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF148 アナル電極 — ComfDef fixed fields", () => {
  it("基本参数：commandNo / timeCost / 阈值", () => {
    expect(comf148Def.commandNo).toBe(148);
    expect(comf148Def.timeCost).toBe(0);
    expect(comf148Def.greatThreshold).toBe(0);
    expect(comf148Def.failThreshold).toBe(101);
  });

  it("buildSources：固定值字段（逐条 toBe，不断言 苦痛/反感）", () => {
    const s = comf148Def.buildSources(makeComfCtx({}));
    expect(s[SOURCE_ID.快Ａ]).toBe(500);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(800);
    expect(s[SOURCE_ID.逸脱]).toBe(1200);
  });

  it("鬱屈：自己愛<0 时追加 鬱屈", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf148Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(1200);
  });

  it("body：BASE drain + EXP（不写 Ａ拡張経験）", () => {
    const c = makeComfCtx({});
    comf148Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-300);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-450);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(4);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
  });
});
