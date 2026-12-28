/**
 * Phase 7 — COMF306 お腹を撫でる. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (params, buildSources, outcomeMul) read
 * from `COMF306 お腹を撫でる.ERB` non-妊娠/non-time-stop arm.
 */

import { describe, it, expect } from "vitest";
import { comf306Def } from "../../../../runtime/command/comf/defs/comf306.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import { BASE_ID, SOURCE_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

const TALENT_JIKOAI = 31;
const TALENT_TEIKOU = 32;

describe("COMF306 お腹を撫でる — ComfDef", () => {
  it("params match the ERB (no roll → great=0/fail=100, TIME+=10)", () => {
    expect(comf306Def.commandNo).toBe(306);
    expect(comf306Def.timeCost).toBe(10);
    expect(comf306Def.greatThreshold).toBe(0);
    expect(comf306Def.failThreshold).toBe(100);
  });

  it("downbase: 体力 5 + 気力 30", () => {
    expect(comf306Def.downbase).toEqual({ [BASE_ID.体力]: 5, [BASE_ID.気力]: 30 });
  });

  it("buildSources for a clean target (情緒 0 → 反感 150, !恋慕 && !思慕 → 歓楽 75)", () => {
    const c = makeComfCtx({});
    expect(comf306Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 75,    // 150 / 2
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.欲情]: 30,
      [SOURCE_ID.露出]: 10,
      [SOURCE_ID.反感]: 150,   // 150 - trunc(0/100)
      [SOURCE_ID.受動]: 120,
    });
  });

  it("buildSources with 恋慕=true (歓楽 stays 150)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    expect(comf306Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 150,
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.欲情]: 30,
      [SOURCE_ID.露出]: 10,
      [SOURCE_ID.反感]: 150,
      [SOURCE_ID.受動]: 120,
    });
  });

  it("buildSources with 思慕=true (歓楽 stays 150)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.思慕]: 1 } });
    expect(comf306Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 150,
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.欲情]: 30,
      [SOURCE_ID.露出]: 10,
      [SOURCE_ID.反感]: 150,
      [SOURCE_ID.受動]: 120,
    });
  });

  it("buildSources with 情緒=20000 → 反感 floors at 0", () => {
    const c = makeComfCtx({});
    c.t.state.BASE[BASE_ID.情緒] = 20000;
    expect(comf306Def.buildSources(c)[SOURCE_ID.反感]).toBe(0);
  });

  it("buildSources with 自己愛<0 → 鬱屈 += 20", () => {
    const c = makeComfCtx({ talent: { [TALENT_JIKOAI]: -1 } });
    expect(comf306Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("buildSources with TALENT:抵抗 → 鬱屈 += 20", () => {
    const c = makeComfCtx({ talent: { [TALENT_TEIKOU]: 1 } });
    expect(comf306Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("outcome multipliers: all MUL_NONE (no `TIMES SOURCE` block in this arm)", () => {
    for (const id of [
      SOURCE_ID.歓楽,
      SOURCE_ID.情愛,
      SOURCE_ID.欲情,
      SOURCE_ID.露出,
      SOURCE_ID.反感,
      SOURCE_ID.受動,
      SOURCE_ID.鬱屈,
    ]) {
      expect(comf306Def.outcomeMul?.[id]).toBe(MUL_NONE);
    }
  });

  it("favorBias: 0 (no TFLAG:97 in clean-state arm)", () => {
    expect(comf306Def.favorBias).toBeUndefined();
  });
});
