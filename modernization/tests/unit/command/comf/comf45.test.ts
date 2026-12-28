/**
 * Phase 7 — COMF45 アナルバイブ. Toys family sibling test (insertion).
 *
 * Pins the SOURCE set (快Ａ 250 / 苦痛 250 / 露出 50 / 屈従 50 / 逸脱 50 /
 * 反感 200), the 自己愛<0/抵抗 → 鬱屈 +70 branch, master DOWNBASE
 * (体力60/気力150), the Ａ経験 +1 grant, and the 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import { comf45Def } from "../../../../runtime/command/comf/defs/comf45.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF45 アナルバイブ — ComfDef (toys sibling, insertion)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力60/気力150", () => {
    expect(comf45Def.commandNo).toBe(45);
    expect(comf45Def.requiresTarget).toBeUndefined();
    expect(comf45Def.timeCost).toBe(0);
    expect(comf45Def.greatThreshold).toBe(0);
    expect(comf45Def.failThreshold).toBe(101);
    expect(comf45Def.downbase).toEqual({
      [BASE_ID.体力]: 60,
      [BASE_ID.気力]: 150,
    });
  });

  it("buildSources for a normal target: 快Ａ250 / 苦痛250 / 露出50 / 屈従50 / 逸脱50 / 反感200", () => {
    expect(comf45Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 250,
      [SOURCE_ID.苦痛]: 250,
      [SOURCE_ID.露出]: 50,
      [SOURCE_ID.屈従]: 50,
      [SOURCE_ID.逸脱]: 50,
      [SOURCE_ID.反感]: 200,
    });
  });

  it("adds 鬱屈 70 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf45Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("adds 鬱屈 70 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf45Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("body grants Ａ経験 +1 to the target and 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf45Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});