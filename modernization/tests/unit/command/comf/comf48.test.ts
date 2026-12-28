/**
 * Phase 7 — COMF48 搾乳機. Toys family sibling test (heavy chest toy).
 *
 * Pins the SOURCE set (快Ｂ 200 / 苦痛 100 / 露出 30 / 屈従 100 / 逸脱 100
 * / 反感 100), the 自己愛<0/抵抗 → 鬱屈 +100 branch, master DOWNBASE
 * (体力50/気力100), and the 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import { comf48Def } from "../../../../runtime/command/comf/defs/comf48.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF48 搾乳機 — ComfDef (toys sibling, heavy)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力50/気力100", () => {
    expect(comf48Def.commandNo).toBe(48);
    expect(comf48Def.requiresTarget).toBeUndefined();
    expect(comf48Def.timeCost).toBe(0);
    expect(comf48Def.greatThreshold).toBe(0);
    expect(comf48Def.failThreshold).toBe(101);
    expect(comf48Def.downbase).toEqual({
      [BASE_ID.体力]: 50,
      [BASE_ID.気力]: 100,
    });
  });

  it("buildSources for a normal target: 快Ｂ200 / 苦痛100 / 露出30 / 屈従100 / 逸脱100 / 反感100", () => {
    expect(comf48Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｂ]: 200,
      [SOURCE_ID.苦痛]: 100,
      [SOURCE_ID.露出]: 30,
      [SOURCE_ID.屈従]: 100,
      [SOURCE_ID.逸脱]: 100,
      [SOURCE_ID.反感]: 100,
    });
  });

  it("adds 鬱屈 100 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf48Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("adds 鬱屈 100 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf48Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("body grants 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf48Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});