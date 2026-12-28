/**
 * Phase 7 — COMF41 Ｅマッサージャ. Toys family sibling test.
 *
 * Pins the SOURCE set (快Ｃ 500 / 露出 40 / 逸脱 60 / 反感 60), the
 * 自己愛<0/抵抗 → 鬱屈 +60 branch, master DOWNBASE (体力30/気力120),
 * and the 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import { comf41Def } from "../../../../runtime/command/comf/defs/comf41.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF41 Ｅマッサージャ — ComfDef (toys sibling)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力30/気力120", () => {
    expect(comf41Def.commandNo).toBe(41);
    expect(comf41Def.requiresTarget).toBeUndefined(); // defaults true
    expect(comf41Def.timeCost).toBe(0);
    expect(comf41Def.greatThreshold).toBe(0);
    expect(comf41Def.failThreshold).toBe(101);
    expect(comf41Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 120,
    });
  });

  it("buildSources for a normal target: 快Ｃ500 / 露出40 / 逸脱60 / 反感60", () => {
    expect(comf41Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 500,
      [SOURCE_ID.露出]: 40,
      [SOURCE_ID.逸脱]: 60,
      [SOURCE_ID.反感]: 60,
    });
  });

  it("adds 鬱屈 60 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf41Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(60);
  });

  it("adds 鬱屈 60 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf41Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(60);
  });

  it("no 鬱屈 for a clean target", () => {
    expect(comf41Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body grants 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf41Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});