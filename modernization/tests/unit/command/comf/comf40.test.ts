/**
 * Phase 7 — COMF40 ローター. Toys family (道具系 40-49) exemplar test.
 *
 * Pins the normal-mode toy skeleton read from `COMF40 ローター.ERB`: the
 * 快Ｃ-led SOURCE set, the 自己愛<0/抵抗 → 鬱屈 branch, master DOWNBASE,
 * the 道具使用経験 grant, and the no-roll/no-time params. Siblings
 * (44/45/48…) reuse this shape with different 快感 type + values.
 */
import { describe, it, expect } from "vitest";
import { comf40Def } from "../../../../runtime/command/comf/defs/comf40.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF40 ローター — ComfDef (toys exemplar)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力10/気力80", () => {
    expect(comf40Def.commandNo).toBe(40);
    expect(comf40Def.requiresTarget).toBeUndefined(); // defaults true
    expect(comf40Def.timeCost).toBe(0);
    expect(comf40Def.greatThreshold).toBe(0);
    expect(comf40Def.failThreshold).toBe(101);
    expect(comf40Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 80,
    });
  });

  it("buildSources for a normal target: 快Ｃ250 / 露出20 / 逸脱30 / 反感30", () => {
    expect(comf40Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 250,
      [SOURCE_ID.露出]: 20,
      [SOURCE_ID.逸脱]: 30,
      [SOURCE_ID.反感]: 30,
    });
  });

  it("adds 鬱屈 30 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf40Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("adds 鬱屈 30 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf40Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("no 鬱屈 for a clean target (自己愛 ≥ 0, no 抵抗)", () => {
    expect(comf40Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body grants 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf40Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });
});
