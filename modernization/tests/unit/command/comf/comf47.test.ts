/**
 * Phase 7 — COMF47 ニプルキャップ. Toys family sibling test.
 *
 * Pins the SOURCE set (快Ｂ 200 / 露出 20 / 逸脱 30 / 反感 30), the
 * 自己愛<0/抵抗 → 鬱屈 +30 branch, master DOWNBASE (体力10/気力80),
 * and the 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import { comf47Def } from "../../../../runtime/command/comf/defs/comf47.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF47 ニプルキャップ — ComfDef (toys sibling)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力10/気力80", () => {
    expect(comf47Def.commandNo).toBe(47);
    expect(comf47Def.requiresTarget).toBeUndefined();
    expect(comf47Def.timeCost).toBe(0);
    expect(comf47Def.greatThreshold).toBe(0);
    expect(comf47Def.failThreshold).toBe(101);
    expect(comf47Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 80,
    });
  });

  it("buildSources for a normal target: 快Ｂ200 / 露出20 / 逸脱30 / 反感30", () => {
    expect(comf47Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｂ]: 200,
      [SOURCE_ID.露出]: 20,
      [SOURCE_ID.逸脱]: 30,
      [SOURCE_ID.反感]: 30,
    });
  });

  it("adds 鬱屈 30 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf47Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("adds 鬱屈 30 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf47Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("no 鬱屈 for a clean target", () => {
    expect(comf47Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body grants 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf47Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});